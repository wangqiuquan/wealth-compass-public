import type { StockFinancial, WatchItem } from '../types';

export interface SearchCandidate extends WatchItem {
  typeLabel: string;
}

export interface LiveQuote {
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
  nav: number;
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

export function jsonpRequest<T>(url: string, callbackParam = 'cb', timeoutMs = 9000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const cbName = `__wc_jsonp_${Date.now()}_${++jsonpSeq}`;
    const sep = url.includes('?') ? '&' : '?';
    const fullUrl = `${url}${sep}${callbackParam}=${cbName}`;
    const script = document.createElement('script');
    script.async = true;
    script.src = fullUrl;

    let done = false;
    const cleanup = () => {
      if (timer) window.clearTimeout(timer);
      script.remove();
      try {
        delete (window as unknown as Record<string, unknown>)[cbName];
      } catch {
        (window as unknown as Record<string, unknown>)[cbName] = undefined;
      }
    };

    const timer = window.setTimeout(() => {
      if (done) return;
      done = true;
      cleanup();
      reject(new Error('JSONP 请求超时'));
    }, timeoutMs);

    (window as unknown as Record<string, unknown>)[cbName] = (payload: T) => {
      if (done) return;
      done = true;
      cleanup();
      resolve(payload);
    };

    script.onerror = () => {
      if (done) return;
      done = true;
      cleanup();
      reject(new Error('JSONP 加载失败'));
    };

    document.head.appendChild(script);
  });
}

async function fetchJsonWithFallback<T>(url: string, callbackParam = 'cb'): Promise<T> {
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 8500);
    const resp = await fetch(url, { signal: ctrl.signal });
    window.clearTimeout(timer);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return (await resp.json()) as T;
  } catch {
    return jsonpRequest<T>(url, callbackParam, 9000);
  }
}

function safeNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '' || v === '-') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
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
  const isSh = c.startsWith('6') || c.startsWith('5') || c.startsWith('9');
  return { exch: isSh ? 'SH' : 'SZ', secid: `${isSh ? '1' : '0'}.${c}` };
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

/** Shift Beijing YYYY-MM-DD HH:MM string to unix seconds displayed as Beijing wall clock in lightweight-charts */
function parseBeijingTs(dtStr: string): number {
  const m = dtStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}):(\d{2}))?/);
  if (!m) return 0;
  const [, y, mo, d, h = '00', mi = '00'] = m;
  return Math.floor(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi)) / 1000);
}

const VALID_STOCK_TYPES = new Set(['沪A', '深A', '创业板', '科创板']);

export async function searchAShareAndEtf(query: string): Promise<SearchCandidate[]> {
  const q = query.trim();
  if (!q) return [];
  const url = `https://searchapi.eastmoney.com/api/suggest/get?input=${encodeURIComponent(q)}&type=14&token=D43BF722C8E33BDC906FB84D85E326E8&count=15`;
  interface SuggestResp {
    QuotationCodeTable?: {
      Data?: { Code?: string; Name?: string; MktNum?: string; SecurityTypeName?: string; QuoteID?: string }[];
    };
  }
  const data = await jsonpRequest<SuggestResp>(url, 'cb', 7000);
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

export async function fetchLiveQuote(secid: string, isEtfHint?: boolean): Promise<LiveQuote> {
  const fields = 'f43,f44,f45,f46,f47,f48,f50,f57,f58,f59,f60,f116,f117,f127,f162,f167,f168,f169,f170,f173';
  const url = `https://push2.eastmoney.com/api/qt/stock/get?secid=${encodeURIComponent(secid)}&fields=${fields}`;
  const resp = await fetchJsonWithFallback<{ data?: Record<string, unknown> }>(url, 'cb');
  const d = resp.data;
  if (!d) throw new Error('未获取到实时报价');

  const code = String(d.f57 || secid.split('.')[1] || '');
  const name = String(d.f58 || code);
  const isEtf = isEtfHint ?? inferIsEtf(code, name);
  const decimals = Number(d.f59) || (isEtf ? 3 : 2);
  const div = Math.pow(10, decimals);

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
  };
}

export async function fetchKline(
  secid: string,
  klt: number,
  fqt: 0 | 1 | 2,
  limit = 420,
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
    if (!Number.isFinite(close) || close <= 0) continue;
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

export async function fetchIntradayTrends(secid: string): Promise<IntradayResult> {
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

export async function fetchStockFinancials(code: string, exch: 'SH' | 'SZ'): Promise<StockFinancial[]> {
  const filter = encodeURIComponent(`(SECUCODE="${code}.${exch}")`);
  const cols = 'SECUCODE,REPORT_DATE,TOTALOPERATEREVE,TOTALOPERATEREVETZ,PARENTNETPROFIT,PARENTNETPROFITTZ,ROEJQ,XSMLL,XSJLL,ZCFZL,EPSJB,BPS';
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
    const roe = safeNum(row.ROEJQ);
    const gm = safeNum(row.XSMLL);
    const nm = safeNum(row.XSJLL);
    const debt = safeNum(row.ZCFZL);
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
    });
  }
  return out;
}

/** Optional live ETF IOPV estimate via EastMoney fundgz JSONP (graceful null on failure) */
export function fetchEtfNavEstimate(code: string): Promise<EtfNavInfo | null> {
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://fundgz.1234567.com.cn/js/${encodeURIComponent(code)}.js?rt=${Date.now()}`;
    let done = false;
    const prev = (window as unknown as Record<string, unknown>).jsonpgz;

    const cleanup = () => {
      if (timer) window.clearTimeout(timer);
      script.remove();
      (window as unknown as Record<string, unknown>).jsonpgz = prev;
    };

    const timer = window.setTimeout(() => {
      if (done) return;
      done = true;
      cleanup();
      resolve(null);
    }, 4000);

    (window as unknown as Record<string, unknown>).jsonpgz = (d: Record<string, unknown>) => {
      if (done) return;
      done = true;
      cleanup();
      const nav = safeNum(d?.dwjz);
      const est = safeNum(d?.gsz);
      if (nav === null || nav <= 0) {
        resolve(null);
        return;
      }
      resolve({
        nav,
        estNav: est !== null && est > 0 ? est : null,
        navDate: String(d?.jzrq || ''),
        estTime: String(d?.gztime || ''),
      });
    };

    script.onerror = () => {
      if (done) return;
      done = true;
      cleanup();
      resolve(null);
    };

    document.head.appendChild(script);
  });
}

/**
 * Optional 5-year daily PE-TTM / PB valuation history via zzshare public CORS endpoint
 * (simple GET with zero custom headers — returns [] gracefully on any timeout/429/error).
 */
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
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 6500);
    const resp = await fetch(url, { signal: ctrl.signal });
    window.clearTimeout(timer);
    if (!resp.ok) return [];
    const payload = (await resp.json()) as { data?: Record<string, unknown>[] };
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

    // Downsample weekly (every 5th trading day + always include latest point)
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
