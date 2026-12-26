import type {
  StockCashflowRow,
  StockDividendRow,
  StockFinancial,
  StockNewsItem,
  StockNoticeItem,
  StockReportItem,
  WatchItem,
} from '../types';

export interface SearchCandidate extends WatchItem {
  typeLabel: string;
}

export interface BookLevel {
  price: number | null
  lots: number | null
}

export interface OrderBook {
  bids: BookLevel[]
  asks: BookLevel[]
  outside: number | null
  inside: number | null
}

export interface LiveQuote {
  book?: OrderBook
  tradeStamp?: string
  navInfo?: EtfNavInfo | null
  tradeDate?: string
  code: string;
  name: string;
  secid: string;
  exch: 'SH' | 'SZ';
  isEtf: boolean;
  decimals: number;
  price: number;
  open: number;
  high: number;
  low: number;
  preClose: number;
  changeAmt: number;
  changePct: number; // decimal e.g. 0.0194 = +1.94%
  volume: number; // lots (手)
  amountYi: number; // 亿元
  turnoverPct: number | null; // %
  volRatio: number | null;
  marketCapYi: number | null; // 亿元
  floatCapYi: number | null; // 亿元
  sector: string;
  peTtm: number | null;
  pbMrq: number | null;
  roe: number | null; // decimal e.g. 0.2447
  source?: 'tencent' | 'eastmoney';
  updatedAt?: string;
}

export interface KlineBar {
  /** YYYY-MM-DD for day/week/month, or Beijing-shifted unix seconds for intraday */
  time: string | number;
  label: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  amount: number;
  pctChg: number; // decimal
}

export interface IntradayResult {
  preClose: number;
  points: { time: number; label: string; price: number; avgPrice: number; volume: number }[];
}

export interface EtfNavInfo {
  nav: number | null;
  estNav: number | null;
  navDate: string;
  estTime: string;
}

export interface ValuationPoint {
  d: string;
  pe: number | null;
  pb: number | null;
  ps: number | null;
  marketCapYi: number | null;
}

let jsonpSeq = 0;

export function jsonpRequest<T>(url: string, callbackParam = 'cb', timeoutMs = 8000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const cbName = `__wc_jsonp_${Date.now()}_${++jsonpSeq}`;
    const sep = url.includes('?') ? '&' : '?';
    const fullUrl = `${url}${sep}${callbackParam}=${cbName}`;
    const script = document.createElement('script');
    script.async = true;
    script.referrerPolicy = 'no-referrer';
    script.src = fullUrl;

    let done = false;
    const win = window as unknown as Record<string, unknown>;
    const cleanup = (timedOut = false) => {
      if (timer) window.clearTimeout(timer);
      script.remove();
      if (timedOut) {
        // Keep a no-op callback briefly so slow responses do not throw a global TypeError.
        win[cbName] = () => {};
        window.setTimeout(() => {
          try {
            delete win[cbName];
          } catch {
            win[cbName] = undefined;
          }
        }, 30000);
        return;
      }
      try {
        delete win[cbName];
      } catch {
        win[cbName] = undefined;
      }
    };

    const timer = window.setTimeout(() => {
      if (done) return;
      done = true;
      cleanup(true);
      reject(new Error('请求超时'));
    }, timeoutMs);

    win[cbName] = (payload: T) => {
      if (done) return;
      done = true;
      cleanup(false);
      resolve(payload);
    };

    script.onerror = () => {
      if (done) return;
      done = true;
      cleanup(false);
      reject(new Error('网络加载失败'));
    };

    document.head.appendChild(script);
  });
}

// Share simultaneous lookups across panes and pause an unavailable history endpoint
// only after consecutive real (non-abort) failures.
let historyRetryAt = 0;
let historyFailCount = 0;
const pending = new Map<string,Promise<unknown>>();
function sharedRequest<T>(key: string, load:()=>Promise<T>): Promise<T> {
  const existing = pending.get(key);
  if (existing) return existing as Promise<T>;
  const request = load().finally(()=>pending.delete(key));
  pending.set(key,request);
  return request;
}

function isAbortError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError');
}

function makeAbortError(): Error {
  try {
    return new DOMException('Aborted', 'AbortError');
  } catch {
    const e = new Error('Aborted');
    e.name = 'AbortError';
    return e;
  }
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 8000, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) throw makeAbortError();
  const historical = url.includes('/fqkline/get?');
  if (historical && Date.now() < historyRetryAt) throw new Error('历史源暂缓重试');
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { cache:'no-store', signal: ctrl.signal, referrerPolicy: 'no-referrer' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = (await resp.json()) as T;
    if (historical) {
      historyFailCount = 0;
      historyRetryAt = 0;
    }
    return data;
  } catch (e) {
    if (signal?.aborted) throw makeAbortError();
    if (historical && !isAbortError(e)) {
      historyFailCount += 1;
      if (historyFailCount >= 3) {
        historyRetryAt = Date.now() + 60000;
      }
    }
    throw e;
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export async function fetchJsonWithFallback<T>(url: string, callbackParam = 'cb'): Promise<T> {
  try {
    return await fetchJsonWithTimeout<T>(url, 8000);
  } catch {
    return jsonpRequest<T>(url, callbackParam, 8000);
  }
}

export function safeNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '' || v === '-') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function detectDecimals(raw: string | undefined, isEtf: boolean): number {
  if (raw && raw.includes('.')) {
    const d = raw.split('.')[1].length;
    if (d >= 2 && d <= 4) return d;
  }
  return isEtf ? 3 : 2;
}

export function inferIsEtf(code: string, name?: string): boolean {
  if (/^(51|56|58|159|50)\d{4}$/.test(code)) return true;
  if (name && /ETF|LOF/i.test(name)) return true;
  return false;
}

export function inferSecid(code: string, exchHint?: string): { exch: 'SH' | 'SZ'; secid: string } {
  const c = code.trim();
  if (exchHint === 'SH' || exchHint === 'SZ') {
    return { exch: exchHint, secid: `${exchHint === 'SH' ? '1' : '0'}.${c}` };
  }
  // Narrow to Shanghai B-share 900xxx so BSE 920xxx is not misclassified as SH.
  const isSh = !c.startsWith('920') && (c.startsWith('6') || c.startsWith('5') || c.startsWith('900'));
  return { exch: isSh ? 'SH' : 'SZ', secid: `${isSh ? '1' : '0'}.${c}` };
}

export function secidToTencentSym(secid: string): string {
  const [mkt, code] = secid.split('.');
  return `${mkt === '1' ? 'sh' : 'sz'}${code}`;
}

function formatReportLabel(isoDate: string): string {
  const y = isoDate.slice(0, 4);
  const md = isoDate.slice(5, 10);
  if (md === '03-31') return `${y}Q1`;
  if (md === '06-30') return `${y}H1`;
  if (md === '09-30') return `${y}Q3`;
  if (md === '12-31') return `${y}年报`;
  return isoDate.slice(0, 7);
}

/** Shift Beijing YYYY-MM-DD HH:MM string to unix seconds displayed as Beijing wall clock in charts */
function parseBeijingTs(dtStr: string): number {
  const m = dtStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}):(\d{2}))?/);
  if (!m) return 0;
  const [, y, mo, d, h = '00', mi = '00'] = m;
  return Math.floor(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi)) / 1000);
}

function formatNowTime(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

function decodeUnicodeEscapes(str: string): string {
  try {
    return str.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  } catch {
    return str;
  }
}

/* ==========================================================================
   1. Search: Tencent Smartbox primary + EastMoney suggest fallback
   ========================================================================== */

// Serialize Tencent Smartbox requests because upstream writes to the single global window.v_hint.
let smartboxQueue: Promise<unknown> = Promise.resolve();

function searchViaTencentSmartbox(query: string): Promise<SearchCandidate[]> {
  const task = () =>
    new Promise<SearchCandidate[]>((resolve) => {
      const win = window as unknown as { v_hint?: string };
      // Clear stale result before injecting the next script.
      win.v_hint = '';

      const script = document.createElement('script');
      script.async = true;
      script.referrerPolicy = 'no-referrer';
      script.src = `https://smartbox.gtimg.cn/s3/?v=2&q=${encodeURIComponent(query)}&t=all&r=${Date.now()}`;
      let done = false;

      const cleanup = () => {
        if (timer) window.clearTimeout(timer);
        script.remove();
      };

      const timer = window.setTimeout(() => {
        if (done) return;
        done = true;
        cleanup();
        resolve([]);
      }, 4500);

      script.onload = () => {
        if (done) return;
        done = true;
        const raw = String(win.v_hint || '');
        win.v_hint = '';
        cleanup();
        if (!raw) {
          resolve([]);
          return;
        }
        const out: SearchCandidate[] = [];
        const seen = new Set<string>();
        for (const row of raw.split('^')) {
          const parts = row.split('~');
          if (parts.length < 5) continue;
          const mkt = parts[0].toLowerCase();
          if (mkt !== 'sh' && mkt !== 'sz') continue;
          const code = parts[1].trim();
          const name = decodeUnicodeEscapes(parts[2].trim());
          const kind = parts[4].trim().toUpperCase();
          if (!/^\d{6}$/.test(code) || !name) continue;
          const isEtf = kind === 'ETF' || kind === 'LOF' || inferIsEtf(code, name);
          const isStock = kind.startsWith('GP-A') || (!isEtf && kind === 'GP');
          if (!isStock && !isEtf) continue;
          const exch: 'SH' | 'SZ' = mkt === 'sh' ? 'SH' : 'SZ';
          const secid = `${exch === 'SH' ? '1' : '0'}.${code}`;
          if (seen.has(secid)) continue;
          seen.add(secid);
          let typeLabel = exch === 'SH' ? '沪A' : '深A';
          if (isEtf) typeLabel = 'ETF';
          else if (code.startsWith('688')) typeLabel = '科创板';
          else if (code.startsWith('300') || code.startsWith('301')) typeLabel = '创业板';
          out.push({ code, name, secid, exch, isEtf, typeLabel });
        }
        resolve(out.slice(0, 10));
      };

      script.onerror = () => {
        if (done) return;
        done = true;
        cleanup();
        resolve([]);
      };

      document.head.appendChild(script);
    });

  const next = smartboxQueue.then(task, task);
  smartboxQueue = next.catch(() => []);
  return next;
}

const VALID_STOCK_TYPES = new Set(['沪A', '深A', '创业板', '科创板']);

async function searchViaEastMoney(query: string): Promise<SearchCandidate[]> {
  const url = `https://searchapi.eastmoney.com/api/suggest/get?input=${encodeURIComponent(query)}&type=14&token=D43BF722C8E33BDC906FB84D85E326E8&count=15`;
  interface SuggestResp {
    QuotationCodeTable?: {
      Data?: { Code?: string; Name?: string; MktNum?: string; SecurityTypeName?: string; QuoteID?: string }[];
    };
  }
  const data = await jsonpRequest<SuggestResp>(url, 'cb', 5500);
  const rows = data.QuotationCodeTable?.Data || [];
  const out: SearchCandidate[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const code = String(r.Code || '').trim();
    const name = String(r.Name || '').trim();
    const mkt = String(r.MktNum || '');
    const stype = String(r.SecurityTypeName || '');
    if (!code || !name || (mkt !== '0' && mkt !== '1')) continue;
    const isStock = VALID_STOCK_TYPES.has(stype);
    const isEtf = stype === '基金' && inferIsEtf(code, name);
    if (!isStock && !isEtf) continue;
    const secid = String(r.QuoteID || `${mkt}.${code}`);
    if (seen.has(secid)) continue;
    seen.add(secid);
    const exch: 'SH' | 'SZ' = mkt === '1' ? 'SH' : 'SZ';
    let typeLabel = stype;
    if (isEtf) typeLabel = 'ETF';
    else if (code.startsWith('688')) typeLabel = '科创板';
    else if (code.startsWith('300') || code.startsWith('301')) typeLabel = '创业板';
    out.push({ code, name, secid, exch, isEtf, typeLabel });
  }
  return out.slice(0, 10);
}

export async function searchAShareAndEtf(query: string): Promise<SearchCandidate[]> {
  const q = query.trim();
  if (!q) return [];
  const primary = await searchViaTencentSmartbox(q);
  if (primary.length > 0) return primary;
  try {
    return await searchViaEastMoney(q);
  } catch {
    return [];
  }
}

/* ==========================================================================
   2. Live Quote: Tencent qt.gtimg.cn primary (GBK decoded) + EastMoney fallback
   ========================================================================== */

const BOOK_FIELDS = 'f19,f20,f17,f18,f15,f16,f13,f14,f11,f12,f31,f32,f33,f34,f35,f36,f37,f38,f39,f40,f49,f161';

function parseBook(
  get: (i: number) => unknown,
  bid: number,
  ask: number,
  step: number,
  div: number,
  outside: number,
  inside: number,
): OrderBook {
  const side = (start: number) =>
    Array.from({ length: 5 }, (_, i) => {
      const index = start + i * step;
      const price = safeNum(get(index));
      const lots = safeNum(get(index + 1));
      return {
        price: price !== null && price > 0 ? price / div : null,
        lots: lots !== null && lots > 0 ? lots : null,
      };
    });
  return { bids: side(bid), asks: side(ask), outside: safeNum(get(outside)), inside: safeNum(get(inside)) };
}

const bookThrottleAt = new Map<string, number>();

// Only request a second snapshot if the Tencent book is completely empty or missing inside/outside volume,
// throttled to at most once every 30s per symbol to avoid limit-up/down hammering.
export async function supplementBook(q: LiveQuote): Promise<OrderBook | undefined> {
  const book = q.book;
  if (!book || q.source !== 'tencent') return book;
  const levels = [...book.asks, ...book.bids];
  const allLevelsEmpty = levels.every((l) => l.price === null && l.lots === null);
  const missingFlowVol = book.inside === null || book.outside === null;
  if (!allLevelsEmpty && !missingFlowVol) return book;

  const lastAt = bookThrottleAt.get(q.secid) ?? 0;
  if (Date.now() - lastAt < 30_000) return book;
  bookThrottleAt.set(q.secid, Date.now());

  const url = `https://push2.eastmoney.com/api/qt/stock/get?secid=${encodeURIComponent(q.secid)}&fields=f59,${BOOK_FIELDS}`;
  const resp = await fetchJsonWithFallback<{ data?: Record<string, unknown> }>(url, 'cb').catch(() => null);
  if (!resp?.data) return book;
  const d = resp.data;
  const extra = parseBook((i) => d['f' + i], 19, 39, -2, 10 ** (safeNum(d.f59) ?? q.decimals), 49, 161);
  // Do not combine different prices and volumes from two snapshots.
  const complete = [...extra.asks, ...extra.bids].every((l) => l.price !== null && l.lots !== null);
  return {
    ...(complete ? extra : book),
    outside: book.outside ?? extra.outside,
    inside: book.inside ?? extra.inside,
  };
}

// Validate the reference value against the provider's premium in percentage points.
export function tencentNav(p: string[], price: number): EtfNavInfo | null {
  const est = safeNum(p[78]), premium = safeNum(p[77]), nav = safeNum(p[81]);
  const valid = est !== null && est > 0 && premium !== null &&
    Math.abs((price / est - 1) * 100 - premium) < 0.02;
  if (!valid && !(nav && nav > 0)) return null;
  return { nav: nav && nav > 0 ? nav : null, estNav: valid ? est : null, navDate:'', estTime:p[30] };
}

async function fetchQuoteViaTencent(secid: string, isEtfHint?: boolean): Promise<LiveQuote> {
  const sym = secidToTencentSym(secid);
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 7000);
  try {
    const resp = await fetch(`https://qt.gtimg.cn/q=${sym}`, { cache:'no-store', signal: ctrl.signal, referrerPolicy: 'no-referrer' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const buf = await resp.arrayBuffer();
    let text = '';
    try {
      text = new TextDecoder('gbk').decode(buf);
    } catch {
      text = new TextDecoder('utf-8').decode(buf);
    }
    const m = text.match(/="([^"]+)"/);
    if (!m) throw new Error('腾讯报价格式异常');
    const p = m[1].split('~');
    if (p.length < 40) throw new Error('腾讯报价字段不足');

    const name = p[1] || sym;
    const code = p[2] || secid.split('.')[1] || '';
    const isEtf = isEtfHint ?? inferIsEtf(code, name);
    const decimals = detectDecimals(p[3], isEtf);

    const price = safeNum(p[3]) ?? safeNum(p[4]) ?? 0;
    const preClose = safeNum(p[4]) ?? price;
    const open = safeNum(p[5]) ?? preClose;
    const volume = safeNum(p[6]) ?? 0;
    const changeAmt = safeNum(p[31]) ?? price - preClose;
    const changePct = safeNum(p[32]) !== null ? (safeNum(p[32]) as number) / 100 : preClose > 0 ? price / preClose - 1 : 0;
    const high = safeNum(p[33]) ?? Math.max(price, open);
    const low = safeNum(p[34]) ?? Math.min(price, open);
    const amountWan = safeNum(p[37]) ?? 0;
    const turnoverPct = safeNum(p[38]);
    const peTtm = !isEtf ? safeNum(p[39]) : null;
    const floatCapYi = safeNum(p[44]);
    const marketCapYi = safeNum(p[45]);
    const pbMrq = !isEtf ? safeNum(p[46]) : null;
    const volRatio = safeNum(p[49]);

    return {
      code,
      name,
      secid,
      exch: secid.startsWith('1.') ? 'SH' : 'SZ',
      isEtf,
      decimals,
      price,
      open,
      high,
      low,
      preClose,
      changeAmt,
      changePct,
      volume,
      amountYi: amountWan / 10000,
      turnoverPct,
      volRatio,
      marketCapYi: marketCapYi !== null && marketCapYi > 0 ? marketCapYi : null,
      floatCapYi: floatCapYi !== null && floatCapYi > 0 ? floatCapYi : null,
      sector: isEtf ? '场内基金' : 'A股',
      peTtm: peTtm !== null && peTtm !== 0 ? peTtm : null,
      pbMrq: pbMrq !== null && pbMrq !== 0 ? pbMrq : null,
      roe: null,
      tradeDate: p[30]?.slice(0,8),
      tradeStamp: /^\d{14}$/.test(p[30]) ? p[30] : undefined,
      navInfo: isEtf ? tencentNav(p, price) : null,
      book: parseBook(i => p[i],9,19,2,1,7,8),
      source: 'tencent',
      updatedAt: formatNowTime(),
    };
  } finally {
    window.clearTimeout(timer);
  }
}

async function fetchQuoteViaEastMoney(secid: string, isEtfHint?: boolean): Promise<LiveQuote> {
  const fields = 'f43,f44,f45,f46,f47,f48,f50,f57,f58,f59,f60,f86,f116,f117,f127,f162,f167,f168,f169,f170,f173,' + BOOK_FIELDS;
  const url = `https://push2.eastmoney.com/api/qt/stock/get?secid=${encodeURIComponent(secid)}&fields=${fields}`;
  const resp = await fetchJsonWithFallback<{ data?: Record<string, unknown> }>(url, 'cb');
  const d = resp.data;
  if (!d) throw new Error('未获取到实时报价');

  const code = String(d.f57 || secid.split('.')[1] || '');
  const name = String(d.f58 || code);
  const isEtf = isEtfHint ?? inferIsEtf(code, name);
  const decimals = Number(d.f59) || (isEtf ? 3 : 2);
  const div = Math.pow(10, decimals);

  const stamp = Number(d.f86) > 0 ? new Date((Number(d.f86)+28800)*1000).toISOString().slice(0,19).replace(/\D/g,'') : undefined;
  const rawPrice = safeNum(d.f43);
  const rawPreClose = safeNum(d.f60) ?? rawPrice ?? 0;
  const price = (rawPrice !== null && rawPrice > 0 ? rawPrice : rawPreClose) / div;
  const preClose = rawPreClose / div;
  const open = (safeNum(d.f46) ?? rawPreClose) / div;
  const high = (safeNum(d.f44) ?? rawPrice ?? rawPreClose) / div;
  const low = (safeNum(d.f45) ?? rawPrice ?? rawPreClose) / div;
  const changeAmt = safeNum(d.f169) !== null ? (safeNum(d.f169) as number) / div : price - preClose;
  const changePct = safeNum(d.f170) !== null ? (safeNum(d.f170) as number) / 10000 : preClose > 0 ? price / preClose - 1 : 0;

  const peRaw = safeNum(d.f162);
  const pbRaw = safeNum(d.f167);
  const turnRaw = safeNum(d.f168);
  const vrRaw = safeNum(d.f50);
  const roeRaw = safeNum(d.f173);
  const mcapRaw = safeNum(d.f116);
  const fcapRaw = safeNum(d.f117);

  return {
    code,
    name,
    secid,
    exch: secid.startsWith('1.') ? 'SH' : 'SZ',
    isEtf,
    decimals,
    price,
    open,
    high,
    low,
    preClose,
    changeAmt,
    changePct,
    volume: safeNum(d.f47) || 0,
    amountYi: (safeNum(d.f48) || 0) / 1e8,
    turnoverPct: turnRaw !== null ? turnRaw / 100 : null,
    volRatio: vrRaw !== null ? vrRaw / 100 : null,
    marketCapYi: mcapRaw !== null && mcapRaw > 0 ? mcapRaw / 1e8 : null,
    floatCapYi: fcapRaw !== null && fcapRaw > 0 ? fcapRaw / 1e8 : null,
    sector: String(d.f127 || (isEtf ? '场内基金' : 'A股')),
    peTtm: !isEtf && peRaw !== null && peRaw !== 0 ? peRaw / 100 : null,
    pbMrq: !isEtf && pbRaw !== null && pbRaw !== 0 ? pbRaw / 100 : null,
    roe: !isEtf && roeRaw !== null && roeRaw !== 0 ? roeRaw / 100 : null,
    book: parseBook(i=>d['f'+i],19,39,-2,div,49,161),
    tradeStamp: stamp, tradeDate: stamp?.slice(0,8),
    source: 'eastmoney',
    updatedAt: formatNowTime(),
  };
}

export function fetchLiveQuote(secid:string,isEtfHint?:boolean) {
  return sharedRequest('quote/'+secid,()=>loadQuote(secid,isEtfHint));
}

async function loadQuote(secid: string, isEtfHint?: boolean): Promise<LiveQuote> {
  try {
    return await fetchQuoteViaTencent(secid, isEtfHint);
  } catch {
    return fetchQuoteViaEastMoney(secid, isEtfHint);
  }
}

/* ==========================================================================
   3. K-Line: Tencent primary (day/week/month/m5/m15/m60) + EastMoney fallback
   ========================================================================== */

async function fetchKlineViaTencent(
  secid: string,
  klt: number,
  fqt: 0 | 1 | 2,
  limit: number,
): Promise<KlineBar[]> {
  const sym = secidToTencentSym(secid);

  // Minute bars (5 / 15 / 60)
  if (klt < 101) {
    const key = `m${klt}`;
    const url = `https://ifzq.gtimg.cn/appstock/app/kline/mkline?param=${sym},${key},,${Math.min(limit, 320)}`;
    const payload = await fetchJsonWithTimeout<{ data?: Record<string, Record<string, unknown>> }>(url, 8000);
    const rows = (payload?.data?.[sym]?.[key] as unknown[][] | undefined) || [];
    const bars: KlineBar[] = [];
    const seen = new Set<number>();

    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 6) continue;
      const raw = String(row[0] || '');
      if (raw.length < 12) continue;
      const label = `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)} ${raw.slice(8, 10)}:${raw.slice(10, 12)}`;
      const ts = parseBeijingTs(label);
      if (!ts || seen.has(ts)) continue;
      const open = Number(row[1]);
      const close = Number(row[2]);
      const high = Number(row[3]);
      const low = Number(row[4]);
      const volume = Number(row[5]) || 0;
      if (!Number.isFinite(close) || close <= 0) continue;
      seen.add(ts);
      bars.push({
        time: ts,
        label,
        open: Number.isFinite(open) ? open : close,
        high: Number.isFinite(high) ? high : close,
        low: Number.isFinite(low) ? low : close,
        close,
        volume,
        amount: volume * close * 100,
        pctChg: 0,
      });
    }
    bars.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
    let prevClose: number | null = null;
    for (const bar of bars) {
      bar.pctChg = prevClose !== null && Math.abs(prevClose) > 1e-6 ? (bar.close - prevClose) / Math.abs(prevClose) : 0;
      prevClose = bar.close;
    }
    if (!bars.length) throw new Error('腾讯分钟K线为空');
    return bars;
  }

  // Daily / Weekly / Monthly bars
  const period = klt === 102 ? 'week' : klt === 103 ? 'month' : 'day';
  const adj = fqt === 1 ? 'qfq' : fqt === 2 ? 'hfq' : '';
  const allowNonPositive = fqt === 1;
  const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${sym},${period},,,${Math.min(limit, 640)},${adj}`;
  const payload = await fetchJsonWithTimeout<{ data?: Record<string, Record<string, unknown>> }>(url, 8500);
  const bucket = payload?.data?.[sym] || {};
  const rows =
    ((adj ? bucket[`${adj}${period}`] : undefined) as unknown[][] | undefined) ||
    (bucket[period] as unknown[][] | undefined) ||
    [];

  const bars: KlineBar[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const d = String(row[0] || '').slice(0, 10);
    if (!d || seen.has(d)) continue;
    const open = Number(row[1]);
    const close = Number(row[2]);
    const high = Number(row[3]);
    const low = Number(row[4]);
    const volume = Number(row[5]) || 0;
    if (!Number.isFinite(close) || (!allowNonPositive && close <= 0)) continue;
    seen.add(d);
    bars.push({
      time: d,
      label: d,
      open: Number.isFinite(open) ? open : close,
      high: Number.isFinite(high) ? high : close,
      low: Number.isFinite(low) ? low : close,
      close,
      volume,
      amount: Math.max(0, volume * Math.abs(close) * 100),
      pctChg: 0,
    });
  }
  bars.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
  let prevClose: number | null = null;
  for (const bar of bars) {
    bar.pctChg = prevClose !== null && Math.abs(prevClose) > 1e-6 ? (bar.close - prevClose) / Math.abs(prevClose) : 0;
    prevClose = bar.close;
  }
  if (!bars.length) throw new Error('腾讯K线为空');
  return bars;
}

async function fetchKlineViaEastMoney(
  secid: string,
  klt: number,
  fqt: 0 | 1 | 2,
  limit: number,
  allowNonPositivePrice = false,
): Promise<KlineBar[]> {
  const url = `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${encodeURIComponent(secid)}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61&klt=${klt}&fqt=${fqt}&end=20500101&lmt=${limit}`;
  const resp = await fetchJsonWithFallback<{ data?: { klines?: string[] } }>(url, 'cb');
  const rows = resp.data?.klines || [];
  const isIntraday = klt < 101;
  const seen = new Set<string | number>();
  const bars: KlineBar[] = [];

  for (const row of rows) {
    const p = row.split(',');
    if (p.length < 7) continue;
    const rawDate = p[0];
    const t: string | number = isIntraday ? parseBeijingTs(rawDate) : rawDate.slice(0, 10);
    if (!t || seen.has(t)) continue;
    const open = Number(p[1]);
    const close = Number(p[2]);
    const high = Number(p[3]);
    const low = Number(p[4]);
    const volume = Number(p[5]) || 0;
    const amount = Number(p[6]) || 0;
    const pctChg = (Number(p[8]) || 0) / 100;
    if (!Number.isFinite(close) || (!allowNonPositivePrice && close <= 0)) continue;
    seen.add(t);
    bars.push({
      time: t,
      label: rawDate,
      open: Number.isFinite(open) ? open : close,
      high: Number.isFinite(high) ? high : close,
      low: Number.isFinite(low) ? low : close,
      close,
      volume,
      amount,
      pctChg,
    });
  }
  bars.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
  return bars;
}

export function fetchKline(secid:string,klt:number,fqt:0|1|2,limit=420) {
  return sharedRequest([secid,klt,fqt,limit].join('/'),()=>loadKline(secid,klt,fqt,limit));
}

async function loadKline(
  secid: string,
  klt: number,
  fqt: 0 | 1 | 2,
  limit = 420,
): Promise<KlineBar[]> {
  try {
    return await fetchKlineViaTencent(secid, klt, fqt, limit);
  } catch {
    return fetchKlineViaEastMoney(secid, klt, fqt, limit, fqt === 1 && klt >= 101);
  }
}

function fmtDateISO(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addDays(d: Date, days: number): Date {
  const copy = new Date(d.getTime());
  copy.setDate(copy.getDate() + days);
  return copy;
}

async function fetchTencentFqklineSegment(
  sym: string,
  period: 'day' | 'week' | 'month',
  start: string,
  end: string,
  adj: '' | 'qfq' | 'hfq',
  signal?: AbortSignal,
): Promise<KlineBar[]> {
  const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${sym},${period},${start},${end},640,${adj}`;
  const payload = await fetchJsonWithTimeout<{ data?: Record<string, Record<string, unknown>> }>(url, 9000, signal);
  const bucket = payload?.data?.[sym] || {};
  const rows =
    ((adj ? bucket[`${adj}${period}`] : undefined) as unknown[][] | undefined) ||
    (bucket[period] as unknown[][] | undefined) ||
    [];
  const bars: KlineBar[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const d = String(row[0] || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    const open = Number(row[1]);
    const close = Number(row[2]);
    const high = Number(row[3]);
    const low = Number(row[4]);
    const volume = Number(row[5]) || 0;
    // Allow negative early qfq prices for high-dividend blue chips
    if (!Number.isFinite(close)) continue;
    bars.push({
      time: d,
      label: d,
      open: Number.isFinite(open) ? open : close,
      high: Number.isFinite(high) ? high : close,
      low: Number.isFinite(low) ? low : close,
      close,
      volume,
      amount: Math.max(0, volume * Math.abs(close) * 100),
      pctChg: 0,
    });
  }
  return bars;
}

function mergeAndSortFullBars(chunks: KlineBar[][]): KlineBar[] {
  const byDate = new Map<string, KlineBar>();
  for (const list of chunks) {
    for (const bar of list) {
      byDate.set(String(bar.time), bar);
    }
  }
  const merged = Array.from(byDate.values()).sort((a, b) =>
    a.time < b.time ? -1 : a.time > b.time ? 1 : 0,
  );
  let prevClose: number | null = null;
  for (const bar of merged) {
    if (prevClose !== null && Math.abs(prevClose) > 1e-6) {
      bar.pctChg = (bar.close - prevClose) / Math.abs(prevClose);
    } else {
      bar.pctChg = 0;
    }
    prevClose = bar.close;
  }
  return merged;
}

/**
 * Fetch full A-share / ETF historical K-line from 1991-01-01 to today.
 * - Day (101): segmented every ~2.4 years, newest-to-oldest, up to 2 concurrent, stops early on consecutive empty windows.
 * - Week (102): 3 segments (~10-12 years each).
 * - Month (103): single request (640 bars covers 53+ years).
 * Preserves negative early qfq prices on high-dividend blue chips.
 */
export function fetchFullKline(secid: string, klt: 101 | 102 | 103 = 101, fqt: 0 | 1 | 2 = 1, signal?: AbortSignal) {
  if (signal) return loadFull(secid, klt, fqt, signal);
  return sharedRequest(['full', secid, klt, fqt].join('/'), () => loadFull(secid, klt, fqt));
}

async function loadFull(
  secid: string,
  klt: 101 | 102 | 103,
  fqt: 0 | 1 | 2,
  signal?: AbortSignal,
): Promise<KlineBar[]> {
  const sym = secidToTencentSym(secid);
  const adj: '' | 'qfq' | 'hfq' = fqt === 1 ? 'qfq' : fqt === 2 ? 'hfq' : '';
  const origin = new Date(1991, 0, 1);
  const today = new Date();
  const todayStr = fmtDateISO(today);

  try {
    let chunks: KlineBar[][] = [];

    if (klt === 103) {
      chunks = [await fetchTencentFqklineSegment(sym, 'month', '1991-01-01', todayStr, adj, signal)];
    } else if (klt === 102) {
      // Dynamic 10-year segments (~520 weeks each <= 640 cap) so 2027+ never silently truncates.
      const segs: [string, string][] = [];
      let curYear = origin.getFullYear();
      const endYear = today.getFullYear();
      while (curYear <= endYear) {
        const s = `${curYear}-01-01`;
        const segEndYear = Math.min(curYear + 9, endYear);
        const e = segEndYear === endYear ? todayStr : `${segEndYear}-12-31`;
        segs.push([s, e]);
        curYear = segEndYear + 1;
      }
      const results = await Promise.allSettled(
        segs.map(([s, e]) => fetchTencentFqklineSegment(sym, 'week', s, e, adj, signal)),
      );
      if (signal?.aborted) throw makeAbortError();
      if (results.some((r) => r.status === 'rejected')) throw new Error('部分历史分段缺失');
      chunks = results
        .filter((r): r is PromiseFulfilledResult<KlineBar[]> => r.status === 'fulfilled')
        .map((r) => r.value);
    } else {
      // Daily bars: 2.4-year (~876 day) segments from newest backwards, max 2 concurrent
      const segDays = 876;
      const segsDesc: [string, string][] = [];
      let endCursor = new Date(today.getTime());
      while (endCursor.getTime() >= origin.getTime()) {
        const startCursor = addDays(endCursor, -segDays);
        const clampedStart = startCursor.getTime() < origin.getTime() ? origin : startCursor;
        segsDesc.push([fmtDateISO(clampedStart), fmtDateISO(endCursor)]);
        endCursor = addDays(clampedStart, -1);
      }

      let consecutiveEmpty = 0;
      const batchSize = 2;
      for (let i = 0; i < segsDesc.length; i += batchSize) {
        if (signal?.aborted) throw makeAbortError();
        const batch = segsDesc.slice(i, i + batchSize);
        const results = await Promise.allSettled(
          batch.map(([s, e]) => fetchTencentFqklineSegment(sym, 'day', s, e, adj, signal)),
        );
        if (signal?.aborted) throw makeAbortError();
        let stopEarly = false;
        for (const r of results) {
          if (r.status === 'fulfilled') {
            if (r.value.length > 0) {
              chunks.push(r.value);
              consecutiveEmpty = 0;
            } else {
              consecutiveEmpty += 1;
              if (consecutiveEmpty >= 2 && chunks.length > 0) {
                stopEarly = true;
              }
            }
          } else {
            throw new Error('部分历史分段缺失');
          }
        }
        if (stopEarly || (consecutiveEmpty >= 2 && chunks.length > 0)) {
          break;
        }
        if (consecutiveEmpty >= 2 && i >= batchSize) {
          break;
        }
      }
    }

    const merged = mergeAndSortFullBars(chunks);
    if (!merged.length) throw new Error('腾讯全历史K线为空');
    return merged;
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) throw makeAbortError();
    const fallback = await fetchKlineViaEastMoney(secid, klt, fqt, 12000, fqt === 1);
    if (!fallback.length) throw new Error('历史 K 线暂缺');
    return fallback;
  }
}

/* ==========================================================================
   4. Intraday Trends: Tencent minute/query primary + EastMoney fallback
   ========================================================================== */

async function fetchIntradayViaTencent(secid: string): Promise<IntradayResult> {
  const sym = secidToTencentSym(secid);
  const url = `https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=${sym}`;
  interface MinResp {
    data?: Record<string, { data?: { date?: string; data?: string[] }; qt?: Record<string, string[]> }>;
  }
  const payload = await fetchJsonWithTimeout<MinResp>(url, 8000);
  const node = payload?.data?.[sym];
  const rows = node?.data?.data || [];
  const rawDate = String(node?.data?.date || '');
  if (!rows.length || rawDate.length !== 8) throw new Error('腾讯分时为空');

  const dateFmt = `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`;
  const preClose = Number(node?.qt?.[sym]?.[4]) || Number(rows[0].split(' ')[1]) || 0;

  const seen = new Set<number>();
  const rawPts: { time: number; label: string; price: number; cumVol: number; cumAmt: number }[] = [];

  for (const row of rows) {
    const p = row.trim().split(/\s+/);
    if (p.length < 3) continue;
    const hhmm = p[0];
    if (hhmm.length < 4) continue;
    const label = `${dateFmt} ${hhmm.slice(0, 2)}:${hhmm.slice(2, 4)}`;
    const ts = parseBeijingTs(label);
    if (!ts || seen.has(ts)) continue;
    const price = Number(p[1]);
    const cumVol = Number(p[2]) || 0;
    const cumAmt = Number(p[3]) || 0;
    if (!Number.isFinite(price) || price <= 0) continue;
    seen.add(ts);
    rawPts.push({ time: ts, label, price, cumVol, cumAmt });
  }
  rawPts.sort((a, b) => a.time - b.time);
  let prevCumVol = 0;
  const points: IntradayResult['points'] = rawPts.map((pt) => {
    const volDelta = Math.max(0, pt.cumVol - prevCumVol);
    prevCumVol = pt.cumVol;
    const avgPrice = pt.cumVol > 0 && pt.cumAmt > 0 ? pt.cumAmt / (pt.cumVol * 100) : pt.price;
    return { time: pt.time, label: pt.label, price: pt.price, avgPrice, volume: volDelta };
  });
  return { preClose, points };
}

async function fetchIntradayViaEastMoney(secid: string): Promise<IntradayResult> {
  const url = `https://push2his.eastmoney.com/api/qt/stock/trends2/get?secid=${encodeURIComponent(secid)}&fields1=f1,f2,f3,f4,f5,f6,f7,f8&fields2=f51,f52,f53,f54,f55,f56,f57,f58&ndays=1`;
  const resp = await fetchJsonWithFallback<{ data?: { preClose?: number; trends?: string[] } }>(url, 'cb');
  const d = resp.data;
  if (!d || !Array.isArray(d.trends)) return { preClose: 0, points: [] };
  const preClose = Number(d.preClose) || 0;
  const seen = new Set<number>();
  const points: IntradayResult['points'] = [];

  for (const row of d.trends) {
    const p = row.split(',');
    if (p.length < 8) continue;
    const ts = parseBeijingTs(p[0]);
    if (!ts || seen.has(ts)) continue;
    const price = Number(p[2]);
    const avgPrice = Number(p[7]);
    const volume = Number(p[5]) || 0;
    if (!Number.isFinite(price) || price <= 0) continue;
    seen.add(ts);
    points.push({
      time: ts,
      label: p[0],
      price,
      avgPrice: Number.isFinite(avgPrice) && avgPrice > 0 ? avgPrice : price,
      volume,
    });
  }
  points.sort((a, b) => a.time - b.time);
  return { preClose, points };
}

export async function fetchIntradayTrends(secid: string): Promise<IntradayResult> {
  try {
    return await fetchIntradayViaTencent(secid);
  } catch {
    return fetchIntradayViaEastMoney(secid);
  }
}

/* ==========================================================================
   5. Fundamentals (EastMoney datacenter ACAO: *) + ETF NAV + zzshare 5Y Val
   ========================================================================== */

export async function fetchStockFinancials(code: string, exch: 'SH' | 'SZ'): Promise<StockFinancial[]> {
  const filter = encodeURIComponent(`(SECUCODE="${code}.${exch}")`);
  const cols =
    'SECUCODE,REPORT_DATE,TOTALOPERATEREVE,TOTALOPERATEREVETZ,PARENTNETPROFIT,PARENTNETPROFITTZ,KCFJCXSYJLR,KCFJCXSYJLRTZ,ROEJQ,ROIC,ZZCJLL,XSMLL,XSJLL,ZCFZL,LD,SD,YSZKZZTS,CHZZTS,ZZCZZTS,MGJYXJJE,JYXJLYYSR,NCO_NETPROFIT,NETCASH_OPERATE_PK,TOTAL_ASSETS_PK,TOTAL_EQUITY_PK,EPSJB,BPS';
  const url = `https://datacenter.eastmoney.com/securities/api/data/v1/get?reportName=RPT_F10_FINANCE_MAINFINADATA&columns=${cols}&filter=${filter}&pageSize=8&sortColumns=REPORT_DATE&sortTypes=-1`;
  interface FinResp {
    result?: { data?: Record<string, unknown>[] };
  }
  const resp = await fetchJsonWithFallback<FinResp>(url, 'callback');
  const rows = resp.result?.data || [];
  const out: StockFinancial[] = [];
  for (const row of rows.slice(0, 8)) {
    const rd = String(row.REPORT_DATE || '').slice(0, 10);
    if (!rd) continue;
    const rev = safeNum(row.TOTALOPERATEREVE);
    const revYoy = safeNum(row.TOTALOPERATEREVETZ);
    const np = safeNum(row.PARENTNETPROFIT);
    const npYoy = safeNum(row.PARENTNETPROFITTZ);
    const deductNp = safeNum(row.KCFJCXSYJLR);
    const deductYoy = safeNum(row.KCFJCXSYJLRTZ);
    const roe = safeNum(row.ROEJQ);
    const roic = safeNum(row.ROIC);
    const roa = safeNum(row.ZZCJLL);
    const gm = safeNum(row.XSMLL);
    const nm = safeNum(row.XSJLL);
    const debt = safeNum(row.ZCFZL);
    const ld = safeNum(row.LD);
    const sd = safeNum(row.SD);
    const arDays = safeNum(row.YSZKZZTS);
    const invDays = safeNum(row.CHZZTS);
    const assetTurnDays = safeNum(row.ZZCZZTS);
    const ocfPs = safeNum(row.MGJYXJJE);
    const ocfToRev = safeNum(row.JYXJLYYSR);
    const ocfToProfit = safeNum(row.NCO_NETPROFIT);
    const ocfPk = safeNum(row.NETCASH_OPERATE_PK);
    const totalAssets = safeNum(row.TOTAL_ASSETS_PK);
    const totalEquity = safeNum(row.TOTAL_EQUITY_PK);
    const eps = safeNum(row.EPSJB);
    const bps = safeNum(row.BPS);
    out.push({
      report_date: rd,
      period: formatReportLabel(rd),
      revenue_yi: rev !== null ? Math.round((rev / 1e8) * 100) / 100 : null,
      revenue_yoy: revYoy !== null ? Math.round((revYoy / 100) * 10000) / 10000 : null,
      profit_yi: np !== null ? Math.round((np / 1e8) * 100) / 100 : null,
      profit_yoy: npYoy !== null ? Math.round((npYoy / 100) * 10000) / 10000 : null,
      roe: roe !== null ? Math.round((roe / 100) * 10000) / 10000 : null,
      gross_margin: gm !== null ? Math.round((gm / 100) * 10000) / 10000 : null,
      net_margin: nm !== null ? Math.round((nm / 100) * 10000) / 10000 : null,
      debt_ratio: debt !== null ? Math.round((debt / 100) * 10000) / 10000 : null,
      eps: eps !== null ? Math.round(eps * 100) / 100 : null,
      bps: bps !== null ? Math.round(bps * 100) / 100 : null,
      deduct_profit_yi: deductNp !== null ? Math.round((deductNp / 1e8) * 100) / 100 : null,
      deduct_profit_yoy: deductYoy !== null ? Math.round((deductYoy / 100) * 10000) / 10000 : null,
      roic: roic !== null ? Math.round((roic / 100) * 10000) / 10000 : null,
      roa: roa !== null ? Math.round((roa / 100) * 10000) / 10000 : null,
      current_ratio: ld !== null ? Math.round(ld * 100) / 100 : null,
      quick_ratio: sd !== null ? Math.round(sd * 100) / 100 : null,
      ar_days: arDays !== null ? Math.round(arDays * 10) / 10 : null,
      inv_days: invDays !== null ? Math.round(invDays * 10) / 10 : null,
      asset_turn_days: assetTurnDays !== null ? Math.round(assetTurnDays * 10) / 10 : null,
      ocf_per_share: ocfPs !== null ? Math.round(ocfPs * 100) / 100 : null,
      // EastMoney JYXJLYYSR and NCO_NETPROFIT are already decimal ratios — do NOT divide by 100!
      ocf_to_rev: ocfToRev !== null ? Math.round(ocfToRev * 10000) / 10000 : null,
      ocf_to_profit: ocfToProfit !== null ? Math.round(ocfToProfit * 100) / 100 : null,
      ocf_yi: ocfPk !== null ? Math.round((ocfPk / 1e8) * 100) / 100 : null,
      total_assets_yi: totalAssets !== null ? Math.round((totalAssets / 1e8) * 100) / 100 : null,
      total_equity_yi: totalEquity !== null ? Math.round((totalEquity / 1e8) * 100) / 100 : null,
    });
  }
  return out;
}

export async function fetchStockCashflow(code: string, exch: 'SH' | 'SZ'): Promise<StockCashflowRow[]> {
  try {
    const filter = encodeURIComponent(`(SECUCODE="${code}.${exch}")`);
    const cols = 'REPORT_DATE,NETCASH_OPERATE,CONSTRUCT_LONG_ASSET,NETCASH_INVEST,NETCASH_FINANCE';
    const url = `https://datacenter.eastmoney.com/securities/api/data/v1/get?reportName=RPT_DMSK_FN_CASHFLOW&columns=${cols}&filter=${filter}&pageSize=6&sortColumns=REPORT_DATE&sortTypes=-1`;
    interface CfResp {
      result?: { data?: Record<string, unknown>[] };
    }
    const resp = await fetchJsonWithFallback<CfResp>(url, 'callback');
    const rows = resp.result?.data || [];
    const out: StockCashflowRow[] = [];
    for (const row of rows.slice(0, 6)) {
      const rd = String(row.REPORT_DATE || '').slice(0, 10);
      if (!rd) continue;
      const ocf = safeNum(row.NETCASH_OPERATE);
      const capexRaw = safeNum(row.CONSTRUCT_LONG_ASSET);
      const inv = safeNum(row.NETCASH_INVEST);
      const fin = safeNum(row.NETCASH_FINANCE);
      const ocfYi = ocf !== null ? Math.round((ocf / 1e8) * 100) / 100 : null;
      const capexYi = capexRaw !== null ? Math.round((Math.abs(capexRaw) / 1e8) * 100) / 100 : null;
      // Do not substitute 0 for missing capex; leave fcfYi null to avoid overstating FCF.
      const fcfYi = ocfYi !== null && capexYi !== null ? Math.round((ocfYi - capexYi) * 100) / 100 : null;
      out.push({
        report_date: rd,
        period: formatReportLabel(rd),
        ocf_yi: ocfYi,
        capex_yi: capexYi,
        fcf_yi: fcfYi,
        invest_cf_yi: inv !== null ? Math.round((inv / 1e8) * 100) / 100 : null,
        finance_cf_yi: fin !== null ? Math.round((fin / 1e8) * 100) / 100 : null,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function fetchStockDividends(code: string, exch: 'SH' | 'SZ'): Promise<StockDividendRow[]> {
  try {
    const filter = encodeURIComponent(`(SECUCODE="${code}.${exch}")`);
    const cols = 'REPORT_DATE,EX_DIVIDEND_DATE,PRETAX_BONUS_RMB,IMPL_PLAN_PROFILE,ASSIGN_PROGRESS';
    const url = `https://datacenter.eastmoney.com/securities/api/data/v1/get?reportName=RPT_SHAREBONUS_DET&columns=${cols}&filter=${filter}&pageSize=8&sortColumns=REPORT_DATE&sortTypes=-1`;
    interface DivResp {
      result?: { data?: Record<string, unknown>[] };
    }
    const resp = await fetchJsonWithFallback<DivResp>(url, 'callback');
    const rows = resp.result?.data || [];
    const out: StockDividendRow[] = [];
    for (const row of rows) {
      const rd = String(row.REPORT_DATE || '').slice(0, 10);
      const rmb10 = safeNum(row.PRETAX_BONUS_RMB);
      if (!rd || rmb10 === null || rmb10 <= 0) continue;
      const exRaw = row.EX_DIVIDEND_DATE ? String(row.EX_DIVIDEND_DATE).slice(0, 10) : '';
      out.push({
        report_date: rd,
        ex_date: /^\d{4}-\d{2}-\d{2}$/.test(exRaw) ? exRaw : null,
        pretax_rmb_per_10: Math.round(rmb10 * 100) / 100,
        plan: String(row.IMPL_PLAN_PROFILE || `10派${rmb10.toFixed(2)}元`),
        progress: String(row.ASSIGN_PROGRESS || ''),
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function fetchZzshareValuationHistory(
  code: string,
  exch: 'SH' | 'SZ',
): Promise<ValuationPoint[]> {
  const now = new Date();
  const endDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const start = new Date(now.getFullYear() - 5, now.getMonth(), now.getDate());
  const startDate = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
  const url = `https://api.zizizaizai.com/v3/fundamentals/valuation/stock/${code}.${exch}?start_date=${startDate}&end_date=${endDate}`;
  try {
    const payload = await fetchJsonWithTimeout<{ data?: Record<string, unknown>[] }>(url, 6500);
    const rows = Array.isArray(payload?.data) ? payload.data : [];
    if (!rows.length) return [];

    const parsed: ValuationPoint[] = [];
    for (const r of rows) {
      const d = String(r.trade_date || '').slice(0, 10);
      if (!d) continue;
      parsed.push({
        d,
        pe: safeNum(r.pe_ratio),
        pb: safeNum(r.pb_ratio),
        ps: safeNum(r.ps_ratio),
        marketCapYi: safeNum(r.market_cap),
      });
    }
    parsed.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));

    const out: ValuationPoint[] = [];
    for (let i = 0; i < parsed.length; i += 5) {
      out.push(parsed[i]);
    }
    const last = parsed[parsed.length - 1];
    if (last && out[out.length - 1]?.d !== last.d) {
      out.push(last);
    }
    return out;
  } catch {
    return [];
  }
}

/* ==========================================================================
   6. Three-in-One Stock Intelligence: Reports / Notices / News
   ========================================================================== */

function stripHtmlAndDecode(raw: unknown): string {
  const s = String(raw || '');
  if (!s) return '';
  return s
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function mapRatingChange(raw: unknown, curr: string, last: string): string {
  const code = String(raw ?? '').trim();
  if (code === '0') return '调高';
  if (code === '1') return '调低';
  if (code === '2') return '首次';
  if (code === '3') return '维持';
  if (code === '4') return '';
  if (curr && last && curr !== last) return `${last}→${curr}`;
  if (/调高|上调|调低|下调|首次|维持/.test(code)) return code;
  return '';
}

function buildReportPlainHint(rating: string, change: string): string {
  if (change === '调低' || /减持|卖出|中性|回避/.test(rating)) {
    return '券商很少给出偏谨慎或下调评级，出现时往往意味基本面预期转弱，值得重点核查业绩变化。';
  }
  if (change === '调高') {
    return '评级上调代表分析师预期边际改善，建议结合今明两年盈利预测(EPS)增速交叉验证，别只看标题。';
  }
  if (change === '首次') {
    return '券商首次覆盖通常说明机构关注度提升，重点看它给出的商业模式逻辑与估值假设是否保守。';
  }
  return '买入/增持是券商常态，重点看盈利预测(EPS/PE)是否持续上调或下调，而非评级字眼本身。';
}

export async function fetchStockReports(code: string): Promise<StockReportItem[]> {
  const cleanCode = code.trim();
  if (!cleanCode) return [];
  const today = new Date();
  const oneYearAgo = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate());
  const url =
    `https://reportapi.eastmoney.com/report/list?industryCode=*&pageSize=12&industry=*&rating=&ratingChange=` +
    `&beginTime=${fmtDateISO(oneYearAgo)}&endTime=${fmtDateISO(today)}&pageNo=1&fields=&qType=0&orgCode=` +
    `&code=${encodeURIComponent(cleanCode)}&rcode=&_=1`;
  try {
    interface ReportResp {
      data?: Record<string, unknown>[];
    }
    const resp = await fetchJsonWithFallback<ReportResp>(url, 'cb');
    const rows = Array.isArray(resp?.data) ? resp.data : [];
    const out: StockReportItem[] = [];
    for (const r of rows) {
      const title = String(r.title || '').trim();
      const infoCode = String(r.infoCode || '').trim();
      if (!title && !infoCode) continue;
      const encodeUrl = String(r.encodeUrl || '').trim();
      const emRatingName = String(r.emRatingName || '').trim();
      const sRatingName = String(r.sRatingName || '').trim();
      const lastEmRatingName = String(r.lastEmRatingName || '').trim();
      const ratingChange = mapRatingChange(r.ratingChange, emRatingName, lastEmRatingName);
      const reportUrl = encodeUrl
        ? `https://data.eastmoney.com/report/zw_stock.jshtml?encodeUrl=${encodeURIComponent(encodeUrl)}`
        : infoCode
          ? `https://data.eastmoney.com/report/info/${encodeURIComponent(infoCode)}.html`
          : '';
      out.push({
        title,
        orgSName: String(r.orgSName || r.orgName || '').trim(),
        researcher: String(r.researcher || '').trim(),
        publishDate: String(r.publishDate || '').slice(0, 10),
        emRatingName,
        sRatingName,
        ratingChange,
        predictThisYearEps: safeNum(r.predictThisYearEps),
        predictThisYearPe: safeNum(r.predictThisYearPe),
        predictNextYearEps: safeNum(r.predictNextYearEps),
        predictNextYearPe: safeNum(r.predictNextYearPe),
        url: reportUrl,
        infoCode,
        plainHint: buildReportPlainHint(emRatingName || sRatingName, ratingChange),
      });
    }
    return out;
  } catch {
    return [];
  }
}

function classifyStockNotice(title: string, columnName: string): {
  sentiment: 'good' | 'neutral' | 'warn';
  plainTag: string;
  plainExplain: string;
} {
  const hay = `${title} ${columnName}`;

  if (/减持/.test(hay)) {
    return {
      sentiment: 'warn',
      plainTag: '股东减持',
      plainExplain: '重要股东计划或正在卖出股份，短期可能带来筹码抛压，需看减持比例与原因。',
    };
  }
  if (/质押|冻结/.test(hay)) {
    return {
      sentiment: 'warn',
      plainTag: '股权质押',
      plainExplain: '大股东将股票抵押借款或股份受限，若比例偏高，下跌时可能触发补仓或平仓风险。',
    };
  }
  if (/问询|监管函|警示函|立案|处罚|关注函/.test(hay)) {
    return {
      sentiment: 'warn',
      plainTag: '监管问询',
      plainExplain: '交易所或监管机构发函核查信息披露或合规问题，务必细看公司回复是否自洽。',
    };
  }
  if (/诉讼|仲裁/.test(hay)) {
    return {
      sentiment: 'warn',
      plainTag: '诉讼风险',
      plainExplain: '涉及法律纠纷，需评估涉案金额相对公司净利润与净资产的比例及潜在计提。',
    };
  }
  if (/预亏|亏损|下修|下滑|减值/.test(hay)) {
    return {
      sentiment: 'warn',
      plainTag: '业绩承压',
      plainExplain: '公司提示利润亏损、下修或资产减值风险，需判断是短期周期扰动还是竞争力下滑。',
    };
  }
  if (/担保/.test(hay)) {
    return {
      sentiment: 'warn',
      plainTag: '对外担保',
      plainExplain: '公司为他人或子公司债务背书，关注担保总额占净资产比例及被担保方偿债能力。',
    };
  }
  if (/风险提示|异常波动|退市|ST/.test(hay)) {
    return {
      sentiment: 'warn',
      plainTag: '风险提示',
      plainExplain: '公司发布股价波动或经营风险说明，提醒投资者勿盲目追高或忽略基本面变化。',
    };
  }

  if (/回购|注销/.test(hay)) {
    return {
      sentiment: 'good',
      plainTag: '回购注销',
      plainExplain: '公司用真金白银买回自家股票（注销式更佳），通常说明管理层认为当前估值具吸引力。',
    };
  }
  if (/分红|派现|权益分派|分配方案|派发|现金红利/.test(hay)) {
    return {
      sentiment: 'good',
      plainTag: '分红派现',
      plainExplain: '公司向股东派发现金红利，真金白银回报股东，关注股权登记日与股息率持续性。',
    };
  }
  if (/预增|扭亏|大幅增长|业绩快报/.test(hay)) {
    return {
      sentiment: 'good',
      plainTag: '业绩预喜',
      plainExplain: '预计利润同比明显改善或好于悲观预期，仍需对照扣非净利润确认是否为真实主业增长。',
    };
  }
  if (/增持/.test(hay)) {
    return {
      sentiment: 'good',
      plainTag: '股东增持',
      plainExplain: '大股东或高管掏钱买自家股票，属于积极信号，重点看实际增持金额与执行进度。',
    };
  }

  if (/年度报告|半年度报告|季度报告|一季报|三季报|年报|半年报|定期报告/.test(hay)) {
    return {
      sentiment: 'neutral',
      plainTag: '定期报告',
      plainExplain: '公司按期披露营收、利润、现金流等经营成绩单，建议重点关注扣非利润与自由现金流。',
    };
  }
  if (/董事会|监事会|股东大会|决议/.test(hay)) {
    return {
      sentiment: 'neutral',
      plainTag: '治理决议',
      plainExplain: '例行公司治理与表决程序文件，可快速扫视议案标题确认是否涉及分红、激励或重大投资。',
    };
  }
  return {
    sentiment: 'neutral',
    plainTag: columnName ? columnName.slice(0, 6) : '常规公告',
    plainExplain: '公司日常合规信息披露，一般不直接改变长期价值，如有重大事项建议点击原文核对。',
  };
}

export async function fetchStockNotices(code: string): Promise<StockNoticeItem[]> {
  const cleanCode = code.trim();
  if (!cleanCode) return [];
  const url =
    `https://np-anotice-stock.eastmoney.com/api/security/ann?sr=-1&page_size=15&page_index=1` +
    `&ann_type=A&client_source=web&stock_list=${encodeURIComponent(cleanCode)}&f_node=0&s_node=0`;
  try {
    interface NoticeResp {
      data?: { list?: Record<string, unknown>[] };
    }
    const resp = await fetchJsonWithFallback<NoticeResp>(url, 'cb');
    const rows = Array.isArray(resp?.data?.list) ? resp.data.list : [];
    const out: StockNoticeItem[] = [];
    for (const r of rows) {
      const artCode = String(r.art_code || '').trim();
      const title = String(r.title || r.title_ch || '').trim();
      if (!artCode || !title) continue;
      const cols = Array.isArray(r.columns) ? (r.columns as Record<string, unknown>[]) : [];
      const columnName = String(cols[0]?.column_name || '').trim();
      const cls = classifyStockNotice(title, columnName);
      out.push({
        artCode,
        title,
        noticeDate: String(r.notice_date || r.display_time || '').slice(0, 10),
        columnName,
        url: `https://data.eastmoney.com/notices/detail/${encodeURIComponent(cleanCode)}/${encodeURIComponent(artCode)}.html`,
        ...cls,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function fetchStockNews(code: string): Promise<StockNewsItem[]> {
  const cleanCode = code.trim();
  if (!cleanCode) return [];
  const paramObj = {
    uid: '',
    keyword: cleanCode,
    type: ['cmsArticleWebOld'],
    client: 'web',
    clientType: 'web',
    clientVersion: 'curr',
    param: {
      cmsArticleWebOld: {
        searchScope: 'default',
        sort: 'default',
        pageIndex: 1,
        pageSize: 12,
        preTag: '',
        postTag: '',
      },
    },
  };
  const url = `https://search-api-web.eastmoney.com/search/jsonp?param=${encodeURIComponent(JSON.stringify(paramObj))}`;
  try {
    interface NewsResp {
      result?: { cmsArticleWebOld?: Record<string, unknown>[] };
    }
    const resp = await jsonpRequest<NewsResp>(url, 'cb', 8000);
    const rows = Array.isArray(resp?.result?.cmsArticleWebOld) ? resp.result.cmsArticleWebOld : [];
    const out: StockNewsItem[] = [];
    for (const r of rows) {
      const title = stripHtmlAndDecode(r.title);
      const itemUrl = String(r.url || '').trim();
      if (!title || !itemUrl) continue;
      out.push({
        title,
        date: String(r.date || '').trim(),
        mediaName: stripHtmlAndDecode(r.mediaName) || '东方财富',
        url: itemUrl,
        summary: stripHtmlAndDecode(r.content),
      });
    }
    return out;
  } catch {
    return [];
  }
}

const GLOBAL_TC_MAP: Record<string, string> = {
  sh000001: 'sh_comp',
  sh000300: 'csi300',
  sz399006: 'chinext',
  hkHSI: 'hsi',
  hkHSTECH: 'hstech',
  usINX: 'sp500',
  usIXIC: 'nasdaq',
  usDJI: 'dow',
};

export interface LiveGlobalQuotePatch {
  price: number;
  change_1d: number;
  date?: string;
}

/** Browser-direct Tencent multi-index live/closing quote refresh (CORS ACAO: *, GBK decoded). */
export async function fetchLiveGlobalIndices(): Promise<Record<string, LiveGlobalQuotePatch>> {
  const syms = Object.keys(GLOBAL_TC_MAP).join(',');
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 7000);
  try {
    const resp = await fetch(`https://qt.gtimg.cn/q=${syms}`, {
      cache: 'no-store',
      signal: ctrl.signal,
      referrerPolicy: 'no-referrer',
    });
    if (!resp.ok) return {};
    const buf = await resp.arrayBuffer();
    let text = '';
    try {
      text = new TextDecoder('gbk').decode(buf);
    } catch {
      text = new TextDecoder('utf-8').decode(buf);
    }
    const out: Record<string, LiveGlobalQuotePatch> = {};
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^v_([^=]+)="([^"]+)"/);
      if (!m) continue;
      const assetId = GLOBAL_TC_MAP[m[1].trim()];
      if (!assetId) continue;
      const p = m[2].split('~');
      if (p.length < 34) continue;
      const px = safeNum(p[3]);
      const chgPct = safeNum(p[32]);
      if (px === null || px <= 0) continue;
      const rawTs = (p[30] || '').trim();
      let dt: string | undefined;
      if (/^\d{8}/.test(rawTs)) {
        dt = `${rawTs.slice(0, 4)}-${rawTs.slice(4, 6)}-${rawTs.slice(6, 8)}`;
      } else if (/^\d{4}[/-]\d{2}[/-]\d{2}/.test(rawTs)) {
        dt = rawTs.slice(0, 10).replace(/\//g, '-');
      }
      out[assetId] = {
        price: Math.round(px * 100) / 100,
        change_1d: Math.round(((chgPct ?? 0) / 100) * 10000) / 10000,
        date: dt,
      };
    }
    return out;
  } catch {
    return {};
  } finally {
    window.clearTimeout(timer);
  }
}
