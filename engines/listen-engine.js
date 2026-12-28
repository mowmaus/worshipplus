/* =====================================================================
   Harmony Listening Engine (HLE) — 소리에서 찾은 음들로 박, 마디, 조, 코드를 정한다. AI 서비스와 인터넷을 쓰지 않는다.
   ---------------------------------------------------------------------
   HLE.chords({note,onset,T,fps},{bpm,meter,phase}) → {bpm,meter,key,beats:[초],bars:[{t,ch:[{t,beat,conf,alt}]}]}
   note, onset: T×88 (피아노 88건, 0–1). 음 찾기는 Spotify Basic Pitch 모델(Apache-2.0)이 맡는다.
   ===================================================================== */
(function(root){
  const HLE={VERSION:"2026-12-28.1"};
  const Q={M:[0,4,7],m:[0,3,7],"7":[0,4,7,10],M7:[0,4,7,11],m7:[0,3,7,10],sus4:[0,5,7],"2":[0,2,7],m6:[0,3,7,9],dim:[0,3,6]},PR={M:0,m:0,"7":-.3,M7:-.15,m7:-.08,sus4:-.3,"2":-.3,m6:-.55,dim:-.6},QS=Object.keys(Q),W=[1,1,.8,.7];
  const ST=[]; for(let r=0;r<12;r++) for(const q of QS){ const v=new Float64Array(12); let n=0; Q[q].forEach((x,i)=>{v[(r+x)%12]=W[i];n+=W[i]**2;}); n=Math.sqrt(n); const o={r,q,bs:r,p:PR[q],iv:Q[q].map(x=>(r+x)%12),v:v.map(x=>x/n)}; ST.push(o);
    const sl={M:[[4,-.5],[7,-.8],[2,-.35]],"2":[[4,-.5]],m:[[3,-.75],[7,-.7]],"7":[[10,-.8]],M7:[[7,-.8]]}[q]||[]; sl.forEach(([k,p])=>ST.push({...o,bs:(r+k)%12,p:PR[q]+p})); if(q==="M")ST.push({...o,bs:(r+10)%12,p:-.8}); }
  const FL=["C","Db","D","Eb","E","F","Gb","G","Ab","A","Bb","B"],SH=["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"]; const MJ=[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88],MN=[6.33,2.68,3.52,5.38,2.6,3.53,2.54,4.75,3.98,2.69,3.34,3.17];
  function beats(o,T,fps,bpm){ const e=new Float64Array(T); let mean=0; for(let t=1;t<T;t++){ let s=0; for(let k=0;k<88;k++){ const d=o[t*88+k]-o[(t-1)*88+k]; if(d>0)s+=d*(k<30?1.6:1); } e[t]=s; mean+=s/T; } const R=Math.round(fps*.4),z=new Float64Array(T); let acc=0; for(let t=0;t<T;t++){ acc=0; let n=0; for(let i=Math.max(0,t-R);i<Math.min(T,t+R);i+=2){acc+=e[i];n++;} z[t]=Math.max(0,e[t]-acc/n); } let sd=0; for(const x of z)sd+=x*x/T; sd=Math.sqrt(sd)||1; const g=new Float64Array(T); for(let t=2;t<T-2;t++)g[t]=(z[t-2]*.3+z[t-1]*.75+z[t]+z[t+1]*.75+z[t+2]*.3)/sd;
    const ac=L=>{ let s=0; const l=Math.floor(L),f=L-l; for(let t=0;t<T-l-1;t++)s+=g[t]*(g[t+l]*(1-f)+g[t+l+1]*f); return s/(T-l); }; let best=null; const cand=[]; if(!bpm){ for(let b=48;b<=170;b+=.5){ const L=60*fps/b; const s=(ac(L)+.5*ac(2*L)+.33*ac(3*L)+.25*ac(4*L))*Math.exp(-.5*(Math.log2(b/88)/.8)**2); cand.push([s,b]); } cand.sort((a,b)=>b[0]-a[0]); bpm=cand[0][1]; }
    const L=60*fps/bpm,D=new Float64Array(T),P=new Int32Array(T).fill(-1); for(let t=0;t<T;t++){ let m=0,mi=-1; for(let p=Math.max(0,Math.round(t-L*1.8));p<=t-L*.55;p++){ const s=D[p]-90*Math.log((t-p)/L)**2; if(s>m){m=s;mi=p;} } D[t]=g[t]+m; P[t]=mi; } let e0=T-1; for(let t=Math.max(0,Math.round(T-L*1.2));t<T;t++) if(D[t]>D[e0])e0=t; const B=[]; for(let t=e0;t>=0;t=P[t])B.unshift(t); while(B[0]>L*.75)B.unshift(Math.max(0,Math.round(B[0]-L)));
    const d=B.slice(1).map((x,i)=>x-B[i]).sort((a,b)=>a-b); return {B,bpm:B.length>8?60*fps*(B.length-1)/(B[B.length-1]-B[0]):60*fps/(d[d.length>>1]||L),cand:cand.slice(0,40)}; }
  function keyOf(C){ let b=[-9,0,"M"]; const m=C.reduce((a,x)=>a+x,0)/12,c=C.map(x=>x-m); [["M",MJ],["m",MN]].forEach(([q,K])=>{ const mk=K.reduce((a,x)=>a+x,0)/12; for(let r=0;r<12;r++){ let s=0,u=0,v=0; for(let i=0;i<12;i++){ const y=K[(i-r+12)%12]-mk; s+=c[i]*y;u+=c[i]*c[i];v+=y*y; } s/=Math.sqrt(u*v)||1; if(q==="m")s-=.03; if(s>b[0])b=[s,r,q]; } }); return b; }
  /* 되풀이되는 구간끼리 서로 돕는다: 앞뒤 마디까지 닮은 마디를 찾아, 그 마디들에서 들린 화음 점수를 더한다.
     제 마디에서 또렷이 들린 것이 먼저이므로 정말 다른 코드는 그대로 남는다 */
  function pool(E,C,m,ph,n,o){ o=o||{}; const W=o.W||6,th=o.th||.62,la=o.la==null?1.3:o.la,J=[]; for(let i=ph;i+m<=n;i+=m)J.push(i); const N=J.length; if(N<12||!la)return E;
    const V=J.map(i=>{ const v=new Float64Array(12*m); for(let b=0;b<m;b++){ const c=C[i+b],u=c.reduce((a,x)=>a+x,0)/12; for(let k=0;k<12;k++)v[b*12+k]=c[k]-u; } let q=0; for(const x of v)q+=x*x; q=Math.sqrt(q)||1; return v.map(x=>x/q); });
    const S=V.map(a=>V.map(b=>{ let s=0; for(let k=0;k<a.length;k++)s+=a[k]*b[k]; return s; })),R=E.map(e=>e.slice()); 
    for(let j=0;j<N;j++){ const M=[]; for(let k=0;k<N;k++){ if(Math.abs(k-j)<4)continue; let best=-1; for(let s=0;s<W;s++){ let a=0,c=0; for(let t=-s;t<W-s;t++){ if(j+t<0||k+t<0||j+t>=N||k+t>=N)break; a+=S[j+t][k+t]; c++; } if(c===W&&a/W>best)best=a/W; } if(best>th)M.push([best,k]); }
      M.sort((a,b)=>b[0]-a[0]); const top=M.slice(0,o.K||6); let w=0; for(const q of top)w+=q[0]-th; if(!w)continue; const l=la*Math.min(1,w/.25); for(let b=0;b<m;b++){ const e=R[J[j]+b],a=E[J[j]+b]; for(let s=0;s<e.length;s++){ let z=0; for(const q of top)z+=(q[0]-th)*E[J[q[1]]+b][s]; e[s]=(a[s]+l*z/w)/(1+l)*(1+.35*l); } } }
    return R; }
  function score(c,d,nc,md,k){ const sc=[0,2,4,5,7,9,11].map(v=>(v+k[1]+(k[2]==="m"?3:0))%12); return ST.map(s=>{ let a=0; for(let j=0;j<12;j++)a+=c[j]*s.v[j]; let bb=0; for(const y of s.iv)bb=Math.max(bb,d[y]); const out=s.iv.filter(y=>!sc.includes(y)).length; return 7*a/nc+2.1*d[s.bs]/md+.3*bb/md+s.p-.22*out; }); }
  const flat=k=>{ const r=(k[1]+(k[2]==="m"?3:0))%12; return [5,10,3,8,1].includes(r); };
  function track(E,C,D,B,loc,m,ph,fps,po){ const n=C.length;
    { const R=pool(E,C,m,ph,n,po); for(let i=0;i<n;i++)E[i]=R[i]; }
    const pos=i=>((i-ph)%m+m)%m,sw=i=>pos(i)===0?1.1:(m===4&&pos(i)===2?1.9:3.1); let P=E[0].slice(); const bk=[]; for(let i=1;i<n;i++){ let j=0; for(let k=1;k<P.length;k++) if(P[k]>P[j])j=k; const s=P[j]-sw(i),b=new Int16Array(P.length),q=new Array(P.length); for(let k=0;k<P.length;k++){ if(P[k]>=s){b[k]=k;q[k]=P[k]+E[i][k];} else {b[k]=j;q[k]=s+E[i][k];} } bk.push(b);P=q; } let c=0; for(let k=1;k<P.length;k++) if(P[k]>P[c])c=k; const path=[c]; for(let i=bk.length-1;i>=0;i--){c=bk[i][c];path.unshift(c);}
    const G=keyOf(C.reduce((a,x)=>a.map((v,i)=>v+x[i]),new Array(12).fill(0)));
    const bars=[]; let i=0; while(i<n){ let e=i+1; while(e<n&&path[e]===path[i]&&pos(e)!==0)e++; const s=ST[path[i]],nm=flat(loc[i])?FL:SH; const M=new Array(ST.length).fill(0),d=new Array(12).fill(0); let a=i,z=e; while(a>0&&path[a-1]===path[i])a--; while(z<n&&path[z]===path[i])z++; for(let j=a;j<z;j++) for(let k=0;k<M.length;k++)M[k]+=E[j][k]/(z-a); for(let j=i;j<e;j++) for(let k=0;k<12;k++)d[k]+=D[j][k]; const bs=s.bs,slash=bs!==s.r; const lab=(q,nn)=>nn[q.r]+(q.q==="M"?"":q.q)+(q.bs!==q.r&&q!==s?"/"+nn[q.bs]:""); const ord=M.map((v,k)=>[v,k]).sort((x,y)=>y[0]-x[0]); const other=ord.find(o=>ST[o[1]].r!==s.r||ST[o[1]].q[0]!==s.q[0]); const conf=Math.max(0,Math.min(1,(M[path[i]]-other[0])/1.2+.25));
      const b=Math.floor((i-ph)/m); let bar=bars.find(q=>q.n===b); if(!bar){bar={n:b,t:B[i]/fps,ch:[]};bars.push(bar);} bar.ch.push({t:lab(s,nm)+(slash?"/"+nm[bs]:""),r:s.r,q:s.q,bass:slash?bs:s.r,beat:pos(i),beats:e-i,conf,alt:ord.slice(0,4).filter(o=>o[1]!==path[i]).map(o=>lab(ST[o[1]],nm))}); i=e; }
    return {bars,G}; }
  HLE.chords=function(x,opt){ opt=opt||{}; const {note:N,onset:O,T,fps}=x,bt=beats(O,T,fps,opt.bpm),B=bt.B.slice(); B.push(Math.min(T,B[B.length-1]+Math.round(60*fps/bt.bpm))); const n=B.length-1; if(n<4)return {bpm:bt.bpm,meter:4,bars:[],key:null,beats:[]};
    const C=[],D=[],E=[]; for(let i=0;i<n;i++){ const c=new Array(12).fill(0),d=new Array(12).fill(0),a=B[i],z=Math.max(a+1,B[i+1]); for(let t=a;t<z&&t<T;t++) for(let k=0;k<88;k++){ const p=k+21,v=N[t*88+k]-.18; if(v<=0)continue; c[p%12]+=v*(p<76?1:Math.max(.15,1-(p-76)/14)); if(p<55)d[p%12]+=v*(p<48?1:(55-p)/7); } C.push(c.map(v=>v/(z-a)));D.push(d.map(v=>v/(z-a))); }
    const loc=C.map((_,i)=>{ const s=new Array(12).fill(0); for(let j=Math.max(0,i-32);j<Math.min(n,i+33);j++) for(let k=0;k<12;k++)s[k]+=C[j][k]; return keyOf(s); });
    for(let i=0;i<n;i++){ const c=C[i],d=D[i]; E.push(score(c,d,Math.sqrt(c.reduce((a,v)=>a+v*v,0))+.12,Math.max(...d)+.12,loc[i])); }
    /* 박자와 첫 박: 화음이 마디 첫 박에서 바뀌는 쪽을 고른다 */
    const nov=[0]; for(let i=1;i<n;i++){ let m=0; for(let j=0;j<ST.length;j++)m+=Math.abs(E[i][j]-E[i-1][j]); let db=0; for(let k=0;k<12;k++)db+=Math.abs(D[i][k]-D[i-1][k]); nov.push(m/ST.length+db*.6); } const av=nov.reduce((a,v)=>a+v,0)/n; let bm=null; for(const m of opt.meter?[opt.meter]:[4,3]) for(let p=0;p<m;p++){ if(opt.phase!=null&&p!==opt.phase)continue; let s=0,c=0; for(let i=p;i<n;i+=m){s+=nov[i]-av;c++;} s=s/Math.sqrt(c)*Math.sqrt(1/(1-1/m)); if(!bm||s>bm.s*(m===3?1.12:1))bm={s,m,p}; } const m=bm.m,ph=bm.p;
    const {bars,G}=track(E,C,D,B,loc,m,ph,fps,opt.pool);
    const f36=v=>Math.max(0,Math.min(35,Math.round(v*35))).toString(36),feat=C.map((c,i)=>{ const nc=Math.sqrt(c.reduce((a,v)=>a+v*v,0))+.12,md=Math.max(...D[i])+.12; return c.map(v=>f36(v/nc)).join('')+D[i].map(v=>f36(v/md)).join(''); }).join('');
    return {feat,bpm:Math.round(bt.bpm*10)/10,meter:m,key:(flat(G)?FL:SH)[G[1]]+(G[2]==="m"?"m":""),beats:B.slice(0,n).map(t=>t/fps),bars,phase:ph}; };
/* 소리만 듣고 구간을 나눈다. 여덟 마디씩 묶어 코드가 같은 묶음끼리 모으고, 되풀이된 횟수와 순서와 크기로 이름을 정한다 */
HLE.form=function(h,ld){const B=h.bars.map((b,i)=>({...b,l:ld?ld[i]||0:1})).filter(b=>b.ch.length),n=B.length;if(!n)return[];
 const m=h.meter||4,id=c=>c.r*2+(c.q[0]==='m'?1:0),hf=B.map(b=>{const at=t=>{let x=b.ch[0];for(const c of b.ch)if(c.beat<=t)x=c;return id(x)};return[at(0),at(Math.floor(m/2))]}),eq=(i,j,L)=>{let s=0;for(let k=0;k<L;k++)for(let q=0;q<2;q++)s+=hf[i+k][q]===hf[j+k][q]?.5:0;return s/L};
 let o=0,bv=-1;for(let p=0;p<8&&p+8<=n;p++){let v=0;for(let i=p;i+8<=n;i+=8)for(let j=i+8;j+8<=n;j+=8){const e=eq(i,j,8);if(e>.8)v+=e-.7}if(p===0)v*=1.15;if(v>bv+1e-9){bv=v;o=p}}
 const G=[];if(o)G.push({a:0,L:o});for(let i=o;i<n;i+=8)G.push({a:i,L:Math.min(8,n-i)});if(G.length>1&&G.at(-1).L<4){const z=G.pop();G.at(-1).L+=z.L}
 G.forEach((g,i)=>{let f=null,b=.8;for(let j=0;j<i;j++){const L=Math.min(8,g.L,G[j].L);if(L<4||Math.abs(g.L-G[j].L)>4)continue;const e=eq(g.a,G[j].a,L);if(e>b){b=e;f=G[j].c}}g.c=f==null?i:f;{let s=0;for(let k=0;k<g.L;k++)s+=B[g.a+k].l**2;g.l=Math.sqrt(s/g.L)}});
 const N=G.length,cl={};G.forEach((g,i)=>{const c=cl[g.c]=cl[g.c]||{c:g.c,at:[],l:0};c.at.push(i);c.l+=g.l});const R=Object.values(cl).filter(c=>c.at.length>1);R.forEach(c=>c.l/=c.at.length);const lm=Math.max(...G.map(g=>g.l))||1;
 const cho=R.slice().sort((a,b)=>b.at.length+3*b.l/lm-(b.at[0]===0?1.5:0)-(a.at.length+3*a.l/lm-(a.at[0]===0?1.5:0)))[0],nm={};
 if(cho){nm[cho.c]='후렴';const pre=R.filter(c=>c!==cho&&c.at.filter(i=>G[i+1]&&G[i+1].c===cho.c&&(!G[i-1]||G[i-1].c!==c.c)).length>=Math.max(2,c.at.length*.6)&&c.at[0]>0).sort((a,b)=>b.at.length-a.at.length)[0],rest=R.filter(c=>c!==cho&&c!==pre).sort((a,b)=>a.at[0]-b.at[0]);
  const ver=rest.find(c=>c.at[0]<cho.at[0]&&!(c.at[0]===0&&rest.some(d=>d!==c&&d.at[0]<cho.at[0])))||(pre&&pre.at[0]<cho.at[0]?pre:null);if(pre&&pre!==ver)nm[pre.c]='프리코러스';if(ver)nm[ver.c]='절'}
 const T=G.map(g=>nm[g.c]||''),fv=T.indexOf('절'),fc=T.indexOf('후렴');
 /* 절이 처음에 몇 번 이어졌는지 보고, 다음 절 바로 앞의 다른 묶음은 악기가 빠진 같은 절로 본다 */
 if(fv>=0){let k=0;while(T[fv+k]==='절')k++;for(let i=fv+k;i<N;i++)if(T[i]==='절'&&T[i-1]!=='절'){let q=0;while(T[i+q]==='절')q++;if(q===k-1&&!T[i-1]&&T[i-2]){T[i-1]='절';G[i-1].as=i}i+=q}}
 const last=Math.max(T.lastIndexOf('후렴'),T.lastIndexOf('절')),first=Math.min(...[fv,fc,T.indexOf('프리코러스')].filter(i=>i>=0));for(let i=0;i<N;i++)if(!T[i])T[i]=i<first?(i?'절':'전주'):i>last?'엔딩':T[i-1]==='후렴'&&(T[i+1]==='절'||T[i+1]==='프리코러스')?'간주':'브리지';if(!isFinite(first))T.fill('절');
 const mx=Math.max(...G.map(g=>g.l)),mn=Math.min(...G.map(g=>g.l));
 return G.map((g,i)=>({type:T[i],c:g.c,a:g.a,bars:g.L,rep:1,chords:B.slice(g.a,g.a+g.L).map((b,k)=>{const p=k?B[g.a+k-1].ch.at(-1).t:'';return b.ch.length===1&&b.ch[0].t===p?[]:b.ch.map(c=>c.t)}),dyn:mx>mn?Math.round(25+75*(g.l-mn)/(mx-mn)):50,star:false,img:'',say:'',solo:''}))};
/* 저장된 음 수치(feat)만으로 다시 읽는다. 엔진이 나아지면 예전에 들은 곡도 소리 없이 다시 읽을 수 있다 */
HLE.reread=function(r){const F=r.feat,m=r.m,ph=r.ph||0,n=F.length/24|0,C=[],D=[];for(let i=0;i<n;i++){C.push([...F.slice(i*24,i*24+12)].map(z=>parseInt(z,36)/35));D.push([...F.slice(i*24+12,i*24+24)].map(z=>parseInt(z,36)/35))}if(n<8)return null;
 const loc=C.map((_,i)=>{const s=new Array(12).fill(0);for(let j=Math.max(0,i-32);j<Math.min(n,i+33);j++)for(let k=0;k<12;k++)s[k]+=C[j][k];return keyOf(s)}),E=C.map((c,i)=>score(c,D[i],1,1,loc[i])),B=Array.from({length:n+1},(_,i)=>i),{bars,G}=track(E,C,D,B,loc,m,ph,1);
 /* 되풀이를 쓰지 않은 읽기와 많이 쓴 읽기까지 세 읽기가 같아야 '확인할 곳'에서 뺀다. 여유(conf)는 맞고 틀림을 가려내지 못했다 */
 const sp=b=>{const o=[];b.forEach(x=>x.ch.forEach(c=>{for(let k=0;k<c.beats;k++)o.push(c.r*2+(c.q[0]==='m'?1:0))}));return o},alt=[0,3].map(la=>sp(track(E,C,D,B,loc,m,ph,1,{la}).bars));{let i=0;bars.forEach(b=>b.ch.forEach(c=>{const me=c.r*2+(c.q[0]==='m'?1:0);let bad=0;for(let k=0;k<c.beats;k++,i++)if(alt.some(a=>a[i]!==me))bad++;c.sure=bad*2<c.beats}))}
 const ld=[...(r.ld||'')].map(z=>parseInt(z,36)/35);
 return{bars,meter:m,key:(flat(G)?FL:SH)[G[1]]+(G[2]==='m'?'m':''),form:HLE.form({bars,meter:m},ld)}};
  /* ---------- 악보와 음원 맞추기 ----------
     음원의 마디마다 악보의 어느 마디를 연주하는지 찾는다. 악보에 없는 곳은 -1.
     sheet: [{c:["G","D/F#"],s:구간 첫 마디면 true}], a: {feat,meter,phase,bars:[{ch:[{t,r,q,bass,beat,conf}]}]} */
  const PCN={C:0,D:2,E:4,F:5,G:7,A:9,B:11},pc=(l,a)=>(PCN[l]+(a==="#")-(a==="b")+12)%12;
  HLE.parse=function(s){ const m=/^([A-G])([#b]?)([^/]*)(?:\/([A-G])([#b]?))?$/.exec(String(s).replace("6/9","69")); if(!m)return null; const x=m[3].replace(/[()]/g,""),r=pc(m[1],m[2]),bs=m[4]?pc(m[4],m[5]):r; const q=/sus|^7sus/.test(x)?"sus4":/dim|^o|b5/.test(x)?"dim":/^(m|-)(?!aj)/i.test(x)&&!/^M/.test(x)?(/^(m|-)6/.test(x)?"m6":/^(m|-)$/.test(x)||/add/.test(x)?"m":"m7"):/^(M|maj|ma|\^)/i.test(x)?"M7":/^(7|9|11|13)/.test(x)?"7":/^(2|add)/.test(x)?"2":"M"; return {r,q,bs}; };
  const VQ={}; for(const q of QS){ const v=new Float64Array(12); let n=0; Q[q].forEach((x,i)=>{v[x]=W[i];n+=W[i]**2;}); n=Math.sqrt(n); VQ[q]=v.map(x=>x/n); }
  const ev=(c,d,r,q,bs)=>{ let a=0; const v=VQ[q]; for(let j=0;j<12;j++)if(v[j])a+=c[(j+r)%12]*v[j]; return 7*a+2.1*d[bs]+(PR[q]||0)*.6; };
  HLE.align=function(a,sheet){ const m=a.meter,ph=a.phase||0,F=a.feat,nb=F.length/24|0,C=[],D=[]; for(let i=0;i<nb;i++){ C.push([...F.slice(i*24,i*24+12)].map(z=>parseInt(z,36)/35)); D.push([...F.slice(i*24+12,i*24+24)].map(z=>parseInt(z,36)/35)); }
    const J=[]; for(let i=ph;i<nb;i+=m)J.push(i); if(ph>0)J.unshift(ph-m); const n=J.length; let last=null; const S=sheet.map(b=>{ const c=b.c.map(HLE.parse).filter(Boolean),k=c.length?c:last?[last]:[]; if(c.length)last=c[c.length-1]; return {k,own:c.length,s:!!b.s}; }),N=S.length; if(!N||!n)return null;
    const best=C.map((c,i)=>{ let z=-9; for(const s of ST){ const v=ev(c,D[i],s.r,s.q,s.bs)+(s.bs!==s.r?-.3:0); if(v>z)z=v; } return z; });
    const sc=(j,i,tr)=>{ const k=S[i].k; if(!k.length)return -1.1; let z=0,q=0; for(let b=0;b<m;b++){ const t=J[j]+b; if(t<0||t>=nb)continue; const c=k[Math.min(k.length-1,Math.floor(b*k.length/m))]; z+=Math.max(-3.2,ev(C[t],D[t],(c.r+tr)%12,c.q,(c.bs+tr)%12)-best[t]); q++; } return q?z/q:0; };
    const U=(typeof process!=="undefined"&&process.env.U)?+process.env.U:-2,run=tr=>{ let P=new Float64Array(N+1).fill(-1e9); const bk=[]; for(let j=0;j<n;j++){ const R=new Float64Array(N+1),B=new Int16Array(N+1); let mx=0; for(let i=1;i<N;i++)if(P[i]>P[mx])mx=i; for(let i=0;i<=N;i++){ let v,b; if(!j){v=i===N?0:S[i].s?-1:-2.5;b=-1;} else if(i===N){ v=P[N];b=N; if(P[mx]-2.4>v){v=P[mx]-2.4;b=mx;} } else { v=i?P[i-1]:-1e9;b=i-1; const alt=[[P[i]-1.6,i],[i>1?P[i-2]-1.8:-1e9,i-2],[P[mx]-(S[i].s?2.6:4.6),mx],[P[N]-(S[i].s?1.2:2.6),N]]; for(const [x,y] of alt)if(x>v){v=x;b=y;} } R[i]=v+(i===N?U:sc(j,i,tr)); B[i]=b; } P=R; bk.push(B); } let e=0; for(let i=1;i<=N;i++)if(P[i]>P[e])e=i; const path=[]; let c=e; for(let j=n-1;j>=0;j--){path.unshift(c);c=bk[j][c];} return {v:P[e],path}; };
    let bst=null; for(let tr=0;tr<12;tr++){ const q=run(tr); if(!bst||q.v>bst.v)bst={...q,tr}; } const M=bst.path.map((i,j)=>i===N?{i:-1}:{i,s:sc(j,i,bst.tr)});
    /* 한두 마디만 맞은 조각은 우연으로 보고 버린다 */
    for(let j=0;j<n;){ let e=j; while(e+1<n&&M[e+1].i>=0&&M[j].i>=0&&M[e+1].i-M[e].i>=0&&M[e+1].i-M[e].i<=2)e++; if(M[j].i>=0&&e-j<2)for(let q=j;q<=e;q++)M[q]={i:-1}; j=e+1; }
    const ok=M.filter(q=>q.i>=0); return {tr:bst.tr,map:M,cover:ok.length/n,fit:ok.length?ok.reduce((s,q)=>s+q.s,0)/ok.length:-9,first:J[0]<0?1:0}; };
  root.HLE=HLE; if(typeof module!=="undefined")module.exports=HLE;
})(typeof window!=="undefined"?window:globalThis);
