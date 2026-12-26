import React,{useEffect,useRef,useState} from 'react';
import {neo,library,douban,editions,type Edition,type Personal} from '../services/catalog';
import {guide} from '../data/readingGuide';
import type { BookItem } from '../data/books';
import { isSafeHttpUrl } from '../format';

const key='mingjing.books.personal.v1';
function load():Record<string,Personal>{
  try{return JSON.parse(localStorage.getItem(key)||'{}')||{};}catch{return {};}
}
export function useShelf(){
  const [items,setItems]=useState(load);
  const [error,setError]=useState(false);
  function save(id:string,patch:Personal){
    const next={...items,[id]:{...items[id],...patch}};
    if(!next[id].status&&!next[id].stars&&!next[id].note)delete next[id];
    setItems(next);
    try{localStorage.setItem(key,JSON.stringify(next));setError(false);}catch{setError(true);}
  }
  return {items,save,error};
}
type Shelf=ReturnType<typeof useShelf>;
function Notes({id,shelf,book}:{id:string;shelf:Shelf;book?:Edition}){
  const item=shelf.items[id];
  const save=(patch:Personal)=>shelf.save(id,{book,...patch});
  return <div className="personal-rating">
    {book&&<label>书架 <select value={item?.status||''} onChange={e=>save({status:e.target.value as Personal['status']})}>
      <option value="">未标记</option><option value="want">想读</option><option value="reading">在读</option><option value="done">已读</option>
    </select></label>}
    <label>我的评分 <select value={item?.stars||0} onChange={e=>save({stars:Number(e.target.value)})}>
      <option value={0}>未评分</option>{[1,2,3,4,5].map(n=><option key={n} value={n}>{n} 星</option>)}
    </select></label>
    <textarea rows={2} value={item?.note||''} aria-label="我的读书笔记" placeholder="写一条读书笔记，仅保存在此浏览器" maxLength={3000} onChange={e=>save({note:e.target.value})}/>
    {shelf.error&&<small role="alert">浏览器存储不可用，修改暂存于本页。</small>}
  </div>;
}
export function Reading({b,shelf,search}:{b:BookItem;shelf:Shelf;search:(s:string)=>void}){
  const g=guide[b.id];
  return <details className="reading-note">
    <summary>明镜专业评价与笔记</summary>
    {g?<><p>知识价值 {g[0]} · 实用性 {g[1]} · 经典程度 {g[2]} · 难度 {b.difficulty} · 重读价值 {g[3]}</p>
    <small>明镜编辑判断，各项满分 5。难度只表示阅读门槛。</small>
    <p><b>精读建议</b>　{g[4]}</p><p><b>留意</b>　{g[5]}</p>
    <p>下一本　《{g[6]}》</p></>:<p>明镜暂未评阅</p>}
    <button className="link-arrow" type="button" onClick={()=>search(b.title)}>查找版本与读者评分 →</button>
    <Notes id={b.id} shelf={shelf}/>
  </details>;
}
function Result({b,shelf}:{b:Edition;shelf:Shelf}){
  return <article className="book-ed-card">
    <div>
      <h3 className="book-ed-title">《{b.title}》</h3>
      <p>{[b.author,b.translator&&b.translator+' 译',b.publisher,b.year].filter(Boolean).join(' · ')||'版本待核'}</p>
      {b.isbn&&<small>ISBN {b.isbn}</small>}
      {b.ratings.map(r=><p key={r.source}>{isSafeHttpUrl(r.url)?<a className="link-arrow" target="_blank" rel="noopener noreferrer" href={r.url}>{r.source} · {r.scope}</a>:<span>{r.source} · {r.scope}</span>}
        {r.score==null?'暂无均分':r.score.toFixed(1)+' / '+r.scale} · {r.count} 人 <small>读取于 {r.asof}</small></p>)}
      <p className="muted-sm">明镜暂未评阅此版本</p>
      {(()=>{const dUrl=b.douban||douban(b.isbn||b.title);return isSafeHttpUrl(dUrl)?<a target="_blank" rel="noopener noreferrer" className="link-arrow" href={dUrl}>{b.douban?'豆瓣版本与书评':'去豆瓣核对版本'} ↗</a>:null;})()}
    </div>
    <Notes id={b.key} shelf={shelf} book={b}/>
  </article>;
}

export function Library({query,shelf,request}:{query:string;shelf:Shelf;request:number}){
  const [mode,setMode]=useState<'off'|'search'|'shelf'>('off');
  const [rows,setRows]=useState<Edition[]>([]);
  const [message,setMessage]=useState('');
  const [title,setTitle]=useState('');
  const ref=useRef<HTMLElement>(null);
  const ctrl=useRef<AbortController>();
  const stored=Object.values(shelf.items).flatMap(i=>i.book?[i.book]:[]);
  function find(){
    const q=query.trim();
    if(!q)return;
    ctrl.current?.abort();
    const c=new AbortController();
    ctrl.current=c;
    setMode('search'); setRows([]); setMessage('正在查询 NeoDB 和 Open Library…');setTitle(q);
    const timer=setTimeout(()=>c.abort(),15000);
    const arrived:Edition[][]=[[],[]];
    const sources=[neo,library];
    Promise.allSettled(sources.map(async(fn,i)=>{
      arrived[i]=await fn(q,c.signal);
      if(c===ctrl.current)setRows(editions(arrived.flat()));
    })).then(results=>{
      clearTimeout(timer);
      if(c!==ctrl.current)return;
      const errors=results.flatMap((r,i)=>r.status==='rejected'?[['NeoDB','Open Library'][i]]:[]);
      setMessage(errors.length?errors.join('、')+' 暂不可用，可重试或查阅本地书单。':arrived.flat().length?'':'未找到对应版本，请试试书名、作者或 ISBN。');
    });
  }
  useEffect(()=>()=>{ctrl.current?.abort();ctrl.current=undefined;},[]);
  useEffect(()=>{if(request){find();ref.current?.scrollIntoView({block:'start'});}},[request]);
  const shown=mode==='shelf'?stored:rows;
  const groups=new Map<string,Edition[]>();
  shown.forEach(b=>groups.set(b.work,[...(groups.get(b.work)||[]),b]));
  return <section ref={ref} className="editorial-section library">
    <div className="text-tabs">
      <button type="button" className="text-tab" disabled={!query.trim()} onClick={find}>搜索全品类 ↗</button>
      <button className="text-tab" type="button" onClick={()=>setMode('shelf')}>个人书架 · 外部版本 {stored.length}</button>
      {mode!=='off'&&<button type="button" className="text-tab" onClick={()=>setMode('off')}>收起</button>}
    </div>
    {mode==='off'?<p className="muted-sm">输入时筛选四阶书单，按回车查询外部书目。阅读记录保存在本机。</p>:<>
      {mode==='search'?<p role="status">「{title}」 · {rows.length} 个版本　{message}　{isSafeHttpUrl(douban(title))&&<a className="link-arrow" href={douban(title)} target="_blank" rel="noopener noreferrer">豆瓣搜索 ↗</a>}</p>:
        <p>外部版本 · {(['want','reading','done'] as const).map((s,i)=>['想读','在读','已读'][i]+' '+stored.filter(b=>shelf.items[b.key]?.status===s).length).join(' / ')} · 不影响四阶进度</p>}
      <div className="books-editorial-grid">{[...groups.values()].map(list=><div className="edition-group" key={list[0].work}>
        <Result b={list[0]} shelf={shelf}/>
        {list.length>1&&<details><summary>另有 {list.length-1} 个版本</summary>{list.slice(1).map(b=><Result b={b} key={b.key} shelf={shelf}/>)}</details>}
      </div>)}</div>
    </>}
  </section>;
}
