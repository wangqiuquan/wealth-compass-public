import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

// Exercise the same TypeScript modules as the browser without a second build tree.
const { outputFiles } = await build({
  stdin: { contents: "export * from './src/services/masters'; export * from './src/services/analysis'; export * from './src/services/catalog'; export * from './src/data/books'; export * from './src/data/readingGuide'; export * from './src/services/live'; export * from './src/services/eastmoney';",
    resolveDir: process.cwd() },
  bundle: true, format: 'esm', write: false,
});
const api = await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));

test('Beijing session boundaries do not follow the computer time zone', () => {
  const active = iso => api.inSession(Date.parse(iso+'+08:00'));
  assert.equal(active('2026-12-23T09:30'),true);
  assert.equal(active('2026-12-23T12:00'),false);
  assert.equal(active('2026-12-23T13:00'),true);
  assert.equal(active('2026-12-23T15:10'),false);
  assert.equal(active('2026-12-26T10:00'),false);
});

test('overlap is replaced and late or empty responses cannot rewind history', () => {
  const history = [{time:1,close:-4},{time:2,close:2}];
  const next = api.mergeBars(history,[{time:2,close:3},{time:3,close:4}]);
  assert.deepEqual(next.map(b=>b.close),[-4,3,4]);
  assert.equal(next[1].pctChg,1.75);
  assert.equal(api.mergeBars(next,history),next);
  assert.equal(api.mergeBars(next,[]),next);
});

test('three-decimal ETF daily OHLC only replaces matching current bars', () => {
  const bars = [{time:'2026-12-23',close:4.01,volume:1400}];
  const q = {tradeDate:'20261223',price:4.008,open:4.028,high:4.041,low:4.007,volume:1422,amountYi:1};
  const patch = (changes={},tf='101',fqt=1)=>api.preciseDaily(bars,{...q,...changes},tf,fqt);
  assert.equal(api.quoteDay(q,'101',1)[0].label,'2026-12-23');
  assert.equal(api.quoteDay(q,'101',2).length,0);
  assert.equal(api.quoteDay(q,'5',1).length,0);
  assert.equal(patch()[0].close,4.008);
  assert.equal(patch()[0].high,4.041);
  assert.equal(patch({tradeDate:'20261222'}),bars);
  assert.equal(patch({volume:1200}),bars);
  assert.equal(patch({},'101',2),bars);
  assert.equal(patch({},'5'),bars);
});

test('ETF estimate must agree with quoted premium and cannot fall back to prior NAV', () => {
  const fields = [];
  fields[81]='4.0348';
  assert.equal(api.tencentNav(fields,4.007).estNav,null);
  fields[78]='4.0091'; fields[77]='-0.05';
  assert.equal(api.tencentNav(fields,4.007).estNav,4.0091);
  fields[77]='3';
  assert.equal(api.tencentNav(fields,4.007).estNav,null);
});

test('new session appends exactly once and stale quotes cannot move time backwards',()=>{
  const bars=[{time:'2026-12-22',volume:300}];
  const q={secid:'1.600519',tradeDate:'20261223',tradeStamp:'20261223093002',price:12,open:11,high:12,low:10,volume:3,amountYi:1};
  const next=api.preciseDaily(bars,q,'101',1);
  assert.equal(next.length,2);
  assert.equal(api.preciseDaily(next,q,'101',1).length,2);
  assert.equal(api.acceptsQuote(q,{...q,tradeStamp:'20261223093001'}),false);
  assert.equal(api.acceptsQuote(q,{...q,volume:1}),false);
});

test('price alone never changes quality and missing valuations abstain',()=>{
 const f={price:12,roe:0.2,rank:0.3,ma20:11,sales:0.12};
 const get=x=>api.reportFor(x,'balanced','stock');
 const a=get(f), b=get({...f,price:10,rank:0.15});
 assert.equal(a.evidence.quality,b.evidence.quality);
 assert.notEqual(a.evidence.valuation,b.evidence.valuation);
 assert.equal(get({...f,rank:null}).compositeScore,'—');
 assert.equal(a.verdicts.length,11);
 assert.equal(a.verdicts.every(v=>typeof v.score==='number'),true);
 assert.ok(a.verdicts.find(v=>v.name.includes('博格')).score<=68);
 assert.equal(get({...f,etf:true}).compositeScore,'—');
});

test('journal is idempotent and source failures do not close an episode',async()=>{
 const {record}=await import('../scripts/journal.mjs');
 const input={id:'600519.SH',price:12,roe:0.2,rank:0.3,sales:0.2,selected:true};
 const apply=(s,b,r)=>record(s,b,b,[r],new Set(['SH']));
 const a=apply({},'10:15',input);
 assert.equal(a.events[0].event,'enter');
 assert.equal(apply(a.state,'10:15',input).events.length,0);
 const c=apply(a.state,'10:30',{...input,missing:true});
 assert.equal(c.events.length,0);
 const d=apply(c.state,'10:45',{...input,selected:false});
 assert.equal(d.events[0].event,'exit');
 assert.equal(d.events[0].episode,a.events[0].episode);
 const negative=apply(a.state,'10:30',{...input,rank:null,selected:false,ineligible:true,pe:-2});
 assert.equal(negative.events[0].event,'exit');
 assert.match(negative.events[0].reason,/市盈率转负/);
});

test('historical lens sees only available dates and uses first subsequent close',async()=>{
 const {maturity,replayAt,outcome}=await import('../scripts/verify.mjs');
 assert.equal(maturity('2024-01-31',1),'2024-02-29');
 const days=Array.from({length:26},(_,i)=>'2024-01-'+String(i+1).padStart(2,'0'));
 const values=Object.fromEntries(days.map((k,i)=>[k,i+1]));
 const sample={days,values};
 const a=replayAt(sample,[],days[19]);
 assert.equal(a.length,3);
 assert.ok(a.includes('威廉·欧奈尔'));
 assert.ok(a.includes('杰西·利弗莫尔'));
 assert.ok(a.includes('乔治·索罗斯'));
 values[days[20]]=1;
 assert.deepEqual(replayAt(sample,[{d:days[21],pe:1}],days[19]),a);
 const prices={days:['2024-01-02','2024-01-03','2024-02-02'],values:{'2024-01-02':50,'2024-01-03':10,'2024-02-02':12}};
 assert.equal(outcome(prices,prices,'2024-01-02',1,'2024-01-07').status,'pending');
 assert.equal(outcome(prices,prices,'2024-01-02',1,'2024-02-02').change,0.2);
 assert.equal(outcome({days:[],values:{}},prices,'2024-01-02',1,'2024-02-02').status,'missing');
});

test('editions and work ratings stay distinct, all four-stage guides available',()=>{
 assert.equal(api.isbnOf('7-115-25369-2'),'9787115253699');
 assert.equal(api.isbnOf('9787115253690'),'');
 const a={key:'9787115253699',title:'聪明的投资者',ratings:[{source:'NeoDB'}]};
 const b={...a,ratings:[{source:'Open Library'}]};
 const rows=api.editions([a,b,{...b,key:'9787115413598'}]);
 assert.equal(rows.length,2);assert.equal(rows[0].ratings.length,2);
 assert.equal(rows[1].ratings.length,1);
 assert.equal(api.BOOKS.filter(b=>api.guide[b.id]).length,24);
});

test('buildFinancialOneLiner produces accurate plain-Chinese tone and tags',()=>{
 const good = api.buildFinancialOneLiner({
  financials:[{report_date:'2026-09-30',period:'2026三季报',revenue_yi:1200,revenue_yoy:0.18,profit_yi:600,profit_yoy:0.22,roe:0.22,gross_margin:0.85,net_margin:0.5,debt_ratio:0.22,eps:50,bps:200}],
  annRoe:0.29, ncoToProfit:1.12, deductRatio:0.99, isFinancial:false, dangerCount:0, ttmDivYield:0.032,
 });
 assert.equal(good.tone,'good');
 assert.match(good.sentence,/双双高增/);
 assert.match(good.sentence,/收回 1\.12 元现金/);
 assert.match(good.sentence,/负债率仅 22\.0%/);

 const warn = api.buildFinancialOneLiner({
  financials:[{report_date:'2026-06-30',period:'2026中报',revenue_yi:50,revenue_yoy:-0.12,profit_yi:2,profit_yoy:-0.45,roe:0.02,gross_margin:0.2,net_margin:0.04,debt_ratio:0.78,eps:0.1,bps:5}],
  annRoe:0.04, ncoToProfit:0.35, deductRatio:0.5, isFinancial:false, dangerCount:2,
 });
 assert.equal(warn.tone,'warn');
 assert.match(warn.sentence,/同步下滑/);
 assert.match(warn.sentence,/纸面富贵/);
 assert.match(warn.sentence,/资产负债率偏高/);
});
