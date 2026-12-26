import {useEffect,useState} from 'react';
import {useFeed} from '../services/live';
import {evaluateFacts, interpret, type Facts} from '../services/research';
import {
  fetchValidationSummary,
  formatDrawdownRange,
  formatForwardSettlementNote,
  formatWinRateRange,
  type ValidationSummary,
} from '../services/validationStats';
import type {MasterStylePref, WatchItem} from '../types';

type Pick=Facts & {name:string;id:string;change:number;peGrid:number[]};
export type Quote={price:number;change:number;stamp:string};
type Snapshot={
  at:string;rule:string;asOf?:Record<string,string>;lists:Record<MasterStylePref,Pick[]>;
  markets:Record<string,{total:number;screened:number;halted:number;missing:number;asof:string;noQuote?:number;noReport?:number;noPe?:number;nonPositive?:number}>;
  recent:{id:string;style:string;name:string;event:string;at:string;price:number;episode:string;reason:string}[];
};
const clock=(s:string)=>s.slice(5,16).replace('T',' ');
const events:Record<string,string>={enter:'入选',change:'判断变化',exit:'退出'};

function idToWatchItem(id:string, name:string): WatchItem | null {
  const [code, exch] = id.split('.');
  if (!code || (exch !== 'SH' && exch !== 'SZ')) return null;
  return { code, name, secid: `${exch === 'SH' ? '1' : '0'}.${code}`, exch, isEtf: false };
}
export async function quotes(rows:{id:string}[]){
  const map:Record<string,Quote>={};
  const symbols=rows.map(x=>x.id.split('.')[1].toLowerCase()+x.id.split('.')[0]);
  const res=await fetch('https://qt.gtimg.cn/q='+symbols.join(','),{referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(!res.ok)throw Error('行情请求失败');
  for(const line of new TextDecoder('gb18030').decode(await res.arrayBuffer()).split('\n')){
    const f=line.split('~');
    if(f.length<35||!(+f[3]>0))continue;
    const id=f[2]+'.'+f[0].slice(2,4).toUpperCase();
    const stamp=f[30].replace(/\D/g,'');
    const rawChange=Number(f[32]);
    const change=f[32]!==''&&f[32]!=='-'&&Number.isFinite(rawChange)?rawChange/100:NaN;
    if(stamp.length===14)map[id]={price:+f[3],change,stamp};
  }
  return map;
}

export function Observation({
  style,
  onOpenChart,
  onOpenProChart,
  archiveCodes,
  onSelectArchiveStock,
}:{
  style:MasterStylePref;
  onOpenChart?: (item: WatchItem) => void;
  onOpenProChart?: (item: WatchItem) => void;
  archiveCodes?: Set<string>;
  onSelectArchiveStock?: (code: string) => void;
}){
  const [snap,setSnap]=useState<Snapshot>();
  const [failed,setFailed]=useState(false);
  const [live,setLive]=useState<Record<string,Quote>>({});
  const [focus,setFocus]=useState('');
  const [valSummary,setValSummary]=useState<ValidationSummary|null>(null);
  useEffect(()=>{
    let alive=true;
    fetchValidationSummary().then(s=>{if(alive&&s)setValSummary(s);});
    return ()=>{alive=false;};
  },[]);
  useFeed('scans',60,true,async current=>{
    try{
      const res=await fetch('./data/research/latest.json',{cache:'no-store',referrerPolicy:'no-referrer'});
      if(!res.ok)throw Error();
      const d:Snapshot=await res.json();
      if(current()){setSnap(old=>old&&old.at>d.at?old:d);setFailed(false);}
    }catch{if(current())setFailed(true);return false;}
  },false);
  const rows=snap?.lists[style]??[];
  const target=rows.find(r=>r.id===focus);
  function update(list:Pick[],current:()=>boolean){
    return quotes(list).then(q=>{
      if(current())setLive(old=>{
        const next={...old};
        for(const [id,item] of Object.entries(q))if(!next[id]||next[id].stamp<=item.stamp)next[id]=item;
        return next;
      });
      if(!Object.keys(q).length)return false as const;
    }).catch(()=>false as const);
  }
  useFeed('list/'+style+'/'+snap?.at,45,true,async current=>{if(rows.length)return update(rows,current);},false);
  useFeed('focus/'+target?.id,5,!!target,async current=>{if(target)return update([target],current);},false);
  if(!snap)return <p className="muted-sm">{failed?'动态观察暂缺，常驻档案仍可查阅。':'读取最近扫描…'}</p>;
  const counts=Object.entries(snap.markets);
  const age=Date.now()-Date.parse(snap.at);
  const data=rows.map(x=>{
    const q=live[x.id];
    const minStamp=(snap.asOf?.[x.id.split('.')[1]]??snap.at).slice(0,19).replace(/\D/g,'');
    const use=q && q.stamp.slice(0,8)>=(x.date??'').replace(/-/g,'') && (q.stamp>=minStamp || q.price===x.price);
    const price=use?q.price:x.price;
    const change=use&&q&&Number.isFinite(q.change)?q.change:x.change;
    const pe=x.pe!=null&&Number.isFinite(x.pe)&&x.price>0?x.pe*price/x.price:null;
    const rank=price===x.price||pe===null||!x.peGrid?.length?x.rank:x.peGrid.filter(v=>v<pe).length/x.peGrid.length;
    const f={...x,price,change,pe,rank};
    const d=evaluateFacts(f,style);
    return {x,q:use?q:null,d,f};
  }).sort((a,b)=>(b.d.score??-1)-(a.d.score??-1));
  const selected=data.find(r=>r.x.id===focus)??data[0];
  return <section className="editorial-section obs">
    <div className="section-head"><h2 className="section-title">圆桌动态观察</h2>
      <span className="muted-sm">{failed?'更新失败 · ':age>25*60000?'历史快照 · ':''}最近扫描 {clock(snap.at)} 北京时间</span></div>
    <p className="muted-sm">盘中约每 15 分钟扫描 · 候选报价约 45 秒刷新 · 价格变化按上次横向 PE 分布估算。研究样本仅供比较。</p>
    <div className="obs-cred-strip mono">
      <strong>实证提示：</strong>
      仅作研究初筛（历史回放 12M 跑赢基准胜率 {formatWinRateRange(valSummary)}，平均回撤 {formatDrawdownRange(valSummary)}，{formatForwardSettlementNote(valSummary)}，切勿按高分直接跟单）
    </div>
    <details><summary>各市场覆盖与筛选规则</summary>
      {counts.map(([k,v])=><p key={k}>{k} · 行情日 {v.asof||'未知'} · 通过数据检查 {v.screened} / {v.total} · 零成交 {v.halted}{v.noQuote==null?' · 缺数或 PE 不适用 '+v.missing:
        ' · 行情缺失或过期 '+v.noQuote+' · 财报或 ROE 缺失 '+v.noReport+' · PE 缺失或为零 '+v.noPe+' · 负 PE '+v.nonPositive}
        {snap.asOf?.[k]&&<> · 候选筛选于 {clock(snap.asOf[k])}</>}</p>)}
      <p>沪深北与深港通股票。A 股以同行正 PE 排序，同行不足 15 家时用 A 股样本，港股用港股通样本。仅保留经营有据、综合分至少 60 且无已识别风险的样本。A 股最多 8 家，每行业最多 2 家，港股最多 4 家。与单股五年估值分位口径不同。规则 {snap.rule}。</p>
    </details>
    <div className="obs-list">{data.map(({x,d,q,f})=>{
      const watch = idToWatchItem(x.id, x.name);
      const code = x.id.split('.')[0];
      const inArchive = Boolean(archiveCodes?.has(code));
      const isSel = selected?.x.id === x.id;
      return <div key={x.id} className={`obs-card ${isSel?'is-selected':''}`}>
        <button type="button" className="obs-card-body" aria-pressed={isSel} onClick={()=>setFocus(x.id)}>
          <strong>{x.name} · {d.score??'—'}</strong>
          <small>{x.id} · {f.price} {x.id.endsWith('.HK')?'HKD':'CNY'}</small>
          <small>{q?'报价 '+q.stamp.slice(4).replace(/(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)/,'$1-$2 $3:$4:$5'):'扫描价 '+x.date}</small>
        </button>
        <div className="obs-card-actions">
          {watch && onOpenChart && <button type="button" className="obs-mini-btn is-ink" onClick={()=>onOpenChart(watch)}>看盘</button>}
          {watch && onOpenProChart && <button type="button" className="obs-mini-btn" onClick={()=>onOpenProChart(watch)}>专业</button>}
          {!watch && inArchive && onSelectArchiveStock && <button type="button" className="obs-mini-btn" onClick={()=>onSelectArchiveStock(code)}>看档案</button>}
          {!watch && !inArchive && <span className="obs-mini-muted">{x.id.endsWith('.HK')?'港股':'北交'} · 仅报价</span>}
        </div>
      </div>;
    })}</div>
    {selected?<><div className="obs-selected-head">
        <p><strong>{selected.x.name} · {selected.d.label}</strong>　{selected.d.why} · 财报 {selected.f.reportDate} · 指标覆盖 {selected.d.coverage}%</p>
        {(() => {
          const w = idToWatchItem(selected.x.id, selected.x.name);
          const scode = selected.x.id.split('.')[0];
          if (w && (onOpenChart || onOpenProChart)) {
            return <div className="obs-head-btns">
              {onOpenChart && <button type="button" className="obs-mini-btn is-ink" onClick={()=>onOpenChart(w)}>进入看盘 →</button>}
              {onOpenProChart && <button type="button" className="obs-mini-btn" onClick={()=>onOpenProChart(w)}>专业看盘 →</button>}
            </div>;
          }
          if (archiveCodes?.has(scode) && onSelectArchiveStock) {
            return <button type="button" className="obs-mini-btn" onClick={()=>onSelectArchiveStock(scode)}>查看档案 →</button>;
          }
          return null;
        })()}
      </div>
      <details open><summary>各流派判断与待核实问题</summary>
      {interpret(selected.f,selected.d).map(v=><p key={v.id}><strong>{v.name} · {v.badge}{v.score!==null?` · ${v.score}分`:''}</strong>　{v.comment} <small>{v.source}</small></p>)}</details></>:<p>本轮没有符合条件的候选公司。</p>}
    <details><summary>最近的入选、变化和退出</summary>
    {snap.recent.filter(x=>x.style===style).slice(0,20).map(x=>{
      const rw = idToWatchItem(x.id, x.name);
      return <p key={`${x.style}-${x.episode}-${x.event}-${x.at}`} className="obs-recent-row">
        <span>{clock(x.at)} · {x.name} · {events[x.event]} · {x.price}　{x.reason}</span>
        {rw && onOpenChart && <button type="button" className="obs-inline-jump" onClick={()=>onOpenChart(rw)}>看盘 →</button>}
      </p>;
    })}</details>
  </section>;
}
