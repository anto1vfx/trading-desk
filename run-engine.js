#!/usr/bin/env node
/* Deep-scan runner: same engine as the page. Usage: node run-engine.js BTC ETH SOL --losses-today 0 --json /tmp/scan.json */
const fs=require('fs'),path=require('path');
const E=require(path.join(__dirname,'engine.js'));
const args=process.argv.slice(2);let json=null,losses=0;const coins=[];
for(let i=0;i<args.length;i++){if(args[i]==='--json')json=args[++i];else if(args[i]==='--losses-today')losses=+args[++i]||0;else coins.push(args[i].toUpperCase().replace(/[^A-Z0-9]/g,'').replace(/USDT$/,''))}
E.scan(coins.filter(Boolean).slice(0,20),{lossesToday:losses,onProgress:(t)=>process.stderr.write(t+'\n')}).then(r=>{
  const out={alert:r.alert,results:r.results.map(x=>({pair:x.pair,signal:x.signal,score:x.score,grade:x.grade,setup:x.setup,breakdown:x.bd,plan:x.plan,checks:x.checks,notes:x.notes})),btc:r.btc};
  if(json)fs.writeFileSync(json,JSON.stringify(out,null,1));
  for(const x of out.results)console.log(`${x.pair} ${x.signal} ${x.grade} ${x.score.toFixed(2)} [${x.setup}] `+(x.plan?`E ${x.plan.entry} SL ${x.plan.sl} TP1 ${x.plan.tp1} R:R ${x.plan.rr.toFixed(2)}`:'')+`\n  checks: `+x.checks.filter(c=>c.status!=='pass').map(c=>c.status+' '+c.name+': '+c.detail).join(' | '));
}).catch(e=>{console.error('ERROR',e.message);process.exit(2)});
