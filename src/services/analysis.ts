import type { IndexItem, PlainDiagnosis, StockBands, StockFinancial, StockItem } from '../types';
import type { EtfNavInfo, KlineBar, LiveQuote, ValuationPoint } from './eastmoney';

export interface SeriesPoint {
  time: string | number;
  value: number;
}

export interface BollResult {
  upper: SeriesPoint[];
  mid: SeriesPoint[];
  lower: SeriesPoint[];
}

export interface MacdResult {
  dif: SeriesPoint[];
  dea: SeriesPoint[];
  hist: { time: string | number; value: number; color: string }[];
}

export interface TechCard {
  label: string;
  badge: string;
  tone: 'low' | 'mid' | 'high' | 'warn';
  text: string;
}

export interface TechnicalDiagnosis {
  headline: string;
  cards: TechCard[];
  ma20: number | null;
  ma60: number | null;
  ma250: number | null;
  sup60: number | null;
  res60: number | null;
  drawdown1y: number | null;
  volAnn: number | null;
  rsi12: number | null;
  volRatio5_20: number | null;
}

export interface EtfMetrics {
  ret1y: number | null;
  ret3y: number | null;
  ret5y: number | null;
  mdd1y: number | null;
  mdd3y: number | null;
  volAnn: number | null;
  price5yPct: number | null;
  bands: StockBands;
  premiumRate: number | null;
  liquidityBadge: string;
  liquidityTone: 'low' | 'mid' | 'high' | 'warn';
  diagnosis: {
    label: string;
    badge: string;
    tone: 'low' | 'mid' | 'high' | 'warn';
    text: string;
  }[];
  actionHint: string;
}

export function calcSMA(bars: KlineBar[], period: number): SeriesPoint[] {
  const out: SeriesPoint[] = [];
  if (bars.length < period) return out;
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    sum += bars[i].close;
    if (i >= period) sum -= bars[i - period].close;
    if (i >= period - 1) {
      out.push({ time: bars[i].time, value: sum / period });
    }
  }
  return out;
}

export function calcBOLL(bars: KlineBar[], period = 20, mult = 2): BollResult {
  const upper: SeriesPoint[] = [];
  const mid: SeriesPoint[] = [];
  const lower: SeriesPoint[] = [];
  if (bars.length < period) return { upper, mid, lower };
  for (let i = period - 1; i < bars.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += bars[j].close;
    const mean = sum / period;
    let varSum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = bars[j].close - mean;
      varSum += diff * diff;
    }
    const std = Math.sqrt(varSum / period);
    const t = bars[i].time;
    mid.push({ time: t, value: mean });
    upper.push({ time: t, value: mean + mult * std });
    lower.push({ time: t, value: mean - mult * std });
  }
  return { upper, mid, lower };
}

function calcEMAValues(vals: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out: number[] = [];
  let prev = vals[0];
  out.push(prev);
  for (let i = 1; i < vals.length; i++) {
    prev = vals[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

export function calcMACD(
  bars: KlineBar[],
  fast = 12,
  slow = 26,
  signal = 9,
  upColor = '#B83227',
  downColor = '#1B6B4F',
): MacdResult {
  if (bars.length < 2) return { dif: [], dea: [], hist: [] };
  const closes = bars.map((b) => b.close);
  const emaFast = calcEMAValues(closes, fast);
  const emaSlow = calcEMAValues(closes, slow);
  const difVals = closes.map((_, i) => emaFast[i] - emaSlow[i]);
  const deaVals = calcEMAValues(difVals, signal);

  const dif: SeriesPoint[] = [];
  const dea: SeriesPoint[] = [];
  const hist: MacdResult['hist'] = [];
  for (let i = 0; i < bars.length; i++) {
    const h = (difVals[i] - deaVals[i]) * 2;
    dif.push({ time: bars[i].time, value: difVals[i] });
    dea.push({ time: bars[i].time, value: deaVals[i] });
    hist.push({ time: bars[i].time, value: h, color: h >= 0 ? upColor : downColor });
  }
  return { dif, dea, hist };
}

function rsiFromAvg(avgGain: number, avgLoss: number): number {
  if (avgGain === 0 && avgLoss === 0) return 50;
  if (avgLoss === 0) return 100;
  return 100 - 100 / (1 + avgGain / avgLoss);
}

export function calcRSI(bars: KlineBar[], period = 12): SeriesPoint[] {
  const out: SeriesPoint[] = [];
  if (bars.length <= period) return out;
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const d = bars[i].close - bars[i - 1].close;
    if (d >= 0) gainSum += d;
    else lossSum -= d;
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  out.push({ time: bars[period].time, value: rsiFromAvg(avgGain, avgLoss) });

  for (let i = period + 1; i < bars.length; i++) {
    const d = bars[i].close - bars[i - 1].close;
    const g = d > 0 ? d : 0;
    const l = d < 0 ? -d : 0;
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
    out.push({ time: bars[i].time, value: rsiFromAvg(avgGain, avgLoss) });
  }
  return out;
}

export function calcRSIAligned(
  bars: KlineBar[],
  period = 12,
): { time: string | number; value?: number }[] {
  if (!bars.length) return [];
  const head = Math.min(period, bars.length);
  const pad: { time: string | number; value?: number }[] = [];
  for (let i = 0; i < head; i++) pad.push({ time: bars[i].time });
  if (bars.length <= period) return pad;
  return pad.concat(calcRSI(bars, period));
}

function percentileRank(vals: number[], current: number): number {
  if (!vals.length) return 0.5;
  const le = vals.filter((v) => v <= current).length;
  return le / vals.length;
}

function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

export function computePriceBands(weeklyBars: KlineBar[], currentPx?: number): { pct: number | null; bands: StockBands } {
  const closes = weeklyBars.map((b) => b.close).filter((x) => Number.isFinite(x) && x > 0);
  if (closes.length < 10) return { pct: null, bands: { p20: 0, p50: 0, p80: 0 } };
  const sorted = [...closes].sort((a, b) => a - b);
  const px = currentPx && currentPx > 0 ? currentPx : closes[closes.length - 1];
  const digits = px < 20 ? 3 : 2;
  return {
    pct: percentileRank(closes, px),
    bands: {
      p20: Number(quantile(sorted, 0.2).toFixed(digits)),
      p50: Number(quantile(sorted, 0.5).toFixed(digits)),
      p80: Number(quantile(sorted, 0.8).toFixed(digits)),
    },
  };
}

function computeMaxDrawdown(closes: number[]): number | null {
  if (closes.length < 5) return null;
  let peak = closes[0];
  let maxDd = 0;
  for (const c of closes) {
    if (c > peak) peak = c;
    const dd = peak > 0 ? c / peak - 1 : 0;
    if (dd < maxDd) maxDd = dd;
  }
  return maxDd; // negative decimal
}

function computeAnnualizedVol(bars: KlineBar[], lookback = 60, barsPerYear = 244): number | null {
  const slice = bars.slice(-lookback);
  if (slice.length < 15) return null;
  const rets: number[] = [];
  for (let i = 1; i < slice.length; i++) {
    if (slice[i].close > 0 && slice[i - 1].close > 0) {
      rets.push(Math.log(slice[i].close / slice[i - 1].close));
    }
  }
  if (rets.length < 10) return null;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const varSum = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1);
  return Math.sqrt(varSum * barsPerYear);
}

export function buildTechnicalDiagnosis(dailyBars: KlineBar[], quote: LiveQuote | null): TechnicalDiagnosis {
  if (dailyBars.length < 20) {
    return {
      headline: '上市或数据样本较短，暂无法生成完整技术体检。',
      cards: [],
      ma20: null,
      ma60: null,
      ma250: null,
      sup60: null,
      res60: null,
      drawdown1y: null,
      volAnn: null,
      rsi12: null,
      volRatio5_20: null,
    };
  }

  const closes = dailyBars.map((b) => b.close);
  const px = quote?.price && quote.price > 0 ? quote.price : closes[closes.length - 1];
  const dec = quote?.decimals ?? (px < 10 ? 3 : 2);
  const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;

  const ma20 = closes.length >= 20 ? avg(closes.slice(-20)) : null;
  const ma60 = closes.length >= 60 ? avg(closes.slice(-60)) : null;
  const ma250 = closes.length >= 240 ? avg(closes.slice(-Math.min(250, closes.length))) : null;

  const last60 = dailyBars.slice(-60);
  const sup60 = Math.min(...last60.map((b) => b.low));
  const res60 = Math.max(...last60.map((b) => b.high));

  const last250Closes = closes.slice(-250);
  const drawdown1y = computeMaxDrawdown(last250Closes);
  const peak250 = Math.max(...last250Closes);
  const fromPeak = peak250 > 0 ? px / peak250 - 1 : 0;

  const volAnn = computeAnnualizedVol(dailyBars, 60, 244);

  const rsiArr = calcRSI(dailyBars, 12);
  const rsi12 = rsiArr.length ? rsiArr[rsiArr.length - 1].value : null;

  const vols = dailyBars.map((b) => b.volume);
  const v5 = vols.length >= 5 ? avg(vols.slice(-5)) : null;
  const v20 = vols.length >= 20 ? avg(vols.slice(-20)) : null;
  const volRatio5_20 = v5 !== null && v20 && v20 > 0 ? v5 / v20 : null;

  const macd = calcMACD(dailyBars);
  const lastDif = macd.dif.length ? macd.dif[macd.dif.length - 1].value : 0;
  const lastDea = macd.dea.length ? macd.dea[macd.dea.length - 1].value : 0;
  const prevDif = macd.dif.length >= 2 ? macd.dif[macd.dif.length - 2].value : lastDif;
  const prevDea = macd.dea.length >= 2 ? macd.dea[macd.dea.length - 2].value : lastDea;

  // 1. Trend card
  let trendBadge = '震荡整理';
  let trendTone: TechCard['tone'] = 'mid';
  let trendText = '价格在主要均线附近来回拉锯，短期方向尚不明朗，更适合结合估值与定投节奏。';
  if (ma20 && ma60 && ma250 && px > ma20 && ma20 > ma60 && ma60 > ma250) {
    trendBadge = '多头偏强';
    trendTone = 'high';
    trendText = '股价依次站在 20/60/250 日均线上方（市场平均成本被逐步抬高），上升趋势清晰但忌情绪化追高。';
  } else if (ma20 && ma60 && px < ma20 && px < ma60 && (ma250 === null || px < ma250)) {
    trendBadge = '空头承压';
    trendTone = 'low';
    trendText = '股价位于 20/60/250 日均线下方，多数持有人处于浮亏状态，情绪偏冷；若基本面扎实反而适合分批观察。';
  } else if (ma20 && ma60 && px > ma20 && px > ma60) {
    trendBadge = '偏强反弹';
    trendTone = 'mid';
    trendText = '价格已站上月线与季线，短期买盘占优，后续留意年线附近及前高压力。';
  } else if (ma250 && px > ma250 && ma20 && px < ma20) {
    trendBadge = '回踩年线';
    trendTone = 'mid';
    trendText = '长期仍维持年线上方，短期小幅回撤至 20 日均线下方，属于常见技术修正。';
  }

  // 2. Support / Resistance card
  const toSupPct = sup60 > 0 ? (px / sup60 - 1) * 100 : 0;
  const toResPct = res60 > 0 ? (res60 / px - 1) * 100 : 0;
  const srBadge = toSupPct < 4 ? '接近支撑' : toResPct < 4 ? '接近前高' : '区间中部';
  const srTone: TechCard['tone'] = toSupPct < 4 ? 'low' : toResPct < 4 ? 'high' : 'mid';
  const srText = `近 60 日低点支撑约 ${sup60.toFixed(dec)}（距今 +${toSupPct.toFixed(1)}%），高点压力约 ${res60.toFixed(dec)}（上方空间 ${toResPct.toFixed(1)}%）。`;

  // 3. Drawdown & Volatility card
  const volPct = (volAnn ?? 0) * 100;
  const volBadge = volPct >= 38 ? '波动较大' : volPct >= 22 ? '中等波动' : '相对稳健';
  const volTone: TechCard['tone'] = volPct >= 38 ? 'warn' : volPct >= 22 ? 'mid' : 'low';
  const peakClause = fromPeak >= 0
    ? '创近 1 年新高'
    : `距近 1 年高点已回撤 ${(Math.abs(fromPeak) * 100).toFixed(1)}%`;
  const ddText = `${peakClause}（期间最大回撤 ${drawdown1y !== null ? (Math.abs(drawdown1y) * 100).toFixed(1) : '—'}%）；近 60 日年化波动率约 ${volPct.toFixed(1)}%。`;

  // 4. Momentum & Volume card
  const cross =
    prevDif <= prevDea && lastDif > lastDea
      ? 'MACD 刚金叉'
      : prevDif >= prevDea && lastDif < lastDea
      ? 'MACD 刚死叉'
      : lastDif > lastDea
      ? 'MACD 多头区间'
      : 'MACD 偏弱区间';
  const vrText =
    volRatio5_20 === null
      ? ''
      : volRatio5_20 >= 1.35
      ? `，近5日明显放量（${volRatio5_20.toFixed(2)}倍）`
      : volRatio5_20 <= 0.72
      ? `，近5日缩量观望（${volRatio5_20.toFixed(2)}倍）`
      : `，量能处于常态（${volRatio5_20.toFixed(2)}倍）`;
  let momBadge = '冷热中性';
  let momTone: TechCard['tone'] = 'mid';
  if (rsi12 !== null && rsi12 >= 72) {
    momBadge = '短线偏热';
    momTone = 'high';
  } else if (rsi12 !== null && rsi12 <= 28) {
    momBadge = '短线超卖';
    momTone = 'low';
  }
  const momText = `RSI(12) = ${rsi12 !== null ? rsi12.toFixed(1) : '—'}（>72 偏热、<28 超卖）；${cross}${vrText}。`;

  const headline = `${trendBadge} · ${fromPeak >= 0 ? '创近一年新高' : `距近一年高点回撤 ${(Math.abs(fromPeak) * 100).toFixed(1)}%`} · ${momBadge}`;
  return {
    headline,
    cards: [
      { label: '趋势强弱', badge: trendBadge, tone: trendTone, text: trendText },
      { label: '支撑与压力', badge: srBadge, tone: srTone, text: srText },
      { label: '回撤与波动', badge: volBadge, tone: volTone, text: ddText },
      { label: '量能与冷热', badge: momBadge, tone: momTone, text: momText },
    ],
    ma20,
    ma60,
    ma250,
    sup60,
    res60,
    drawdown1y,
    volAnn,
    rsi12,
    volRatio5_20,
  };
}

const HK_FISCAL_YEAR_END_MONTH: Record<string, number> = {
  '09988': 3, // Alibaba: Apr 1 - Mar 31
  '09626': 12,
  '00001': 12,
  '00388': 12,
  '00700': 12,
  '01810': 12,
  '03690': 12,
  '09618': 12,
  '09992': 12,
  '09999': 12,
  '01024': 12,
};

function inferFiscalYearEndMonth(code?: string, financials?: StockFinancial[]): number {
  const norm = code?.replace(/\D/g, '') || '';
  if (norm && HK_FISCAL_YEAR_END_MONTH[norm]) return HK_FISCAL_YEAR_END_MONTH[norm];
  // Infer non-calendar FY reset when consecutive cumulative reports drop sharply right after a non-Dec period
  if (financials && financials.length >= 2) {
    const byMd = new Map<string, number>();
    for (const f of financials) {
      const md = f.report_date?.slice(5, 10);
      if (md && f.revenue_yi !== null && f.revenue_yi !== undefined && f.revenue_yi > 0) {
        if (!byMd.has(md)) byMd.set(md, f.revenue_yi);
      }
    }
    const r03 = byMd.get('03-31');
    const r06 = byMd.get('06-30');
    if (r03 && r06 && r06 < r03 * 0.65) return 3;
    const r06b = byMd.get('06-30');
    const r09 = byMd.get('09-30');
    if (r06b && r09 && r09 < r06b * 0.65) return 6;
    const r09b = byMd.get('09-30');
    const r12 = byMd.get('12-31');
    if (r09b && r12 && r12 < r09b * 0.65) return 9;
  }
  return 12;
}

export function getFiscalAnnMult(
  reportDate?: string,
  period?: string,
  code?: string,
  financials?: StockFinancial[],
): number {
  const md = reportDate?.slice(5, 10) || '';
  const fyEnd = inferFiscalYearEndMonth(code, financials);
  if (fyEnd !== 12 && md.length === 5) {
    const m = Number(md.slice(0, 2));
    if (Number.isFinite(m) && m >= 1 && m <= 12) {
      const elapsed = ((m - fyEnd + 12) % 12) || 12;
      return 12 / elapsed;
    }
  }
  if (period) {
    if (/年报|FY/i.test(period) && md === '12-31') return 1;
    if (/H1|半年/i.test(period)) return 2;
    if (/Q1/i.test(period)) return 4;
    if (/Q3|9M/i.test(period)) return 4 / 3;
  }
  if (md === '03-31') return 4;
  if (md === '06-30') return 2;
  if (md === '09-30') return 4 / 3;
  return 1;
}

export function annualizeRoe(
  latest: StockFinancial | undefined,
  opts?: { code?: string; financials?: StockFinancial[] },
): number | null {
  if (!latest || latest.roe === null || latest.roe === undefined) return null;
  const mult = getFiscalAnnMult(latest.report_date, latest.period, opts?.code, opts?.financials);
  return latest.roe * mult;
}

export function computeValuationBands(
  valHistory: ValuationPoint[],
  currentPe: number | null,
  currentPb: number | null,
): {
  pe5yPct: number | null;
  peBands: StockBands;
  pb5yPct: number | null;
  pbBands: StockBands;
} {
  const peVals = valHistory
    .map((p) => p.pe)
    .filter((v): v is number => v !== null && Number.isFinite(v) && v > 0 && v < 300);
  const pbVals = valHistory
    .map((p) => p.pb)
    .filter((v): v is number => v !== null && Number.isFinite(v) && v > 0 && v < 100);

  let pe5yPct: number | null = null;
  let peBands: StockBands = { p20: 0, p50: 0, p80: 0 };
  if (peVals.length >= 20) {
    const sorted = [...peVals].sort((a, b) => a - b);
    peBands = {
      p20: Number(quantile(sorted, 0.2).toFixed(1)),
      p50: Number(quantile(sorted, 0.5).toFixed(1)),
      p80: Number(quantile(sorted, 0.8).toFixed(1)),
    };
    if (currentPe !== null && Number.isFinite(currentPe) && currentPe > 0) {
      pe5yPct = percentileRank(peVals, currentPe);
    }
  }

  let pb5yPct: number | null = null;
  let pbBands: StockBands = { p20: 0, p50: 0, p80: 0 };
  if (pbVals.length >= 20) {
    const sorted = [...pbVals].sort((a, b) => a - b);
    pbBands = {
      p20: Number(quantile(sorted, 0.2).toFixed(2)),
      p50: Number(quantile(sorted, 0.5).toFixed(2)),
      p80: Number(quantile(sorted, 0.8).toFixed(2)),
    };
    if (currentPb !== null && Number.isFinite(currentPb) && currentPb > 0) {
      pb5yPct = percentileRank(pbVals, currentPb);
    }
  }

  return { pe5yPct, peBands, pb5yPct, pbBands };
}

export interface LiveStockAnalysis {
  diagnosis: PlainDiagnosis;
  price5yPct: number | null;
  priceBands: StockBands;
  pe5yPct: number | null;
  pb5yPct: number | null;
  peBands: StockBands;
  pbBands: StockBands;
  valSource: 'curated' | 'zzshare' | 'price';
  annRoe: number | null;
  refScore: number;
  tags: string[];
}

export function buildLiveStockAnalysis(
  quote: LiveQuote,
  financials: StockFinancial[],
  weeklyBars: KlineBar[],
  curatedMatch?: StockItem | null,
  valHistory: ValuationPoint[] = [],
): LiveStockAnalysis {
  const { pct: price5yPct, bands: priceBands } = computePriceBands(weeklyBars, quote.price);
  const latestFin = financials[0];
  const annRoe = annualizeRoe(latestFin, { code: quote.code, financials }) ?? quote.roe ?? curatedMatch?.ann_roe ?? null;
  const peCur = quote.peTtm ?? curatedMatch?.pe_ttm ?? null;
  const pbCur = quote.pbMrq ?? curatedMatch?.pb_mrq ?? null;
  const sector = quote.sector || curatedMatch?.sector || '';

  const peValid = peCur !== null && Number.isFinite(peCur) && peCur > 0;
  const pbValid = pbCur !== null && Number.isFinite(pbCur) && pbCur > 0;

  const zzBands = computeValuationBands(valHistory, peCur, pbCur);
  // ALWAYS recompute percentiles dynamically against LIVE peCur / pbCur even for curated top-50 stocks!
  const curatedHist: ValuationPoint[] = curatedMatch
    ? curatedMatch.val_series.map((p) => ({ d: p.d, pe: p.pe, pb: p.pb, ps: null, marketCapYi: null }))
    : [];
  const curatedBands = curatedHist.length >= 20 ? computeValuationBands(curatedHist, peCur, pbCur) : null;

  const pe5yPct = !peValid
    ? null
    : curatedBands?.pe5yPct !== null && curatedBands?.pe5yPct !== undefined
    ? curatedBands.pe5yPct
    : zzBands.pe5yPct !== null
    ? zzBands.pe5yPct
    : curatedMatch?.pe_5y_pct ?? null;
  const pb5yPct = !pbValid
    ? null
    : curatedBands?.pb5yPct !== null && curatedBands?.pb5yPct !== undefined
    ? curatedBands.pb5yPct
    : zzBands.pb5yPct !== null
    ? zzBands.pb5yPct
    : curatedMatch?.pb_5y_pct ?? null;
  const peBands =
    curatedBands && curatedBands.peBands.p50 > 0
      ? curatedBands.peBands
      : zzBands.peBands.p50 > 0
      ? zzBands.peBands
      : curatedMatch?.pe_bands || { p20: 0, p50: 0, p80: 0 };
  const pbBands =
    curatedBands && curatedBands.pbBands.p50 > 0
      ? curatedBands.pbBands
      : zzBands.pbBands;
  const valSource: LiveStockAnalysis['valSource'] =
    curatedBands && curatedBands.pe5yPct !== null
      ? 'curated'
      : zzBands.pe5yPct !== null || zzBands.pb5yPct !== null
      ? 'zzshare'
      : 'price';

  // Valuation ("贵不贵？")
  let valBadge = '待观察';
  let valTone: PlainDiagnosis['valuation_tone'] = 'mid';
  let valText = '暂无足够历史估值样本，建议结合业绩增速一起观察。';
  if (peCur !== null && peCur < 0) {
    valBadge = '亏损高波';
    valTone = 'warn';
    if (pb5yPct !== null) {
      valText = `近一年处于亏损状态（PE 失效），改看市净率：当前 PB 处于近5年 ${Math.round(pb5yPct * 100)}% 位置，需结合现金流与减值风险评估安全垫。`;
    } else {
      valText = '近一年整体仍处于亏损或盈利极薄状态，不能简单用市盈率判断是否便宜。';
    }
  } else {
    const pctRef = pe5yPct ?? pb5yPct;
    const pctLabel = pe5yPct !== null ? 'PE-TTM 估值' : pb5yPct !== null ? 'PB 市净率' : '5年股价位置';
    if (pctRef !== null) {
      if (pctRef <= 0.3) {
        valBadge = '便宜';
        valTone = 'low';
        valText = `当前${pctLabel}处于近5年最低的 ${Math.round(pctRef * 100)}% 区间，需排查盈利下修和行业变化。`;
      } else if (pctRef <= 0.7) {
        valBadge = '合理';
        valTone = 'mid';
        valText = `当前${pctLabel}处于近5年 ${Math.round(pctRef * 100)}% 位置，不贵不便宜，属于常态区间。`;
      } else {
        valBadge = '偏贵';
        valTone = 'high';
        valText = `当前${pctLabel}处于近5年偏高的 ${Math.round(pctRef * 100)}% 位置，追高容易买在情绪高点。`;
      }
    }
  }

  const gm = latestFin?.gross_margin ?? null;
  let profBadge = '待观察';
  let profTone: PlainDiagnosis['profit_tone'] = 'mid';
  let profText = '最新财报暂缺 ROE（净资产收益率）数据。';
  if (annRoe !== null) {
    if (annRoe >= 0.2) {
      profBadge = '印钞机级';
      profTone = 'low';
      profText = `按最新报告年化估算，股东每投入 100 元一年大约能赚 ${(annRoe * 100).toFixed(1)} 元${gm ? `，毛利率 ${(gm * 100).toFixed(0)}%` : ''}，赚钱效率顶尖。`;
    } else if (annRoe >= 0.12) {
      profBadge = '赚钱能力强';
      profTone = 'low';
      profText = `年化 ROE 约 ${(annRoe * 100).toFixed(1)}%（股东每投100元约赚 ${(annRoe * 100).toFixed(1)} 元），属于长期优秀水平。`;
    } else if (annRoe >= 0.06) {
      profBadge = '盈利稳健';
      profTone = 'mid';
      profText = `年化 ROE 约 ${(annRoe * 100).toFixed(1)}%，盈利稳定但爆发力一般，更看重分红或估值便宜。`;
    } else {
      profBadge = '盈利偏弱';
      profTone = 'warn';
      profText = `年化 ROE 仅 ${(annRoe * 100).toFixed(1)}%，资金回报偏低，需关注基本面何时拐点。`;
    }
  }

  const revYoy = latestFin?.revenue_yoy ?? null;
  const profYoy = latestFin?.profit_yoy ?? null;
  let growBadge = '待观察';
  let growTone: PlainDiagnosis['growth_tone'] = 'mid';
  let growText = '暂无最新营收/利润同比数据。';
  if (revYoy !== null && profYoy !== null) {
    if (revYoy > 0.1 && profYoy > 0.1) {
      growBadge = '高速双增';
      growTone = 'low';
      growText = `生意规模同比 +${(revYoy * 100).toFixed(1)}%、净利润 +${(profYoy * 100).toFixed(1)}%，收入与利润明显扩张。`;
    } else if (revYoy >= 0 && profYoy >= 0) {
      growBadge = '稳健双增';
      growTone = 'low';
      growText = `营收同比 +${(revYoy * 100).toFixed(1)}%、利润 +${(profYoy * 100).toFixed(1)}%，经营保持正增长。`;
    } else if (revYoy >= 0 && profYoy < 0) {
      growBadge = '增收不增利';
      growTone = 'warn';
      growText = `销售额 +${(revYoy * 100).toFixed(1)}% 但利润 ${(profYoy * 100).toFixed(1)}%，可能面临价格战或研发投入加大。`;
    } else if (revYoy < 0 && profYoy >= 0) {
      growBadge = '减收增利';
      growTone = 'mid';
      growText = `营收 ${(revYoy * 100).toFixed(1)}% 但利润 +${(profYoy * 100).toFixed(1)}%，多靠降本提效或非经常收益，需关注持续性。`;
    } else {
      growBadge = '短期承压';
      growTone = 'high';
      growText = `营收 ${(revYoy * 100).toFixed(1)}%、利润 ${(profYoy * 100).toFixed(1)}%，受行业周期或需求影响暂处逆风期。`;
    }
  }

  const debt = latestFin?.debt_ratio ?? null;
  const isFinancial = /银行|保险|证券|金融/.test(sector);
  let safeBadge = '待观察';
  let safeTone: PlainDiagnosis['safety_tone'] = 'mid';
  let safeText = '暂无最新资产负债率数据。';
  if (isFinancial) {
    safeBadge = '金融正常杠杆';
    safeTone = 'mid';
    safeText = '银行/保险/券商靠吸储和资管运作，负债率 80%–92% 属于行业常态，不代表欠债风险高。';
  } else if (debt !== null) {
    if (debt < 0.4) {
      safeBadge = '财务很稳';
      safeTone = 'low';
      safeText = `负债率仅 ${(debt * 100).toFixed(1)}%（每 100 元资产欠债不到 40 元），账上现金足、抗风险强。`;
    } else if (debt < 0.65) {
      safeBadge = '负债适中';
      safeTone = 'mid';
      safeText = `负债率 ${(debt * 100).toFixed(1)}%，属于实体企业常见安全范围。`;
    } else {
      safeBadge = '留意负债';
      safeTone = 'warn';
      safeText = `负债率 ${(debt * 100).toFixed(1)}% 偏高，需要结合现金流和重资产特征一起评估。`;
    }
  }

  const isCheap = valBadge === '便宜';
  const isQuality = profBadge === '印钞机级' || profBadge === '赚钱能力强';
  let actionHint = '结合后续财报观察资本回报与现金流能否同步改善。';
  if (peCur !== null && peCur < 0) {
    actionHint = '当前处于亏损期，需核实经营现金流和债务到期安排。';
  } else if (pe5yPct === null && pb5yPct === null) {
    actionHint = '缺少可比估值，股价位置无法说明公司是否便宜。';
  } else if (isCheap && growBadge === '短期承压') {
    actionHint = '估值偏低且业绩承压，需排查盈利下修造成的价值陷阱。';
  } else if (isCheap && isQuality) {
    actionHint = '历史估值偏低且资本回报较高，需核实回报能否持续。';
  } else if (isQuality && valBadge === '偏贵') {
    actionHint = '经营回报较强，估值也偏高。盈利低于预期时，价格可能更敏感。';
  }

  // Reference composite score (0-100)
  let score = 50;
  const pctForScore = pe5yPct ?? pb5yPct;
  if (pctForScore !== null) score += (0.5 - pctForScore) * 32;
  if (annRoe !== null) score += Math.min(20, Math.max(-10, (annRoe - 0.1) * 100));
  if (profYoy !== null) score += Math.min(12, Math.max(-12, profYoy * 35));
  if (!isFinancial && debt !== null && debt < 0.45) score += 5;
  if (peCur !== null && peCur < 0) score -= 12;
  const refScore = Math.max(10, Math.min(98, Math.round(score * 10) / 10));

  const tags: string[] = [];
  if (curatedMatch?.tags?.length) {
    tags.push(...curatedMatch.tags);
  } else {
    if ((pe5yPct ?? pb5yPct ?? price5yPct ?? 1) <= 0.3) tags.push('5年低位');
    if (annRoe !== null && annRoe >= 0.15) tags.push('高ROE');
    if (revYoy !== null && profYoy !== null && revYoy > 0 && profYoy > 0) tags.push('营收利润双增');
    if (!isFinancial && debt !== null && debt < 0.45) tags.push('低负债稳健');
  }

  return {
    diagnosis: {
      valuation_badge: valBadge,
      valuation_tone: valTone,
      valuation_text: valText,
      profit_badge: profBadge,
      profit_tone: profTone,
      profit_text: profText,
      growth_badge: growBadge,
      growth_tone: growTone,
      growth_text: growText,
      safety_badge: safeBadge,
      safety_tone: safeTone,
      safety_text: safeText,
      action_hint: actionHint,
    },
    price5yPct,
    priceBands,
    pe5yPct,
    pb5yPct,
    peBands,
    pbBands,
    valSource,
    annRoe,
    refScore,
    tags,
  };
}

const ETF_INDEX_RULES: { codes?: string[]; kws: string[]; idxKws: string[]; exact?: boolean; noFallback?: boolean }[] = [
  // Cross-border / HK-specific rules MUST precede generic A-share sector keywords (e.g. 医药/红利/消费)
  { codes: ['513180', '513130', '513010'], kws: ['恒生科技'], idxKws: ['恒生科技'], exact: true },
  { kws: ['恒生医药', '恒生医疗', '恒生红利', '恒生消费', '恒生互联网', '恒生高股息', '恒生创新药'], idxKws: [], noFallback: true },
  { codes: ['513050', '159605'], kws: ['中概'], idxKws: ['中概'] },
  { codes: ['510900'], kws: ['H股', '恒生国企'], idxKws: ['国企指数', '国企'], exact: false },
  { codes: ['159920', '513660'], kws: ['恒生指数', '恒生ETF', '恒生'], idxKws: ['恒生指数'], exact: true },
  { codes: ['513100', '159941'], kws: ['纳指', '纳斯达克'], idxKws: ['纳斯达克'] },
  { codes: ['513500', '159612'], kws: ['标普500', '标普'], idxKws: ['标普'] },
  { codes: ['510300', '510310', '510330', '159919'], kws: ['沪深300', '300ETF'], idxKws: ['沪深300'] },
  { codes: ['510500', '512500', '159922'], kws: ['中证500', '500ETF'], idxKws: ['中证500'] },
  { codes: ['512100', '159845', '560010'], kws: ['中证1000', '1000ETF'], idxKws: ['中证1000'] },
  { codes: ['512890', '563020', '159545'], kws: ['红利低波'], idxKws: ['红利低波', '中证红利', '红利'] },
  { codes: ['510880', '515080', '515180'], kws: ['红利'], idxKws: ['上证红利', '中证红利', '红利'] },
  { codes: ['159915', '159952'], kws: ['创业板'], idxKws: ['创业板'] },
  { codes: ['588000', '588080', '588050'], kws: ['科创50'], idxKws: ['科创50'] },
  { codes: ['510050', '510100'], kws: ['上证50'], idxKws: ['上证50'] },
  { codes: ['512800', '512820'], kws: ['银行'], idxKws: ['中证银行', '银行'] },
  { codes: ['512010', '159929', '512170'], kws: ['医药', '医疗'], idxKws: ['中证医疗', '医药', '医疗'] },
  { codes: ['512690'], kws: ['酒', '白酒'], idxKws: ['中证白酒', '酒'] },
  { codes: ['159928'], kws: ['消费'], idxKws: ['主要消费', '消费'] },
  { codes: ['512480', '159995'], kws: ['半导体', '芯片'], idxKws: ['半导体', '芯片'] },
  { codes: ['512880', '512000'], kws: ['券商', '证券'], idxKws: ['证券公司', '证券', '券商'] },
];

export function matchIndexForEtf(code: string, name: string, indices: IndexItem[]): IndexItem | null {
  for (const rule of ETF_INDEX_RULES) {
    if (rule.codes?.includes(code) || rule.kws.some((kw) => name.includes(kw))) {
      if (rule.noFallback) return null;
      for (const ik of rule.idxKws) {
        const hit = indices.find((idx) => (rule.exact ? idx.name === ik : idx.name.includes(ik)));
        if (hit) return hit;
      }
      if (rule.kws.some((kw) => kw.includes('恒生'))) return null;
    }
  }
  return null;
}

export type EtfMarketType = 'cn' | 'hk' | 'us' | 'commodity_bond' | 'other';

export function classifyEtfMarket(code: string, name: string, matchedIndex: IndexItem | null): EtfMarketType {
  if (/黄金|白银|原油|豆粕|有色期货|国债|政金债|短融|城投债|可转债|债券|货币|现金/.test(name)) {
    return 'commodity_bond';
  }
  if (/纳指|纳斯达克|标普|道琼斯|美股|日经|德国|法国|印度|越南|沙特|亚太|全球/.test(name)) {
    return 'us';
  }
  if (
    /恒生|H股|港股|中概/.test(name) ||
    matchedIndex?.group === 'hk' ||
    ['513180', '513130', '513010', '513050', '159605', '510900', '159920', '513660'].includes(code)
  ) {
    return 'hk';
  }
  if (/^513|^1596|^1595|^520/.test(code) && !matchedIndex) {
    return 'other';
  }
  if (matchedIndex && (matchedIndex.group === 'broad' || matchedIndex.group === 'dividend_style' || matchedIndex.group === 'sector')) {
    return 'cn';
  }
  return /沪深|上证|深证|创业板|科创|中证|国证|红利|银行|券商|证券|消费|白酒|医疗|医药|半导体|芯片|军工|新能源|光伏|电力|煤炭/.test(name)
    ? 'cn'
    : 'other';
}

export function buildEtfMetrics(
  quote: LiveQuote,
  weeklyBars: KlineBar[],
  dailyBars: KlineBar[],
  navInfo: EtfNavInfo | null,
  matchedIndex: IndexItem | null,
): EtfMetrics {
  const { pct: price5yPct, bands } = computePriceBands(weeklyBars, quote.price);
  const wCloses = weeklyBars.map((b) => b.close).filter((x) => x > 0);
  const retOf = (weeksBack: number) => {
    if (wCloses.length <= weeksBack) return null;
    const base = wCloses[wCloses.length - 1 - weeksBack];
    return base > 0 ? quote.price / base - 1 : null;
  };
  const ret1y = retOf(52);
  const ret3y = retOf(156);
  const ret5y = wCloses.length >= 240 ? quote.price / wCloses[wCloses.length - Math.min(260, wCloses.length)] - 1 : null;

  const mdd1y = computeMaxDrawdown(dailyBars.slice(-250).map((b) => b.close));
  const mdd3y = computeMaxDrawdown(wCloses.slice(-156));
  const volAnn = computeAnnualizedVol(dailyBars, 60, 244);

  const estNav = navInfo?.estNav ?? null;
  const premiumRate = estNav && estNav > 0 ? quote.price / estNav - 1 : null;

  const amt = quote.amountYi;
  const liquidityBadge = amt >= 2 ? '流动性极佳' : amt >= 0.3 ? '流动性良好' : '成交偏清淡';
  const liquidityTone: EtfMetrics['liquidityTone'] = amt >= 2 ? 'low' : amt >= 0.3 ? 'mid' : 'warn';

  // 1. Valuation / 5Y Position
  const refPct = matchedIndex?.pe_pct ?? price5yPct;
  const refLabel = matchedIndex?.pe_pct !== null && matchedIndex?.pe_pct !== undefined ? `${matchedIndex.name} PE分位` : '5年价格位置';
  let valBadge = '待观察';
  let valTone: EtfMetrics['liquidityTone'] = 'mid';
  let valText = '缺少可比较的历史数据。';
  if (refPct !== null) {
    if (refPct <= 0.3) {
      valBadge = '历史低位';
      valTone = 'low';
      valText = `${refLabel}仅 ${Math.round(refPct * 100)}%，处于历史偏低区间，仍需核实盈利与成分变化。`;
    } else if (refPct <= 0.7) {
      valBadge = '历史中段';
      valTone = 'mid';
      valText = `${refLabel}位于 ${Math.round(refPct * 100)}%，处在历史中段。`;
    } else {
      valBadge = '历史高位';
      valTone = 'high';
      valText = `${refLabel}已达 ${Math.round(refPct * 100)}%，处在历史偏高区间。`;
    }
  }

  // 2. Premium / Liquidity
  let premBadge = liquidityBadge;
  let premTone: EtfMetrics['liquidityTone'] = liquidityTone;
  let premText = `今日成交额 ${amt >= 1 ? `${amt.toFixed(2)} 亿元` : `${(amt * 10000).toFixed(0)} 万元`}，`;
  if (premiumRate !== null) {
    const pp = premiumRate * 100;
    if (pp > 1.5) {
      premBadge = '明显溢价';
      premTone = 'high';
      premText += `场内价格比估净值贵了 +${pp.toFixed(2)}%，留意溢价回落风险。`;
    } else if (pp < -0.5) {
      premBadge = '估算折价';
      premTone = 'low';
      premText += `相对估净值折价 ${pp.toFixed(2)}%，仍需考虑买卖价差。`;
    } else {
      premText += `估算折溢价仅 ${pp >= 0 ? '+' : ''}${pp.toFixed(2)}%，估净值与真实净值可能有偏差。`;
    }
  } else {
    premText += '暂无可靠估净值，成交金额无法单独说明买卖价差和滑点。';
  }

  // 3. Volatility & Drawdown
  const volPct = (volAnn ?? 0) * 100;
  const volBadge = volAnn === null ? '样本不足' : volPct >= 28 ? '高波动' : volPct >= 16 ? '中等波动' : '相对稳健';
  const volTone: EtfMetrics['liquidityTone'] = volPct >= 28 ? 'warn' : volPct >= 16 ? 'mid' : 'low';
  const volText = volAnn === null ? '历史数据不足，无法计算波动率。' : `近 60 日年化波动率 ${volPct.toFixed(1)}%；近 1 年最大回撤 ${mdd1y !== null ? (Math.abs(mdd1y) * 100).toFixed(1) : '—'}%${mdd3y !== null ? `，近 3 年最大回撤 ${(Math.abs(mdd3y) * 100).toFixed(1)}%` : ''}。买入前问自己：能接受账面临时浮亏这个幅度吗？`;

  const fitBadge = matchedIndex ? '核对指数' : '指数待核';
  const fitTone = 'mid';
  const fitText = '核对指数编制规则、持仓集中度、跟踪误差和基金费率。行业基金的持仓可能高度集中。';
  const actionHint = premiumRate !== null && premiumRate > 0.015
    ? '场内价格明显高于估净值。即使指数不变，溢价回落也会影响场内价格。'
    : matchedIndex?.pe_pct == null ? '缺少对应指数估值。历史价格位置无法说明指数是否低估。'
    : '结合成分股盈利变化核对估值分位，留意指数调整带来的可比性变化。';

  return {
    ret1y,
    ret3y,
    ret5y,
    mdd1y,
    mdd3y,
    volAnn,
    price5yPct,
    bands,
    premiumRate,
    liquidityBadge,
    liquidityTone,
    diagnosis: [
      { label: '贵不贵（位置）', badge: valBadge, tone: valTone, text: valText },
      { label: '溢折价与流动性', badge: premBadge, tone: premTone, text: premText },
      { label: '波动与回撤体验', badge: volBadge, tone: volTone, text: volText },
      { label: '定投适配度', badge: fitBadge, tone: fitTone, text: fitText },
    ],
    actionHint,
  };
}

export interface FinancialOneLiner {
  periodLabel: string;
  tone: 'good' | 'mid' | 'warn';
  sentence: string;
  tags: { text: string; tone: 'good' | 'mid' | 'warn' }[];
}

function fmtPctText(v: number, signed = false, digits = 1): string {
  const s = signed && v > 0 ? '+' : '';
  return `${s}${(v * 100).toFixed(digits)}%`;
}

function finPeriodLabel(f: StockFinancial): string {
  const d = f.report_date || '';
  if (f.period) return d ? `${f.period} (${d})` : f.period;
  const yr = d.slice(0, 4);
  if (d.endsWith('-03-31')) return `${yr}年一季报 (${d})`;
  if (d.endsWith('-06-30')) return `${yr}年中报 (${d})`;
  if (d.endsWith('-09-30')) return `${yr}年三季报 (${d})`;
  if (d.endsWith('-12-31')) return `${yr}年年报 (${d})`;
  return d || '最新财报';
}

export function buildFinancialOneLiner(input: {
  financials: StockFinancial[];
  annRoe?: number | null;
  ncoToProfit?: number | null;
  deductRatio?: number | null;
  isFinancial?: boolean;
  dangerCount?: number;
  ttmDivYield?: number | null;
}): FinancialOneLiner | null {
  const f = input.financials?.[0];
  if (!f) return null;
  const tags: { text: string; tone: 'good' | 'mid' | 'warn' }[] = [];
  const clauses: string[] = [];

  const rev = f.revenue_yoy;
  const prof = f.profit_yoy;
  const roe = input.annRoe ?? annualizeRoe(f);
  const nco = input.ncoToProfit;
  const ded = input.deductRatio;
  const debt = f.debt_ratio;
  const isFin = Boolean(input.isFinancial);

  // 1. Growth clause
  const isLossNarrowing =
    f.profit_yi != null &&
    Number.isFinite(f.profit_yi) &&
    f.profit_yi < 0 &&
    prof != null &&
    Number.isFinite(prof) &&
    prof > 0;
  if (rev != null && Number.isFinite(rev) && prof != null && Number.isFinite(prof)) {
    if (isLossNarrowing) {
      if (rev >= 0) {
        clauses.push(`营收正增长且亏损收窄（营收 ${fmtPctText(rev, true)}、同比减亏 ${fmtPctText(prof)}），仍处于亏损期需关注扭亏进度`);
      } else {
        clauses.push(`收入回落但亏损收窄（营收 ${fmtPctText(rev, true)}、同比减亏 ${fmtPctText(prof)}），仍处于亏损期需关注盈利拐点`);
      }
      tags.push({ text: '同比减亏', tone: 'mid' });
    } else if (rev >= 0.15 && prof >= 0.15) {
      clauses.push(`营收与利润双双高增（营收 ${fmtPctText(rev, true)}、净利 ${fmtPctText(prof, true)}），生意处于扩张期`);
      tags.push({ text: '双增扩张', tone: 'good' });
    } else if (rev >= 0 && prof >= 0) {
      clauses.push(`营收与利润保持正增长（营收 ${fmtPctText(rev, true)}、净利 ${fmtPctText(prof, true)}），经营基本盘较稳`);
      tags.push({ text: '稳健增长', tone: 'good' });
    } else if (rev >= 0 && prof < 0) {
      clauses.push(`增收不增利（营收 ${fmtPctText(rev, true)}、净利 ${fmtPctText(prof, true)}），盈利承压需留意毛利或费用变化`);
      tags.push({ text: '增收不增利', tone: 'warn' });
    } else if (rev < 0 && prof >= 0) {
      clauses.push(`收入回落但利润反增（营收 ${fmtPctText(rev, true)}、净利 ${fmtPctText(prof, true)}），多靠降本或非经常项，需看持续性`);
      tags.push({ text: '减收增利', tone: 'mid' });
    } else {
      clauses.push(`营收和利润同步下滑（营收 ${fmtPctText(rev, true)}、净利 ${fmtPctText(prof, true)}），当前经营处于逆风期`);
      tags.push({ text: '营收净利双降', tone: 'warn' });
    }
  } else if (f.revenue_yi != null && f.profit_yi != null) {
    clauses.push(`当期实现营收 ${f.revenue_yi.toFixed(1)} 亿、归母净利 ${f.profit_yi.toFixed(1)} 亿`);
  }

  // 2. Quality & Profitability clause
  const isLossPeriod = f.profit_yi != null && Number.isFinite(f.profit_yi) && f.profit_yi <= 0;
  if (!isFin && isLossPeriod) {
    if (f.ocf_yi != null && Number.isFinite(f.ocf_yi) && f.ocf_yi < 0) {
      clauses.push(`当期亏损且经营现金流为负（${f.ocf_yi.toFixed(1)} 亿元），须严防持续失血`);
      tags.push({ text: '亏损且失血', tone: 'warn' });
    } else if (f.ocf_yi != null && Number.isFinite(f.ocf_yi) && f.ocf_yi >= 0) {
      clauses.push(`当期账面亏损但经营现金流仍为正（${f.ocf_yi.toFixed(1)} 亿元），仍有一定造血缓冲`);
      tags.push({ text: '亏损但有现金流', tone: 'mid' });
    } else {
      clauses.push(`当期利润处于亏损状态，传统净现比失效，需重点关注扭亏与现金流变化`);
      tags.push({ text: '当期亏损', tone: 'warn' });
    }
  } else if (!isFin && nco != null && Number.isFinite(nco) && nco < 0.7) {
    clauses.push(`经营现金流明显弱于账面利润（净现比 ${nco.toFixed(2)}），谨防纸面富贵`);
    tags.push({ text: '现金流偏弱', tone: 'warn' });
  } else if (!isFin && nco != null && Number.isFinite(nco) && nco >= 1.0 && roe != null && roe >= 0.15) {
    clauses.push(`每赚 1 元利润收回 ${nco.toFixed(2)} 元现金且年化 ROE 达 ${fmtPctText(roe)}，赚钱含金量很硬`);
    tags.push({ text: '真金白银', tone: 'good' });
  } else if (ded != null && Number.isFinite(ded) && ded < 0.75) {
    clauses.push(`扣非净利仅占归母 ${fmtPctText(ded, false, 0)}，主业成色需重点核实`);
    tags.push({ text: '非经常项偏高', tone: 'warn' });
  } else if (roe != null && Number.isFinite(roe) && roe >= 0.15) {
    const gmTxt = f.gross_margin != null ? `（毛利率 ${fmtPctText(f.gross_margin)}）` : '';
    clauses.push(`年化 ROE 达 ${fmtPctText(roe)}${gmTxt}，资本回报能力较强`);
    tags.push({ text: '高回报', tone: 'good' });
  } else if (roe != null && Number.isFinite(roe) && roe < -0.1) {
    clauses.push(`年化 ROE 低至 ${fmtPctText(roe)}，大幅亏损且资本消耗明显`);
    tags.push({ text: '大幅亏损', tone: 'warn' });
  } else if (roe != null && Number.isFinite(roe) && roe < 0.06) {
    clauses.push(`年化 ROE 仅 ${fmtPctText(roe)}，赚钱效率偏低`);
    tags.push({ text: '回报偏低', tone: 'warn' });
  } else if (f.gross_margin != null && f.net_margin != null) {
    clauses.push(`毛利率 ${fmtPctText(f.gross_margin)}、净利率 ${fmtPctText(f.net_margin)}`);
  }

  // 3. Safety / Closing clause
  let safetyAdded = false;
  if (!isFin && debt != null && Number.isFinite(debt) && debt >= 0.7) {
    clauses.push(`资产负债率偏高（${fmtPctText(debt)}），须严控偿债风险`);
    tags.push({ text: '高负债', tone: 'warn' });
    safetyAdded = true;
  }
  if (input.dangerCount && input.dangerCount > 0) {
    clauses.push(`同时触发 ${input.dangerCount} 项财务红牌，买前务必先排雷。`);
    tags.push({ text: '有财务红牌', tone: 'warn' });
    safetyAdded = true;
  } else if (safetyAdded) {
    clauses[clauses.length - 1] += '。';
  } else if (!isFin && debt != null && Number.isFinite(debt) && debt <= 0.4) {
    clauses.push(`负债率仅 ${fmtPctText(debt)} 家底稳健，重点看估值性价比。`);
    tags.push({ text: '低负债稳健', tone: 'good' });
  } else if (input.ttmDivYield != null && Number.isFinite(input.ttmDivYield) && input.ttmDivYield >= 0.035) {
    clauses.push(`近一年股息率约 ${fmtPctText(input.ttmDivYield)}，具备一定现金分红安全垫。`);
    tags.push({ text: '高股息垫底', tone: 'good' });
  } else {
    clauses.push('整体财务结构尚可，结合估值分位与行业景气度跟踪。');
  }

  const warnCount = tags.filter((t) => t.tone === 'warn').length;
  const goodCount = tags.filter((t) => t.tone === 'good').length;
  const bothDown = rev != null && prof != null && rev < 0 && prof < 0;
  const deepLoss = roe != null && Number.isFinite(roe) && roe < -0.1;
  const tone: 'good' | 'mid' | 'warn' =
    (input.dangerCount && input.dangerCount > 0) || warnCount >= 2 || bothDown || deepLoss
      ? 'warn'
      : warnCount === 0 && goodCount >= 2
      ? 'good'
      : 'mid';

  const body = clauses.slice(0, -1).join('；');
  const tail = clauses[clauses.length - 1] || '';
  const sentence = body ? `${body}；${tail}` : tail;

  return {
    periodLabel: finPeriodLabel(f),
    tone,
    sentence,
    tags: tags.slice(0, 4),
  };
}
