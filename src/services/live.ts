import { useEffect, useRef, useState } from 'react';
import type { KlineBar, LiveQuote } from './eastmoney';

export function inSession(now = Date.now()) {
  const cn = new Date(now + 8 * 3600000);
  const minutes = cn.getUTCHours() * 60 + cn.getUTCMinutes();
  return cn.getUTCDay() % 6 !== 0 &&
    ((minutes >= 555 && minutes <= 692) || (minutes >= 780 && minutes <= 902));
}

// One in-flight request per subscription. Always take an initial sample, including after hours.
export function useFeed(key: string, seconds: number, enabled: boolean,
  load: (current: () => boolean, signal: AbortSignal) => Promise<void | false>, marketOnly = true) {
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    let live = true, busy = false;
    let timer: number;
    let failures = 0;
    const ctrl = new AbortController();
    const isCurrent = () => live && !ctrl.signal.aborted;
    const run = async (force: boolean) => {
      if (!isCurrent() || busy) return;
      window.clearTimeout(timer);
      const active = !marketOnly || inSession();
      const start = Date.now();
      if (force || (active && !document.hidden)) {
        busy = true;
        try { failures = (await latest.current(isCurrent, ctrl.signal)) === false ? failures+1 : 0; }
        catch (err) {
          if ((err as { name?: string })?.name === 'AbortError' || ctrl.signal.aborted) {
            return;
          }
          failures++;
          if (live) console.warn('更新失败', err);
        }
        finally { busy = false; }
      }
      if (isCurrent() && enabled && !document.hidden) {
        timer = window.setTimeout(() => void run(false),
          active ? Math.max(1000, seconds * 1000 * 2**Math.min(failures,3) - (Date.now() - start)) : 30000);
      }
    };
    const resume = () => {
      if (enabled && !document.hidden) void run(true);
    };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    void run(true);
    return () => {
      live = false;
      ctrl.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
    };
  }, [key, seconds, enabled, marketOnly]);
}

export function useAutoRefresh() {
  const [auto, setAuto] = useState(() => {
    try { return sessionStorage.getItem('mingjing.live') !== 'off'; } catch { return true; }
  });
  function toggle() {
    try { sessionStorage.setItem('mingjing.live', auto ? 'off' : 'on'); } catch { /* private mode */ }
    setAuto(!auto);
  }
  return [auto, toggle] as const;
}

export function quoteStatus(q: LiveQuote | null, auto: boolean, failed: boolean) {
  if (!q) return failed ? '报价暂缺' : '读取中';
  const stamp = q.tradeStamp;
  const time = stamp ? stamp.slice(8,10)+':'+stamp.slice(10,12)+':'+stamp.slice(12) : '';
  const date = stamp ? stamp.slice(0,4)+'-'+stamp.slice(4,6)+'-'+stamp.slice(6,8) : '';
  const age = stamp ? Math.floor((Date.now()-Date.parse(date+'T'+time+'+08:00'))/1000) : NaN;
  const label = failed ? '更新失败 · 保留上次' : !auto ? '已暂停' : !inSession() ? '休市' :
    !Number.isFinite(age) ? '行情时间未知' : age > 30 ? '行情滞后' : '自动更新';
  return label + (date ? ' · '+date.slice(5)+' '+time : ' · 读取于 '+q.updatedAt) +
    (auto && !failed && inSession() && age >= 0 && age < 3600 ? ' · '+age+'秒前' : '');
}

// Keep the full prefix, replacing the overlapping tail and appending new periods.
export function mergeBars(history: KlineBar[], tail: KlineBar[]) {
  if (!tail.length) return history;
  if (!history.length) return tail;
  if (tail[tail.length-1].time < history[history.length-1].time) return history;
  const prefix = history.filter(b => b.time < tail[0].time);
  const prev = prefix[prefix.length-1]?.close;
  if (prev === undefined) return tail;
  // The first bar of a short refresh window has no predecessor in the response.
  const pctChg = Math.abs(prev)>1e-6 ? (tail[0].close-prev)/Math.abs(prev) : 0;
  return prefix.concat({...tail[0],pctChg},tail.slice(1));
}

// Detect price discrepancy on historical overlapping bars (cross-source switch or overnight ex-dividend).
// Excludes the very latest bar so normal intraday ticks do not trigger full reloads.
export function hasOverlapDrift(history: KlineBar[], tail: KlineBar[], threshold = 0.005): boolean {
  if (!history.length || tail.length < 2) return false;
  const histByTime = new Map<string | number, KlineBar>();
  for (const b of history) histByTime.set(b.time, b);
  for (let i = 0; i < tail.length - 1; i++) {
    const tBar = tail[i];
    const hBar = histByTime.get(tBar.time);
    if (!hBar) continue;
    const base = Math.max(Math.abs(hBar.close), 1e-6);
    if (Math.abs(hBar.close) > 1e-6 && Math.abs(tBar.close - hBar.close) / base > threshold) {
      return true;
    }
  }
  return false;
}

// If history is unavailable, a verified daily quote can still show one unadjusted session.
export function quoteDay(q: LiveQuote | null, tf: string, fqt: number): KlineBar[] {
  if (!q || tf !== '101' || fqt === 2 || !q.tradeDate || !/^\d{8}$/.test(q.tradeDate) ||
    q.volume <= 0 || !(q.low > 0 && q.low <= Math.min(q.open,q.price) && q.high >= Math.max(q.open,q.price))) return [];
  const day = q.tradeDate.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
  return [{time:day,label:day,open:q.open,high:q.high,low:q.low,close:q.price,volume:q.volume,
    amount:q.amountYi*1e8,pctChg:q.changePct}];
}

export function preciseDaily(bars: KlineBar[], q: LiveQuote | null, tf: string, fqt: number) {
  const last = bars[bars.length-1];
  if (!last || !q || tf !== '101' || fqt === 2) return bars;
  const day = quoteDay(q,tf,fqt)[0];
  if (!day || String(last.time) > String(day.time)) return bars;
  if (String(last.time) < String(day.time)) return [...bars,day];
  if (day.volume < last.volume) return bars;
  return [...bars.slice(0,-1), day];
}

export function acceptsQuote(prev: LiveQuote | null, next: LiveQuote) {
  if (!prev || prev.secid !== next.secid) return true;
  if (prev.tradeStamp && (!next.tradeStamp || prev.tradeStamp > next.tradeStamp)) return false;
  return !(prev.tradeDate && prev.tradeDate === next.tradeDate && prev.volume > next.volume);
}

export function analysisStamp(q: LiveQuote | null, report?: string, last?: string) {
  const d = q?.tradeStamp;
  return [
    '行情 ' + (d ? d.slice(4,6)+'-'+d.slice(6,8)+' '+d.slice(8,10)+':'+d.slice(10,12) : '时间待核'),
    '日线 ' + (last || '暂缺'),
    ...(q?.isEtf ? [] : ['财报期末 ' + (report || '暂缺')])
  ].join(' · ');
}
