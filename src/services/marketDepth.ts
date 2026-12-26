import { fetchJsonWithFallback, safeNum } from './eastmoney';

type Row = Record<string, unknown>;
const date = (x: unknown) => String(x ?? '').slice(0, 10);
const str = (x: unknown) => (typeof x === 'string' ? x.trim() : '');
async function report(code: string, name: string, columns: string, sort?: string, size = 150) {
  if (!/^\d{6}$/.test(code)) return [];
  const filter = encodeURIComponent(`(SECURITY_CODE="${code}")`);
  const url =
    `https://datacenter.eastmoney.com/securities/api/data/v1/get?reportName=${name}&columns=${columns}&filter=${filter}&pageSize=${size}` +
    (sort ? `&sortColumns=${sort}&sortTypes=-1` : '');
  const r = await fetchJsonWithFallback<{ result?: { data?: Row[] } }>(url, 'callback').catch(() => null);
  return r?.result?.data ?? [];
}

export async function fetchOwnership(code: string) {
  const [free, accounts] = await Promise.all([
    report(
      code,
      'RPT_F10_EH_FREEHOLDERS',
      'END_DATE,HOLDER_NAME,HOLDER_RANK,FREE_HOLDNUM_RATIO,HOLD_NUM_CHANGE',
      'END_DATE',
      30,
    ),
    report(code, 'RPT_HOLDERNUM_DET', 'END_DATE,HOLDER_NUM,HOLDER_NUM_RATIO,AVG_MARKET_CAP', 'END_DATE', 6),
  ]);
  const period = date(free[0]?.END_DATE);
  const holders = free
    .filter((r) => period && date(r.END_DATE) === period && str(r.HOLDER_NAME))
    .map((r) => ({
      rank: safeNum(r.HOLDER_RANK),
      name: str(r.HOLDER_NAME),
      ratio: safeNum(r.FREE_HOLDNUM_RATIO),
      change: String(r.HOLD_NUM_CHANGE ?? '—'),
    }))
    .sort((a, b) => (a.rank ?? 11) - (b.rank ?? 11))
    .slice(0, 10);
  const trend = accounts.map((r) => ({
    date: date(r.END_DATE),
    count: safeNum(r.HOLDER_NUM),
    change: safeNum(r.HOLDER_NUM_RATIO),
    average: safeNum(r.AVG_MARKET_CAP),
  }));
  return { period, holders, trend };
}

export async function fetchSegments(code: string) {
  const [rows, org] = await Promise.all([
    report(
      code,
      'RPT_F10_FN_MAINOP',
      'REPORT_DATE,MAINOP_TYPE,ITEM_NAME,MBI_RATIO,GROSS_RPOFIT_RATIO',
      'REPORT_DATE',
    ),
    report(code, 'RPT_F10_ORG_BASICINFO', 'MAIN_BUSINESS,BLGAINIAN', undefined, 1),
  ]);
  const period = date(rows[0]?.REPORT_DATE);
  function segments(type: string) {
    return rows
      .filter((r) => period && date(r.REPORT_DATE) === period && String(r.MAINOP_TYPE) === type && str(r.ITEM_NAME))
      .map((r) => ({ name: str(r.ITEM_NAME), share: safeNum(r.MBI_RATIO), margin: safeNum(r.GROSS_RPOFIT_RATIO) }))
      .sort((a, b) => (b.share ?? -1) - (a.share ?? -1));
  }
  return {
    period,
    products: segments('2'),
    regions: segments('3'),
    summary: str(org[0]?.MAIN_BUSINESS),
    tags: str(org[0]?.BLGAINIAN)
      .split(/[,，]/)
      .map((t) => t.trim())
      .filter((t) => t && !t.endsWith('_')),
  };
}

export interface MarketEvent {
  date: string;
  kind: 'D' | 'E';
  detail: string;
}
function yoy(label: string, value: unknown) {
  const n = safeNum(value);
  return n === null
    ? ''
    : label + '同比' + (n === 0 ? '持平' : (n > 0 ? '增加' : '减少') + Math.abs(n).toFixed(2) + '%');
}
export async function fetchMarketEvents(code: string): Promise<MarketEvent[]> {
  // Narrow history requests keep the eight-period financial diagnosis independent.
  const [earnings, divs] = await Promise.all([
    report(
      code,
      'RPT_F10_FINANCE_MAINFINADATA',
      'REPORT_DATE,NOTICE_DATE,TOTALOPERATEREVETZ,KCFJCXSYJLRTZ',
      'REPORT_DATE',
    ),
    report(code, 'RPT_SHAREBONUS_DET', 'EX_DIVIDEND_DATE,IMPL_PLAN_PROFILE', 'EX_DIVIDEND_DATE'),
  ]);
  const events: MarketEvent[] = [];
  for (const r of earnings) {
    const detail = [
      date(r.REPORT_DATE) + ' 财报',
      yoy('营收', r.TOTALOPERATEREVETZ),
      yoy('扣非利润', r.KCFJCXSYJLRTZ),
    ]
      .filter(Boolean)
      .join(' · ');
    if (r.NOTICE_DATE) events.push({ date: date(r.NOTICE_DATE), kind: 'E', detail });
  }
  for (const r of divs) {
    if (r.EX_DIVIDEND_DATE)
      events.push({
        date: date(r.EX_DIVIDEND_DATE),
        kind: 'D',
        detail: str(r.IMPL_PLAN_PROFILE) || '除权除息，方案暂缺',
      });
  }
  return events.sort((a, b) => a.date.localeCompare(b.date));
}

type Flow = { date: string; stamp: string; amounts: (number | null)[]; ratios: (number | null)[] };
const FLOW_MAX_FAILS = 2;
const FLOW_BACKOFF_MS = 3 * 60 * 1000;
const flowBackoff = {
  live: { fails: 0, pausedUntil: 0 },
  hist: { fails: 0, pausedUntil: 0 },
};

async function flowRows(secid: string, live: boolean): Promise<Flow[]> {
  const bucket = live ? flowBackoff.live : flowBackoff.hist;
  if (Date.now() < bucket.pausedUntil) return [];
  const path = live
    ? 'push2.eastmoney.com/api/qt/stock/fflow/kline/get?lmt=0&klt=1'
    : 'push2his.eastmoney.com/api/qt/stock/fflow/daykline/get?lmt=10&klt=101';
  const url =
    `https://${path}&secid=${encodeURIComponent(secid)}&fields1=f1,f2,f3,f7&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61` +
    (live ? '' : ',f62,f63');
  const res = await fetchJsonWithFallback<{ data?: { klines?: string[] } }>(url).catch(() => null);
  const klines = res?.data?.klines;
  if (!res || !Array.isArray(klines) || klines.length === 0) {
    bucket.fails += 1;
    if (bucket.fails >= FLOW_MAX_FAILS) {
      bucket.pausedUntil = Date.now() + FLOW_BACKOFF_MS;
    }
    return [];
  }
  bucket.fails = 0;
  bucket.pausedUntil = 0;
  // Provider order: main, small, medium, large, super-large.
  const order = [1, 5, 4, 3, 2];
  return klines
    .map((line) => {
      const p = line.split(',');
      return {
        date: date(p[0]),
        stamp: p[0],
        amounts: order.map((i) => safeNum(p[i])),
        ratios: order.map((i) => safeNum(p[i + 5])),
      };
    })
    .filter((r) => r.date && r.amounts[0] !== null);
}

export async function fetchFlows(secid: string) {
  const [days, intraday] = await Promise.all([flowRows(secid, false), flowRows(secid, true)]);
  const last = days[days.length - 1],
    now = intraday[intraday.length - 1];
  if (now && (!last || now.date >= last.date)) {
    if (now.date === last?.date) {
      days.pop();
      // Keep percentages from the same minute as the amounts.
    }
    days.push(now);
  }
  return days.slice(-10);
}
