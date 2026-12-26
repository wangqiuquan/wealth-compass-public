import {build} from 'esbuild';
const compiled=await build({entryPoints:['src/services/research.ts'],bundle:true,write:false,format:'esm'});
export const {RULE,evaluateFacts,interpret,styles}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'));

export function review(item,style='balanced'){
  const d=evaluateFacts(item,style);
  const lenses=interpret(item,d).map(v=>[v.id,v.score]);
  return {score:d.score,coverage:d.coverage,why:d.why,risks:d.risks,label:d.label,lenses};
}

export const MAX_MISSING_DAYS = 5;

// A run id denotes the source observation slot, not the time of a retry.
export function record(previous,batch,at,rows,markets,style='balanced'){
  const state=structuredClone(previous);
  const key=RULE+'/'+style;
  const book=state[key]??={active:{},last:''};
  const events=[];
  if(batch<=book.last) return {state,events};
  book.last=batch;
  const day=at.slice(0,10);
  const next=new Map(rows.map(x=>[x.id,x]));
  for(const id of new Set([...Object.keys(book.active),...next.keys()])){
    const before=book.active[id];
    const market=id.split('.')[1];
    if(!markets.has(market)) continue;
    const item=next.get(id);
    if(!item || item.missing){
      if(!before) continue;
      if(before.lastMissingDay!==day){
        before.missingDays=(before.missingDays||0)+1;
        before.lastMissingDay=day;
      }
      if(before.missingDays>=MAX_MISSING_DAYS){
        delete book.active[id];
        events.push({episode:before.episode,event:'exit',batch,at,id,style,rule:RULE,
          inputs:{id,date:day,price:before.lastPrice??null,name:before.name??id},
          opinion:null,
          reason:`连续 ${MAX_MISSING_DAYS} 个交易日缺失（可能停牌退市或调出观察范围），自动退出`});
      }
      continue;
    }
    const selected=item.selected;
    if(!selected&&!before) continue;
    if(before){
      before.missingDays=0;
      delete before.lastMissingDay;
    }
    const snapshot=review(item,style);
    if(snapshot.score===null && !item.ineligible) continue;
    const event=selected?before?'change':'enter':'exit';
    const episode=before?.episode??[key,id,batch].join('/');
    const signature=JSON.stringify([snapshot?.label,snapshot?.risks,item?.reportDate,snapshot?.lenses.map(([,n])=>n==null?null:n>=65?1:n<40?-1:0)]);
    if(event==='change' && before.signature===signature && Math.abs(before.score-snapshot.score)<5){
      before.lastPrice=item.price;
      continue;
    }
    if(selected) book.active[id]={episode,score:snapshot.score,signature,lastPrice:item.price,name:item.name,missingDays:0};
    else delete book.active[id];
    events.push({episode,event,batch,at,id,style,rule:RULE,inputs:item,opinion:snapshot,
      reason:selected?snapshot.why:item.ineligible?'市盈率转负，退出正 PE 比较范围':'本轮未达到筛选条件或退出前列'});
  }
  return {state,events};
}
