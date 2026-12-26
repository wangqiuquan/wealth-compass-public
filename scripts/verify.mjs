import {realpathSync,existsSync,readFileSync,writeFileSync,readdirSync,mkdirSync} from 'node:fs';
import {evaluateFacts,interpret,RULE} from './journal.mjs';
import {pathToFileURL} from 'node:url';
const pubRoot='public/data/research';
const archiveRoot='data/research-archive';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const periods=[1,3,6,12,36];
const round=n=>Math.round(n*10000)/10000;
export function maturity(date,months){
  const d=new Date(date.slice(0,10)+'T00:00:00Z');
  const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+months+1,0));
  last.setUTCDate(Math.min(d.getUTCDate(),last.getUTCDate()));
  return last.toISOString().slice(0,10);
}
const cache=new Map();
function series(id){
  if(!cache.has(id)){
    const path='node_modules/.cache/prices/'+id+'.json';
    const values=existsSync(path)?read(path):{};
    cache.set(id,{values,days:Object.keys(values).sort()});
  }
  return cache.get(id);
}
function benchmark(id){
  return id.endsWith('.HK')?'HSI.HK':({'159915.SZ':'399006.SZ','510880.SH':'000015.SH'})[id]||'000300.SH';
}
function first(days,date){
  let l=0,r=days.length;
  while(l<r){const m=(l+r)>>1;if(days[m]<date)l=m+1;else r=m;}
  return l;
}
export function outcome(s,b,date,months,cutoff){
  const limit=maturity(date,months);
  if(limit>cutoff)return {status:'pending'};
  // First joint close strictly after publication, avoiding fills at an already known price.
  const joint=(target)=>{
    for(let i=first(s.days,target);i<s.days.length;i++){
      const day=s.days[i];
      if(day>cutoff||Date.parse(day)-Date.parse(target)>14*86400000)break;
      if(s.values[day]>0&&b.values[day]>0)return day;
    }
  };
  const start=joint(new Date(Date.parse(date)+86400000).toISOString().slice(0,10));
  const end=joint(limit);
  if(!start||!end||end<=start)return {status:'missing'};
  const change=s.values[end]/s.values[start]-1;
  const ref=b.values[end]/b.values[start]-1;
  let peak=0,dd=0;
  for(let i=first(s.days,start);s.days[i]<=end;i++){
    const price=s.values[s.days[i]];
    if(price<=0)return {status:'missing'};
    peak=Math.max(peak,price);
    dd=Math.min(dd,price/peak-1);
  }
  return {status:'done',start,end,change:round(change),ref:round(ref),excess:round(change-ref),drawdown:round(dd)};
}

// Replay single independently observable factors (avoids cloning 11 lenses into duplicate groups).
export function replayFactors(s,history,date){
  const i=first(s.days,date);
  if(i<19||s.days[i]!==date)return [];
  const prices=s.days.slice(i-19,i+1).map(k=>s.values[k]);
  const points=history.filter(p=>p.d<=date && p.pe>0);
  const last=points[points.length-1];
  const rank=last?.d===date && points.length>=12 ? points.filter(p=>p.pe<last.pe).length/points.length:null;
  const f={price:s.values[date],rank,ma20:prices.reduce((a,b)=>a+b,0)/20};
  const d=evaluateFacts(f);
  const out=[];
  if(d.trend!=null && d.trend>=65) out.push('均线趋势');
  if(d.valuation!=null && d.valuation>=65) out.push('历史 PE 位置');
  return out;
}

export function replayAt(s,history,date){
  const i=first(s.days,date);
  if(i<19||s.days[i]!==date)return [];
  const prices=s.days.slice(i-19,i+1).map(k=>s.values[k]);
  const points=history.filter(p=>p.d<=date && p.pe>0);
  const last=points[points.length-1];
  const rank=last?.d===date && points.length>=12 ? points.filter(p=>p.pe<last.pe).length/points.length:null;
  const f={price:s.values[date],rank,ma20:prices.reduce((a,b)=>a+b,0)/20};
  const d=evaluateFacts(f);
  return interpret(f,d).filter(x=>x.score!=null&&x.score>=65).map(x=>x.id);
}

function median(vals){
  if(!vals.length)return null;
  const s=[...vals].sort((a,b)=>a-b);
  const m=s.length>>1;
  return round(s.length%2?s[m]:(s[m-1]+s[m])/2);
}

function computeSamePoolEmpirical(stocks,cutoff){
  const buckets={low:[],mid:[],high:[]};
  for(const stock of stocks){
    const id=stock.code+'.'+stock.exch;
    const s=series(id),b=series(benchmark(id));
    if(!s.days.length)continue;
    const dates=[...new Set(stock.val_series.map(p=>p.d))].sort();
    for(const date of dates){
      const points=stock.val_series.filter(p=>p.d<=date&&p.pe>0);
      const last=points[points.length-1];
      if(last?.d!==date||points.length<12)continue;
      const rank=points.filter(p=>p.pe<last.pe).length/points.length;
      const res=outcome(s,b,date,12,cutoff);
      if(res.status!=='done')continue;
      if(rank<=0.35)buckets.low.push(res.change);
      else if(rank<=0.65)buckets.mid.push(res.change);
      else buckets.high.push(res.change);
    }
  }
  const stat=arr=>({
    median:median(arr),
    mean:arr.length?round(arr.reduce((a,b)=>a+b,0)/arr.length):null,
    posRate:arr.length?round(arr.filter(v=>v>0).length/arr.length):null,
  });
  const low=stat(buckets.low),mid=stat(buckets.mid),high=stat(buckets.high);
  return {
    cutoff,
    stocks:stocks.length,
    samples12m:buckets.low.length+buckets.mid.length+buckets.high.length,
    lowPeMedian:low.median,lowPeMean:low.mean,lowPePosRate:low.posRate,
    midPeMedian:mid.median,midPeMean:mid.mean,midPePosRate:mid.posRate,
    highPeMedian:high.median,highPeMean:high.mean,highPePosRate:high.posRate,
  };
}

function collectDayFiles(){
  const map=new Map();
  for(const base of [pubRoot,archiveRoot]){
    if(!existsSync(base))continue;
    for(const month of readdirSync(base).filter(f=>/^\d{4}-\d\d$/.test(f)).sort()){
      for(const file of readdirSync(base+'/'+month).filter(f=>f.endsWith('.json')).sort()){
        map.set(month+'/'+file, base+'/'+month+'/'+file);
      }
    }
  }
  return [...map.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([,p])=>p);
}

function summary(records){
  return periods.map(months=>{
    const items=records.map(r=>({r,o:r.results[months]}));
    const done=items.filter(x=>x.o.status==='done');
    const mean=k=>done.length?round(done.reduce((t,x)=>t+x.o[k],0)/done.length):null;
    const worst=done.sort((a,b)=>a.o.excess-b.o.excess)[0];
    return {months,count:done.length,pending:items.filter(x=>x.o.status==='pending').length,
      missing:items.filter(x=>x.o.status==='missing').length,avg:mean('excess'),dd:mean('drawdown'),
      wins:done.filter(x=>x.o.excess>0).length,
      worst:worst?{name:worst.r.name,date:worst.r.date,excess:worst.o.excess,benchmark:benchmark(worst.r.id)}:null};
  });
}

function run(){
  const global=read('public/data/global-snapshot.json');
  const cutoff=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  const historical=[],tracking=[],seen=new Set();
  const dynamicIds=new Set();
  const results=(id,date)=>Object.fromEntries(periods.map(m=>[m,outcome(series(id),series(benchmark(id)),date,m,cutoff)]));
  for(const stock of global.stocks){
    const id=stock.code+'.'+stock.exch,s=series(id);
    let prior=[];
    const dates=[...new Set(stock.val_series.map(p=>p.d))].sort();
    for(const date of dates){
      const signals=replayFactors(s,stock.val_series,date);
      for(const factor of signals)if(!prior.includes(factor)){
        historical.push({name:stock.name,id,date,lens:factor,results:results(id,date)});
      }
      prior=signals;
    }
  }
  for(const dayPath of collectDayFiles()){
    const day=read(dayPath);
    for(const event of [...(day.events||[]).filter(e=>e.event==='enter'),...Object.values(day.closing||{})]){
      const x=event.inputs;
      if(!x?.id)continue;
      const date=event.at.slice(0,10);
      const key=event.episode||[x.id,date,event.rule].join('/');
      if(seen.has(key))continue;
      seen.add(key);
      if(event.episode)dynamicIds.add(x.id);
      const kind=event.episode?'动态入选 · '+event.style:x.etf?'代表性 ETF':'常驻公司';
      const current=global.stocks.find(s=>s.code+'.'+s.exch===x.id);
      const later=current?.financials.filter(f=>x.reportDate&&f.report_date>x.reportDate).slice(-1)[0];
      const nextProfit=later?.profit_yoy;
      const check=nextProfit!=null&&x.profit!=null?{period:later.report_date,profit:nextProfit,prior:x.profit}:null;
      tracking.push({key,id:x.id,name:x.name||x.id,date,kind,rule:event.rule,score:event.opinion?.score??null,
        lenses:event.opinion?.lenses?.filter(([,v])=>v>=65).map(([k])=>k)??[],check,results:results(x.id,date)});
    }
  }
  mkdirSync(archiveRoot,{recursive:true});
  const archive=archiveRoot+'/settled.json';
  const legacyArchive=pubRoot+'/settled.json';
  const saved=existsSync(archive)?read(archive):existsSync(legacyArchive)?read(legacyArchive):{};
  for(const t of tracking)for(const m of periods){
    const key=t.key+'/'+m;
    if(saved[key]) t.results[m]=saved[key];
    else if(t.results[m].status==='done') saved[key]=t.results[m];
  }
  // Deduplicated single-factor historical replay groups
  const groups=[];
  for(const factor of ['均线趋势','历史 PE 位置']){
    const h=historical.filter(x=>x.lens===factor);
    if(h.length) groups.push({title:'单因子回放 · '+factor,data:summary(h)});
  }
  const byKind=[...new Set(tracking.map(t=>t.kind))].map(title=>{
    const records=tracking.filter(t=>t.kind===title);
    return {title,missingScore:records.filter(t=>t.score==null).length,data:summary(records.filter(t=>t.score!=null))};
  });
  const byLens=[...new Set(tracking.flatMap(t=>t.lenses))].map(title=>({title,data:summary(tracking.filter(t=>t.lenses.includes(title)&&!t.kind.startsWith('动态')))}));
  if(!groups.length)throw Error('No historical observations');
  // Unique scored forward settlements (deduped by id+date across 4 styles, excluding unscored HK stocks)
  const scoredTracking=tracking.filter(t=>t.score!=null);
  const settledUnique=new Set(scoredTracking.filter(t=>t.results[1]?.status==='done').map(t=>t.id+'|'+t.date));
  const covered=global.stocks.filter(s=>series(s.code+'.'+s.exch).days.length).length;
  const dynamicCovered=[...dynamicIds].filter(id=>series(id).days.length).length;
  const samePoolEmpirical=computeSamePoolEmpirical(global.stocks,cutoff);
  const aggregate={cutoff,rule:RULE,groups,byKind,byLens,tracking:tracking.length,
    tracking_scored:scoredTracking.length,settled_forward_unique:settledUnique.size,
    history:historical.length,covered,dynamicCovered,dynamicTotal:dynamicIds.size,
    same_pool_empirical:samePoolEmpirical,
    examples:tracking.filter(t=>t.check).slice(-10)};
  const output=pubRoot+'/validation.json';
  if(existsSync(output)&&aggregate.covered<read(output).covered-5)throw Error('Coverage regressed');
  if(dynamicIds.size>=10&&dynamicCovered<dynamicIds.size*0.5)throw Error(`Dynamic pool price coverage too low: ${dynamicCovered}/${dynamicIds.size}`);
  writeFileSync(output,JSON.stringify(aggregate)+'\n');
  writeFileSync(archive,JSON.stringify(saved)+'\n');
  console.log({cutoff,rule:RULE,covered,dynamicCovered,dynamicTotal:dynamicIds.size,history:historical.length,tracking:tracking.length,trackingScored:scoredTracking.length,settledUnique:settledUnique.size});
}
if(process.argv[1]&&existsSync(process.argv[1])&&import.meta.url===pathToFileURL(realpathSync(process.argv[1])).href)run();
