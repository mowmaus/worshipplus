/**
 * 워십플러스 (Worship +) 기록 서버 — Google Apps Script
 *
 * 앱(index.html)과 데이터 보기(dashboard.html)가 이 웹앱과 통신합니다.
 *  - POST  {token, items:[…]}      기록 저장 (같은 id는 덮어쓰기 = 안전하게 재전송 가능)
 *  - GET   ?action=count           이 번호의 연주 횟수 (앱의 "N번째 연주")
 *  - GET   ?action=songstats       곡별 연주·신청 횟수 (개인정보 없음, 앱 곡 화면에 표시)
 *  - GET   ?action=export&key=…    전체 기록 (전화번호 포함, 관리 키 필요)
 * 'Records' 탭이 원본 데이터이고, 'Ranking' 탭은 자동 계산됩니다.
 * 설치: 같은 폴더의 설치방법.md 를 따라 하세요.
 */

// ▼ 1) 길고 아무도 모르는 문자열로 바꾸세요. 앱(index.html)·dashboard.html의 LOG_TOKEN/TOKEN 과 같아야 합니다.
var TOKEN = 'CHANGE-ME-TOKEN';

// ▼ 2) 운영진만 아는 "관리 키". 곡·설교·재정 저장과 전화번호가 보이는 데이터 보기에 필요합니다.
//    앱·페이지 소스에는 들어가지 않고 관리자가 화면에서 직접 입력합니다. TOKEN과 다른 값으로 정하세요.
var ADMIN_KEY = 'CHANGE-ME-ADMIN-KEY';

var REC = 'Records';
var RANK = 'Ranking';
var HEAD = ['id', 'type', 'created', 'updated', 'event', 'phone', 'name', 'org', 'song', 'role', 'status', 'ord', 'extra'];
// type: perf(개인 연주) | band(밴드 대표) | pray(기도 신청: extra={text,anon}) | staff(스태프 지원)
//       wish(+찬양잼에서 연주하고 싶은 곡: song=곡명, role=파트, extra={key,note}, status=pending(희망)|confirmed(채택)|rejected(삭제))
//       ※ 여는 찬양은 한 팀이 모든 곡을 섬기므로, 팀 한 곳이 곡마다 band 행을 만듭니다(id가 b123, b123.2, b123.3). '.숫자'로 끝나는 행은 곡별 통계에만 쓰고 사람별 횟수에서는 한 번만 셉니다.
//       song(예배·+찬양잼에 올라간 곡)   | service(그날 설교자·설교 제목·말씀·참석 수)
//       money(재정: status=in 수입 / out 지출, role=분류, extra={amount,memo})
//       ※ song · service · money 는 관리자 전용(관리 키 필요)
// status: pending | confirmed | cancelled | rejected | bumped
//         (song: house | pending | confirmed, service: default | guest, money: in | out)

var TYPES = /^(perf|band|pray|staff|song|service|money|wish)$/;
var ADMIN_TYPES = /^(song|service|money)$/;

/** 처음 한 번 실행: 탭과 머리글을 만듭니다. */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(REC) || ss.insertSheet(REC);
  if (sh.getLastRow() === 0) {
    sh.appendRow(HEAD);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, HEAD.length).setFontWeight('bold');
  }
  sh.getRange('E:F').setNumberFormat('@'); // 날짜 문자열·전화번호가 자동 변환되지 않게
  if (!ss.getSheetByName(RANK)) ss.insertSheet(RANK);
  rebuildRanking_();
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function digits_(v) { return String(v || '').replace(/[^\d]/g, ''); }
function clip_(v, n) { return String(v == null ? '' : v).slice(0, n || 120); }
function norm_(t) { return String(t || '').toLowerCase().replace(/[\s\-_.,'’"“”]+/g, ''); }

/** 앱 → 기록 저장. items 묶음 또는 낱개 하나를 받습니다. 항목별 결과를 돌려줍니다. */
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var d = JSON.parse(e.postData.contents);
    if (d.token !== TOKEN) return out_({ ok: false, error: 'token' });
    var items = Array.isArray(d.items) ? d.items : [d];
    if (items.length > 50) return out_({ ok: false, error: 'too-many' });

    lock.waitLock(20000);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(REC);
    if (!sh) { setup(); sh = ss.getSheetByName(REC); }

    // id → 행 번호
    var last = sh.getLastRow(), index = {};
    if (last > 1) {
      sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (r, i) { index[r[0]] = i + 2; });
    }
    var cache = CacheService.getScriptCache(), now = new Date(), results = [], wrote = false;

    items.forEach(function (x) {
      var res = { id: x && x.id, ok: false };
      try {
        if (!x || !x.id || !TYPES.test(x.type)) { res.error = 'bad'; res.permanent = true; return results.push(res); }
        var admin = ADMIN_TYPES.test(x.type);
        if (admin && x.adminKey !== ADMIN_KEY) { res.error = 'admin'; res.permanent = true; return results.push(res); }
        var p = digits_(x.phone);
        if (admin ? (p && (p.length < 8 || p.length > 15)) : (p.length < 8 || p.length > 15)) { res.error = 'phone'; res.permanent = true; return results.push(res); }
        if (!admin) { // 번호당 1시간 40건 (도배 방지)
          var key = 'r' + p, n = Number(cache.get(key) || 0);
          if (n > 40) { res.error = 'rate'; return results.push(res); } // 일시 오류: 나중에 다시
          cache.put(key, String(n + 1), 3600);
        }
        var row = [x.id, x.type, now, now, clip_(x.event), p, clip_(x.name), clip_(x.org), clip_(x.song), clip_(x.role), clip_(x.status), Number(x.ord) || '', clip_(x.extra, 1000)];
        var hit = index[x.id];
        if (hit) {
          row[2] = sh.getRange(hit, 3).getValue(); // created 유지
          sh.getRange(hit, 1, 1, row.length).setValues([row]);
        } else {
          sh.appendRow(row);
          index[x.id] = sh.getLastRow();
        }
        wrote = true; res.ok = true;
      } catch (err) { res.error = String(err); }
      results.push(res);
    });
    if (wrote) rebuildRanking_();
    return out_({ ok: true, results: results });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

function readAll_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(REC);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, HEAD.length).getValues();
}

/** 앱·데이터 보기 → 조회 */
function doGet(e) {
  var q = (e && e.parameter) || {};
  if (q.token !== TOKEN) return out_({ ok: false, error: 'token' });

  if (q.action === 'count') { // (대기+확정) 연주 횟수, q.skip 은 방금 신청한 항목 제외
    var p = digits_(q.phone), n = 0;
    readAll_().forEach(function (r) {
      if ((r[1] === 'perf' || r[1] === 'band') && digits_(r[5]) === p && r[0] !== q.skip && !/\.\d+$/.test(String(r[0])) && (r[10] === 'pending' || r[10] === 'confirmed')) n++;
    });
    return out_({ ok: true, n: n });
  }

  if (q.action === 'songstats') { // 곡별 횟수만 (개인정보 없음)
    var S = {}, now = new Date();
    readAll_().forEach(function (r) {
      var t = r[8]; if (!t) return;
      var k = norm_(t), o = S[k] || (S[k] = { t: t, events: {}, req: 0, wish: 0, last: '' });
      if (r[1] === 'song') {
        var ev = String(r[4] instanceof Date ? r[4].toISOString() : r[4]);
        var evd = new Date(ev);
        if (isNaN(evd) || evd <= now) { o.events[ev] = 1; if (ev > o.last) o.last = ev; }
      } else if ((r[1] === 'perf' || r[1] === 'band') && r[10] !== 'rejected') o.req++;
      else if (r[1] === 'wish' && r[10] !== 'rejected') o.wish++;
    });
    var songs = {};
    Object.keys(S).forEach(function (k) { songs[k] = { t: S[k].t, played: Object.keys(S[k].events).length, req: S[k].req, wish: S[k].wish, last: S[k].last }; });
    return out_({ ok: true, songs: songs });
  }

  if (q.action === 'tr') { // 번역 초안 (한→영, 영→한). 이름·곡명용, 개인정보 없음. 길이·횟수 제한.
    var txt = String(q.q || '').trim().slice(0, 120), from = q.from === 'en' ? 'en' : 'ko', to = from === 'en' ? 'ko' : 'en';
    if (!txt) return out_({ ok: true, t: '' });
    var cache = CacheService.getScriptCache(), ck = 'tr:' + from + ':' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, txt));
    var hit = cache.get(ck);
    if (hit !== null) return out_({ ok: true, t: hit, cached: true });
    var hr = 'trn:' + Math.floor(Date.now() / 3600000), used = +(cache.get(hr) || 0);
    if (used >= 300) return out_({ ok: false, error: 'busy' });
    cache.put(hr, String(used + 1), 3700);
    var tr = '';
    try { tr = LanguageApp.translate(txt, from, to); } catch (err) { return out_({ ok: false, error: 'translate' }); }
    cache.put(ck, tr, 21600);
    return out_({ ok: true, t: tr });
  }

  if (q.action === 'export') { // 운영진 전용: 전화번호 포함 전체
    if (q.key !== ADMIN_KEY) return out_({ ok: false, error: 'admin' });
    var rows = readAll_().map(function (r) {
      var o = {};
      HEAD.forEach(function (h, i) { o[h] = (r[i] instanceof Date) ? r[i].toISOString() : r[i]; });
      o.phone = digits_(o.phone);
      return o;
    });
    return out_({ ok: true, rows: rows, at: new Date().toISOString() });
  }
  return out_({ ok: false, error: 'action' });
}

/** Records → Ranking 탭 (점수는 앱의 시안과 같은 식) */
function rebuildRanking_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var rk = ss.getSheetByName(RANK) || ss.insertSheet(RANK);
  var yr = new Date().getFullYear(), P = {};
  readAll_().forEach(function (r) {
    var created = r[2] instanceof Date ? r[2] : new Date(r[2]);
    if (created.getFullYear() !== yr) return;
    var p = digits_(r[5]); if (!p) return;
    var q = P[p] || (P[p] = { p: p, name: '', org: '', perf: 0, all: 0, songs: {}, pray: 0, staff: 0 });
    q.name = r[6] || q.name; q.org = r[7] || q.org;
    var st = r[10], live = st === 'pending' || st === 'confirmed';
    if (r[1] === 'perf' || r[1] === 'band') {
      var sub = /\.\d+$/.test(String(r[0])); // 한 팀의 2·3번째 곡 행은 횟수에서 제외
      if (live) { if (!sub) q.all++; q.songs[r[8]] = 1; }
      if (st === 'confirmed' && !sub) q.perf++;
    } else if (r[1] === 'pray' && st !== 'rejected') q.pray++;
    else if (r[1] === 'staff' && st !== 'rejected' && st !== 'cancelled') q.staff++;
  });
  var list = Object.keys(P).map(function (k) {
    var q = P[k]; q.nSongs = Object.keys(q.songs).length;
    q.score = q.perf * 3 + q.nSongs + q.staff * 2 + q.pray;
    return q;
  }).sort(function (a, b) { return b.score - a.score || b.perf - a.perf; });
  rk.clear();
  var rows = [['순위', '이름', '소속', '뒷자리', '연주(확정)', '연주(신청 포함)', '곡 수', '기도', '스태프', '점수 (' + yr + ')']];
  list.forEach(function (q, i) { rows.push([i + 1, q.name, q.org, q.p.slice(-4), q.perf, q.all, q.nSongs, q.pray, q.staff, q.score]); });
  rk.getRange(1, 4, Math.max(rows.length, 1), 1).setNumberFormat('@');
  rk.getRange(1, 1, rows.length, 10).setValues(rows);
  rk.getRange(1, 1, 1, 10).setFontWeight('bold');
  rk.setFrozenRows(1);
  rk.getRange(rows.length + 2, 1).setValue('점수 = 연주 확정 3점 + 서로 다른 곡 1점 + 스태프 지원 2점 + 기도 신청 1점 (노쇼 감점은 앱에서 별도 관리)');
}
