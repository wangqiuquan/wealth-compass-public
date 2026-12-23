import type { MasterStylePref } from '../types';

export const RULE = 'evidence-1.1';
export const styles = ['balanced','value','growth','momentum'] as const;
const weights = {
  balanced:[24,17,23,15,11,10], value:[25,8,32,22,4,9],
  growth:[24,32,18,13,8,5], momentum:[12,15,10,10,43,10],
};
type Value = number | null | undefined;
export type Facts = {
  price:number; pe?:Value; pb?:Value; rank?:Value; rankType?:string;
  roe?:Value; sales?:Value; profit?:Value; debt?:Value; cash?:Value;
  ma20?:Value; vol?:Value; cycle?:Value; premium?:Value; etf?:boolean;
  financial?:boolean; sector?:string; reportDate?:string; date?:string;
};
const valid=(x:Value):x is number=>x!=null && Number.isFinite(x);
const pct=(x:Value)=>valid(x)?(100*x).toFixed(1)+'%':'缺数据';
const cap=(x:number)=>Math.round(Math.max(0,Math.min(100,x)));
function mean(...xs:Value[]) {
  const vals=xs.filter(valid);
  return vals.length?cap(vals.reduce((a,b)=>a+b,0)/vals.length):null;
}
export function evaluateFacts(f:Facts, style:MasterStylePref='balanced'){
  const financial=f.financial ?? /银行|保险|证券|金融/.test(f.sector||'');
  const rank=valid(f.rank)&&f.rank>=0&&f.rank<=1?f.rank:null;
  const quality=f.etf?null:valid(f.roe)?cap(f.roe*400):null;
  const growth=f.etf?null:mean(...[f.sales,f.profit].map(x=>valid(x)?cap(50+x*140):null));
  const valuation=rank===null?null:cap(100*(1-rank));
  const safety=f.etf?(valid(f.premium)?cap(100-Math.abs(f.premium)*3000):null):financial?null:
    mean(valid(f.debt)?115-100*f.debt:null,valid(f.cash)?60*f.cash:null);
  const trend=valid(f.ma20)&&f.ma20>0&&f.price>0?cap(50+400*(f.price/f.ma20-1)):null;
  const cycle=valid(f.cycle)?cap(100-f.cycle):null;
  const scores=[quality,growth,valuation,safety,trend,cycle];
  const labels=['企业质量','经营成长','估值空间',f.etf?'折溢价风险':'财务安全','市场趋势','周期余量'];
  const active=scores.map((_,i)=>f.etf?i>=2:!(financial&&i===3));
  const axes=scores.map((score,i)=>({name:labels[i],score,weight:weights[style][i]})).filter((_,i)=>active[i]);
  const available=axes.filter(a=>a.score!==null);
  const coverage=Math.round(100*available.length/axes.length);
  const enough=f.price>0 && valuation!==null && (f.etf?safety!==null&&available.length>=3:quality!==null&&available.length>=3);
  const total=available.reduce((s,x)=>s+x.weight,0);
  const score=enough?cap(available.reduce((s,x)=>s+x.weight*x.score!,0)/total):null;
  const risks=[
    valid(f.profit)&&f.profit>2?'利润增速异常，核实低基数及非经常收益':null,
    valid(f.sales)&&f.sales<0?'收入同比下降':null,
    valid(f.roe)&&f.roe>0.6?'年化回报异常，核对杠杆和净资产基数':null,
    valid(f.profit)&&f.profit<0?'利润同比收缩':null,
    !financial&&valid(f.cash)&&f.cash<0.7?'经营现金流对利润的支持偏弱':null,
    !financial&&valid(f.debt)&&f.debt>0.7?'负债占比高，需核对偿付能力':null,
    valid(f.premium)&&Math.abs(f.premium)>0.015?'场内价格偏离估值':null,
    valid(f.vol)&&f.vol>0.4?'近期波动较大':null,
    valid(f.pe)&&f.pe<=0?'盈利为负或接近零，市盈率失效':null,
  ].filter((x):x is string=>!!x);
  const tag=(x:Value)=>!valid(x)?'待核实':x>=70?'较强':x<40?'承压':'居中';
  const tone=score===null?'neutral':risks.length||score<40?'avoid':score>=70?'bull':score>=55?'lean':'neutral';
  const label=score===null?'证据不足':risks.length?'风险待核':score>=70?'多维较强':score>=55?'部分支持':score<40?'多项承压':'证据分化';
  const why=[
    ...(f.etf?['折溢价 '+pct(f.premium)]:['经营质量'+tag(quality)+'（年化 ROE '+pct(f.roe)+'）']),
    (f.rankType||'估值')+'分位 '+pct(rank),
    trend!==null?'价格'+(f.price>=f.ma20!?'高于或持平':'低于')+'20 日均线':'趋势待核',
    ...risks
  ].join(' · ');
  return {score,coverage,axes,risks,label,tone,why,quality,growth,valuation,safety,trend,cycle,rule:RULE};
}

// A lens interprets already counted data. Its commentary never adds votes to the composite.
export function interpret(f:Facts, d:ReturnType<typeof evaluateFacts>){
  const verdicts:{id:string;name:string;school:string;score:number|null;badge:string;tone:'neutral'|'avoid'|'bull'|'lean';signals:string[];comment:string;source:string}[]=[];
  function lens(name:string,school:string,source:string,score:number|null,signals:string[],positive:string,negative:string,unknown:string){
    verdicts.push({id:name,name,school,source,score,signals,badge:score===null?'不计分':score>=65?'证据支持':score<40?'存在疑点':'有待观察',
      tone:score===null?'neutral':score>=65?'bull':score<40?'avoid':'neutral',
      comment:score===null?unknown:score>=65?positive:score<40?negative:'证据有分歧。'+unknown});
  }
  const val=[(f.rankType||'估值')+'分位 '+pct(f.rank)];
  const trend=['现价 '+f.price,'20 日均线 '+(f.ma20?.toFixed(2)??'待核')];
  if(!f.etf){
    lens('巴菲特与芒格','竞争优势','伯克希尔 2007 年股东信',d.quality,['年化 ROE '+pct(f.roe)],'资本回报较高，需验证品牌、成本优势和再投资回报能否维持。','回报偏弱，检查资本投入是否还能创造价值。','核对多年资本回报和杠杆，单期指标不能证明护城河。');
    lens('本杰明·格雷厄姆','安全边际','《聪明的投资者》第 20 章',d.valuation,val,'相对估值较低，还需检查资产质量和正常化盈利。','相对估值偏高，盈利下修可能进一步压缩安全边际。','需要保守估算价值，历史低位本身不能证明低估。');
    lens('彼得·林奇','增长与价格','《彼得·林奇的成功投资》',d.growth,['利润同比 '+pct(f.profit),'收入同比 '+pct(f.sales)],'增长较快，核对是否源于低基数以及价格已反映多少增长。','增长承压，区分周期低谷与需求流失。','先判断公司类型，再检验增长的持续性。');
    lens('段永平','商业模式','浙江大学交流访谈（2025）',null,['现金利润比 '+(f.cash?.toFixed(2)??'待核')],'','','现金数据只能提供线索。需补充客户留存、管理层资本配置及企业文化的证据。');
    lens('菲利普·费雪','长期创新','《怎样选择成长股》十五要点',null,['收入同比 '+pct(f.sales)],'','','需从产品储备、研发产出和客户访谈验证下一阶段增长。');
    lens('约翰·邓普顿','逆向比较','邓普顿基金会人物传记',null,val,'','','缺少跨市场可比价格和预期证据，无法判断是否过度悲观。');
  }
  lens('霍华德·马克斯','风险周期','《周期》',d.cycle,['市场温度 '+(f.cycle?.toFixed(1)??'待核')],'市场热度低，仍需检查信用条件和流动性。','情绪高涨，需考虑预期落空的损失。','市场温度只是代理指标，还需观察融资条件。');
  lens('威廉·欧奈尔','量价与趋势','《笑傲股市》',d.trend,trend,'趋势偏强，尚需放量、盈利及行业领先地位确认。','趋势偏弱，留意突破失败风险。','均线只表示趋势，需核实量价和相对强度。');
  lens('杰西·利弗莫尔','关键价格','How to Trade in Stocks',null,trend,'','','需对照突破前区间和后续成交，均线变化不足以确认突破。');
  lens('乔治·索罗斯','预期反馈','哥伦比亚大学演讲（2010）',null,[],'','','价格变化能否影响融资，进而改变经营预期？缺少反馈链证据时保留判断。');
  lens('约翰·博格','分散与成本','《共同基金常识》',null,f.etf?['折溢价 '+pct(f.premium)]:[],'','',f.etf?'核对跟踪误差、长期费率和指数集中度，折溢价只是短期成本。':'单一公司有集中风险，可与分散持有同类指数的成本和风险比较。');
  return verdicts;
}
