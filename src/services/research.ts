import type { MasterStylePref } from '../types';

export const RULE = 'evidence-1.2';
export const styles = ['balanced','value','growth','momentum'] as const;
const weights = {
  balanced:[24,17,23,15,11,10], value:[25,8,32,22,4,9],
  growth:[24,32,18,13,8,5], momentum:[12,15,10,10,43,10],
};
type Value = number | null | undefined;
export type Facts = {
  price:number; pe?:Value; pb?:Value; rank?:Value; rankType?:string;
  roe?:Value; sales?:Value; profit?:Value; debt?:Value; cash?:Value;
  ma20?:Value; vol?:Value; change?:Value; cycle?:Value; premium?:Value; etf?:boolean;
  financial?:boolean; sector?:string; reportDate?:string; date?:string;
};
const valid=(x:Value):x is number=>x!=null && Number.isFinite(x);
const pct=(x:Value)=>valid(x)?(100*x).toFixed(1)+'%':'缺数据';
const cap=(x:number)=>Math.round(Math.max(0,Math.min(100,x)));
function mean(...xs:Value[]) {
  const vals=xs.filter(valid);
  return vals.length?cap(vals.reduce((a,b)=>a+b,0)/vals.length):null;
}
function wmean(items:[Value,number][]):number|null {
  let num=0, den=0;
  for(const [v,w] of items){ if(valid(v)&&w>0){ num+=v*w; den+=w; } }
  return den>0?cap(num/den):null;
}
export function evaluateFacts(f:Facts, style:MasterStylePref='balanced'){
  const financial=f.financial ?? /银行|保险|证券|金融/.test(f.sector||'');
  const rank=valid(f.rank)&&f.rank>=0&&f.rank<=1?f.rank:null;
  const quality=f.etf?null:valid(f.roe)?cap(f.roe*400):null;
  const growth=f.etf?null:mean(...[f.sales,f.profit].map(x=>valid(x)?cap(50+x*140):null));
  const valuation=rank===null?null:cap(100*(1-rank));
  const safety=f.etf?(valid(f.premium)?cap(100-Math.abs(f.premium)*3000):null):financial?null:
    mean(valid(f.debt)?cap(115-100*f.debt):null,valid(f.cash)?cap(60*f.cash):null);
  const trend=valid(f.ma20)&&f.ma20>0&&f.price>0?cap(50+400*(f.price/f.ma20-1)):null;
  const cycle=valid(f.cycle)?cap(100-f.cycle):null;
  const scores=[quality,growth,valuation,safety,trend,cycle];
  const labels=['企业质量','经营成长','估值空间',f.etf?'折溢价风险':'财务安全','市场趋势','周期余量'];
  const active=scores.map((_,i)=>f.etf?i>=2:!(financial&&i===3));
  const axes=scores.map((score,i)=>({name:labels[i],score,weight:weights[style][i]})).filter((_,i)=>active[i]);
  const available=axes.filter(a=>a.score!==null);
  const coverage=Math.round(100*available.length/axes.length);
  const requiresTrend=style==='momentum';
  const enough=f.price>0 && valuation!==null && (!requiresTrend || trend!==null) && (f.etf?safety!==null&&available.length>=3:quality!==null&&available.length>=3);
  const total=available.reduce((s,x)=>s+x.weight,0);
  const score=enough&&total>0?cap(available.reduce((s,x)=>s+x.weight*x.score!,0)/total):null;
  const risks=[
    valid(f.profit)&&f.profit>2?'利润增速异常，核实低基数及非经常收益':null,
    valid(f.sales)&&f.sales<0?'收入同比下降':null,
    valid(f.roe)&&f.roe>0.6?'年化回报异常，核对杠杆和净资产基数':null,
    valid(f.profit)&&f.profit<0?'利润同比收缩':null,
    !financial&&valid(f.cash)&&f.cash<0.7?'经营现金流对利润的支持偏弱':null,
    !financial&&valid(f.debt)&&f.debt>=1?'资产负债率≥100%，存在资不抵债风险':null,
    !financial&&valid(f.debt)&&f.debt>0.7&&f.debt<1?'负债占比高，需核对偿付能力':null,
    valid(f.pb)&&f.pb<=0?'净资产为负或为零，市净率失效':null,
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
    verdicts.push({id:name,name,school,source,score,signals,badge:score===null?'缺数据':score>=65?'证据支持':score<40?'存在疑点':'有待观察',
      tone:score===null?'neutral':score>=65?'bull':score<40?'avoid':'neutral',
      comment:score===null?unknown:score>=65?positive:score<40?negative:'证据有分歧。'+unknown});
  }
  const cashScore = valid(f.cash) ? cap(Math.min(1.5, Math.max(0, f.cash)) * 70) : null;
  const salesScore = valid(f.sales) ? cap(50 + f.sales * 140) : null;
  const volScore = valid(f.vol) ? cap(100 - f.vol * 120) : null;
  const val = [(f.rankType||'估值')+'分位 '+pct(f.rank)];
  const trend = ['现价 '+f.price,'20 日均线 '+(f.ma20?.toFixed(2)??'待核')];

  if(!f.etf){
    const buffettScore = wmean([[d.quality,70],[d.safety,30]]);
    const grahamScore = wmean([[d.valuation,65],[d.safety,35]]);
    const lynchScore = wmean([[d.growth,60],[d.valuation,40]]);
    const duanScore = wmean([[cashScore,45],[d.quality,35],[d.safety,20]]);
    const fisherScore = wmean([[salesScore,45],[d.growth,30],[d.quality,25]]);
    const templetonScore = wmean([[d.valuation,60],[d.cycle,40]]);
    const duanSig = [
      ...(valid(f.cash) ? ['现金利润比 '+f.cash.toFixed(2)] : []),
      '年化 ROE '+pct(f.roe),
    ];
    lens('巴菲特与芒格','竞争优势','伯克希尔 2007 年股东信',buffettScore,['年化 ROE '+pct(f.roe), ...(d.safety!==null?['财务安全 '+d.safety]:[])],'资本回报与财务质量较优，仍需验证品牌、成本优势和再投资回报能否维持。','回报或安全垫偏弱，检查资本投入是否还能创造价值。','核对多年资本回报和杠杆，单期指标不能证明护城河。');
    lens('本杰明·格雷厄姆','安全边际','《聪明的投资者》第 20 章',grahamScore,[...val, ...(d.safety!==null?['财务安全 '+d.safety]:[])],'相对估值较低且安全垫尚可，还需检查资产质量和正常化盈利。','相对估值偏高或安全垫偏薄，盈利下修可能压缩安全边际。','需要保守估算价值，历史低位本身不能证明低估。');
    lens('彼得·林奇','增长与价格','《彼得·林奇的成功投资》',lynchScore,['利润同比 '+pct(f.profit),'收入同比 '+pct(f.sales),...val],'增长与估值匹配度较好，核对是否源于低基数以及价格已反映多少增长。','增长承压或价格偏贵，区分周期低谷与需求流失。','先判断公司类型，再检验增长的持续性。');
    lens('段永平','商业模式与现金流','浙江大学交流访谈（2025）',duanScore,duanSig,'定量代理现金质量与资本回报偏强；企业文化、客户留存与管理层资本配置仍需定性核实。','定量代理现金流或回报偏弱；需警惕利润质量与商业模式稳定性，定性维度仍需核实。','定量代理现金质量与资本回报，企业文化、客户留存与管理层配置仍需定性核实。');
    lens('菲利普·费雪','长期创新成长','《怎样选择成长股》十五要点',fisherScore,['收入同比 '+pct(f.sales),'年化 ROE '+pct(f.roe)],'定量代理营收扩张与盈利质量较强；产品储备、研发转化与客户口碑需进一步调研。','定量代理收入增速或回报偏弱；需核实新产品周期与竞争格局。','定量代理营收扩张与盈利质量，产品储备、研发转化与客户口碑需进一步调研。');
    lens('约翰·邓普顿','逆向比较','邓普顿基金会人物传记',templetonScore,[...val,'市场温度 '+(f.cycle?.toFixed(1)??'待核')],'综合个股估值低位与市场偏冷度赔率较好；跨市场可比估值与悲观预期仍需核实。','估值或市场情绪偏高，逆向安全垫不足；需等待更具性价比的定价。','综合个股估值低位与市场偏冷度；跨市场可比估值与悲观预期仍需核实。');
  }

  const etfNoVal = Boolean(f.etf && d.valuation === null);
  const cycleLabel = f.etf && !valid(f.cycle) ? '非 A 股不套用 A 股温度计' : '市场温度 '+(f.cycle?.toFixed(1)??'待核');
  const marksRaw = wmean([[d.cycle,60],[d.valuation,25],[d.safety,15]]);
  const marksScore = marksRaw === null ? null : etfNoVal ? Math.min(58, marksRaw) : marksRaw;
  const oneilScore = d.trend !== null
    ? (f.etf ? d.trend : wmean([[d.trend,60],[d.growth,40]]))
    : (f.etf ? null : wmean([[d.growth,65],[d.quality,35]]));
  const oneilSig = d.trend !== null
    ? trend
    : f.etf
      ? ['均线待看盘核实', '折溢价 '+pct(f.premium)]
      : ['均线待看盘核实', '利润同比 '+pct(f.profit)];

  const livermoreScore = d.trend !== null
    ? wmean([[d.trend,75],[volScore,25]])
    : (valid(f.change) ? cap(50 + f.change * 400) : null);
  const livermoreSig = d.trend !== null
    ? [...trend, ...(valid(f.vol)?['波动率 '+pct(f.vol)]:[])]
    : [...(valid(f.change)?['当日涨跌 '+pct(f.change)]:[]),'均线待看盘核实'];

  let sorosScore: number | null;
  if (d.trend !== null && d.growth !== null) {
    const base = mean(d.trend, d.growth)!;
    const adj = (d.trend >= 55 && d.growth >= 55) ? 6 : (Math.abs(d.trend - d.growth) >= 25 ? -6 : 0);
    sorosScore = cap(base + adj);
  } else {
    sorosScore = wmean([[d.trend,40],[d.growth,40],[d.cycle,20]]);
  }
  const sorosSig = [
    ...(d.trend !== null ? ['趋势分 '+d.trend] : ['均线待核']),
    ...(!f.etf && d.growth !== null ? ['成长分 '+d.growth] : []),
    cycleLabel,
  ];

  const bogleRaw = f.etf
    ? wmean([[d.safety,45],[d.valuation,35],[d.cycle,20]])
    : wmean([[d.valuation,35],[d.safety,30],[volScore,15],[d.quality,20]]);
  const bogleScore = bogleRaw === null ? null : (f.etf ? (etfNoVal ? Math.min(58, bogleRaw) : bogleRaw) : Math.min(68, bogleRaw));
  const bogleSig = f.etf
    ? ['折溢价 '+pct(f.premium), ...val, ...(etfNoVal ? ['缺指数估值（已降权封顶）'] : [])]
    : ['单一标的集中度折价', ...val];

  lens('霍华德·马克斯','风险周期','《周期》',marksScore,[cycleLabel,...val,...(etfNoVal?['缺指数估值（已降权封顶）']:[])],etfNoVal?'缺少指数估值分位，暂不给高分确认。':'市场热度低且赔率相对有利，仍需检查信用条件和流动性。','情绪或估值偏高，需考虑预期落空的回撤损失。',etfNoVal?'缺少对应指数估值分位，已降权提示；请核对标的自身定价与流动性。':'市场温度只是代理指标，还需观察融资与信用条件。');
  lens('威廉·欧奈尔','量价与趋势','《笑傲股市》',oneilScore,oneilSig,f.etf?'指数基金趋势偏强，仍需关注折溢价与跟踪误差。':d.trend!==null?'趋势与基本面配合偏强，尚需放量突破及行业领先地位确认。':'快照暂缺 20 日均线，仅基于盈利与质量代理；请进看盘核实量价形态。',f.etf?'场内价格趋势偏弱，注意回撤控制。':d.trend!==null?'趋势偏弱，留意突破失败风险。':'盈利动能偏弱，暂缺均线确认量价。',f.etf?'请进看盘核实基金 20 日均线与成交量形态。':d.trend!==null?'均线只表示趋势，需核实量价和相对强度。':'快照暂缺 20 日均线，请进看盘核实趋势和放量情况。');
  lens('杰西·利弗莫尔','关键价格','How to Trade in Stocks',livermoreScore,livermoreSig,d.trend!==null?'短期价格动量占优，需对照突破前区间和后续成交确认。':'快照暂缺 20 日均线，仅作短线涨跌代理，请进看盘核实关键突破位与成交量。',d.trend!==null?'价格位于均线下方或波动过大，警惕破位风险。':'快照暂缺 20 日均线，仅作短线涨跌代理，请进看盘核实关键突破位与成交量。',d.trend!==null?'需对照突破前区间和后续成交，均线变化不足以确认突破。':'快照暂缺 20 日均线，仅作短线涨跌代理，请进看盘核实关键突破位与成交量。');
  lens('乔治·索罗斯','预期反馈','哥伦比亚大学演讲（2010）',sorosScore,sorosSig,f.etf?'价格趋势与市场周期共振，仍需留意资金流向与溢价回落风险。':'定量代理价格趋势与盈利景气度共振向上，融资与预期反馈链仍需跟踪。',f.etf?'价格趋势或市场周期偏弱，留意资金流出引发的负向反馈。':'价格趋势与盈利景气度偏弱或背离，警惕负向反馈。',f.etf?'定量代理价格趋势与市场周期，资金流与溢价预期仍需跟踪。':'定量代理价格趋势与盈利景气度共振，融资与预期反馈链仍需跟踪。');
  lens('约翰·博格','分散与成本','《共同基金常识》',bogleScore,bogleSig,f.etf?'场内折溢价可控且估值/周期尚可，仍需核对跟踪误差与长期费率。':'单一公司存在集中风险（评分封顶 68），建议与低费率宽基 ETF 成本和波动对照。',f.etf?'折溢价偏大或指数估值偏高，留意长期持有成本。':'单一公司存在集中风险（评分封顶 68），波动与估值安全垫需与宽基 ETF 对照。',f.etf?(etfNoVal?'缺少对应指数估值分位，已降权封顶；请重点核对跟踪误差、长期费率与折溢价。':'核对跟踪误差、长期费率和指数集中度，折溢价只是短期成本。'):'单一公司存在集中风险（评分封顶 68），建议与低费率宽基 ETF 成本和波动对照。');
  return verdicts;
}
