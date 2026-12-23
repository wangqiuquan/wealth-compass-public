export type Rating={source:'NeoDB'|'Open Library';score:number|null;count:number;scale:5|10;url:string;scope:'版本'|'作品';asof:string};
export type Edition={key:string;title:string;author:string;publisher:string;year:string;isbn:string;translator:string;work:string;douban?:string;ratings:Rating[]};
export type Personal={book?:Edition;stars?:number;note?:string;status?:'want'|'reading'|'done'};
export const douban=(q:string)=>'https://search.douban.com/book/subject_search?search_text='+encodeURIComponent(q);
export function isbnOf(q:string) {
  const v=q.replace(/[\s-]/g,'').toUpperCase();
  if(/^97[89]\d{10}$/.test(v)&&[...v].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)%10===0)return v;
  if(/^\d{9}[\dX]$/.test(v)&&[...v].reduce((a,c,i)=>a+(c==='X'?10:Number(c))*(10-i),0)%11===0){
    const stem='978'+v.slice(0,9);
    return stem+((10-[...stem].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)%10)%10);
  }
  return '';
}
const asText=(v:unknown)=>Array.isArray(v)?v.join('、'):typeof v==='string'?v:'';
const asof=()=>new Date().toLocaleDateString('zh-CN');
async function json(url:string,signal:AbortSignal){
  const r=await fetch(url,{signal,referrerPolicy:'no-referrer'});
  if(!r.ok)throw Error(String(r.status));
  return r.json();
}
export async function neo(q:string,signal:AbortSignal):Promise<Edition[]>{
  const r=await json('https://neodb.social/api/catalog/search?category=book&query='+encodeURIComponent(isbnOf(q)||q),signal);
  const books:Edition[]=[];
  for(const x of r.data){
    if(x.category!=='book'||!x.display_title||!x.uuid)continue;
    const isbn=isbnOf(x.isbn||'');
    if(isbnOf(q)&&isbnOf(q)!==isbn)continue;
    const url='https://neodb.social/book/'+encodeURIComponent(x.uuid);
    books.push({title:x.display_title,author:asText(x.author),translator:asText(x.translator),publisher:asText(x.publisher),year:x.release_date||'',
      isbn,key:isbn||'neo-'+x.uuid,work:'neo-'+(x.parent_uuid||x.uuid),
      douban:x.external_resources?.find((r:{url:string})=>/^https:\/\/book\.douban\.com\/subject\/\d+\/?$/.test(r.url))?.url,
      ratings:[{url,source:'NeoDB',score:x.rating??null,count:x.rating_count||0,scale:10,scope:'版本',asof:asof()}]});
  }
  return books;
}
let last=0;
export async function library(q:string,signal:AbortSignal):Promise<Edition[]>{
  const now=Date.now(),pause=Math.max(0,last+1100-now);
  last=now+pause;
  if(pause)await new Promise(r=>setTimeout(r,pause));
  const isbn=isbnOf(q);
  const query=q.replace(/[^\p{L}\p{N}\s]/gu,' ').trim();
  if(!query)return [];
  const params=new URLSearchParams({q:isbn||('title:('+query+') OR author:('+query+')'),limit:'10',lang:'zh',
    fields:'key,title,author_name,ratings_average,ratings_count,editions,editions.key,editions.title,editions.isbn,editions.publisher,editions.publish_year'});
  const r=await json('https://openlibrary.org/search.json?'+params,signal);
  const books:Edition[]=[];
  for(const x of r.docs){
    const e=x.editions?.docs?.[0];
    if(!x.title||!x.key)continue;
    const ids=(e?.isbn??[]).map(isbnOf).filter(Boolean);
    if(isbn&&!ids.includes(isbn))continue;
    const id=isbn||ids[0]||'';
    books.push({title:e?.title||x.title,author:asText(x.author_name),translator:'',publisher:asText(e?.publisher),
      year:String(e?.publish_year?.[0]||''),isbn:id,key:id||'ol-'+(e?.key??x.key),work:'ol-'+x.key,
      ratings:[{url:'https://openlibrary.org'+x.key,source:'Open Library',score:x.ratings_average??null,count:x.ratings_count||0,scale:5,scope:'作品',asof:asof()}]});
  }
  return books;
}
export function editions(rows:Edition[]){
  const m=new Map<string,Edition>();
  for(const row of rows){
    const old=m.get(row.key);
    if(!old)m.set(row.key,{...row,ratings:[...row.ratings]});
    else{
      if(!old.author)old.author=row.author;
      if(!old.publisher)old.publisher=row.publisher;
      if(!old.year)old.year=row.year;
      for(const r of row.ratings)if(!old.ratings.some(t=>t.source===r.source))old.ratings.push(r);
    }
  }
  return [...m.values()];
}
