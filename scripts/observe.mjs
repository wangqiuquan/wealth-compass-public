import {existsSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {styles,record,review,RULE,evaluateFacts} from './journal.mjs';
const pubDir='public/data/research';
const archiveDir='data/research-archive';
const read=(file,fallback)=>existsSync(file)?JSON.parse(readFileSync(file,'utf8')):fallback;
const save=(file,data)=>writeFileSync(file,JSON.stringify(data)+'\n');
const raw=read('node_modules/.cache/market.json');
const global=read('public/data/global-snapshot.json');
const {at,markets}=raw;
const day=at.slice(0,10),time=at.slice(11,16);
const globalFresh=global?.meta?.ashare_trade_date===day;
const force=process.argv.includes('--force')||process.env.FORCE_REFRESH==='1';
const postCloseSettle=time>='15:05'&&globalFresh;
const batch=at.slice(0,14)+String(Math.floor(+time.slice(3)/15)*15).padStart(2,'0');
const home=archiveDir+'/'+day.slice(0,7);
const legacyFile=pubDir+'/'+day.slice(0,7)+'/'+day+'.json';
mkdirSync(home,{recursive:true});
mkdirSync(pubDir,{recursive:true});
const previous=read(pubDir+'/latest.json',{lists:{},recent:[]});
const file=home+'/'+day+'.json';
const log=read(existsSync(file)?file:legacyFile,{day,events:[],closing:{},runs:[]});
if(!force && !postCloseSettle && ((previous.at && previous.at>=at) || log.runs.some(r=>r.batch===batch))) process.exit(0);
const active=new Set(Object.keys(markets).filter(m=>{
  const a=markets[m];
  return a.asof===day.replaceAll('-','') && a.screened>=a.total*0.35 &&
    (m==='HK'?time>='09:30'&&time<='16:15':time>='09:30'&&time<='15:15');
}));
const fresh=new Set(Object.keys(markets).filter(m=>markets[m].asof===day.replaceAll('-','')&&markets[m].screened>markets[m].total*0.35));
if(!fresh.size) { console.log('No current market. Keep last dated observation.');process.exit(0); }
const universe=raw.rows.filter(r=>fresh.has(r.id.split('.')[1]));
const groups=new Map();
for (const x of universe) {
  const hk=x.id.endsWith('.HK');
  for(const group of new Set([x.sector, hk?'港股通':'A股'])) {
    if(!group)continue;
    if(!groups.has(group))groups.set(group,[]);
    groups.get(group).push(x.pe);
  }
}
for(const values of groups.values())values.sort((a,b)=>a-b);
for(const x of universe){
  const hk=x.id.endsWith('.HK');
  const group=(groups.get(x.sector)?.length??0)>=15?x.sector:hk?'港股通':'A股';
  const values=groups.get(group)??[];
  x.rank=values.length>=15?+(values.filter(v=>v<x.pe).length/values.length).toFixed(4):null;
  x.rankType=group+'横向 PE';
  if(!hk)x.cycle=global.thermometer.temperature;
  x.date=day;
  delete x.volume;
}
const events=[], lists={};
const open=new Set([...fresh].filter(m=>active.has(m)||!previous.at||previous.at.slice(0,10)!==day||force||postCloseSettle));
const asOf=Object.fromEntries(Object.keys(markets).map(m=>[m,open.has(m)?at:previous.asOf?.[m]??previous.at]));
const excluded=(raw.ineligible??[]).map(x=>({...x,date:day}));
const stateFile=archiveDir+'/state.json';
const legacyStateFile=pubDir+'/state.json';
let state=read(existsSync(stateFile)?stateFile:legacyStateFile,{});
for(const style of styles){
  const rows=universe.map(x=>({...x,d:evaluateFacts(x,style)}));
  const picks=[];
  for(const hk of [false,true]){
    const sorted=rows.filter(x=>x.id.endsWith('.HK')===hk && x.d.score!=null && !x.d.risks.length &&
      x.d.score>=60 && x.d.quality>=40 && x.d.growth!=null && !/ST|退市/.test(x.name))
      .sort((a,b)=>b.d.score-a.d.score||a.rank-b.rank||a.id.localeCompare(b.id));
    const sectors=new Map();
    for (const x of sorted){
      const count=sectors.get(x.sector)||0;
      if(!hk && count>=2)continue;
      if(picks.filter(y=>y.id.endsWith('.HK')===hk).length>=(hk?4:8))break;
      x.selected=true;
      sectors.set(x.sector,count+1);
      const {d,...rest}=x;
      const vals=groups.get(x.rankType.replace('横向 PE',''))??[];
      picks.push({...rest,peGrid:vals.length?Array.from({length:101},(_,i)=>vals[Math.floor(i*(vals.length-1)/100)]):[]});
    }
  }
  // Permit one after-close baseline on the first run of a day. Do not backdate to the close.
  const prior=previous.lists[style]||[];
  lists[style]=[...picks.filter(r=>open.has(r.id.split('.')[1])),...prior.filter(r=>!open.has(r.id.split('.')[1]))];
  const result=record(state,force||postCloseSettle?at.slice(0,16):batch,at,rows.map(({d,...row})=>row).concat(excluded),open,style);
  state=result.state;
  events.push(...result.events);
}
log.runs.push({at,batch,markets,force:force||undefined,globalFresh});
log.events.push(...events);
const etfs={'510300.SH':'沪深300','159915.SZ':'创业板指','510880.SH':'上证红利'};
const daily=global.stocks.map(s=>{
  const f=s.financials[0];
  return {id:s.code+'.'+s.exch,date:s.date,name:s.name,sector:s.sector,roe:s.ann_roe,price:s.price,
    pe:s.pe_ttm,pb:s.pb_mrq,rank:s.pe_5y_pct??s.pb_5y_pct,rankType:s.pe_5y_pct!=null?'五年 PE':'五年 PB',
    reportDate:f?.report_date,profit:f?.profit_yoy,sales:f?.revenue_yoy,debt:f?.debt_ratio,
    cycle:s.exch==='HK'?null:global.thermometer.temperature};
});
for(const [id,index] of Object.entries(etfs)){
  const q=raw.anchors[id];
  const idx=global.indices.find(x=>x.name===index);
  daily.push({...q,id,etf:true,price:q?.price??0,date:q?.stamp?.slice(0,8)===day.replaceAll('-','')?day:null,
    rank:idx?.pe_pct,rankType:index+' PE',cycle:global.thermometer.temperature});
}
// Gate closing archive on global-snapshot freshness so ETFs/curated stocks never mix yesterday's PE/thermometer
if(globalFresh){
  for(const x of daily){
    const market=x.id.split('.')[1];
    if(!fresh.has(market)||time<(market==='HK'?'16:00':'15:00')||(log.closing[x.id]?.opinion && !force))continue;
    log.closing[x.id]={at,rule:RULE,inputs:x,opinion:x.date===day?review(x):null,
      scores:x.date===day?styles.map(style=>evaluateFacts(x,style).score):[],missing:x.date!==day};
  }
}else if(time>='15:00'){
  console.log('Deferring closing snapshot: global-snapshot ashare_trade_date',global?.meta?.ashare_trade_date,'!==',day);
}
const recent=[...events.reverse(),...previous.recent].slice(0,100).map(({inputs,opinion,...e})=>
 inputs?{...e,name:inputs.name,price:inputs.price}:e);
save(file,log);
save(stateFile,state);
save(pubDir+'/latest.json',{at,markets,asOf,lists,recent,rule:RULE,closing:Object.keys(log.closing).length,globalFresh});
console.log(at,lists.balanced.length,events.length,Object.keys(log.closing).length,'globalFresh='+globalFresh);
