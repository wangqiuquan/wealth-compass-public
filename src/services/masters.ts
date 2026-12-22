import type {
  GlobalSnapshot,
  IndexItem,
  MasterStylePref,
  StockBands,
  StockCashflowRow,
  StockDividendRow,
  StockFinancial,
  StockItem,
} from '../types';
import type { EtfMetrics, TechnicalDiagnosis } from './analysis';
import type { LiveQuote } from './eastmoney';

export type MasterId = 'buffett' | 'graham' | 'lynch' | 'marks' | 'oneil' | 'bogle';
export type VerdictTone = 'bull' | 'lean' | 'neutral' | 'avoid';

export interface RedFlagItem {
  level: 'danger' | 'warn' | 'ok';
  title: string;
  detail: string;
}

export interface DupontSummary {
  netMargin: number | null; // decimal
  assetTurnover: number | null; // annualized turns
  equityMultiplier: number | null; // ratio
  impliedRoe: number | null; // decimal
  archetype: string;
  plainNote: string;
}

export interface PriceAnchors {
  mode: 'pe' | 'pb' | 'price';
  modeLabel: string;
  cheapPx: number;
  fairPx: number;
  expensivePx: number;
  vsFairPct: number | null; // positive = above fair (premium), negative = below fair (discount)
  positionPct: number; // 0-100 visual marker position across cheap..expensive range
  grahamNumber: number | null;
  earningsYield: number | null; // decimal e.g. 0.05 = 5%
  cn10yPct: number; // e.g. 1.8 = 1.8%
  plainNote: string;
}

export interface DeepHealthReport {
  isFinancial: boolean;
  annRoic: number | null;
  annOcfYi: number | null;
  annFcfYi: number | null;
  latestCapexYi: number | null;
  latestOcfYi: number | null;
  latestFcfYi: number | null;
  fcfYield: number | null;
  deductProfitYi: number | null;
  deductProfitYoy: number | null;
  deductRatio: number | null; // deduct / parent net profit
  ncoToProfit: number | null; // OCF / net profit
  ocfToRev: number | null; // OCF / revenue
  ocfPerShare: number | null;
  currentRatio: number | null;
  quickRatio: number | null;
  arDays: number | null;
  invDays: number | null;
  ttmDivPerShare: number;
  ttmDivYield: number; // decimal
  divVsBondMultiple: number | null;
  divPayoutRatio: number | null;
  lastDivYear: string | null;
  yearsSinceDiv: number | null;
  recentDividends: StockDividendRow[];
  dupont: DupontSummary;
  priceAnchors: PriceAnchors;
  redFlags: RedFlagItem[];
  dangerCount: number;
  warnCount: number;
}

export interface CostBasisEval {
  costPrice: number;
  currentPrice: number;
  pnlPct: number; // decimal
  marginVsFairPct: number | null; // positive = bought cheaper than fair value
  upsideToTargetPct: number | null;
  downsideToRiskPct: number | null;
  rewardRiskRatio: number | null;
  targetPrice: number | null;
  riskPrice: number | null;
  note: string;
}

export interface MasterVerdict {
  id: MasterId;
  name: string;
  school: string;
  score: number; // 0-100
  badge: string;
  tone: VerdictTone;
  weight: number; // 0-1 normalized
  signals: string[];
  comment: string;
  quote: string;
}

export interface MasterReport {
  mode: 'stock' | 'etf' | 'curated_lite';
  stylePref: MasterStylePref;
  styleLabel: string;
  compositeScore: number;
  verdictLabel: string;
  verdictTone: VerdictTone;
  dcaMultiple?: string;
  actionPlan: string;
  invalidationRules: string[];
  verdicts: MasterVerdict[];
  disclaimer: string;
}

export const MASTER_STYLES: { key: MasterStylePref; label: string; short: string; desc: string }[] = [
  { key: 'balanced', label: '均衡默认', short: '均衡', desc: '六派均衡参考，兼顾质量、估值、周期与趋势' },
  { key: 'value', label: '稳健价值', short: '价值', desc: '重仓巴菲特/格雷厄姆/马克斯，强调安全边际与分红' },
  { key: 'growth', label: '成长平衡', short: '成长', desc: '提高彼得·林奇与巴菲特权重，聚焦 PEG 与盈利扩张' },
  { key: 'momentum', label: '趋势波段', short: '趋势', desc: '提高欧奈尔与周期温度权重，强调均线与量价顺势' },
];

const STOCK_WEIGHTS: Record<MasterStylePref, Record<MasterId, number>> = {
  balanced: { buffett: 0.22, graham: 0.18, lynch: 0.16, marks: 0.16, oneil: 0.14, bogle: 0.14 },
  value: { buffett: 0.3, graham: 0.26, lynch: 0.06, marks: 0.18, oneil: 0.04, bogle: 0.16 },
  growth: { buffett: 0.24, graham: 0.08, lynch: 0.3, marks: 0.14, oneil: 0.18, bogle: 0.06 },
  momentum: { buffett: 0.12, graham: 0.06, lynch: 0.18, marks: 0.22, oneil: 0.36, bogle: 0.06 },
};

const ETF_WEIGHTS: Record<MasterStylePref, { bogle: number; marks: number; oneil: number }> = {
  balanced: { bogle: 0.4, marks: 0.35, oneil: 0.25 },
  value: { bogle: 0.48, marks: 0.42, oneil: 0.1 },
  growth: { bogle: 0.38, marks: 0.3, oneil: 0.32 },
  momentum: { bogle: 0.2, marks: 0.28, oneil: 0.52 },
};

function clamp(v: number, lo = 0, hi = 100): number {
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

function getAnnMult(reportDate?: string): number {
  const md = reportDate?.slice(5, 10) || '';
  if (md === '03-31') return 4;
  if (md === '06-30') return 2;
  if (md === '09-30') return 4 / 3;
  return 1;
}

function verdictFromScore(score: number): { badge: string; tone: VerdictTone } {
  if (score >= 72) return { badge: '符合标准', tone: 'bull' };
  if (score >= 58) return { badge: '偏多观察', tone: 'lean' };
  if (score >= 42) return { badge: '中性观望', tone: 'neutral' };
  return { badge: '谨慎回避', tone: 'avoid' };
}

function compositeFromVerdicts(verdicts: MasterVerdict[]): { score: number; label: string; tone: VerdictTone } {
  const wSum = verdicts.reduce((a, v) => a + v.weight, 0) || 1;
  const score = Math.round(verdicts.reduce((a, v) => a + v.score * v.weight, 0) / wSum);
  if (score >= 72) return { score, label: '多派共振偏多', tone: 'bull' };
  if (score >= 58) return { score, label: '整体偏积极 · 分批研究', tone: 'lean' };
  if (score >= 42) return { score, label: '分歧中性 · 保持耐心', tone: 'neutral' };
  return { score, label: '谨慎防守 · 多派提示回避', tone: 'avoid' };
}

function parseCn10yPct(cn10yRaw?: number | null): number {
  if (cn10yRaw === null || cn10yRaw === undefined || !Number.isFinite(cn10yRaw) || cn10yRaw <= 0) {
    return 1.8;
  }
  return cn10yRaw < 0.2 ? cn10yRaw * 100 : cn10yRaw;
}

function computePriceAnchors(
  price: number,
  peCur: number | null,
  pbCur: number | null,
  bps: number | null,
  peBands: StockBands,
  pbBands: StockBands,
  priceBands: StockBands,
  cn10yPct: number,
  decimals: number,
): PriceAnchors {
  const epsTtm = peCur !== null && peCur > 0 ? price / peCur : null;
  const earningsYield = peCur !== null && peCur > 0 ? 1 / peCur : null;
  const grahamNumber =
    epsTtm !== null && epsTtm > 0 && bps !== null && bps > 0 ? Math.sqrt(22.5 * epsTtm * bps) : null;

  let mode: PriceAnchors['mode'] = 'price';
  let modeLabel = '5年周线价格分位锚';
  let cheapPx = priceBands.p20 > 0 ? priceBands.p20 : price * 0.8;
  let fairPx = priceBands.p50 > 0 ? priceBands.p50 : price;
  let expensivePx = priceBands.p80 > 0 ? priceBands.p80 : price * 1.2;

  if (epsTtm !== null && epsTtm > 0 && peBands.p20 > 0 && peBands.p50 > 0 && peBands.p80 > 0) {
    mode = 'pe';
    modeLabel = '5年 PE 估值带 × 当前 TTM 每股收益反推';
    cheapPx = epsTtm * peBands.p20;
    fairPx = epsTtm * peBands.p50;
    expensivePx = epsTtm * peBands.p80;
  } else if (bps !== null && bps > 0 && pbBands.p20 > 0 && pbBands.p50 > 0 && pbBands.p80 > 0) {
    mode = 'pb';
    modeLabel = '5年 PB 估值带 × 最新每股净资产反推';
    cheapPx = bps * pbBands.p20;
    fairPx = bps * pbBands.p50;
    expensivePx = bps * pbBands.p80;
  }

  // Ensure monotonic order
  const sorted = [cheapPx, fairPx, expensivePx].sort((a, b) => a - b);
  cheapPx = sorted[0];
  fairPx = sorted[1];
  expensivePx = sorted[2];

  const vsFairPct = fairPx > 0 ? price / fairPx - 1 : null;
  const loBound = cheapPx * 0.9;
  const hiBound = expensivePx * 1.1;
  const positionPct = hiBound > loBound ? clamp(((price - loBound) / (hiBound - loBound)) * 100, 2, 98) : 50;

  const eyPct = earningsYield !== null ? earningsYield * 100 : null;
  let plainNote = `当前价 ¥${price.toFixed(decimals)} 相对中枢价 ¥${fairPx.toFixed(decimals)}`;
  if (vsFairPct !== null) {
    if (vsFairPct <= -0.15) plainNote += `折价 ${(Math.abs(vsFairPct) * 100).toFixed(1)}%，安全垫较厚`;
    else if (vsFairPct >= 0.15) plainNote += `溢价 ${(vsFairPct * 100).toFixed(1)}%，已透支部分预期`;
    else plainNote += `偏离 ${(vsFairPct >= 0 ? '+' : '')}${(vsFairPct * 100).toFixed(1)}%，靠近历史中枢`;
  }
  if (eyPct !== null) {
    const twiceBond = cn10yPct * 2;
    plainNote += `；盈利收益率 ${eyPct.toFixed(2)}%${eyPct >= twiceBond ? ' ≥ ' : ' < '}2倍国债(${twiceBond.toFixed(2)}%)。`;
  } else {
    plainNote += '；当前盈利为负或无 PE，暂用 PB/价格带作参考。';
  }

  return {
    mode,
    modeLabel,
    cheapPx,
    fairPx,
    expensivePx,
    vsFairPct,
    positionPct,
    grahamNumber,
    earningsYield,
    cn10yPct,
    plainNote,
  };
}

export function buildDeepHealth(args: {
  quote: LiveQuote;
  financials: StockFinancial[];
  cashflow: StockCashflowRow[];
  dividends: StockDividendRow[];
  peBands: StockBands;
  pbBands: StockBands;
  priceBands: StockBands;
  pe5yPct: number | null;
  pb5yPct: number | null;
  cn10y?: number | null;
  sectorHint?: string;
}): DeepHealthReport {
  const { quote, financials, cashflow, dividends, peBands, pbBands, priceBands, pe5yPct, pb5yPct, cn10y, sectorHint } = args;
  const latestFin = financials[0];
  const latestCf = cashflow[0];
  const sector = sectorHint || quote.sector || '';
  const isFinancial = /银行|保险|证券|金融/.test(sector);
  const cn10yPct = parseCn10yPct(cn10y);

  const annMult = getAnnMult(latestFin?.report_date);
  const cfMult = getAnnMult(latestCf?.report_date);

  const annRoic = latestFin?.roic !== null && latestFin?.roic !== undefined ? latestFin.roic * annMult : null;
  const latestOcfYi = latestCf?.ocf_yi ?? latestFin?.ocf_yi ?? null;
  const latestCapexYi = latestCf?.capex_yi ?? null;
  const latestFcfYi =
    latestCf?.fcf_yi !== null && latestCf?.fcf_yi !== undefined
      ? latestCf.fcf_yi
      : latestOcfYi !== null && latestCapexYi !== null
      ? latestOcfYi - latestCapexYi
      : null;
  const annOcfYi = latestOcfYi !== null ? latestOcfYi * (latestCf ? cfMult : annMult) : null;
  const annFcfYi = latestFcfYi !== null ? latestFcfYi * cfMult : null;
  const fcfYield =
    annFcfYi !== null && quote.marketCapYi && quote.marketCapYi > 0 ? annFcfYi / quote.marketCapYi : null;

  const deductProfitYi = latestFin?.deduct_profit_yi ?? null;
  const deductProfitYoy = latestFin?.deduct_profit_yoy ?? null;
  const profitYi = latestFin?.profit_yi ?? null;
  const deductRatio =
    deductProfitYi !== null && profitYi !== null && profitYi > 0 ? deductProfitYi / profitYi : null;

  const ncoToProfit =
    latestFin?.ocf_to_profit !== null && latestFin?.ocf_to_profit !== undefined
      ? latestFin.ocf_to_profit
      : latestOcfYi !== null && profitYi !== null && profitYi > 0
      ? latestOcfYi / profitYi
      : null;
  const ocfToRev = latestFin?.ocf_to_rev ?? null;
  const ocfPerShare = latestFin?.ocf_per_share ?? null;
  const currentRatio = latestFin?.current_ratio ?? null;
  const quickRatio = latestFin?.quick_ratio ?? null;
  const arDays = latestFin?.ar_days ?? null;
  const invDays = latestFin?.inv_days ?? null;

  // TTM cash dividend calculation
  const nowMs = Date.now();
  const cutoffMs = nowMs - 375 * 86400 * 1000;
  let ttmDiv10 = 0;
  let foundInWindow = false;
  for (const d of dividends) {
    if (d.ex_date) {
      const ts = Date.parse(`${d.ex_date}T00:00:00Z`);
      if (Number.isFinite(ts) && ts >= cutoffMs && ts <= nowMs + 45 * 86400 * 1000) {
        ttmDiv10 += d.pretax_rmb_per_10;
        foundInWindow = true;
      }
    }
  }
  if (!foundInWindow && dividends.length > 0) {
    const newest = dividends[0];
    const yr = Number(newest.report_date.slice(0, 4));
    const curYr = new Date().getUTCFullYear();
    if (newest.progress.includes('实施') && curYr - yr <= 1) {
      ttmDiv10 = newest.pretax_rmb_per_10;
    }
  }
  const ttmDivPerShare = ttmDiv10 / 10;
  const ttmDivYield = quote.price > 0 ? ttmDivPerShare / quote.price : 0;
  const divVsBondMultiple = cn10yPct > 0 ? (ttmDivYield * 100) / cn10yPct : null;

  const epsTtm = quote.peTtm !== null && quote.peTtm > 0 ? quote.price / quote.peTtm : null;
  const divPayoutRatio =
    epsTtm !== null && epsTtm > 0 && ttmDivPerShare > 0 ? ttmDivPerShare / epsTtm : null;

  const lastDivYear = dividends[0]?.report_date?.slice(0, 4) ?? null;
  const yearsSinceDiv = lastDivYear ? Math.max(0, new Date().getUTCFullYear() - Number(lastDivYear)) : null;

  // DuPont 3-factor decomposition (ROE = Net Margin × Asset Turnover × Equity Multiplier)
  const netMargin = latestFin?.net_margin ?? null;
  const assetTurnover =
    latestFin?.revenue_yi !== null &&
    latestFin?.revenue_yi !== undefined &&
    latestFin?.total_assets_yi &&
    latestFin.total_assets_yi > 0
      ? (latestFin.revenue_yi * annMult) / latestFin.total_assets_yi
      : latestFin?.asset_turn_days && latestFin.asset_turn_days > 0
      ? 360 / latestFin.asset_turn_days
      : null;
  const equityMultiplier =
    latestFin?.total_assets_yi && latestFin?.total_equity_yi && latestFin.total_equity_yi > 0
      ? latestFin.total_assets_yi / latestFin.total_equity_yi
      : latestFin?.debt_ratio !== null && latestFin?.debt_ratio !== undefined && latestFin.debt_ratio < 0.98
      ? 1 / (1 - latestFin.debt_ratio)
      : null;
  const impliedRoe =
    netMargin !== null && assetTurnover !== null && equityMultiplier !== null
      ? netMargin * assetTurnover * equityMultiplier
      : null;

  let archetype = '均衡稳健型';
  let plainNote = '净利率、资产周转与财务杠杆三者相对均衡，没有单一极端的风险敞口。';
  if (netMargin !== null && netMargin < 0) {
    archetype = '盈利承压期';
    plainNote = '当前销售净利率为负，核心矛盾在于止亏和现金流修复，此时高杠杆会放大风险。';
  } else if (isFinancial || (equityMultiplier !== null && equityMultiplier >= 4.0)) {
    archetype = isFinancial ? '金融杠杆型' : '高杠杆驱动型';
    plainNote = isFinancial
      ? '银行/保险/券商天然靠高杠杆经营，看 ROE 要重点结合不良率、净息差和 PB 分位，而非只看负债率。'
      : `权益乘数达 ${equityMultiplier?.toFixed(2)} 倍，利润弹性较高但抗周期能力更弱，务必盯紧短期偿债与现金流。`;
  } else if (netMargin !== null && netMargin >= 0.2) {
    archetype = '高净利护城河型';
    plainNote = `每卖 100 元货净赚 ${(netMargin * 100).toFixed(1)} 元，不靠借钱也能赚高 ROE，通常是巴菲特最喜欢的品牌/专利模式。`;
  } else if (assetTurnover !== null && assetTurnover >= 1.2) {
    archetype = '薄利高周转型';
    plainNote = `一年把总资产周转 ${assetTurnover.toFixed(2)} 次，靠渠道效率与供应链速度赚钱，核心看存货和应收周转有没有变慢。`;
  }

  const priceAnchors = computePriceAnchors(
    quote.price,
    quote.peTtm,
    quote.pbMrq,
    latestFin?.bps ?? null,
    peBands,
    pbBands,
    priceBands,
    cn10yPct,
    quote.decimals,
  );

  // Automatic Red / Yellow / Green Flag Risk Scanner
  const redFlags: RedFlagItem[] = [];
  if ((quote.peTtm !== null && quote.peTtm < 0) || (profitYi !== null && profitYi < 0)) {
    redFlags.push({
      level: 'danger',
      title: '当期亏损风险',
      detail: '近一年整体或最新报告期仍处于亏损状态，传统 PE 估值失效，需紧盯扭亏拐点与账上现金消耗。',
    });
  } else if (deductProfitYi !== null && deductProfitYi < 0) {
    redFlags.push({
      level: 'danger',
      title: '扣非净利润为负',
      detail: '归母账面虽为正但主业扣非亏损，说明利润可能主要依赖卖资产、政府补贴或一次性公允价值变动。',
    });
  } else if (deductRatio !== null && deductRatio < 0.7) {
    redFlags.push({
      level: 'warn',
      title: '利润含金量打折（非经常项偏高）',
      detail: `扣非净利润仅占归母净利润 ${(deductRatio * 100).toFixed(0)}%，有较大比例来自非主业一次性收益，估值需留出折扣。`,
    });
  }

  if (!isFinancial) {
    if (latestOcfYi !== null && latestOcfYi < 0) {
      redFlags.push({
        level: 'danger',
        title: '经营现金流为负',
        detail: `最新报告期经营活动现金净流出 ${Math.abs(latestOcfYi).toFixed(1)} 亿元，生意正在“垫钱运转”，警惕回款恶化。`,
      });
    } else if (ncoToProfit !== null && ncoToProfit < 0.75 && profitYi !== null && profitYi > 0) {
      redFlags.push({
        level: 'warn',
        title: '净现比偏低（纸面利润偏多）',
        detail: `经营现金流 / 净利润仅 ${ncoToProfit.toFixed(2)}（健康线 ≥ 1.0），部分利润可能停留在应收账款或存货上。`,
      });
    }
    if (latestFcfYi !== null && latestFcfYi < 0 && (latestOcfYi === null || latestOcfYi >= 0)) {
      redFlags.push({
        level: 'warn',
        title: '自由现金流暂为负',
        detail: `资本开支高于经营现金流，最新一期自由现金流约 ${latestFcfYi.toFixed(1)} 亿元；若为扩产期需验证未来投产回报。`,
      });
    }
    const debt = latestFin?.debt_ratio ?? null;
    if (debt !== null && debt >= 0.68 && (quickRatio === null || quickRatio < 0.8)) {
      redFlags.push({
        level: 'danger',
        title: '高负债叠加低速动偿债压力',
        detail: `资产负债率 ${(debt * 100).toFixed(1)}%${quickRatio !== null ? `，速动比率仅 ${quickRatio.toFixed(2)}` : ''}，短期现金缓冲偏薄。`,
      });
    } else if (debt !== null && debt >= 0.65) {
      redFlags.push({
        level: 'warn',
        title: '负债率偏高',
        detail: `非金融企业资产负债率 ${(debt * 100).toFixed(1)}%，利率波动或行业下行期利润弹性偏大。`,
      });
    }
  }

  if (
    latestFin?.revenue_yoy !== null &&
    latestFin?.revenue_yoy !== undefined &&
    latestFin?.profit_yoy !== null &&
    latestFin?.profit_yoy !== undefined &&
    latestFin.revenue_yoy >= 0 &&
    latestFin.profit_yoy < -0.08
  ) {
    redFlags.push({
      level: 'warn',
      title: '增收不增利',
      detail: `营收同比 +${(latestFin.revenue_yoy * 100).toFixed(1)}%，但净利 ${(latestFin.profit_yoy * 100).toFixed(1)}%，需排查价格战或成本上涨。`,
    });
  }

  if (dividends.length === 0 || (yearsSinceDiv !== null && yearsSinceDiv >= 2)) {
    redFlags.push({
      level: 'warn',
      title: dividends.length === 0 ? '缺乏现金分红记录' : '近两年未实施现金分红',
      detail: lastDivYear
        ? `最近一次现金分红停留在 ${lastDivYear} 年报，长期股东回报缺乏股息缓冲。`
        : '近期未查到现金分红记录，需更依赖资本利得与内生增长。',
    });
  }

  const valPctRef = pe5yPct ?? pb5yPct;
  if (valPctRef !== null && valPctRef >= 0.8) {
    redFlags.push({
      level: 'warn',
      title: '估值处于近 5 年高位区',
      detail: `当前估值分位约 ${Math.round(valPctRef * 100)}%，市场预期已打得较满，一旦业绩不及预期容易“杀估值”。`,
    });
  }

  if (redFlags.length === 0) {
    redFlags.push({
      level: 'ok',
      title: '核心财务排雷均通过',
      detail: isFinancial
        ? '当前盈利、分红与估值位置均未触发异常预警，可继续结合不良率与净息差跟踪。'
        : '扣非质量、经营现金流、自由现金流、短期偿债及分红纪律均未触发红黄牌，基本面底盘扎实。',
    });
  }

  const dangerCount = redFlags.filter((r) => r.level === 'danger').length;
  const warnCount = redFlags.filter((r) => r.level === 'warn').length;

  return {
    isFinancial,
    annRoic,
    annOcfYi,
    annFcfYi,
    latestCapexYi,
    latestOcfYi,
    latestFcfYi,
    fcfYield,
    deductProfitYi,
    deductProfitYoy,
    deductRatio,
    ncoToProfit,
    ocfToRev,
    ocfPerShare,
    currentRatio,
    quickRatio,
    arDays,
    invDays,
    ttmDivPerShare,
    ttmDivYield,
    divVsBondMultiple,
    divPayoutRatio,
    lastDivYear,
    yearsSinceDiv,
    recentDividends: dividends.slice(0, 5),
    dupont: { netMargin, assetTurnover, equityMultiplier, impliedRoe, archetype, plainNote },
    priceAnchors,
    redFlags,
    dangerCount,
    warnCount,
  };
}

export function evaluateCostBasis(args: {
  costPrice: number;
  currentPrice: number;
  anchors: PriceAnchors;
  sup60: number | null;
  res60: number | null;
  decimals: number;
}): CostBasisEval {
  const { costPrice, currentPrice, anchors, sup60, res60, decimals } = args;
  const pnlPct = costPrice > 0 ? currentPrice / costPrice - 1 : 0;
  const marginVsFairPct = anchors.fairPx > 0 ? 1 - costPrice / anchors.fairPx : null;

  const targetPrice =
    anchors.mode === 'price' && anchors.fairPx > costPrice * 1.8
      ? Math.max(res60 ?? costPrice * 1.25, costPrice * 1.2)
      : Math.max(anchors.fairPx, anchors.expensivePx * 0.96, res60 ?? 0) || null;
  const riskCandidates = [anchors.cheapPx, sup60 ?? anchors.cheapPx].filter((x) => x > 0 && x < costPrice * 0.98);
  const rawRisk = riskCandidates.length ? Math.min(...riskCandidates) : null;
  const riskPrice = rawRisk !== null && rawRisk < costPrice * 0.96 ? rawRisk : costPrice * 0.88;

  const upsideToTargetPct = targetPrice && costPrice > 0 ? targetPrice / costPrice - 1 : null;
  const downsideToRiskPct = riskPrice && costPrice > 0 ? Math.max(0.06, 1 - riskPrice / costPrice) : null;
  const rawRR =
    upsideToTargetPct !== null && downsideToRiskPct !== null && downsideToRiskPct > 0
      ? upsideToTargetPct / downsideToRiskPct
      : null;
  const rewardRiskRatio = rawRR !== null ? Math.min(12, Math.max(-5, rawRR)) : null;

  let note = `参考上沿目标 ¥${targetPrice?.toFixed(decimals) ?? '—'}，下方防守锚 ¥${riskPrice.toFixed(decimals)}。`;
  if (rewardRiskRatio !== null) {
    if (rewardRiskRatio >= 2.5) note = `以 ¥${costPrice.toFixed(decimals)} 测算，参考盈亏比 ${rewardRiskRatio.toFixed(2)}:1 较优，上方空间显著大于下方支撑回撤。`;
    else if (rewardRiskRatio >= 1.2) note = `以 ¥${costPrice.toFixed(decimals)} 测算，参考盈亏比 ${rewardRiskRatio.toFixed(2)}:1 适中，更适合分批配置而非梭哈。`;
    else if (upsideToTargetPct !== null && upsideToTargetPct <= 0) note = `该买入价已高于历史中枢及压力参考区，追高安全垫较薄，建议等待回调。`;
    else note = `以 ¥${costPrice.toFixed(decimals)} 测算，参考盈亏比仅 ${rewardRiskRatio.toFixed(2)}:1 偏弱，耐心等更低价位更划算。`;
  }

  return {
    costPrice,
    currentPrice,
    pnlPct,
    marginVsFairPct,
    upsideToTargetPct,
    downsideToRiskPct,
    rewardRiskRatio,
    targetPrice,
    riskPrice,
    note,
  };
}

export function evaluateStockMasters(args: {
  quote: LiveQuote;
  financials: StockFinancial[];
  deep: DeepHealthReport;
  annRoe: number | null;
  pe5yPct: number | null;
  pb5yPct: number | null;
  price5yPct: number | null;
  techDiag: TechnicalDiagnosis;
  thermometerTemp: number;
  stylePref: MasterStylePref;
}): MasterReport {
  const { quote, financials, deep, annRoe, pe5yPct, pb5yPct, price5yPct, techDiag, thermometerTemp, stylePref } = args;
  const latestFin = financials[0];
  const weights = STOCK_WEIGHTS[stylePref];
  const valPct = pe5yPct ?? pb5yPct ?? price5yPct ?? 0.5;
  const revYoy = latestFin?.revenue_yoy ?? null;
  const profYoy = deep.deductProfitYoy ?? latestFin?.profit_yoy ?? null;
  const gm = latestFin?.gross_margin ?? null;
  const debt = latestFin?.debt_ratio ?? null;
  const pe = quote.peTtm;
  const pb = quote.pbMrq;
  const px = quote.price;

  // 1. Warren Buffett & Charlie Munger — Quality Moat + Cashflow + Fair Price
  let bScore = 50;
  const bSig: string[] = [];
  if (deep.isFinancial) {
    if (annRoe !== null) {
      bScore += annRoe >= 0.13 ? 18 : annRoe >= 0.1 ? 10 : -8;
      bSig.push(`ROE ${(annRoe * 100).toFixed(1)}%`);
    }
    if (deep.ttmDivYield >= 0.04) {
      bScore += 14;
      bSig.push(`股息率 ${(deep.ttmDivYield * 100).toFixed(2)}%`);
    }
  } else {
    const effRoic = deep.annRoic ?? annRoe;
    if (effRoic !== null) {
      bScore += effRoic >= 0.2 ? 22 : effRoic >= 0.15 ? 16 : effRoic >= 0.1 ? 6 : effRoic >= 0 ? -8 : -24;
      bSig.push(`${deep.annRoic !== null ? 'ROIC' : 'ROE'} ${(effRoic * 100).toFixed(1)}%`);
    }
    if (gm !== null) {
      bScore += gm >= 0.5 ? 10 : gm >= 0.3 ? 5 : gm < 0.15 ? -6 : 0;
      bSig.push(`毛利 ${(gm * 100).toFixed(0)}%`);
    }
    if (deep.ncoToProfit !== null) {
      bScore += deep.ncoToProfit >= 1.0 ? 12 : deep.ncoToProfit >= 0.8 ? 4 : -14;
      bSig.push(`净现比 ${deep.ncoToProfit.toFixed(2)}`);
    } else if (deep.latestOcfYi !== null && deep.latestOcfYi < 0) {
      bScore -= 16;
      bSig.push('经营现金流为负');
    }
    if (debt !== null && debt < 0.35) bScore += 6;
    if (debt !== null && debt > 0.65) bScore -= 10;
  }
  bScore += (0.55 - valPct) * 24;
  if (deep.dangerCount > 0) bScore -= 14 * deep.dangerCount;
  bScore = clamp(bScore);
  const bVerdict = verdictFromScore(bScore);
  const buffettComment =
    bScore >= 72
      ? '高资本回报 + 真实现金流 + 估值不算离谱，符合“以合理价格买卓越企业”的长期护城河标准。'
      : bScore >= 58
      ? '生意底子不错，但价格或某项现金流指标尚未达到极度舒适区，适合耐心分批研究。'
      : bScore >= 42
      ? '护城河弹性一般或当前价格偏高，缺少长期复利所需的确定性与安全垫。'
      : '盈利质量、现金流或负债存在明显短板，不符合“先不亏钱”的第一原则。';

  // 2. Benjamin Graham — Deep Value Margin of Safety
  let gScore = 48;
  const gSig: string[] = [];
  const ey = deep.priceAnchors.earningsYield;
  const bondPct = deep.priceAnchors.cn10yPct;
  if (pe !== null && pe < 0) {
    gScore -= 28;
    gSig.push('亏损PE失效');
  } else if (ey !== null) {
    const ratio = (ey * 100) / Math.max(0.5, bondPct);
    gScore += ratio >= 3 ? 22 : ratio >= 2 ? 14 : ratio >= 1.4 ? 4 : -12;
    gSig.push(`盈利收益 ${(ey * 100).toFixed(1)}%`);
  }
  if (pe !== null && pe > 0 && pb !== null && pb > 0) {
    const pepb = pe * pb;
    gScore += pepb <= 22.5 ? 16 : pepb <= 40 ? 6 : pepb <= 80 ? -4 : -14;
    gSig.push(`PE×PB=${pepb.toFixed(0)}`);
  } else if (pb !== null && pb > 0 && pb <= 1.2) {
    gScore += 10;
    gSig.push(`PB ${pb.toFixed(2)}`);
  }
  if (!deep.isFinancial && deep.currentRatio !== null) {
    gScore += deep.currentRatio >= 2.0 ? 10 : deep.currentRatio >= 1.3 ? 3 : -10;
    gSig.push(`流动比 ${deep.currentRatio.toFixed(2)}`);
  } else if (deep.isFinancial && pb5yPct !== null) {
    gScore += (0.5 - pb5yPct) * 20;
    gSig.push(`PB分位 ${Math.round(pb5yPct * 100)}%`);
  }
  if (deep.ttmDivYield >= 0.03) gScore += 8;
  if (deep.dangerCount > 0) gScore -= 12;
  gScore = clamp(gScore);
  const gVerdict = verdictFromScore(gScore);
  const grahamComment =
    gScore >= 72
      ? '估值便宜、盈利收益率远超无风险国债，且短期偿债缓冲扎实，安全边际清晰可见。'
      : gScore >= 58
      ? '具备一定折扣或资产保护，但未到经典的“烟蒂/捡便宜”极致水位，宜控制建仓节奏。'
      : gScore >= 42
      ? '价格偏中性，对于保守防御派而言“安全垫”还不够厚，宁愿等更便宜的报价。'
      : '亏损、高估值乘数或流动性/分红不足，缺乏格雷厄姆式本金保护。';

  // 3. Peter Lynch — GARP & PEG
  let lScore = 50;
  const lSig: string[] = [];
  const growthPct = profYoy !== null ? profYoy * 100 : null;
  let peg: number | null = null;
  if (pe !== null && pe > 0 && growthPct !== null && growthPct > 3) {
    peg = pe / growthPct;
    lScore += peg <= 0.8 ? 28 : peg <= 1.2 ? 18 : peg <= 1.8 ? 4 : -14;
    lSig.push(`PEG ${peg.toFixed(2)}`);
  } else if (pe !== null && pe < 0) {
    lScore -= 18;
    lSig.push('暂未盈利');
  } else if (growthPct !== null && growthPct <= 0) {
    lScore -= 16;
    lSig.push(`扣非/净利 ${growthPct.toFixed(1)}%`);
  }
  if (revYoy !== null) {
    lScore += revYoy >= 0.15 ? 12 : revYoy >= 0.05 ? 6 : revYoy < 0 ? -10 : 0;
    lSig.push(`营收 ${(revYoy >= 0 ? '+' : '')}${(revYoy * 100).toFixed(1)}%`);
  }
  if (quote.marketCapYi !== null && quote.marketCapYi > 0 && quote.marketCapYi < 1500) {
    lScore += 4;
  }
  if (deep.warnCount > 0 && revYoy !== null && revYoy >= 0 && profYoy !== null && profYoy < 0) {
    lScore -= 8;
  }
  lScore = clamp(lScore);
  const lVerdict = verdictFromScore(lScore);
  const lynchComment =
    peg !== null && peg <= 1.2
      ? `业绩增长速度跟得上估值（PEG ≈ ${peg.toFixed(2)}），属于典型的“成长性价比”好候选。`
      : growthPct !== null && growthPct > 10 && pe !== null && pe > 35
      ? '成长性不错，但市场已经给出了较高溢价，需持续跟踪下季业绩是否兑现。'
      : growthPct !== null && growthPct <= 0
      ? '收入或利润暂处停滞/下滑区间，在看到盈利拐点前不属于林奇最爱的扩张型故事。'
      : '成长节奏相对温和，更适合结合分红收益率当作稳健型/慢牛型标的看待。';

  // 4. Howard Marks — Market Cycle & Contrarian Temperature
  let mScore = 50;
  const mSig: string[] = [];
  const tempDiff = 50 - thermometerTemp; // positive when market is cold
  mScore += tempDiff * 0.65;
  mSig.push(`大盘 ${thermometerTemp.toFixed(0)}°`);
  mScore += (0.5 - valPct) * 44;
  mSig.push(`自身分位 ${Math.round(valPct * 100)}%`);
  if (techDiag.drawdown1y !== null) {
    const ddAbs = Math.abs(techDiag.drawdown1y);
    if (ddAbs >= 0.25 && deep.dangerCount === 0) {
      mScore += 10;
      mSig.push(`年回撤 ${(ddAbs * 100).toFixed(0)}%`);
    } else if (ddAbs < 0.08 && valPct > 0.7) {
      mScore -= 8;
    }
  }
  if (techDiag.rsi12 !== null && techDiag.rsi12 <= 30 && deep.dangerCount === 0) mScore += 6;
  if (techDiag.rsi12 !== null && techDiag.rsi12 >= 72) mScore -= 8;
  if (deep.dangerCount > 0) {
    mScore -= 20 * deep.dangerCount;
    mSig.push(`红牌${deep.dangerCount}项`);
  }
  mScore = clamp(mScore);
  const mVerdict = verdictFromScore(mScore);
  const marksComment =
    deep.dangerCount > 0
      ? '价格虽低但基本面触发财务红牌，“便宜”可能只是下坠过程中的陷阱；逆向也必须等现金流先止血。'
      : mScore >= 72
      ? '全市场温度偏冷且自身位置处于低分位，“别人恐惧”正是赔率偏向买方的周期窗口，分批逆向布局。'
      : mScore >= 58
      ? '情绪与估值尚未拥挤，具备一定逆向安全边际，可按纪律慢慢收集筹码。'
      : mScore >= 42
      ? '周期摆锤大致在中间，谈不上极端便宜也未狂热，保留子弹等更清晰的错杀。'
      : '市场情绪或自身估值偏热，人群拥挤时更要想起“第一要务是控制下行风险”。';

  // 5. William O'Neil — Trend Structure & Volume Momentum
  let oScore = 50;
  const oSig: string[] = [];
  const { ma20, ma60, ma250, rsi12, volRatio5_20 } = techDiag;
  if (ma20 && ma60 && ma250) {
    if (px > ma20 && ma20 > ma60 && ma60 > ma250) {
      oScore += 28;
      oSig.push('多头排列');
    } else if (px > ma20 && px > ma60) {
      oScore += 14;
      oSig.push('站上月/季线');
    } else if (px < ma20 && px < ma60 && px < ma250) {
      oScore -= 24;
      oSig.push('均线空头');
    } else if (px < ma20 && px < ma60) {
      oScore -= 14;
      oSig.push('承压月/季线');
    }
  } else if (ma20 && ma60) {
    oScore += px > ma20 && px > ma60 ? 12 : -12;
  }
  if (rsi12 !== null) {
    oSig.push(`RSI ${rsi12.toFixed(0)}`);
    if (rsi12 >= 50 && rsi12 <= 68) oScore += 8;
    else if (rsi12 > 75) oScore -= 10;
    else if (rsi12 < 30) oScore -= 6;
  }
  if (volRatio5_20 !== null) {
    if (volRatio5_20 >= 1.25 && ma20 && px > ma20) {
      oScore += 10;
      oSig.push(`放量 ${volRatio5_20.toFixed(2)}x`);
    } else if (volRatio5_20 >= 1.35 && ma20 && px < ma20) {
      oScore -= 8;
      oSig.push(`放量下跌`);
    }
  }
  if (profYoy !== null && profYoy >= 0.15) oScore += 8;
  oScore = clamp(oScore);
  const oVerdict = verdictFromScore(oScore);
  const oneilComment =
    oScore >= 72
      ? '价格结构强势、均线多头且量能配合良好，右侧顺势信号清晰，忌大幅乖离后情绪追高。'
      : oScore >= 58
      ? '短期动能正在修复，可把 20 日均线或前高放量突破作为右侧确认锚点。'
      : oScore >= 42
      ? '仍在箱体震荡整理，方向未明，趋势派倾向于等待放量表态再出手。'
      : '股价仍压制在核心均线下方，右侧趋势未反转，不建议急着“左侧接飞刀”。';

  // 6. John Bogle — Dividend Cushion, Return Discipline & Cost Comparison
  let bgScore = 50;
  const bgSig: string[] = [];
  const divPct = deep.ttmDivYield * 100;
  bgSig.push(`股息 ${divPct.toFixed(2)}%`);
  if (deep.divVsBondMultiple !== null) {
    if (deep.divVsBondMultiple >= 2.0) bgScore += 24;
    else if (deep.divVsBondMultiple >= 1.2) bgScore += 14;
    else if (deep.divVsBondMultiple >= 0.7) bgScore += 4;
    else bgScore -= 8;
    bgSig.push(`国债 ${deep.divVsBondMultiple.toFixed(1)}倍`);
  }
  if (deep.yearsSinceDiv !== null && deep.yearsSinceDiv >= 2) bgScore -= 16;
  if (valPct <= 0.35) bgScore += 12;
  else if (valPct >= 0.75) bgScore -= 10;
  if (techDiag.volAnn !== null) {
    if (techDiag.volAnn <= 0.25) {
      bgScore += 10;
      bgSig.push('低波动');
    } else if (techDiag.volAnn >= 0.45) {
      bgScore -= 10;
      bgSig.push('高波动');
    }
  }
  bgScore = clamp(bgScore);
  const bgVerdict = verdictFromScore(bgScore);
  const bogleComment =
    bgScore >= 72
      ? '股息显著跑赢 10 年国债且波动温和，长期持有体验友好；但单只个股仍建议配合宽基 ETF 分散。'
      : bgScore >= 58
      ? '具备一定现金回报与估值舒适度，可作为组合卫星仓位控制比例持有。'
      : bgScore >= 42
      ? '股息保护有限或波动偏大，普通上班族用宽基/红利 ETF 替代可能更省心。'
      : '几乎没有股息垫且个股波动剧烈，风险收益比不如直接长期定投低费率宽基指数。';

  const verdicts: MasterVerdict[] = [
    {
      id: 'buffett',
      name: '巴菲特 & 芒格',
      school: '护城河质量派',
      score: bScore,
      badge: bVerdict.badge,
      tone: bVerdict.tone,
      weight: weights.buffett,
      signals: bSig.slice(0, 3),
      comment: buffettComment,
      quote: '以合理的价格买入伟大的企业，远胜以便宜的价格买入平庸的企业。',
    },
    {
      id: 'graham',
      name: '本杰明·格雷厄姆',
      school: '深度价值安全边际派',
      score: gScore,
      badge: gVerdict.badge,
      tone: gVerdict.tone,
      weight: weights.graham,
      signals: gSig.slice(0, 3),
      comment: grahamComment,
      quote: '投资的第一要务是保证本金安全，留出充足的安全边际。',
    },
    {
      id: 'lynch',
      name: '彼得·林奇',
      school: 'GARP 成长性价比派',
      score: lScore,
      badge: lVerdict.badge,
      tone: lVerdict.tone,
      weight: weights.lynch,
      signals: lSig.slice(0, 3),
      comment: lynchComment,
      quote: '用合理的价格买成长：理想状态下市盈率不应显著高于长期盈利增速。',
    },
    {
      id: 'marks',
      name: '霍华德·马克斯',
      school: '周期与逆向温度派',
      score: mScore,
      badge: mVerdict.badge,
      tone: mVerdict.tone,
      weight: weights.marks,
      signals: mSig.slice(0, 3),
      comment: marksComment,
      quote: '我们无法预测未来，但可以清晰感知此刻周期摆锤正处在何处。',
    },
    {
      id: 'oneil',
      name: '威廉·欧奈尔',
      school: '趋势与量价时机派',
      score: oScore,
      badge: oVerdict.badge,
      tone: oVerdict.tone,
      weight: weights.oneil,
      signals: oSig.slice(0, 3),
      comment: oneilComment,
      quote: '只买基本面扎实且股价已获得市场资金确认上升趋势的领头羊。',
    },
    {
      id: 'bogle',
      name: '约翰·博格',
      school: '收息与低费配置派',
      score: bgScore,
      badge: bgVerdict.badge,
      tone: bgVerdict.tone,
      weight: weights.bogle,
      signals: bgSig.slice(0, 3),
      comment: bogleComment,
      quote: '永远不要忽视分散化、股息复利与低波动带来的长期复利安心感。',
    },
  ];

  const comp = compositeFromVerdicts(verdicts);
  const styleMeta = MASTER_STYLES.find((s) => s.key === stylePref) || MASTER_STYLES[0];

  // Action rhythm combining fundamentals + valuation + trend + temperature
  const valueStrong = bScore >= 60 || gScore >= 60;
  const trendStrong = oScore >= 62;
  let actionPlan = '基本面与价格信号分化，暂不急于重仓：建议放入自选跟踪下一期财报和 20 日均线企稳信号。';
  if (deep.dangerCount >= 2) {
    actionPlan = '触发多项财务红牌警示：当前核心矛盾是排雷防守，优先回避或严格控制极小仓位，等现金流与扣非明确扭亏后再评估。';
  } else if (valueStrong && trendStrong) {
    actionPlan = '价值与趋势出现共振：可按计划分 2–3 批建仓，同时设定单只仓位上限，避免短线急拉后情绪化追高。';
  } else if (valueStrong && !trendStrong) {
    actionPlan = '基本面过关但均线仍弱（典型“好公司跌出性价比”）：忌一把满仓接飞刀，更适合分批逢低观察或等放量站稳 20 日均线再加码。';
  } else if (!valueStrong && trendStrong) {
    actionPlan = '短期资金面强势但安全垫偏薄：若以波段视角参与需严守趋势止损（如跌破 20 日均线减仓），不建议误当长线死拿。';
  } else if (valPct >= 0.78) {
    actionPlan = '估值偏贵且弹性不足：已有持仓可考虑分批落袋控制风险，新资金保持耐心等情绪降温回调。';
  }

  // Verifiable invalidation rules
  const invalidationRules: string[] = [];
  if (techDiag.sup60 && techDiag.sup60 > 0) {
    invalidationRules.push(`技术防守线：放量有效跌破近 60 日低点支撑 ¥${techDiag.sup60.toFixed(quote.decimals)}，需重新评估趋势与仓位。`);
  }
  if (!deep.isFinancial) {
    invalidationRules.push('财务红线：若连续两期扣非净利润同比下滑超 15% 或净现比跌破 0.70，则长期质量逻辑失效。');
  } else {
    invalidationRules.push('金融红线：若年化 ROE 持续跌破 8% 或连续停发/大幅削减现金分红，则核心配置逻辑削弱。');
  }
  if (deep.priceAnchors.expensivePx > 0) {
    invalidationRules.push(`估值红线：若价格快速冲高至 80 分位偏贵区 ¥${deep.priceAnchors.expensivePx.toFixed(quote.decimals)} 上方，忌继续追高。`);
  }

  return {
    mode: 'stock',
    stylePref,
    styleLabel: styleMeta.label,
    compositeScore: comp.score,
    verdictLabel: comp.label,
    verdictTone: comp.tone,
    actionPlan,
    invalidationRules,
    verdicts,
    disclaimer: '本会诊依据公开实时行情与财报按经典投资框架规则化蒸馏，仅作学习研究与决策检查清单，不构成具体买卖推荐。',
  };
}

export function evaluateEtfMasters(args: {
  quote: LiveQuote;
  etfMetrics: EtfMetrics;
  matchedIndex: IndexItem | null;
  techDiag: TechnicalDiagnosis;
  thermometerTemp: number;
  cn10y?: number | null;
  stylePref: MasterStylePref;
}): MasterReport {
  const { quote, etfMetrics, matchedIndex, techDiag, thermometerTemp, cn10y, stylePref } = args;
  const w = ETF_WEIGHTS[stylePref];
  const cn10yPct = parseCn10yPct(cn10y);
  const valPct = matchedIndex?.pe_pct ?? etfMetrics.price5yPct ?? 0.5;
  const premPct = (etfMetrics.premiumRate ?? 0) * 100;
  const idxDivRaw = matchedIndex?.dividend_yield ?? 0;
  const idxDivPct = idxDivRaw > 1 ? idxDivRaw : idxDivRaw * 100;

  // 1. John Bogle — Low-friction Index Discipline
  let bgScore = 62;
  const bgSig: string[] = [];
  if (quote.amountYi >= 2) {
    bgScore += 14;
    bgSig.push('流动性极佳');
  } else if (quote.amountYi >= 0.3) {
    bgScore += 6;
    bgSig.push('流动性良好');
  } else {
    bgScore -= 14;
    bgSig.push('成交偏清淡');
  }
  if (premPct > 1.5) {
    bgScore -= 28;
    bgSig.push(`溢价+${premPct.toFixed(2)}%`);
  } else if (premPct < -0.3) {
    bgScore += 8;
    bgSig.push(`折价${premPct.toFixed(2)}%`);
  } else if (etfMetrics.premiumRate !== null) {
    bgScore += 6;
    bgSig.push('贴近净值');
  }
  if (idxDivPct > 0) {
    const mult = idxDivPct / Math.max(0.5, cn10yPct);
    if (mult >= 1.5) bgScore += 12;
    else if (mult >= 1.0) bgScore += 6;
    bgSig.push(`股息${idxDivPct.toFixed(2)}%`);
  }
  if (valPct <= 0.3) bgScore += 10;
  else if (valPct >= 0.75) bgScore -= 10;
  bgScore = clamp(bgScore);
  const bgV = verdictFromScore(bgScore);

  // 2. Howard Marks — Index Valuation & Market Temperature
  let mScore = 50 + (50 - thermometerTemp) * 0.65 + (0.5 - valPct) * 52;
  const mSig: string[] = [`大盘 ${thermometerTemp.toFixed(0)}°`, `分位 ${Math.round(valPct * 100)}%`];
  if (etfMetrics.mdd1y !== null && Math.abs(etfMetrics.mdd1y) >= 0.2) {
    mScore += 8;
    mSig.push(`年回撤 ${(Math.abs(etfMetrics.mdd1y) * 100).toFixed(0)}%`);
  }
  mScore = clamp(mScore);
  const mV = verdictFromScore(mScore);

  // 3. William O'Neil — ETF Trend & Momentum
  let oScore = 50;
  const oSig: string[] = [];
  const { ma20, ma60, ma250, rsi12 } = techDiag;
  const px = quote.price;
  if (ma20 && ma60 && ma250) {
    if (px > ma20 && ma20 > ma60 && ma60 > ma250) {
      oScore += 28;
      oSig.push('多头排列');
    } else if (px > ma20 && px > ma60) {
      oScore += 14;
      oSig.push('站上月/季线');
    } else if (px < ma20 && px < ma60 && px < ma250) {
      oScore -= 22;
      oSig.push('空头排列');
    }
  } else if (ma20 && ma60) {
    oScore += px > ma20 ? 10 : -10;
  }
  if (rsi12 !== null) {
    oSig.push(`RSI ${rsi12.toFixed(0)}`);
    if (rsi12 >= 50 && rsi12 <= 70) oScore += 8;
    else if (rsi12 > 75) oScore -= 10;
  }
  if (premPct > 1.5) oScore -= 10;
  oScore = clamp(oScore);
  const oV = verdictFromScore(oScore);

  const verdicts: MasterVerdict[] = [
    {
      id: 'bogle',
      name: '约翰·博格',
      school: '指数配置与定投派',
      score: bgScore,
      badge: bgV.badge,
      tone: bgV.tone,
      weight: w.bogle,
      signals: bgSig.slice(0, 3),
      comment:
        premPct > 1.5
          ? `场内溢价高达 +${premPct.toFixed(2)}%，绝不要在明显溢价时高价买 ETF，等溢价回落至 0.5% 以内再定投。`
          : bgScore >= 72
          ? '流动性充裕、价格紧贴净值且估值友好，是典型的省心长期底仓工具。'
          : '可作为分散篮子长期持有，挂单尽量用限价单减少滑点成本。',
      quote: '不要大海捞针找赢家，直接把整个草垛买下来。',
    },
    {
      id: 'marks',
      name: '霍华德·马克斯',
      school: '周期与逆向温度派',
      score: mScore,
      badge: mV.badge,
      tone: mV.tone,
      weight: w.marks,
      signals: mSig.slice(0, 3),
      comment:
        valPct <= 0.3
          ? `${matchedIndex ? `${matchedIndex.name} PE 分位` : '5年价格分位'}仅 ${Math.round(valPct * 100)}%，配合大盘温度偏低，属于越跌越攒份额的有利赔率区。`
          : valPct >= 0.72
          ? '当前所处历史分位较高，注意控制定投扣款幅度并定期执行再平衡。'
          : '位置大致居中，维持常规纪律定投即可，不必被短期新闻牵着走。',
      quote: '低估时多买一点，过热时克制一点，纪律自然替你低买高卖。',
    },
    {
      id: 'oneil',
      name: '威廉·欧奈尔',
      school: '趋势与动量派',
      score: oScore,
      badge: oV.badge,
      tone: oV.tone,
      weight: w.oneil,
      signals: oSig.slice(0, 3),
      comment:
        oScore >= 70
          ? '指数均线多头顺势向上，若做趋势轮动可继续持有并上移保护线。'
          : oScore <= 42
          ? '均线仍空头压制，趋势派建议少动多看；定投派则可继续分批低吸拉低均价。'
          : '处于震荡整理期，适合用定投平滑波动而非一把押注方向。',
      quote: '顺势者轻装前行，逆势者需要更严格的仓位纪律。',
    },
  ];

  const comp = compositeFromVerdicts(verdicts);
  const styleMeta = MASTER_STYLES.find((s) => s.key === stylePref) || MASTER_STYLES[0];

  let dcaMultiple = '1.0x 常规按月定投';
  let actionPlan = '估值与情绪大致中性：保持 1.0x 常规月定投节奏，无须预测短期涨跌。';
  if (premPct > 1.5) {
    dcaMultiple = '暂停 · 等溢价回落';
    actionPlan = `当前场内溢价 +${premPct.toFixed(2)}% 偏高，存在溢价回归亏损风险，建议暂缓买入，待折溢率回到 ±0.5% 内再恢复定投。`;
  } else if (valPct <= 0.25 && thermometerTemp < 40) {
    dcaMultiple = '1.5x 加大定投';
    actionPlan = '双低窗口（自身估值低位 + A股温度偏冷）：适合将常规月定投提高至 1.5 倍左右分批积累筹码。';
  } else if (valPct <= 0.35) {
    dcaMultiple = '1.2x 温和加仓';
    actionPlan = '估值处于偏低打折区：可适度提升定投金额至 1.2 倍，耐心等待周期摆锤回摆。';
  } else if (valPct >= 0.75) {
    dcaMultiple = '0.5x 放缓 / 分批止盈';
    actionPlan = '历史分位偏高：新资金可减半定投节奏，已有较大浮盈的仓位可按股债再平衡逐步兑现。';
  }

  return {
    mode: 'etf',
    stylePref,
    styleLabel: styleMeta.label,
    compositeScore: comp.score,
    verdictLabel: comp.label,
    verdictTone: comp.tone,
    dcaMultiple,
    actionPlan,
    invalidationRules: [
      '溢价红线：场内实时溢价超过 +1.5% 时暂停市价追买。',
      `流动性红线：若日均成交额持续低于 2,000 万元，改用同类更大规模 ETF 降低滑点。`,
      '再平衡纪律：单只宽基或行业 ETF 占总仓位超过预设上限（如行业 ≤ 15%）时自动削峰。',
    ],
    verdicts,
    disclaimer: '本 ETF 会诊结合实时溢折率、历史分位、大盘温度与技术均线规则化生成，仅作学习参考，不构成投资建议。',
  };
}

/** Fast, zero-network preliminary master verdict for curated CompaniesTab stocks */
export function evaluateCuratedStockMasters(
  stock: StockItem,
  globalSnap: GlobalSnapshot,
  stylePref: MasterStylePref,
): MasterReport {
  const f = stock.financials[0];
  const cn10yPct = parseCn10yPct(globalSnap.treasury?.cn10y);
  const thermometerTemp = globalSnap.thermometer.temperature;
  const valPct = stock.pe_5y_pct ?? stock.pb_5y_pct ?? stock.price_5y_pct ?? 0.5;
  const roe = stock.ann_roe;
  const pe = stock.pe_ttm;
  const pb = stock.pb_mrq;
  const isFinancial = /银行|保险|证券|金融/.test(stock.sector);
  const w = STOCK_WEIGHTS[stylePref];

  // Buffett Quality
  let bScore = 50;
  if (roe !== null) bScore += roe >= 0.2 ? 24 : roe >= 0.14 ? 16 : roe >= 0.08 ? 4 : -14;
  if (f?.gross_margin !== null && f?.gross_margin !== undefined && !isFinancial) {
    bScore += f.gross_margin >= 0.45 ? 10 : f.gross_margin >= 0.25 ? 4 : -6;
  }
  if (!isFinancial && f?.debt_ratio !== null && f?.debt_ratio !== undefined) {
    bScore += f.debt_ratio < 0.4 ? 8 : f.debt_ratio > 0.65 ? -10 : 0;
  }
  bScore += (0.5 - valPct) * 22;
  bScore = clamp(bScore);
  const bV = verdictFromScore(bScore);

  // Graham Value
  let gScore = 50;
  if (pe !== null && pe < 0) gScore -= 28;
  else if (pe !== null && pe > 0) {
    const eyPct = 100 / pe;
    gScore += eyPct >= cn10yPct * 2.5 ? 20 : eyPct >= cn10yPct * 1.8 ? 10 : -8;
    if (pb !== null && pb > 0) {
      gScore += pe * pb <= 22.5 ? 14 : pe * pb <= 45 ? 4 : -10;
    }
  }
  gScore += (0.5 - valPct) * 24;
  gScore = clamp(gScore);
  const gV = verdictFromScore(gScore);

  // Lynch GARP
  let lScore = 50;
  const profYoy = f?.profit_yoy ?? null;
  const revYoy = f?.revenue_yoy ?? null;
  if (pe !== null && pe > 0 && profYoy !== null && profYoy > 0.03) {
    const peg = pe / (profYoy * 100);
    lScore += peg <= 0.8 ? 26 : peg <= 1.2 ? 16 : peg <= 1.8 ? 4 : -12;
  } else if (profYoy !== null && profYoy < 0) {
    lScore -= 14;
  }
  if (revYoy !== null) lScore += revYoy >= 0.1 ? 10 : revYoy < 0 ? -8 : 2;
  lScore = clamp(lScore);
  const lV = verdictFromScore(lScore);

  // Howard Marks Cycle
  const mScore = clamp(50 + (50 - thermometerTemp) * 0.65 + (0.5 - valPct) * 44);
  const mV = verdictFromScore(mScore);

  const wNorm = w.buffett + w.graham + w.lynch + w.marks || 1;
  const verdicts: MasterVerdict[] = [
    {
      id: 'buffett',
      name: '巴菲特 & 芒格',
      school: '质量护城河',
      score: bScore,
      badge: bV.badge,
      tone: bV.tone,
      weight: w.buffett / wNorm,
      signals: [roe !== null ? `ROE ${(roe * 100).toFixed(1)}%` : 'ROE —'],
      comment: bScore >= 68 ? 'ROE 与商业壁垒扎实，值得重点跟踪现金流验证。' : '盈利质量或价格尚待进一步验证。',
      quote: '',
    },
    {
      id: 'graham',
      name: '格雷厄姆',
      school: '安全边际',
      score: gScore,
      badge: gV.badge,
      tone: gV.tone,
      weight: w.graham / wNorm,
      signals: [pe !== null ? `PE ${pe.toFixed(1)}` : 'PE —'],
      comment: gScore >= 68 ? '估值具备较厚安全垫。' : '安全边际偏中性或偏薄。',
      quote: '',
    },
    {
      id: 'lynch',
      name: '彼得·林奇',
      school: 'GARP 成长',
      score: lScore,
      badge: lV.badge,
      tone: lV.tone,
      weight: w.lynch / wNorm,
      signals: [profYoy !== null ? `净利 ${(profYoy >= 0 ? '+' : '')}${(profYoy * 100).toFixed(0)}%` : '净利 —'],
      comment: lScore >= 68 ? '成长增速与估值匹配度友好。' : '增速放缓或已提前反映在股价中。',
      quote: '',
    },
    {
      id: 'marks',
      name: '霍华德·马克斯',
      school: '周期温度',
      score: mScore,
      badge: mV.badge,
      tone: mV.tone,
      weight: w.marks / wNorm,
      signals: [`分位 ${Math.round(valPct * 100)}%`],
      comment: mScore >= 68 ? '大盘偏冷且自身低位，赔率偏有利。' : '周期摆锤居中或偏热，忌追高。',
      quote: '',
    },
  ];

  const comp = compositeFromVerdicts(verdicts);
  const styleMeta = MASTER_STYLES.find((s) => s.key === stylePref) || MASTER_STYLES[0];
  return {
    mode: 'curated_lite',
    stylePref,
    styleLabel: styleMeta.label,
    compositeScore: comp.score,
    verdictLabel: comp.label,
    verdictTone: comp.tone,
    actionPlan:
      stock.exch === 'HK'
        ? '港股快照初诊基于 ROE、估值分位与大盘温度；重点关注流动性与汇率波动。'
        : '此为基于日频快照的四派初诊；点击右侧「打开 K 线看盘」可解锁 FCF、扣非、真实分红、杜邦与 6 大师全会诊。',
    invalidationRules: [],
    verdicts,
    disclaimer: '初诊仅供参考，不构成投资建议。',
  };
}
