/**
 * 워십플러스 (Worship +) 참여 기록 서버 — Google Apps Script
 *
 * 앱이 보내는 신청 기록을 이 스프레드시트의 'Records' 탭에 저장하고,
 * 'Ranking' 탭에 참여 순위를 자동으로 계산합니다.
 * 앱은 신청 때 doGet(action=count)로 "이 사람이 몇 번째 연주인지"를 물어봅니다.
 *
 * 설치: 같은 폴더의 설치방법.md 를 따라 하세요.
 */

// ▼ 1) 아래 값을 "아무도 모르는 긴 문자열"로 바꾸세요. 앱(index.html)의 LOG_TOKEN 과 같아야 합니다.
var TOKEN = 'CHANGE-ME-TOKEN';

var REC = 'Records';
var RANK = 'Ranking';
var HEAD = ['id', 'type', 'created', 'updated', 'event', 'phone', 'name', 'org', 'song', 'role', 'status', 'ord'];
// type: perf(개인 연주) | band(밴드 대표) | pray(기도 신청) | staff(스태프 지원)
// status: pending | confirmed | cancelled | rejected | bumped

/** 처음 한 번 실행: 탭과 머리글을 만듭니다. */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(REC) || ss.insertSheet(REC);
  if (sh.getLastRow() === 0) {
    sh.appendRow(HEAD);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, HEAD.length).setFontWeight('bold');
  }
  // 전화번호가 숫자로 변환되지 않도록 텍스트 서식
  sh.getRange('F:F').setNumberFormat('@');
  if (!ss.getSheetByName(RANK)) ss.insertSheet(RANK);
  rebuildRanking_();
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function digits_(v) { return String(v || '').replace(/[^\d]/g, ''); }

/** 앱 → 기록 저장 (같은 id 는 덮어써서 상태 변화 반영) */
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var d = JSON.parse(e.postData.contents);
    if (d.token !== TOKEN) return out_({ ok: false, error: 'token' });
    var p = digits_(d.phone);
    if (p.length < 8 || p.length > 15) return out_({ ok: false, error: 'phone' });
    if (!d.id || !/^(perf|band|pray|staff)$/.test(d.type)) return out_({ ok: false, error: 'bad' });

    // 같은 번호로 1시간에 40건 넘게 오면 막습니다 (도배 방지)
    var cache = CacheService.getScriptCache(), key = 'r' + p;
    var n = Number(cache.get(key) || 0);
    if (n > 40) return out_({ ok: false, error: 'rate' });
    cache.put(key, String(n + 1), 3600);

    lock.waitLock(15000);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(REC);
    if (!sh) { setup(); sh = ss.getSheetByName(REC); }
    var now = new Date();
    var row = [d.id, d.type, now, now, clip_(d.event), "'" + p, clip_(d.name), clip_(d.org), clip_(d.song), clip_(d.role), clip_(d.status), Number(d.ord) || ''];

    var last = sh.getLastRow(), hit = 0;
    if (last > 1) {
      var ids = sh.getRange(2, 1, last - 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) if (ids[i][0] === d.id) { hit = i + 2; break; }
    }
    if (hit) {
      row[2] = sh.getRange(hit, 3).getValue(); // created 유지
      sh.getRange(hit, 1, 1, row.length).setValues([row]);
    } else {
      sh.appendRow(row);
    }
    rebuildRanking_();
    return out_({ ok: true });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

function clip_(v) { return String(v == null ? '' : v).slice(0, 120); }

/** 앱 → 조회. action=count&phone=..&skip=id → 이 번호의 (대기+확정) 연주 횟수 */
function doGet(e) {
  var q = (e && e.parameter) || {};
  if (q.token !== TOKEN) return out_({ ok: false, error: 'token' });
  if (q.action === 'count') {
    var p = digits_(q.phone), n = 0;
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(REC);
    if (sh && sh.getLastRow() > 1) {
      var v = sh.getRange(2, 1, sh.getLastRow() - 1, HEAD.length).getValues();
      v.forEach(function (r) {
        if ((r[1] === 'perf' || r[1] === 'band') && digits_(r[5]) === p && r[0] !== q.skip && (r[10] === 'pending' || r[10] === 'confirmed')) n++;
      });
    }
    return out_({ ok: true, n: n });
  }
  return out_({ ok: false, error: 'action' });
}

/** Records → Ranking 탭 (점수는 앱의 시안과 같은 식) */
function rebuildRanking_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var rk = ss.getSheetByName(RANK) || ss.insertSheet(RANK);
  var sh = ss.getSheetByName(REC);
  var yr = new Date().getFullYear(), P = {};
  if (sh && sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, HEAD.length).getValues().forEach(function (r) {
      var created = r[2] instanceof Date ? r[2] : new Date(r[2]);
      if (created.getFullYear() !== yr) return;
      var p = digits_(r[5]); if (!p) return;
      var q = P[p] || (P[p] = { p: p, name: '', org: '', perf: 0, all: 0, songs: {}, pray: 0, staff: 0 });
      q.name = r[6] || q.name; q.org = r[7] || q.org;
      var st = r[10], live = st === 'pending' || st === 'confirmed';
      if (r[1] === 'perf' || r[1] === 'band') {
        if (live) { q.all++; q.songs[r[8]] = 1; }
        if (st === 'confirmed') q.perf++;
      } else if (r[1] === 'pray' && st !== 'rejected') q.pray++;
      else if (r[1] === 'staff' && st !== 'rejected' && st !== 'cancelled') q.staff++;
    });
  }
  var list = Object.keys(P).map(function (k) {
    var q = P[k]; q.nSongs = Object.keys(q.songs).length;
    q.score = q.perf * 3 + q.nSongs + q.staff * 2 + q.pray;
    return q;
  }).sort(function (a, b) { return b.score - a.score || b.perf - a.perf; });
  rk.clear();
  rk.appendRow(['순위', '이름', '소속', '뒷자리', '연주(확정)', '연주(신청 포함)', '곡 수', '기도', '스태프', '점수 (' + yr + ')']);
  rk.getRange(1, 1, 1, 10).setFontWeight('bold');
  rk.setFrozenRows(1);
  list.forEach(function (q, i) {
    rk.appendRow([i + 1, q.name, q.org, "'" + q.p.slice(-4), q.perf, q.all, q.nSongs, q.pray, q.staff, q.score]);
  });
  rk.appendRow([]);
  rk.appendRow(['점수 = 연주 확정 3점 + 서로 다른 곡 1점 + 스태프 지원 2점 + 기도 신청 1점 (노쇼 감점은 앱에서 별도 관리)']);
}
