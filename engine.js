/* Free in-browser scanner engine v2 (also runs in Node 18+ for the deep scan). Exposes DeskEngine. */
(function(G){
const RULES={margin:250,max_risk:50,taker:0.0005,maker:0.0002,slip:0.0005,lev_cap:Infinity,mmr:0.01,min_rr:2,min_rr_tp1:1.5,hold_h:3};
const TF=['4h','1h','15m','5m'],TFMS={'1d':864e5,'4h':144e5,'1h':36e5,'15m':9e5,'5m':3e5};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function getJ(url,params,ms=12000,tries=2){const u=params?url+'?'+new URLSearchParams(params):url;let err;
  for(let i=0;i<tries;i++){const c=new AbortController(),t=setTimeout(()=>c.abort(),ms);
    try{const r=await fetch(u,{signal:c.signal});if(!r.ok)throw new Error('HTTP '+r.status);return await r.json()}catch(e){err=e;if(i<tries-1)await sleep(400+Math.random()*600)}finally{clearTimeout(t)}}
  throw err}
const safe=async f=>{try{return await f()}catch(e){return null}};
const K=k=>({t:+k[0],o:+k[1],h:+k[2],l:+k[3],c:+k[4],v:+k[5],tb:k[9]!=null?+k[9]:null});
/* drop the candle that has not closed yet */
const closed=(a,tf,now=Date.now())=>a&&a.length&&a.at(-1).t+TFMS[tf]>now?a.slice(0,-1):a;
/* exchanges that list a coin as 1000X */
const K1000=new Set(['PEPE','SHIB','FLOKI','BONK','LUNC','XEC','SATS','RATS','CAT','CHEEMS','MOG','WHY','X']);
const bsym=s=>(K1000.has(s)?'1000':'')+s+'USDT';

const Binance={name:'Binance futures',F:'https://fapi.binance.com',fi:null,
  async candles(s,tf,n=300){return (await getJ(this.F+'/fapi/v1/klines',{symbol:bsym(s),interval:tf,limit:n})).map(K)},
  async spot(s){for(const b of['https://data-api.binance.vision','https://api.binance.com']){const d=await safe(()=>getJ(b+'/api/v3/klines',{symbol:bsym(s).replace(/^1000/,''),interval:'15m',limit:300},8000,1));if(d)return d.map(K)}return null},
  async fundInterval(sym){if(!this.fi)this.fi=safe(()=>getJ(this.F+'/fapi/v1/fundingInfo',null,8000,1));const l=await this.fi;const x=l&&l.find(z=>z.symbol===sym);return x?+x.fundingIntervalHours:8},
  async derivs(s){const sy=bsym(s),o={};
    const [p,oi,ls,t,fh]=await Promise.all([safe(()=>getJ(this.F+'/fapi/v1/premiumIndex',{symbol:sy})),safe(()=>getJ(this.F+'/futures/data/openInterestHist',{symbol:sy,period:'1h',limit:30})),safe(()=>getJ(this.F+'/futures/data/globalLongShortAccountRatio',{symbol:sy,period:'1h',limit:2})),safe(()=>getJ(this.F+'/fapi/v1/ticker/24hr',{symbol:sy})),this.fundInterval(sy)]);
    if(p){o.funding=+p.lastFundingRate;o.mark=+p.markPrice;o.nextFunding=+p.nextFundingTime}
    o.fundH=fh||8;
    if(oi)o.oi=oi.map(x=>[+x.timestamp,+x.sumOpenInterestValue||+x.sumOpenInterest]);
    if(oi&&oi.length)o.oiUsd=+oi.at(-1).sumOpenInterestValue;
    if(ls&&ls.length)o.ls=+ls.at(-1).longShortRatio;
    if(t)o.vol24=+t.quoteVolume;
    return o},
  async depth(s){const d=await getJ(this.F+'/fapi/v1/depth',{symbol:bsym(s),limit:100},6000,1);return{bids:d.bids.map(x=>[+x[0],+x[1]]),asks:d.asks.map(x=>[+x[0],+x[1]])}},
  async quote(s){const p=await getJ(this.F+'/fapi/v1/premiumIndex',{symbol:bsym(s)},6000,1);return{price:+p.markPrice,funding:+p.lastFundingRate}},
  async daily(s){return (await getJ(this.F+'/fapi/v1/klines',{symbol:bsym(s),interval:'1d',limit:250})).map(K)},
  async since(s,start){return (await getJ(this.F+'/fapi/v1/klines',{symbol:bsym(s),interval:'15m',startTime:start,limit:1500})).map(K)}};
const Bybit={name:'Bybit linear',B:'https://api.bybit.com',IV:{'1d':'D','4h':'240','1h':'60','15m':'15','5m':'5'},
  async candles(s,tf,n=300){const d=await getJ(this.B+'/v5/market/kline',{category:'linear',symbol:bsym(s),interval:this.IV[tf],limit:n});return d.result.list.slice().reverse().map(k=>({t:+k[0],o:+k[1],h:+k[2],l:+k[3],c:+k[4],v:+k[5],tb:null}))},
  async spot(){return null},
  async derivs(s){const sy=bsym(s),o={};
    const [t,oi,ii,ls]=await Promise.all([safe(()=>getJ(this.B+'/v5/market/tickers',{category:'linear',symbol:sy})),safe(()=>getJ(this.B+'/v5/market/open-interest',{category:'linear',symbol:sy,intervalTime:'1h',limit:30})),safe(()=>getJ(this.B+'/v5/market/instruments-info',{category:'linear',symbol:sy})),safe(()=>getJ(this.B+'/v5/market/account-ratio',{category:'linear',symbol:sy,period:'1h',limit:1}))]);
    let px=null;if(t&&t.result.list.length){const x=t.result.list[0];o.funding=+x.fundingRate;o.mark=px=+x.markPrice;o.vol24=+x.turnover24h;o.nextFunding=+x.nextFundingTime;o.oiUsd=+x.openInterestValue}
    o.fundH=ii&&ii.result.list.length?+ii.result.list[0].fundingInterval/60:8;
    if(oi)o.oi=oi.result.list.slice().reverse().map(x=>[+x.timestamp,+x.openInterest*(px||1)]);
    if(ls&&ls.result.list.length){const x=ls.result.list[0];o.ls=+x.buyRatio/Math.max(1e-9,+x.sellRatio)}
    return o},
  async quote(s){const t=await getJ(this.B+'/v5/market/tickers',{category:'linear',symbol:bsym(s)},6000,1);const x=t.result.list[0];return{price:+x.markPrice,funding:+x.fundingRate}},
  async daily(s){return this.candles(s,'1d',250)},
  async since(s,start){const d=await getJ(this.B+'/v5/market/kline',{category:'linear',symbol:bsym(s),interval:'15',start,limit:1000});return d.result.list.slice().reverse().map(k=>({t:+k[0],o:+k[1],h:+k[2],l:+k[3],c:+k[4],v:+k[5],tb:null}))}};
const OKX={name:'OKX swap',O:'https://www.okx.com',IV:{'1d':'1Dutc','4h':'4H','1h':'1H','15m':'15m','5m':'5m'},
  async candles(s,tf,n=300){const d=await getJ(this.O+'/api/v5/market/candles',{instId:s+'-USDT-SWAP',bar:this.IV[tf],limit:Math.min(n,300)});return d.data.slice().reverse().map(k=>({t:+k[0],o:+k[1],h:+k[2],l:+k[3],c:+k[4],v:+k[7]||+k[6],tb:null}))},
  async spot(){return null},
  async derivs(s){const id=s+'-USDT-SWAP',o={};
    const [f,oi,t]=await Promise.all([safe(()=>getJ(this.O+'/api/v5/public/funding-rate',{instId:id})),safe(()=>getJ(this.O+'/api/v5/rubik/stat/contracts/open-interest-history',{instId:id,period:'1H',limit:30})),safe(()=>getJ(this.O+'/api/v5/market/ticker',{instId:id}))]);
    if(f&&f.data&&f.data.length){const x=f.data[0];o.funding=+x.fundingRate;o.nextFunding=+x.nextFundingTime||+x.fundingTime;const ft=+x.fundingTime,nt=+x.nextFundingTime;o.fundH=ft&&nt&&nt>ft?(nt-ft)/36e5:8}
    if(oi&&oi.data&&oi.data.length){o.oi=oi.data.slice().reverse().map(x=>[+x[0],+x[3]||+x[1]]);o.oiUsd=+oi.data[0][3]||null}
    if(t&&t.data&&t.data.length){const x=t.data[0];o.vol24=+x.volCcy24h*+x.last;o.mark=+x.last}
    return o},
  async quote(s){const id=s+'-USDT-SWAP';const[t,f]=await Promise.all([getJ(this.O+'/api/v5/market/ticker',{instId:id},6000,1),safe(()=>getJ(this.O+'/api/v5/public/funding-rate',{instId:id},6000,1))]);return{price:+t.data[0].last,funding:f&&f.data&&f.data.length?+f.data[0].fundingRate:null}},
  async daily(s){return this.candles(s,'1d',250)},
  async since(s,start){const d=await getJ(this.O+'/api/v5/market/history-candles',{instId:s+'-USDT-SWAP',bar:'15m',before:start-1,limit:100});return d.data.slice().reverse().map(k=>({t:+k[0],o:+k[1],h:+k[2],l:+k[3],c:+k[4],v:+k[6],tb:null}))}};
const SOURCES=[Binance,Bybit,OKX];

/* ---- official US macro calendar (US Eastern times). Sources: federalreserve.gov FOMC calendar; bls.gov CPI and Employment Situation schedules; bea.gov 2027 schedule. Checked 16 Dec 2026. ---- */
const FOMC=['2027-01-27','2027-03-17','2027-04-28','2027-06-09','2027-07-28','2027-09-15','2027-10-27','2027-11-17'];
const CAL=[
 ...['2027-01-13','2027-02-11','2027-03-10','2027-04-13','2027-05-12','2027-06-10','2027-07-14','2027-08-11','2027-09-14','2027-10-14','2027-11-10','2027-12-10'].map(d=>[d,'08:30','US CPI (inflation)']),
 ...['2027-01-08','2027-02-05','2027-03-05','2027-04-02','2027-05-07','2027-06-04','2027-07-02','2027-08-06','2027-09-03','2027-10-08','2027-11-05','2027-12-03'].map(d=>[d,'08:30','US jobs report (NFP)']),
 ...FOMC.map(d=>[d,'14:00','Fed rate decision (FOMC)']),...FOMC.map(d=>[d,'14:30','Fed chair press conference']),
 ...['2027-01-28','2027-02-25','2027-03-31','2027-04-29','2027-05-27','2027-06-25','2027-07-29','2027-08-25','2027-09-30','2027-10-28','2027-11-24','2027-12-22'].map(d=>[d,'08:30','US PCE inflation and GDP'])];
const CAL_RANGE='Jan to Dec 2027';
const hhmm=(t,tz)=>new Intl.DateTimeFormat('en-GB',{timeZone:tz,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(t));
function zoneToUtc(date,time,tz){const[y,m,d]=date.split('-').map(Number),[H,M]=time.split(':').map(Number);
  for(let off=-14;off<=14;off++){const t=Date.UTC(y,m-1,d,H-off,M);if(hhmm(t,tz)===time&&new Intl.DateTimeFormat('en-CA',{timeZone:tz}).format(new Date(t))===date)return t}return Date.UTC(y,m-1,d,H+5,M)}
const EVENTS=CAL.map(([d,t,n])=>({t:zoneToUtc(d,t,'America/New_York'),name:n})).sort((a,b)=>a.t-b.t);
const CAL_END=EVENTS.at(-1).t;
function macro(now=Date.now()){
  return{next:EVENTS.filter(e=>e.t>now-36e5).slice(0,6),block:EVENTS.find(e=>e.t-now<=2*36e5&&now-e.t<=36e5),soon:EVENTS.find(e=>e.t>now&&e.t-now<=12*36e5),expired:now>CAL_END,range:CAL_RANGE}}
const ukTime=t=>new Date(t).toLocaleString('en-GB',{timeZone:'Europe/London',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});

/* ---- market context: free, browser-friendly sources ---- */
async function context(){
  const [g,f,tr,nw]=await Promise.all([
    safe(()=>getJ('https://api.coingecko.com/api/v3/global',null,8000,1)),
    safe(()=>getJ('https://api.alternative.me/fng/',{limit:2},8000,1)),
    safe(()=>getJ('https://api.coingecko.com/api/v3/search/trending',null,8000,1)),
    safe(()=>getJ('https://min-api.cryptocompare.com/data/v2/news/',{lang:'EN'},8000,1))]);
  const o={};
  if(g&&g.data){o.usdtD=g.data.market_cap_percentage.usdt;o.mcap24=g.data.market_cap_change_percentage_24h_usd}
  if(f&&f.data&&f.data.length)o.fng={value:+f.data[0].value,label:f.data[0].value_classification,prev:f.data[1]?+f.data[1].value:null};
  if(tr&&tr.coins)o.trending=tr.coins.slice(0,10).map(c=>String(c.item.symbol).toUpperCase());
  if(nw&&Array.isArray(nw.Data))o.news=nw.Data.slice(0,40).map(n=>({title:String(n.title||''),url:String(n.url||''),src:String(n.source||''),t:+n.published_on*1000,cats:String(n.categories||'')}));
  return o}
const RISKY=/\b(hack(ed)?|exploit(ed)?|drain(ed)?|breach|sec (sues|charges)|lawsuit|delist(ing|s)?|halt(s|ed)?|insolven\w*|bankrupt\w*|rug ?pull|depeg\w*|outage|suspend\w*|investigation|fraud|liquidation cascade|ban(s|ned)?)\b/i;
const NAMES={BTC:'bitcoin',ETH:'ethereum|ether',SOL:'solana',XRP:'xrp|ripple',DOGE:'dogecoin',SUI:'\\bsui\\b',ADA:'cardano',AVAX:'avalanche',LINK:'chainlink',BNB:'\\bbnb\\b|binance coin',TON:'toncoin|\\bton\\b',DOT:'polkadot',PEPE:'\\bpepe\\b',ARB:'arbitrum',OP:'optimism'};
function coinNews(ctx,sym,now=Date.now()){if(!ctx||!ctx.news)return null;const re=new RegExp('\\b'+sym+'\\b'+(NAMES[sym]?'|'+NAMES[sym]:''),'i');
  const mine=ctx.news.filter(n=>now-n.t<24*36e5&&(re.test(n.title)||re.test(n.cats)));
  return{count:mine.length,risky:mine.filter(n=>RISKY.test(n.title)),latest:mine.slice(0,3)}}
function marketRisky(ctx,now=Date.now()){if(!ctx||!ctx.news)return[];return ctx.news.filter(n=>now-n.t<6*36e5&&RISKY.test(n.title)&&/crypto|market|exchange|binance|coinbase|stablecoin|tether|usdt|sec|fed/i.test(n.title))}

async function load(sym,sources){const errs=[];
  for(const src of sources){try{
    const arr=await Promise.all(TF.map(tf=>src.candles(sym,tf)));
    const now=Date.now(),c={};TF.forEach((tf,i)=>c[tf]=closed(arr[i],tf,now));
    if(TF.some(tf=>c[tf].length<60))throw new Error('too few candles');
    const others=SOURCES.filter(x=>x!==src);
    const [d,spot,day,...xq]=await Promise.all([safe(()=>src.derivs(sym)),safe(()=>src.spot(sym)),safe(()=>src.daily(sym)),...others.map(o=>safe(()=>o.quote(sym)).then(q=>q&&{name:o.name,...q}))]);
    const dd=d||{};if(!dd.mark)dd.mark=arr[3].at(-1).c;
    return {name:src.name,src,c,d:dd,spot:closed(spot,'15m',now),day:closed(day,'1d',now),xq:xq.filter(Boolean),errs}}catch(e){errs.push(src.name+': '+(e.message||e))}}
  return {name:null,errs}}

/* ---- indicators ---- */
const ema=(xs,n)=>{const k=2/(n+1);let e=null;return xs.map(x=>e=e===null?x:x*k+e*(1-k))};
const atr=(c,n=14)=>{const tr=c.map((b,i)=>i?Math.max(b.h-b.l,Math.abs(b.h-c[i-1].c),Math.abs(b.l-c[i-1].c)):b.h-b.l);let a=null;return tr.map(x=>a=a===null?x:(a*(n-1)+x)/n)};
const rsi=(xs,n=14)=>{let g=0,l=0;const o=[50];for(let i=1;i<xs.length;i++){const d=xs[i]-xs[i-1];g=(g*(n-1)+Math.max(d,0))/n;l=(l*(n-1)+Math.max(-d,0))/n;o.push(l?100-100/(1+g/l):100)}return o};
function adx(c,n=14){const pd=[],md=[],tr=[];for(let i=1;i<c.length;i++){const a=c[i-1],b=c[i],up=b.h-a.h,dn=a.l-b.l;pd.push(up>dn&&up>0?up:0);md.push(dn>up&&dn>0?dn:0);tr.push(Math.max(b.h-b.l,Math.abs(b.h-a.c),Math.abs(b.l-a.c)))}
  const sum=a=>a.slice(0,n).reduce((x,y)=>x+y,0);let st=sum(tr),sp=sum(pd),sm=sum(md);const dx=[];
  const push=()=>{if(st<=0){dx.push(0);return}const pi=100*sp/st,mi=100*sm/st;dx.push(pi+mi?100*Math.abs(pi-mi)/(pi+mi):0)};push();
  for(let i=n;i<tr.length;i++){st=st-st/n+tr[i];sp=sp-sp/n+pd[i];sm=sm-sm/n+md[i];push()}
  let a=dx.slice(0,n).reduce((x,y)=>x+y,0)/n;for(const x of dx.slice(n))a=(a*(n-1)+x)/n;return a}
/* fractal swings; with minGap, alternate highs and lows and drop swings smaller than minGap */
function swings(c,k=2,minGap=0){let hi=[],lo=[];for(let i=k;i<c.length-k;i++){let H=true,L=true;for(let j=i-k;j<=i+k;j++){if(j===i)continue;if(!(c[i].h>c[j].h))H=false;if(!(c[i].l<c[j].l))L=false}if(H)hi.push([i,c[i].h]);if(L)lo.push([i,c[i].l])}
  if(minGap>0){const all=hi.map(x=>[...x,'h']).concat(lo.map(x=>[...x,'l'])).sort((a,b)=>a[0]-b[0]),keep=[];
    for(const s of all){const last=keep.at(-1);if(!last){keep.push(s);continue}
      if(last[2]===s[2]){if((s[2]==='h'&&s[1]>last[1])||(s[2]==='l'&&s[1]<last[1]))keep[keep.length-1]=s}
      else if(Math.abs(s[1]-last[1])>=minGap)keep.push(s)}
    hi=keep.filter(s=>s[2]==='h').map(s=>[s[0],s[1]]);lo=keep.filter(s=>s[2]==='l').map(s=>[s[0],s[1]])}
  return[hi,lo]}
function structure(cl,at){const gap=.5*(at?at.at(-1):0);const[hi,lo]=swings(cl,2,gap);
  if(hi.length<3||lo.length<3)return{trend:'mixed',event:null,strong:false,last_high:hi.at(-1)?.[1]??null,last_low:lo.at(-1)?.[1]??null};
  const h3=hi.slice(-3).map(x=>x[1]),l3=lo.slice(-3).map(x=>x[1]);
  const up=(h3[2]>h3[1]&&l3[2]>l3[1])&&(h3[1]>h3[0]||l3[1]>l3[0]),dn=(h3[2]<h3[1]&&l3[2]<l3[1])&&(h3[1]<h3[0]||l3[1]<l3[0]);
  const trend=up?'up':dn?'down':'mixed',N=cl.length,vavg=i=>{const s=cl.slice(Math.max(0,i-20),i);return s.reduce((a,x)=>a+x.v,0)/Math.max(1,s.length)};
  let ev=null,strong=false,ago=0;
  for(let i=N-1;i>Math.max(N-20,3);i--){const ph=hi.filter(h=>h[0]<i-1),pl=lo.filter(l=>l[0]<i-1);
    if(ph.length&&cl[i].c>ph.at(-1)[1]&&ph.at(-1)[1]>=cl[i-1].c){strong=cl[i].v>=vavg(i);ev=(trend!=='down'?'BOS up':'CHoCH up');ago=N-1-i;break}
    if(pl.length&&cl[i].c<pl.at(-1)[1]&&pl.at(-1)[1]<=cl[i-1].c){strong=cl[i].v>=vavg(i);ev=(trend!=='up'?'BOS down':'CHoCH down');ago=N-1-i;break}}
  if(ev)ev+=(ago?` (${ago} bars ago)`:'')+(strong?'':' (low volume)');
  return{trend,event:ev,strong,last_high:hi.at(-1)[1],last_low:lo.at(-1)[1]}}
/* fair value gaps that are less than half filled */
function fvgs(c,lb=80){const o=[];for(let i=Math.max(2,c.length-lb);i<c.length;i++){const a=c[i-2],b=c[i],rest=c.slice(i+1);
  if(b.l>a.h){const top=b.l,bot=a.h,mid=(top+bot)/2;if(rest.every(x=>x.l>mid))o.push({side:'bull',top,bot,age:c.length-1-i})}
  if(b.h<a.l){const top=a.l,bot=b.h,mid=(top+bot)/2;if(rest.every(x=>x.h<mid))o.push({side:'bear',top,bot,age:c.length-1-i})}}return o}
function obs(c,at){const o=[];for(let i=Math.max(1,c.length-80);i<c.length-1;i++){if(Math.abs(c[i].c-c[i].o)<1.5*at[i])continue;const up=c[i].c>c[i].o;
  for(let j=i-1;j>Math.max(i-5,0);j--){if((c[j].c<c[j].o)===up){const z={side:up?'bull':'bear',top:c[j].h,bot:c[j].l,age:c.length-1-j},later=c.slice(j+1);
    if(up&&later.every(x=>x.c>z.bot))o.push(z);if(!up&&later.every(x=>x.c<z.top))o.push(z);break}}}return o}
function cvd(c,n=96){if(!c||!c.length||c.at(-1).tb==null)return null;const s=c.slice(-n);let r=0;const cum=s.map(x=>r+=2*x.tb-x.v);const h=Math.floor(cum.length/2);return{rising:cum.at(-1)-cum[h]>0}}
/* recent sweep: wick through a prior swing and a close back inside, within the last 8 closed 15m candles, still holding */
function sweep(c,side,look=8){const[hi,lo]=swings(c.slice(0,-look),2);const tail=c.slice(-look),last=c.at(-1).c;
  if(side==='long'&&lo.length){const lv=Math.min(...lo.slice(-4).map(x=>x[1]));for(let i=tail.length-1;i>=0;i--){const x=tail[i];if(x.l<lv&&x.c>lv&&last>lv)return{level:lv,wick:Math.min(...tail.slice(i).map(y=>y.l)),ago:tail.length-1-i}}}
  if(side==='short'&&hi.length){const lv=Math.max(...hi.slice(-4).map(x=>x[1]));for(let i=tail.length-1;i>=0;i--){const x=tail[i];if(x.h>lv&&x.c<lv&&last<lv)return{level:lv,wick:Math.max(...tail.slice(i).map(y=>y.h)),ago:tail.length-1-i}}}
  return null}
/* estimated liquidation clusters: 1H over 4 days plus 4H over the 10 days before; strength is an absolute share scaled by open interest */
function liqClusters(c1h,c4h,oi,at1h,price,oiUsd){const LEV=[[10,.15],[25,.35],[50,.32],[100,.18]],om=new Map(oi||[]),ts=[...om.keys()].sort((a,b)=>a-b);
  const bins=new Map(),w0=Math.max(at1h*.25,price*.0005);
  const addSeg=(seg,wmul)=>seg.forEach((x,idx)=>{let w=x.v*x.c*wmul;if(ts.length){const pv=ts.filter(t=>t<=x.t),nx=ts.filter(t=>t>x.t);if(pv.length&&nx.length){const a=om.get(pv.at(-1)),b=om.get(nx[0]);w*=Math.max(.1,1+10*(b-a)/Math.max(a,1e-9))}}
    const after=seg.slice(idx+1),lo=after.length?Math.min(...after.map(y=>y.l)):x.l,hi=after.length?Math.max(...after.map(y=>y.h)):x.h;
    for(const[L,lw]of LEV){const ll=x.c*(1-1/L+.005),sl=x.c*(1+1/L-.005);
      if(lo>ll){const k='dn'+Math.round(ll/w0);bins.set(k,(bins.get(k)||0)+w*lw)}
      if(hi<sl){const k='up'+Math.round(sl/w0);bins.set(k,(bins.get(k)||0)+w*lw)}}});
  addSeg(c1h.slice(-96),1);if(c4h)addSeg(c4h.slice(-84,-24),.5);
  const tot=[...bins.values()].reduce((a,b)=>a+b,0)||1;
  const top=(side,ok)=>{const cand=[...bins].filter(([k])=>k.startsWith(side)).map(([k,v])=>[+k.slice(2)*w0,v]).filter(([p])=>ok(p)).sort((a,b)=>b[1]-a[1]);const pk=[];
    for(const z of cand){if(pk.every(q=>Math.abs(z[0]-q[0])>=.5*at1h))pk.push(z);if(pk.length===4)break}return pk};
  const up=top('up',p=>p>price),dn=top('dn',p=>p<price);
  const big=oiUsd?Math.min(1.5,Math.max(.5,Math.log10(oiUsd/5e7)+1)):1;
  const lv=v=>{const sh=v/tot*big;return sh>.06?3:sh>.025?2:1};
  return[up.map(([p,v])=>[p,lv(v)]).sort((a,b)=>a[0]-b[0]),dn.map(([p,v])=>[p,lv(v)]).sort((a,b)=>b[0]-a[0])]}
/* sessions in real London and New York time, so summer time is handled */
function session(now=new Date()){const hr=tz=>{const s=hhmm(now,tz);return +s.slice(0,2)+(+s.slice(3))/60},lh=hr('Europe/London'),nh=hr('America/New_York');
  const dow=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',weekday:'short'}).format(now);
  if(dow==='Sat'||dow==='Sun')return['Weekend',0];
  if(lh>=7&&lh<10)return['London killzone',1];if(nh>=8&&nh<11)return['New York killzone',1];
  if((lh>=10&&lh<17)||(nh>=11&&nh<16))return['London/NY off-killzone',.5];return['Asia',.25]}
function view(c){const cl=c.map(x=>x.c),at=atr(c),e20=ema(cl,20),e50=ema(cl,50),st=structure(c,at);
  const slope=(e50.at(-1)-e50.at(-6))/at.at(-1);
  let bias=cl.at(-1)>e50.at(-1)&&e20.at(-1)>e50.at(-1)&&slope>0?'up':(cl.at(-1)<e50.at(-1)&&e20.at(-1)<e50.at(-1)&&slope<0?'down':'mixed');
  if(st.trend!=='mixed'&&bias!=='mixed'&&st.trend!==bias)bias='mixed';else if(st.trend!=='mixed'&&bias==='mixed'&&Math.sign(slope)===(st.trend==='up'?1:-1))bias=st.trend;
  return{close:cl.at(-1),atr:at.at(-1),atrs:at,ema20:e20.at(-1),rsi:rsi(cl).at(-1),st,bias,adx:adx(c)}}
function regime(c4){const at=atr(c4),pct=at.map((a,i)=>a/c4[i].c),r=pct.slice(-60).sort((a,b)=>a-b),med=r[Math.floor(r.length/2)],ax=adx(c4),lr=(c4.at(-1).h-c4.at(-1).l)/at.at(-2);
  return{regime:pct.at(-1)>1.6*med||lr>2.5?'HIGH-VOL/NEWS':ax>=25?'TRENDING':'RANGING',adx:+ax.toFixed(1),atr_pct:+(100*pct.at(-1)).toFixed(2)}}
function corr(a,b,n=96){const ra=[],rb=[],A=a.slice(-n-1),B=b.slice(-n-1),m=Math.min(A.length,B.length);for(let i=1;i<m;i++){ra.push(A[i].c/A[i-1].c-1);rb.push(B[i].c/B[i-1].c-1)}
  const mean=x=>x.reduce((s,y)=>s+y,0)/x.length,ma=mean(ra),mb=mean(rb);let sab=0,sa=0,sb=0;for(let i=0;i<ra.length;i++){sab+=(ra[i]-ma)*(rb[i]-mb);sa+=(ra[i]-ma)**2;sb+=(rb[i]-mb)**2}return sa&&sb?sab/Math.sqrt(sa*sb):0}
/* slippage from the order book for a market order of sizeUsd, plus half the spread */
function bookSlip(book,side,sizeUsd){if(!book)return null;const lv=side==='long'?book.asks:book.bids;if(!lv.length)return null;const best=lv[0][0];let need=sizeUsd,cost=0,qty=0;
  for(const[p,q]of lv){const v=p*q,take=Math.min(v,need);cost+=take;qty+=take/p;need-=take;if(need<=0)break}
  if(need>0)return .01;const avg=cost/qty;return Math.abs(avg/best-1)+Math.abs(book.asks[0][0]-book.bids[0][0])/best/2}

function size(side,E,S,T1,T2,mult,share,o={}){const d=side==='long'?1:-1,slp=(E-S)*d/E,t1=(T1-E)*d/E,t2=(T2-E)*d/E,risk=RULES.max_risk*mult;
  const entryFee=o.limit?RULES.maker:RULES.taker,slip=o.slip!=null?Math.max(RULES.slip,o.slip):RULES.slip;
  const fund=Math.max(0,(o.f8||0)*d)*RULES.hold_h/8;
  const costPct=entryFee+RULES.taker+(o.limit?0:slip)+slip+fund;
  const cost=slp+costPct;
  let sz=cost>0?risk/cost:0,lev=sz/RULES.margin;const capped=lev>RULES.lev_cap;if(capped){sz=RULES.margin*RULES.lev_cap;lev=RULES.lev_cap}
  const ml=sz*cost,fees=sz*costPct,liq=lev>1?E*(1-d*(1/lev-RULES.mmr-RULES.taker)):null;
  const net1=sz*t1-fees,net2=sz*t2-fees,blend=sz*(share*t1+(1-share)*t2)-fees;
  return{sl_pct:100*slp,size:sz,leverage:lev,capped,risk_used:ml,fees,cost_pct:costPct,liq,liq_ok:liq===null||Math.abs(E-liq)>=1.5*Math.abs(E-S),net_tp1:net1,net_tp2:net2,rr:ml?blend/ml:0,rr1:ml?net1/ml:0}}

function analyse(sym,L,btc,sess,lossesToday,ctx){
  const{c,d,spot}=L,v={};TF.forEach(tf=>v[tf]=view(c[tf]));
  const price=d.mark,a15=v['15m'].atr,a1h=v['1h'].atr,b4=v['4h'].bias,b1=v['1h'].bias,oi=d.oi||[];
  const f8=d.funding!=null?d.funding*8/(d.fundH||8):null;
  const oi1=oi.length>=2?100*(oi.at(-1)[1]/oi.at(-2)[1]-1):null,oi4=oi.length>=5?100*(oi.at(-1)[1]/oi.at(-5)[1]-1):null;
  const fc=cvd(c['15m']),sc=spot?cvd(spot):null,[up,dn]=liqClusters(c['1h'],c['4h'],oi,a1h,price,d.oiUsd);
  const out={xq:L.xq,nextFunding:d.nextFunding,fundH:d.fundH||8,f8,sym,pair:sym+'/USDT',source:L.name,price,v,funding:d.funding,oi1,oi4,ls:d.ls,vol24:d.vol24,oiUsd:d.oiUsd,fc,sc,up,dn,atr15:a15,notes:[],setup:'trend'};
  /* direction: trend first; in a range, sweep-and-reverse at the extremes */
  let side=b4!=='mixed'?(b4==='up'?'long':'short'):(b1!=='mixed'?(b1==='up'?'long':'short'):null);
  const ranging=btc.regime==='RANGING'||v['4h'].adx<20;
  if(ranging){const seg=c['1h'].slice(-48),rh=Math.max(...seg.map(x=>x.h)),rl=Math.min(...seg.map(x=>x.l)),pos=(price-rl)/Math.max(rh-rl,1e-9);
    const sl=sweep(c['15m'],'long'),ss=sweep(c['15m'],'short');
    if(pos<=.3&&sl){side='long';out.setup='range'}else if(pos>=.7&&ss){side='short';out.setup='range'}
    else if(side&&((side==='long'&&pos>.75)||(side==='short'&&pos<.25))){out.notes.push('Ranging market and price is at the wrong end of the range; no breakout chasing');side=null}
    out.range={hi:rh,lo:rl,pos}}
  out.side=side;
  if(d.vol24!=null&&d.vol24<50e6&&!['BTC','ETH'].includes(sym))out.notes.push('Thin market: under $50M 24h futures volume');
  if(!side)return Object.assign(out,{score:0,bd:{btc:0,liq:0,str:0,flow:0,ses:0,mtf:0},grade:'C',signal:'WAIT — NO SETUP',reason:out.notes[0]||'4H and 1H direction unclear'});
  const dir=side==='long'?1:-1,want=side==='long'?'up':'down',opp_=want==='up'?'down':'up',rng=out.setup==='range';
  let sb;if(sym==='BTC')sb=rng?1:(b4===want&&b1===want?2:[b4,b1].includes(want)?1:0);
  else{sb=btc.bias4h===want&&btc.bias1h===want?2:([btc.bias4h,btc.bias1h].includes(opp_)?0:1);if(rng&&sb===0&&btc.regime==='RANGING')sb=.5;
    if(side==='long'&&btc.veto){sb=0;out.notes.push('HARD VETO: BTC broke 1H support')}
    if(side==='long'&&ctx&&ctx.mcap24!=null&&ctx.mcap24<-4){sb=0;out.notes.push(`HARD VETO: total crypto market cap ${ctx.mcap24.toFixed(1)}% in 24h, money is moving to stablecoins`)}}
  const sw=sweep(c['15m'],side),opp=side==='long'?up:dn,strong=opp.filter(z=>z[1]>=2),magnet=opp.some(([p])=>Math.abs(p-price)<=3*a1h);
  let lq=(sw?(sw.ago<=4?1:.75):0)+(magnet?.5:0);if(sw&&(side==='long'?dn:up).some(([p])=>Math.abs(p-sw.level)<=a1h))lq+=.5;lq=Math.min(2,lq);
  const ev15=v['15m'].st.event||'',ev5=v['5m'].st.event||'',ok15=ev15.includes(want)&&v['15m'].st.strong,ok5=ev5.includes(want)&&v['5m'].st.strong;
  let zones=fvgs(c['15m']).concat(obs(c['15m'],v['15m'].atrs)).filter(z=>z.side===(side==='long'?'bull':'bear')&&Math.abs((z.top+z.bot)/2-price)<=2*a15&&(side==='long'?z.bot<=price:z.top>=price));
  zones.sort((a,b)=>(Math.abs((a.top+a.bot)/2-price)+a.age*a15/40)-(Math.abs((b.top+b.bot)/2-price)+b.age*a15/40));
  const str=(rng?.5:(b4===want&&b1===want?.5:[b4,b1].includes(want)?.25:0))+(ok15?.75:ev15.includes(want)?.35:0)+(zones.length?.75:0);
  let fl=0;if(oi4!=null&&oi4>0&&v['1h'].close*dir>v['1h'].ema20*dir)fl+=.5;
  if(fc&&fc.rising===(side==='long'))fl+=sc?.25:.5;if(sc&&sc.rising===(side==='long'))fl+=.25;
  if(f8!=null&&!(f8*dir>.0005))fl+=.5;else if(f8!=null)out.notes.push('Funding crowded against the trade');
  if(!fc)fl*=1.5;fl=Math.min(1.5,fl);
  if(d.ls!=null&&((side==='long'&&d.ls>2.5)||(side==='short'&&d.ls<.5)))out.notes.push(`Crowded: long/short account ratio ${d.ls.toFixed(2)}`);
  let ses=sess[1];if(btc.regime==='HIGH-VOL/NEWS')ses=Math.min(ses,.5);
  const mtf=(rng?.25:(b4===want&&b1===want?.5:0))+(v['15m'].bias===want||ok15?.5:0)+(ok5?.5:ev5.includes(want)?.25:0);
  const bd={btc:sb,liq:lq,str,flow:fl,ses,mtf},score=Object.values(bd).reduce((a,b)=>a+b,0);
  let grade=score>=8.5?'A+':score>=7?'B':'C';if(grade==='A+'){grade='B';out.notes.push('Grade capped at B: liquidation levels are estimated')}
  out.scoreInSession=score-ses+1;
  const z=zones[0],E=z?(z.top+z.bot)/2:price,Eedge=z?(side==='long'?z.top:z.bot):price;
  const inval=sw?sw.wick:z?(side==='long'?z.bot:z.top):v['15m'].st[side==='long'?'last_low':'last_high'];
  let S=(inval??E-dir*1.5*a15)-dir*.25*a15;if((E-S)*dir<=0)S=E-dir*1.5*a15;if(Math.abs(E-S)<a15)S=E-dir*a15;
  let tg=strong.map(q=>[q[0],'liquidation cluster']).filter(([p])=>(p-E)*dir>0&&(p-E)*dir<=8*a1h);
  const swt=v['1h'].st[side==='long'?'last_high':'last_low'];if(swt&&(swt-E)*dir>0&&(swt-E)*dir<=8*a1h)tg.push([swt,'1H swing']);
  if(rng&&out.range){const o2=side==='long'?out.range.hi:out.range.lo;if((o2-E)*dir>0)tg.push([o2,'range edge'])}
  const s4=v['4h'].st[side==='long'?'last_high':'last_low'];if(s4&&(s4-E)*dir>0&&(s4-E)*dir<=12*a1h)tg.push([s4,'4H swing']);
  if(L.day&&L.day.length){const pd=L.day.at(-1),lvl=side==='long'?pd.h:pd.l;if((lvl-E)*dir>0&&(lvl-E)*dir<=12*a1h)tg.push([lvl,"yesterday's "+(side==='long'?'high':'low')])}
  const rd=Math.abs(E-S);
  tg=tg.sort((a,b)=>Math.abs(a[0]-E)-Math.abs(b[0]-E)).map(([t,k])=>[t-dir*.1*a15,k]).filter(([t])=>Math.abs(t-E)>=rd);
  let T1=tg[0]?.[0],T2=tg[1]?.[0],why1=tg[0]?.[1],why2=tg[1]?.[1],synth=false;
  if(T1==null){T1=E+dir*2*rd;why1='2R guess (no real level)';synth=true}
  if(T2==null){T2=E+dir*Math.max(3*rd,Math.abs(T1-E)*1.5);why2='extension (no real level)'}
  let mult=grade==='A+'?1:grade==='B'?.5:0;if(btc.regime==='HIGH-VOL/NEWS')mult*=.5;
  if(lossesToday>=1){if(grade!=='A+'){mult=0;out.notes.push('A loss today: only A+ setups allowed')}else mult=Math.min(mult,.5)}
  const share=btc.regime==='RANGING'||rng?.7:.5;
  const p=size(side,E,S,T1,T2,mult||.5,share,{limit:!!z,f8});
  Object.assign(p,{entry:E,entry_edge:Eedge,sl:S,tp1:T1,tp2:T2,why1,why2,synthetic:synth,share,mult,type:z?'Limit':'Market'});
  if(!p.liq_ok)out.notes.push('HIGH LIQUIDATION RISK: lower leverage');
  if(synth)out.notes.push('No real target within reach: TP1 is a plain 2R guess');
  let sig=grade==='C'||mult===0?'WAIT — NO SETUP':synth?'NO TRADE — NO REAL TARGET':(p.rr<RULES.min_rr||p.rr1<RULES.min_rr_tp1)?'NO TRADE — POOR R:R':side==='long'?'STRONG LONG':'STRONG SHORT';
  if(btc.veto&&side==='long'&&sym!=='BTC')sig='WAIT — NO SETUP';
  return Object.assign(out,{score,bd,grade,signal:sig,sw,zones,planAny:p,plan:sig==='WAIT — NO SETUP'?null:p,invalid:`15m close ${side==='long'?'below':'above'} ${+S.toPrecision(6)}`})}

/* ---- automatic checks that stand in for a human review ---- */
function review(r,L,btc,mac,ctx,now=Date.now()){
  const C=(r.extraChecks||[]).slice(),add=(name,status,detail)=>C.push({name,status,detail});const c=L.c,side=r.side,dir=side==='short'?-1:1;
  const age=(now-(c['5m'].at(-1).t+TFMS['5m']))/60e3;add('Live data',age<=12?'pass':'fail',age<=12?`${r.source}, latest closed candle ${Math.max(0,Math.round(age))} min ago`:`Latest 5m candle closed ${Math.round(age)} min ago, so data may be stale`);
  const gaps=c['15m'].slice(-96).filter((x,i,a)=>i&&x.t-a[i-1].t>TFMS['15m']*1.5).length;if(gaps)add('Candle gaps','warn',`${gaps} missing 15m candles in the last day`);
  if(mac.block)add('News calendar','fail',`${mac.block.name} at ${ukTime(mac.block.t)}. No new trades from 2h before to 1h after`);
  else if(mac.soon)add('News calendar','warn',`${mac.soon.name} at ${ukTime(mac.soon.t)}. Close or tighten before it`);
  else if(mac.expired)add('News calendar','warn','Built-in calendar has run out. Ask Claude to update it');
  else add('News calendar','pass','No CPI, jobs, Fed or PCE release in the next 12h');
  if(ctx){const cn=coinNews(ctx,r.sym,now);
    if(cn){if(cn.risky.length)add('Headlines','fail',`Warning words in ${r.sym} news: "${cn.risky[0].title.slice(0,90)}"`);else add('Headlines','pass',`${cn.count} ${r.sym} headlines in 24h, none with warning words`)}
    else add('Headlines','warn','News feed did not answer');
    const mr=marketRisky(ctx,now);if(mr.length)add('Market headlines','warn',`"${mr[0].title.slice(0,90)}"`);
    if(ctx.fng){const f=ctx.fng.value;if(side==='long'&&f>=80)add('Fear and Greed','warn',`Extreme greed (${f}). Longs are crowded`);else if(side==='short'&&f<=20)add('Fear and Greed','warn',`Extreme fear (${f}). Shorts are crowded`);else add('Fear and Greed','pass',`${f}, ${String(ctx.fng.label).toLowerCase()}`)}
    if(ctx.trending&&ctx.trending.includes(r.sym))add('Hype','warn',`${r.sym} is trending on CoinGecko. Expect sharp wicks`)}
  if(r.xq&&r.xq.length){const dev=Math.max(...r.xq.map(q=>Math.abs(q.price/r.price-1)*100));
    add('Exchange cross-check',dev>.5?'fail':dev>.2?'warn':'pass',`Price matches ${r.xq.map(q=>q.name.split(' ')[0]).join(' and ')} within ${dev.toFixed(2)}%`);
    const fs=[r.funding,...r.xq.map(q=>q.funding)].filter(x=>x!=null&&isFinite(x));if(fs.length)r.fundingAvg=fs.reduce((a,b)=>a+b,0)/fs.length}
  else add('Exchange cross-check','warn','Other exchanges did not answer, so prices are from one source only');
  if(side&&r.f8!=null&&r.f8*dir>.0005)add('Crowding','warn',`Funding ${(100*r.f8).toFixed(3)}% per 8h is crowded on your side`);
  if(r.fundH&&r.fundH<8)add('Funding interval','warn',`This coin pays funding every ${r.fundH}h, so costs add up faster`);
  if(!side){r.checks=C;return}
  if(L.day&&L.day.length>=60){const dv=view(L.day);r.dayBias=dv.bias;const want=side==='long'?'up':'down';
    if(r.setup!=='range'&&dv.bias!=='mixed'&&dv.bias!==want){add('Daily trend','warn',`Daily trend is ${dv.bias}, against this ${side}. Structure score cut by 0.5`);r.bd.str=Math.max(0,r.bd.str-.5)}
    else add('Daily trend','pass',`Daily trend ${dv.bias}`)}
  const r1=r.v['1h'].rsi,r4=r.v['4h'].rsi;
  if(r.setup!=='range'&&((side==='long'&&(r1>75||r4>78))||(side==='short'&&(r1<25||r4<22))))add('Overextended','warn',`RSI 1H ${r1.toFixed(0)}, 4H ${r4.toFixed(0)}: late entry, a pullback is likely first`);
  const a1=r.v['1h'].atrs,lc=c['1h'].at(-1),pc=c['1h'].at(-2),shock=Math.max(lc.h-lc.l,pc.h-pc.l)/a1.at(-3);
  if(shock>3)add('Volatility shock','fail',`A 1H candle ${shock.toFixed(1)}x normal size. Likely news; wait for it to settle`);
  const mins=r.nextFunding?(r.nextFunding-now)/60e3:null;if(mins!=null&&mins>=0&&mins<=30)add('Funding payment','warn',`Funding is paid in ${Math.round(mins)} min. Expect a fee and a wick around it`);
  if(r.corrBtc!=null&&r.sym!=='BTC'&&r.corrBtc>.85)add('Moves with BTC','warn',`Correlation to BTC ${r.corrBtc.toFixed(2)}: this is mostly a BTC trade`);
  const p=r.plan;if(p){const dist=Math.abs(p.entry-r.price)/r.atr15;
    if(p.type==='Limit'&&dist>1)add('Entry fill','warn',`Limit entry is ${dist.toFixed(1)} ATR away. It may not fill; don't chase`);
    if(r.slipBook!=null)add('Order book',r.slipBook>.003?'fail':r.slipBook>.001?'warn':'pass',`Estimated slippage ${(100*r.slipBook).toFixed(3)}% for this size`);
    add('Stop placement',Math.abs(p.entry-p.sl)>=r.atr15*.99?'pass':'fail',`Stop ${(Math.abs(p.entry-p.sl)/r.atr15).toFixed(1)}x the 15m ATR`);
    add('Leverage and liquidation',p.liq_ok?(p.leverage>50?'warn':'pass'):'fail',`${p.leverage.toFixed(1)}x, liquidation ${p.liq_ok?'well beyond':'too close to'} the stop`);
    add('Targets',p.synthetic?'fail':'pass',p.synthetic?'TP1 is a 2R guess, not a real level':`TP1 at a ${p.why1}, TP2 at a ${p.why2}`);
    add('Reward vs risk',p.rr>=2&&p.rr1>=1.5?'pass':'fail',`1:${p.rr.toFixed(2)} blended, 1:${p.rr1.toFixed(2)} to TP1, after fees and funding`)}
  if(r.vol24!=null&&r.vol24<50e6&&!['BTC','ETH'].includes(r.sym))add('Liquidity','fail',`Only $${(r.vol24/1e6).toFixed(0)}M traded in 24h. Slippage risk`);
  r.score=Object.values(r.bd).reduce((a,b)=>a+b,0);
  let g=r.score>=8.5?'A+':r.score>=7?'B':'C';if(g==='A+')g='B';r.grade=g;
  const fails=C.filter(x=>x.status==='fail');
  if(r.signal.startsWith('STRONG')&&(g==='C'||fails.length)){r.signal='WAIT — NO SETUP';r.notes.unshift(fails.length?'Blocked by checks: '+fails.map(x=>x.name).join(', '):'Score fell below 7 after checks')}
  r.checks=C}

const fmt=x=>x==null?'n/a':(+x).toPrecision(6).replace(/\.?0+$/,'');
function toAlert(r,btc,sess,others,ctx){const p=r.plan||{},f=[];
  if(r.oi1!=null)f.push(`OI ${r.oi1>=0?'+':''}${r.oi1.toFixed(2)}% 1H`+(r.oi4!=null?` / ${r.oi4>=0?'+':''}${r.oi4.toFixed(2)}% 4H`:''));
  if(r.oiUsd)f.push(`OI $${(r.oiUsd/1e6).toFixed(0)}M`);
  if(r.f8!=null)f.push(`funding ${(100*r.f8).toFixed(4)}% per 8h`+(r.fundH!==8?` (paid every ${r.fundH}h)`:''));if(r.fundingAvg!=null&&r.xq&&r.xq.length)f.push(`avg across exchanges ${(100*r.fundingAvg).toFixed(4)}%`);
  if(r.fc)f.push('futures CVD '+(r.fc.rising?'rising':'falling'));if(r.sc)f.push('spot CVD '+(r.sc.rising?'rising':'falling'));if(r.ls)f.push('L/S accounts '+r.ls.toFixed(2));
  const v=r.v,reg=btc.regime,sl=btc[r.side==='short'?'swing_high':'swing_low'];
  return{pair:r.pair,sym:r.sym,side:r.side||'long',setup:r.setup,signal:r.signal,score:+r.score.toFixed(2),scoreInSession:r.scoreInSession!=null?+r.scoreInSession.toFixed(2):null,breakdown:r.bd,regime:reg[0]+reg.slice(1).toLowerCase(),session:sess[0],
    catalyst:r.notes.join('; ')||(r.sw?`Swept ${fmt(r.sw.level)} and reclaimed`+(r.setup==='range'?' at the range edge':''):r.reason||'No liquidity sweep yet'),
    sources:`${r.source} (free, live); liquidation clusters estimated`+(ctx&&ctx.news?'; headlines from CryptoCompare':''),entry:p.entry,entry_edge:p.entry_edge,sl:p.sl,tp1:p.tp1,tp2:p.tp2,atr15:r.atr15,upside:r.up,downside:r.dn,derivs:f.join(', '),
    htf:`4H ${v['4h'].bias} (${v['4h'].st.event||'no break'}), 1H ${v['1h'].bias} (${v['1h'].st.event||'no break'})`+(r.dayBias?`, daily ${r.dayBias}`:''),ltf:`15m ${v['15m'].st.event||'no break'}, 5m ${v['5m'].st.event||'no break'}`,
    invalid:r.invalid||'',updated:new Date().toLocaleString('en-GB',{timeZone:'Europe/London',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}),ts:Date.now(),
    mgmt:{tp1:'Close the whole position at TP',time:'Close if TP is not hit within 12 candles on 15m (3 hours)',exit:`Exit early if BTC closes a 1H candle ${r.side==='short'?'above':'below'} ${sl?Math.round(sl):'its last swing'}, or OI falls while price stalls`},
    plan:r.plan?{size:r.plan.size,leverage:r.plan.leverage,rr:r.plan.rr,rr1:r.plan.rr1,risk:r.plan.risk_used,net1:r.plan.net_tp1,net2:r.plan.net_tp2,liq:r.plan.liq,type:r.plan.type,why1:r.plan.why1,why2:r.plan.why2,fees:r.plan.fees}:null,
    others,live:true}}


/* ---- extra free data: real liquidations, top traders, order book walls, Hyperliquid, Coinbase premium, Deribit options ---- */
async function postJ(url,body,ms=10000){const c=new AbortController(),t=setTimeout(()=>c.abort(),ms);
  try{const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:c.signal});if(!r.ok)throw new Error('HTTP '+r.status);return await r.json()}finally{clearTimeout(t)}}
const ctValCache={};
async function okxLiqs(sym){const id=sym+'-USDT-SWAP';
  if(ctValCache[sym]==null){const ins=await safe(()=>getJ('https://www.okx.com/api/v5/public/instruments',{instType:'SWAP',instId:id},8000,1));ctValCache[sym]=ins&&ins.data&&ins.data[0]?+ins.data[0].ctVal:0}
  const cv=ctValCache[sym];if(!cv)return null;
  const d=await getJ('https://www.okx.com/api/v5/public/liquidation-orders',{instType:'SWAP',uly:sym+'-USDT',state:'filled',limit:100},8000,1);
  const out=[];for(const g of d.data||[])for(const x of g.details||[]){const px=+x.bkPx,usd=+x.sz*cv*px;if(!(usd>0))continue;
    const who=x.posSide==='long'||x.posSide==='short'?x.posSide:(x.side==='sell'?'long':'short');out.push({t:+x.ts,px,usd,who,src:'OKX'})}
  return out}
function liqSummary(ev,now=Date.now()){if(!ev||!ev.length)return null;const s={l1:0,s1:0,l4:0,s4:0,n:0,big:null};
  for(const e of ev){const age=now-e.t;if(age>4*36e5)continue;s.n++;if(e.who==='long'){s.l4+=e.usd;if(age<=36e5)s.l1+=e.usd}else{s.s4+=e.usd;if(age<=36e5)s.s1+=e.usd}if(!s.big||e.usd>s.big.usd)s.big=e}
  return s.n?s:null}
async function topTraders(sym){const d=await getJ('https://fapi.binance.com/futures/data/topLongShortPositionRatio',{symbol:bsym(sym),period:'1h',limit:2},8000,1);
  if(!Array.isArray(d)||!d.length)return null;const x=d.at(-1);return{ratio:+x.longShortRatio,long:+x.longAccount||null}}
async function bookFor(sym,L){const tries=[()=>getJ(Binance.F+'/fapi/v1/depth',{symbol:bsym(sym),limit:500},8000,1).then(d=>({bids:d.bids.map(x=>[+x[0],+x[1]]),asks:d.asks.map(x=>[+x[0],+x[1]])})),
    ()=>getJ(Bybit.B+'/v5/market/orderbook',{category:'linear',symbol:bsym(sym),limit:200},8000,1).then(d=>({bids:d.result.b.map(x=>[+x[0],+x[1]]),asks:d.result.a.map(x=>[+x[0],+x[1]])})),
    ()=>getJ(OKX.O+'/api/v5/market/books',{instId:sym+'-USDT-SWAP',sz:400},8000,1).then(d=>{const b=d.data[0],cv=ctValCache[sym]||1;return{bids:b.bids.map(x=>[+x[0],+x[1]*cv]),asks:b.asks.map(x=>[+x[0],+x[1]*cv])}})];
  for(const f of tries){const b=await safe(f);if(b&&b.bids.length&&b.asks.length)return b}return null}
function walls(book,price){if(!book)return null;const res={bid:[],ask:[]};
  for(const side of['bid','ask']){const lv=side==='bid'?book.bids:book.asks,B=new Map();
    for(const[p,q]of lv){if(Math.abs(p/price-1)>.03)continue;const k=Math.round(p/(price*.001));B.set(k,(B.get(k)||0)+p*q)}
    const arr=[...B.entries()].map(([k,u])=>[k*price*.001,u]);if(arr.length<5)continue;const med=[...arr.map(a=>a[1])].sort((a,b)=>a-b)[Math.floor(arr.length/2)];
    res[side]=arr.filter(a=>a[1]>=4*med&&a[1]>=1e5).sort((a,b)=>b[1]-a[1]).slice(0,2).map(([p,u])=>({px:p,usd:u}))}
  return res}
async function coinExtras(sym,L){const [lq,tt,bk]=await Promise.all([safe(()=>okxLiqs(sym)),safe(()=>topTraders(sym)),safe(()=>bookFor(sym,L))]);
  const live=(G.DeskLiveLiq&&G.DeskLiveLiq[sym])||[];const ev=(lq||[]).concat(live);
  return{liq:liqSummary(ev),top:tt,walls:bk?walls(bk,L.d.mark):null}}
async function hlCtx(){const d=await postJ('https://api.hyperliquid.xyz/info',{type:'metaAndAssetCtxs'});const u=d[0].universe,c=d[1],o={};
  u.forEach((a,i)=>{const x=c[i];if(x)o[a.name]={f8:+x.funding*8,oiUsd:+x.openInterest*+x.markPx,px:+x.markPx}});return o}
async function cbPremium(){const [cb,bn]=await Promise.all([getJ('https://api.exchange.coinbase.com/products/BTC-USD/ticker',null,8000,1),getJ('https://data-api.binance.vision/api/v3/ticker/price',{symbol:'BTCUSDT'},8000,1)]);
  const a=+cb.price,b=+bn.price;return a>0&&b>0?100*(a/b-1):null}
const MON={JAN:0,FEB:1,MAR:2,APR:3,MAY:4,JUN:5,JUL:6,AUG:7,SEP:8,OCT:9,NOV:10,DEC:11};
async function deribit(cur,now=Date.now()){const [bs,dv]=await Promise.all([getJ('https://www.deribit.com/api/v2/public/get_book_summary_by_currency',{currency:cur,kind:'option'},10000,1),
    safe(()=>getJ('https://www.deribit.com/api/v2/public/get_volatility_index_data',{currency:cur,start_timestamp:now-3*36e5,end_timestamp:now,resolution:3600},8000,1))]);
  const ex=new Map();let pOI=0,cOI=0;
  for(const x of bs.result||[]){const m=/-(\d{1,2})([A-Z]{3})(\d{2})-(\d+(?:d\d+)?)-([CP])$/.exec(x.instrument_name);if(!m)continue;
    const t=Date.UTC(2000+ +m[3],MON[m[2]],+m[1],8),k=+m[4].replace('d','.'),oi=+x.open_interest||0;if(m[5]==='C')cOI+=oi;else pOI+=oi;
    if(!ex.has(t))ex.set(t,[]);ex.get(t).push([k,m[5],oi])}
  const exp=[...ex.keys()].filter(t=>t-now>12*36e5).sort((a,b)=>a-b);let mp=null,mpT=null;
  for(const t of exp){const L=ex.get(t);const tot=L.reduce((s,x)=>s+x[2],0);if(tot<50)continue;const ks=[...new Set(L.map(x=>x[0]))].sort((a,b)=>a-b);let best=Infinity;
    for(const P of ks){let pain=0;for(const[k,cp,oi]of L)pain+=oi*(cp==='C'?Math.max(0,P-k):Math.max(0,k-P));if(pain<best){best=pain;mp=P}}mpT=t;break}
  const dvol=dv&&dv.result&&dv.result.data&&dv.result.data.length?+dv.result.data.at(-1)[4]:null;
  return{pc:cOI?pOI/cOI:null,maxPain:mp,expiry:mpT,dvol}}
async function globalExtras(){const [hl,prem,ob,oe]=await Promise.all([safe(hlCtx),safe(cbPremium),safe(()=>deribit('BTC')),safe(()=>deribit('ETH'))]);
  return{hl,premium:prem,opt:{BTC:ob,ETH:oe}}}
/* nudge the score with the extra data and add plain-English checks */
function enrich(r,X,gx){const C=r.extraChecks=[],add=(n,s,d)=>C.push({name:n,status:s,detail:d}),side=r.side,dir=side==='short'?-1:1,M=v=>'$'+(v>=1e6?(v/1e6).toFixed(1)+'M':(v/1e3).toFixed(0)+'K');
  r.ex=X||{};r.gx=gx||{};const bd=r.bd;
  const lq=X&&X.liq;if(lq){add('Real liquidations','pass',`Last hour: ${M(lq.l1)} longs and ${M(lq.s1)} shorts liquidated (4h: ${M(lq.l4)} / ${M(lq.s4)})`);
    if(side&&r.sw&&bd){const mine=side==='long'?lq.l1:lq.s1,other=side==='long'?lq.s1:lq.l1;if(mine>2*other&&mine>5e4){bd.liq=Math.min(2,bd.liq+.25);r.notes.push(`Real ${side==='long'?'long':'short'} liquidations confirm the sweep`)}}}
  const tt=X&&X.top;if(tt&&tt.ratio){const lean=tt.ratio>1.1?'long':tt.ratio<.9?'short':'neutral';
    if(side&&bd){if(lean===side){bd.flow=Math.min(1.5,bd.flow+.25)}else if(lean!=='neutral'){bd.flow=Math.max(0,bd.flow-.25);add('Big traders','warn',`Binance top traders lean ${lean} (ratio ${tt.ratio.toFixed(2)}), against this ${side}`)}}
    if(!C.some(c=>c.name==='Big traders'))add('Big traders','pass',`Binance top traders lean ${lean} (ratio ${tt.ratio.toFixed(2)})`)}
  const h=gx&&gx.hl&&gx.hl[r.sym];if(h){r.hlF8=h.f8;if(side&&h.f8*dir>.0005)add('Hyperliquid funding','warn',`Funding ${(100*h.f8).toFixed(3)}% per 8h on Hyperliquid: your side is crowded there`);else add('Hyperliquid funding','pass',`${(100*h.f8).toFixed(4)}% per 8h, open interest ${M(h.oiUsd)}`)}
  const pr=gx&&gx.premium;if(pr!=null){const lean=pr>.05?'long':pr<-.05?'short':null;
    if(side&&bd&&lean){if(lean===side)bd.btc=Math.min(2,bd.btc+.25);else{bd.btc=Math.max(0,bd.btc-.25);add('Coinbase premium','warn',`${pr.toFixed(3)}%: US buyers are ${pr<0?'selling':'buying'}, against this ${side}`)}}
    if(!C.some(c=>c.name==='Coinbase premium'))add('Coinbase premium','pass',`${pr>=0?'+':''}${pr.toFixed(3)}% (${pr>.05?'US buyers active':pr<-.05?'US selling':'neutral'})`)}
  const op=gx&&gx.opt&&(gx.opt[r.sym]||gx.opt.BTC);if(op&&op.maxPain&&(r.sym==='BTC'||r.sym==='ETH')){const d=100*(op.maxPain/r.price-1);
    add('Options',op.dvol>80?'warn':'pass',`Max pain ${fmt(op.maxPain)} (${d>=0?'+':''}${d.toFixed(1)}%) for ${new Date(op.expiry).toLocaleDateString('en-GB',{day:'numeric',month:'short'})}, put/call ${op.pc?op.pc.toFixed(2):'?'}`+(op.dvol?`, implied vol ${op.dvol.toFixed(0)}`:''))}
  const w=X&&X.walls;if(w&&r.plan){const p=r.plan,T=p.tp1,E=p.entry,opp=side==='long'?w.ask:w.bid;
    const blk=(opp||[]).find(x=>(x.px-E)*dir>0&&(T-x.px)*dir>0);if(blk)add('Order book wall','warn',`${side==='long'?'Sell':'Buy'} wall of ${M(blk.usd)} at ${fmt(blk.px)}, before your TP. Price may stall there`);
    else add('Order book wall','pass','No big wall between entry and TP')}}
/* ---- backtest: replay the scorer on the last ~2 weeks and check TP vs stop ---- */
async function histCandles(sym,need){const plans=[[Binance,{'4h':500,'1h':1000,'15m':1500,'1d':120}],[Bybit,{'4h':500,'1h':1000,'15m':1000,'1d':120}],[OKX,{'4h':300,'1h':300,'15m':300,'1d':120}]];
  for(const[src,n]of plans){try{const tfs=['4h','1h','15m','1d'];const a=await Promise.all(tfs.map(tf=>src.candles(sym,tf,n[tf])));const now=Date.now(),c={};tfs.forEach((tf,i)=>c[tf]=closed(a[i],tf,now));
    if(c['15m'].length>=400)return{src:src.name,c}}catch(e){}}
  return null}
async function backtest(sym,opt={}){const prog=opt.onProgress||(()=>{});prog('Downloading history',5);
  const [H,B]=await Promise.all([histCandles(sym),sym==='BTC'?null:histCandles('BTC')]);const Hb=sym==='BTC'?H:B;
  if(!H||!Hb)throw new Error('Could not download enough history');
  const c15=H.c['15m'],step=4,start=Math.max(300,c15.length-1200),res=[];
  const cut=(arr,T,tf)=>{let j=arr.length;while(j>0&&arr[j-1].t+TFMS[tf]>T)j--;return arr.slice(Math.max(0,j-300),j)};
  for(let i=start;i<c15.length-48;i+=step){const T=c15[i].t+TFMS['15m'];
    const c={'4h':cut(H.c['4h'],T,'4h'),'1h':cut(H.c['1h'],T,'1h'),'15m':cut(c15,T,'15m')};c['5m']=c['15m'];
    const bc={'4h':cut(Hb.c['4h'],T,'4h'),'1h':cut(Hb.c['1h'],T,'1h')};
    if(['4h','1h','15m'].some(tf=>c[tf].length<60)||bc['4h'].length<60||bc['1h'].length<60)continue;
    const v4=view(bc['4h']),v1=view(bc['1h']),rg=regime(bc['4h']);
    const btc={bias4h:v4.bias,bias1h:v1.bias,veto:v1.st.last_low!=null&&bc['1h'].at(-1).c<v1.st.last_low,swing_low:v1.st.last_low,swing_high:v1.st.last_high,...rg};
    const L={c,d:{mark:c['15m'].at(-1).c,oi:[]},spot:null,day:cut(H.c['1d'],T,'1d'),xq:[]};
    let r;try{r=analyse(sym,L,btc,session(new Date(T)),0,null)}catch(e){continue}
    if(!r.side||!r.planAny||r.planAny.synthetic)continue;const p=r.planAny,dir=r.side==='long'?1:-1;let filled=false,out=null;
    for(let k=i+1;k<Math.min(c15.length,i+49);k++){const x=c15[k];
      if(!filled){if(k>i+4)break;if((dir>0&&x.l<=p.entry)||(dir<0&&x.h>=p.entry)||p.type==='Market')filled=true;else continue}
      const hitS=dir>0?x.l<=p.sl:x.h>=p.sl,hitT=dir>0?x.h>=p.tp1:x.l<=p.tp1;
      if(hitS){out=-1;break}if(hitT){out=Math.abs(p.tp1-p.entry)/Math.abs(p.entry-p.sl);break}}
    if(filled)res.push({t:T,score:r.score,strong:r.signal.startsWith('STRONG'),r:out==null?0:out,result:out==null?'timeout':out<0?'loss':'win'});
    if(res.length%10===0)prog(`Replayed ${Math.round(100*(i-start)/(c15.length-48-start))}%`,10+80*(i-start)/(c15.length-48-start));
    if((i-start)%40===0)await sleep(0)}
  const bucket=f=>{const x=res.filter(f),d=x.filter(y=>y.result!=='timeout');return{n:x.length,done:d.length,win:d.length?d.filter(y=>y.result==='win').length/d.length:null,avgR:x.length?x.reduce((s,y)=>s+y.r,0)/x.length:null}};
  prog('Done',100);
  return{sym,src:H.src,from:res.length?res[0].t:null,to:res.length?res.at(-1).t:null,all:bucket(()=>true),low:bucket(x=>x.score<4),mid:bucket(x=>x.score>=4&&x.score<6),high:bucket(x=>x.score>=6),strong:bucket(x=>x.strong),n:res.length,note:'No open interest, funding or order-flow history, so those parts of the score are left out; 5m uses 15m candles.'}}

/* ---- plain-English summary per coin ---- */
function brief(r){const v=r.v||{},b4=v['4h']?.bias,b1=v['1h']?.bias,b15=v['15m']?.bias,p=r.price,F=x=>x==null||!isFinite(x)?'?':'$'+(+x).toLocaleString('en-US',{maximumFractionDigits:x>=1000?1:x>=10?2:x>=1?3:5});
  const dir=b4==='up'&&b1==='up'?'up':b4==='down'&&b1==='down'?'down':(b4==='up'||b1==='up')&&!(b4==='down'||b1==='down')?'leaning up':(b4==='down'||b1==='down')&&!(b4==='up'||b1==='up')?'leaning down':'sideways';
  const word={up:'trending up',down:'trending down','leaning up':'leaning up','leaning down':'leaning down',sideways:'moving sideways with no clear direction'}[dir];
  const tfw=b=>b==='up'?'up':b==='down'?'down':'mixed';
  const s=[`${r.sym} is ${word}. The 4-hour trend is ${tfw(b4)}, the 1-hour is ${tfw(b1)} and the 15-minute is ${tfw(b15)}.`];
  const lo=v['1h']?.st?.last_low,hi=v['1h']?.st?.last_high;
  if(p)s.push(`Price is ${F(p)}`+(lo&&lo<p?`, with support near ${F(lo)}`:'')+(hi&&hi>p?`${lo&&lo<p?' and':', with'} resistance near ${F(hi)}`:'')+'.');
  if(r.range&&r.range.hi>r.range.lo)s.push(`Over the last two days it has ranged between ${F(r.range.lo)} and ${F(r.range.hi)}, and it is in the ${r.range.pos<.33?'lower':r.range.pos>.66?'upper':'middle'} part of that range.`);
  const rs=v['1h']?.rsi;if(rs!=null)s.push(rs>=70?`The 1-hour RSI is ${rs.toFixed(0)}, so it is stretched and could pull back.`:rs<=30?`The 1-hour RSI is ${rs.toFixed(0)}, so it is oversold and could bounce.`:`The 1-hour RSI is ${rs.toFixed(0)}, neither overbought nor oversold.`);
  const fl=[];if(r.oi4!=null)fl.push(`open interest is ${r.oi4>=0?'up':'down'} ${Math.abs(r.oi4).toFixed(1)}% over 4 hours`);
  if(r.f8!=null)fl.push(Math.abs(r.f8)>.0005?`funding is high (${(r.f8*100).toFixed(3)}%), so ${r.f8>0?'longs':'shorts'} are crowded`:'funding is normal');
  if(r.fc)fl.push(`futures buying is ${r.fc.rising?'rising':'falling'}`);
  if(fl.length)s.push(fl.join(', ').replace(/^./,c=>c.toUpperCase())+'.');
  const ex=r.ex||{},M=v=>'$'+(v>=1e6?(v/1e6).toFixed(1)+'M':(v/1e3).toFixed(0)+'K');
  if(ex.liq)s.push(`In the last hour ${M(ex.liq.l1)} of longs and ${M(ex.liq.s1)} of shorts were liquidated.`);
  if(ex.top&&ex.top.ratio)s.push(`Binance's biggest traders are ${ex.top.ratio>1.1?'mostly long':ex.top.ratio<.9?'mostly short':'split'} (ratio ${ex.top.ratio.toFixed(2)}).`);
  if(ex.walls){const a=ex.walls.ask&&ex.walls.ask[0],b=ex.walls.bid&&ex.walls.bid[0];if(a||b)s.push([a?`a big sell wall sits at ${F(a.px)}`:'',b?`a big buy wall at ${F(b.px)}`:''].filter(Boolean).join(' and ').replace(/^./,c=>c.toUpperCase())+'.')}
  if(dir.includes('up')&&lo&&lo<p)s.push(`The upward view is wrong if a 1-hour candle closes below ${F(lo)}.`);
  else if(dir.includes('down')&&hi&&hi>p)s.push(`The downward view is wrong if a 1-hour candle closes above ${F(hi)}.`);
  else if(lo&&hi&&lo<p&&hi>p)s.push(`A 1-hour close above ${F(hi)} or below ${F(lo)} would show the next direction.`);
  else if(lo&&lo<p)s.push(`A 1-hour close below ${F(lo)} would turn it weaker.`);
  else if(hi&&hi>p)s.push(`A 1-hour close above ${F(hi)} would turn it stronger.`);
  s.push(r.signal&&r.signal.startsWith('STRONG')?`The scanner sees a ${r.side} setup scoring ${(+r.score).toFixed(1)}/10.`:`No trade setup right now (score ${(+r.score||0).toFixed(1)}/10).`);
  const sg=b=>b==='up'?1:b==='down'?-1:0;let sum=sg(b4)+sg(b1)+.5*sg(b15);
  if(r.fc)sum+=r.fc.rising?.5:-.5;const tr=ex.top&&ex.top.ratio;if(tr)sum+=Math.max(-.5,Math.min(.5,(tr-1)));
  if(rs!=null)sum+=rs>=70?-.3:rs<=30?.3:0;if(r.f8!=null)sum+=r.f8>.0005?-.3:r.f8<-.0005?.3:0;
  const bull=Math.round(Math.max(5,Math.min(95,50+50*sum/4.1)));
  return{pair:r.pair,sym:r.sym||String(r.pair||'').split('/')[0],dir,score:+(+r.score||0).toFixed(2),signal:r.signal,text:s.join(' '),bull,topR:tr||null,allR:r.ls||null,px:p,atr:r.atr15,lo:lo||null,hi:hi||null,side:r.side||null,plan:r.planAny&&!r.planAny.synthetic?{entry:r.planAny.entry,sl:r.planAny.sl,tp:r.planAny.tp1,why:r.planAny.why1,type:r.planAny.type}:null,strong:!!(r.signal&&String(r.signal).startsWith('STRONG'))}}
async function scan(coins,opt={}){const prog=opt.onProgress||(()=>{}),sources=opt.sources||SOURCES;
  const list=[...new Set(['BTC',...coins])];const loaded={};let done=0;
  prog('Fetching '+list.length+' coins on 4 timeframes',5);
  const ctxP=opt.noContext?Promise.resolve(null):context(),gxP=opt.noContext?Promise.resolve(null):globalExtras();
  /* at most 5 coins at once, to stay well inside exchange rate limits */
  const q=list.slice();await Promise.all(Array.from({length:Math.min(5,q.length)},async()=>{while(q.length){const s=q.shift();loaded[s]=await load(s,sources);done++;prog(`Fetched ${done} of ${list.length}`,5+75*done/list.length)}}));
  if(!loaded.BTC.name)throw new Error('No exchange reachable. '+loaded.BTC.errs.join(' | '));
  prog('Reading market mood and headlines',85);const ctx=await ctxP;
  prog('Reading liquidations, big traders and order books',88);const gx=await gxP;
  const exs={};await Promise.all(coins.filter(s=>loaded[s]&&loaded[s].name).map(async s=>{exs[s]=opt.noContext?null:await safe(()=>coinExtras(s,loaded[s]))}));
  prog('Scoring',92);
  const bc=loaded.BTC.c,v4=view(bc['4h']),v1=view(bc['1h']),rg=regime(bc['4h']);
  const btc={bias4h:v4.bias,bias1h:v1.bias,veto:v1.st.last_low!=null&&bc['1h'].at(-1).c<v1.st.last_low,swing_low:v1.st.last_low,swing_high:v1.st.last_high,...rg};
  const sess=session(),res=[],failed=[],mac=macro();
  for(const s of coins){const L=loaded[s];if(!L.name){failed.push(s);continue}
    const r=analyse(s,L,btc,sess,opt.lossesToday||0,ctx);try{enrich(r,exs[s],gx)}catch(_){}r.corrBtc=s==='BTC'?1:corr(L.c['1h'],bc['1h']);
    if(r.plan&&L.src.depth){const b=await safe(()=>L.src.depth(s));if(b)r.slipBook=bookSlip(b,r.side,r.plan.size)}
    review(r,L,btc,mac,ctx);res.push(r)}
  if(!res.length)throw new Error('No data for '+coins.join(', '));
  res.sort((a,b)=>(b.signal.startsWith('STRONG')-a.signal.startsWith('STRONG'))||b.score-a.score);
  const top=res[0];
  const others=res.slice(1).map(r=>({pair:r.pair,score:+r.score.toFixed(2),signal:r.signal,why:(r.notes.join('; ')||r.reason||`grade ${r.grade}`)+(r.corrBtc!=null&&r.sym!=='BTC'?` · BTC corr ${r.corrBtc.toFixed(2)}`:'')})).concat(failed.map(s=>({pair:s+'/USDT',score:0,signal:'NO DATA',why:'Not found on Binance, Bybit or OKX futures'})));
  const strongs=res.filter(r=>r.signal.startsWith('STRONG'));
  if(strongs.length>1)top.notes.push(`${strongs.length} coins signal at once; take only this one (max 1 open position)`);
  prog('Done',100);
  const al=toAlert(top,btc,sess,others,ctx);al.checks=top.checks;al.events=mac.next.map(e=>({name:e.name,when:ukTime(e.t),t:e.t}));al.calRange=mac.range;
  al.macro=`BTC 4H ${btc.bias4h}, 1H ${btc.bias1h}, ATR ${btc.atr_pct}%, ADX ${btc.adx}. `+(ctx&&ctx.usdtD!=null?`USDT.D ${ctx.usdtD.toFixed(2)}%, market cap ${ctx.mcap24>=0?'+':''}${ctx.mcap24.toFixed(1)}% 24h. `:'USDT.D unavailable. ')+(mac.block?`${mac.block.name} ${ukTime(mac.block.t)}: NO NEW TRADES`:mac.soon?`Next: ${mac.soon.name} ${ukTime(mac.soon.t)}`:'No major US release in 12h');
  if(ctx){al.mood={fng:ctx.fng||null,trending:ctx.trending||[],usdtD:ctx.usdtD??null,mcap24:ctx.mcap24??null};const cn=coinNews(ctx,top.sym);al.news=(cn?cn.latest:[]).concat(marketRisky(ctx)).slice(0,5).map(n=>({title:n.title,url:/^https:\/\//.test(n.url)?n.url:'',src:n.src,t:n.t,risky:RISKY.test(n.title)}))}
  al.coins=res.map(x=>{try{return brief(x)}catch(_){return{pair:x.pair,dir:'sideways',score:+x.score||0,signal:x.signal,text:''}}}).concat(failed.map(s=>({pair:s+'/USDT',dir:'none',score:0,signal:'NO DATA',text:'Not found on Binance, Bybit or OKX futures.'})));
  al.extra={liq:top.ex&&top.ex.liq||null,top:top.ex&&top.ex.top||null,walls:top.ex&&top.ex.walls||null,hl:gx&&gx.hl&&gx.hl[top.sym]||null};
  if(gx){al.mood=al.mood||{};al.mood.premium=gx.premium;al.mood.opt=gx.opt;al.mood.hlBtc=gx.hl&&gx.hl.BTC||null}
  al.candles=loaded[top.sym].c['15m'].slice(-120).map(x=>[x.t,x.o,x.h,x.l,x.c]);al.source=top.source;
  return{alert:al,results:res,btc,ctx}}

/* ---- outcome tracker: did a saved plan hit TP1 or the stop first? ---- */
async function outcome(rec,sources=SOURCES){if(!rec.entry||!rec.sl||!rec.tp1)return{status:'no plan'};
  const dir=rec.side==='short'?-1:1;let c=null;for(const s of sources){c=await safe(()=>s.since(rec.sym,rec.ts));if(c&&c.length)break}
  if(!c||!c.length)return{status:'pending'};c=closed(c,'15m');
  let filled=rec.type!=='Limit',fillT=null;
  for(const x of c){if(x.t<rec.ts-TFMS['15m'])continue;
    if(!filled){if((dir>0&&x.l<=rec.entry)||(dir<0&&x.h>=rec.entry)){filled=true;fillT=x.t}else{if(x.t-rec.ts>3*36e5)return{status:'not filled'};continue}}
    const hitS=dir>0?x.l<=rec.sl:x.h>=rec.sl,hitT=dir>0?x.h>=rec.tp1:x.l<=rec.tp1;
    if(hitS&&hitT)return{status:'loss',note:'stop and TP1 in the same candle, counted as a loss',t:x.t};
    if(hitS)return{status:'loss',t:x.t};if(hitT)return{status:'win',t:x.t};
    if(x.t-(fillT||rec.ts)>3*36e5)return{status:'time stop',t:x.t}}
  return{status:'pending'}}

G.DeskEngine={scan,outcome,SOURCES,macro,ukTime,EVENTS,RULES,backtest,_t:{brief,enrich,walls,liqSummary,deribit,view,regime,analyse,size,session,structure,liqClusters,bookSlip,corr}};
if(typeof module!=='undefined')module.exports=G.DeskEngine;
})(typeof window!=='undefined'?window:globalThis);
