import {useEffect,useState} from 'react';
type Trial={months:number;count:number;pending:number;missing:number;avg:number|null;wins:number;dd:number|null;
  worst?:{name:string;date:string;excess:number;benchmark:string}};
type Group={title:string;missingScore?:number;data:Trial[]};
type Report={cutoff:string;rule:string;covered:number;history:number;tracking:number;groups:Group[];byKind:Group[];byLens:Group[];
  examples:{name:string;date:string;check:{period:string;prior:number;profit:number}}[]};
const percent=(n:number|null)=>n==null?'—':(n*100).toFixed(1)+'%';
export function Validation(){
  const [type,setType]=useState<'groups'|'byKind'|'byLens'>('byKind');
  const [data,setData]=useState<Report>();
  const [open,setOpen]=useState(false);
  const [failed,setFailed]=useState(false);
  const [months,setMonths]=useState(3);
  useEffect(()=>{
    if(!open)return;
    const ctrl=new AbortController();
    fetch('./data/research/validation.json',{cache:'no-cache',signal:ctrl.signal,referrerPolicy:'no-referrer'})
      .then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.json();})
      .then(d=>{if(!ctrl.signal.aborted){setData(d);setFailed(false);}})
      .catch(()=>{if(!ctrl.signal.aborted)setFailed(true);});
    return ()=>ctrl.abort();
  },[open]);
  return <details className="obs editorial-section" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary><strong>查看历史模拟与持续复盘</strong></summary>
    {failed&&<p>复盘记录读取失败，可重新展开。</p>}
    {data&&<>
      <div className="text-tabs">{(['byKind','byLens','groups'] as const).map((key,i)=>
        <button type="button" key={key} className={'text-tab '+(type===key?'active':'')} onClick={()=>setType(key)}>
          {['上线后跟踪','流派跟踪','历史模拟'][i]}</button>)}</div>
      <p className="muted-sm">{data.cutoff} · {data.rule} · {type==='groups'?
        '当前精选库有 '+data.covered+' 家可回放，合计 '+data.history+' 条观察。按历史采样日复算单项指标，由低于 65 分变为至少 65 分或首次达标时记录。模拟有选样偏差，无法还原原始财报的指标不参与。':
        '归档 '+data.tracking+' 条，含各风格和弃权。只统计有综合分的记录，流派页仅比较每日档案中指标达到 65 分的观点。各组可能重叠。'}</p>
      <div className="text-tabs">{[1,3,6,12,36].map(n=><button type="button" key={n} className={'text-tab '+(n===months?'active':'')} onClick={()=>setMonths(n)}>{n} 个月</button>)}</div>
      {data[type].map(g=>{
        const t=g.data.find(x=>x.months===months);
        if(!t)return <p key={g.title}><strong>{g.title}</strong>　暂无 {months} 个月周期统计</p>;
        return <p key={g.title}><strong>{g.title}</strong>　到期 {t.count} · 未到期 {t.pending} · 缺数 {t.missing} {g.missingScore?'· 未评分 '+g.missingScore:''}
          {t.count>0?<><br/>跑赢基准 {t.wins}/{t.count} · 平均超额 {percent(t.avg)} · 平均最大回撤 {percent(t.dd)}
          {t.worst&&<><br/>最低相对表现　{t.worst.name} · {t.worst.date} · 对照 {t.worst.benchmark}　{percent(t.worst.excess)}</>}</>:' · 等待可验证结果'}</p>;
      })}
      {type!=='groups'&&data.examples.map((x,idx)=><p key={`${x.name}-${x.date}-${x.check.period}-${idx}`}>{x.name} · 利润同比从 {percent(x.check.prior)} 到 {percent(x.check.profit)}（{x.check.period}）</p>)}
      <p className="muted-sm">从记录日后首个共同交易日收盘起算。A 股用后复权价对照沪深 300，港股用价格对照恒生指数，ETF 对照对应指数。复权与价格指数的分红口径有差异。未计费用与滑点。重叠样本不独立，仅用于观察规则表现，不能推算未来胜率。</p>
    </>}
  </details>;
}
