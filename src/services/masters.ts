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

import { evaluateFacts, interpret, type Facts } from './research';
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
  cn10yPct: number | null; // e.g. 1.8 = 1.8%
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

export type MasterVerdict = ReturnType<typeof interpret>[number];
export interface MasterReport {
  mode: 'stock' | 'etf' | 'curated_lite';
  stylePref: MasterStylePref;
  styleLabel: string;
  compositeScore: number | '—';
  evidence: ReturnType<typeof evaluateFacts>;
  verdictLabel: string;
  verdictTone: VerdictTone;
  dcaMultiple?: string;
  actionPlan: string;
  invalidationRules: string[];
  verdicts: MasterVerdict[];
  disclaimer: string;
}

export const MASTER_STYLES: { key: MasterStylePref; label: string; short: string; desc: string }[] = [
  { key: 'balanced', label: '均衡默认', short: '均衡', desc: '独立指标评分，兼顾质量、估值、周期与趋势' },
  { key: 'value', label: '稳健价值', short: '价值', desc: '侧重企业质量、估值与安全' },
  { key: 'growth', label: '成长平衡', short: '成长', desc: '侧重收入与盈利扩张' },
  { key: 'momentum', label: '趋势波段', short: '趋势', desc: '侧重趋势和周期' },
];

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

function parseCn10yPct(cn10yRaw?: number | null): number | null {
  if (cn10yRaw === null || cn10yRaw === undefined || !Number.isFinite(cn10yRaw) || cn10yRaw <= 0) {
    return null;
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
  cn10yPct: number | null,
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
  if (eyPct !== null && cn10yPct !== null) {
    const twiceBond = cn10yPct * 2;
    plainNote += `；盈利收益率 ${eyPct.toFixed(2)}%${eyPct >= twiceBond ? ' ≥ ' : ' < '}2倍国债(${twiceBond.toFixed(2)}%)。`;
  } else {
    if (eyPct !== null) plainNote += '。国债收益率暂缺。';
    else plainNote += '；当前盈利为负或无 PE，暂用 PB/价格带作参考。';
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
  asOf?: number;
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
  const nowMs = args.asOf ?? Date.now();
  const validDivs = dividends.filter(d => d.ex_date && Date.parse(d.ex_date) <= nowMs);
  const ttmDiv10 = validDivs.filter(d => Date.parse(d.ex_date!) > nowMs-365*86400000)
    .reduce((sum,d)=>sum+d.pretax_rmb_per_10,0);
  const ttmDivPerShare = ttmDiv10 / 10;
  const ttmDivYield = quote.price > 0 ? ttmDivPerShare / quote.price : 0;
  const divVsBondMultiple = cn10yPct !== null && cn10yPct > 0 ? (ttmDivYield * 100) / cn10yPct : null;

  const epsTtm = quote.peTtm !== null && quote.peTtm > 0 ? quote.price / quote.peTtm : null;
  const divPayoutRatio =
    epsTtm !== null && epsTtm > 0 && ttmDivPerShare > 0 ? ttmDivPerShare / epsTtm : null;

  const lastDivYear = validDivs[0]?.ex_date?.slice(0, 4) ?? null;
  const yearsSinceDiv = lastDivYear ? Math.max(0, new Date(nowMs).getUTCFullYear() - Number(lastDivYear)) : null;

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

export function reportFor(f:Facts, style:MasterStylePref, mode:MasterReport['mode']):MasterReport {
  const evidence=evaluateFacts(f,style);
  const verdicts=interpret(f,evidence);
  return {mode,stylePref:style,styleLabel:MASTER_STYLES.find(m=>m.key===style)!.label,
    compositeScore:evidence.score??'—', evidence, verdicts,
    verdictLabel:evidence.label,verdictTone:evidence.tone as VerdictTone,
    actionPlan:evidence.why+'。'+(evidence.score===null?'资料不足，暂缓综合判断。':
      evidence.quality!==null && evidence.quality>=65 && (evidence.valuation??100)<40?'经营表现较强，但估值留出的余地有限。':'结合下一期披露与同行表现复核。'),
    invalidationRules:[...evidence.risks,...(f.etf?['核对跟踪指数、折溢价时点与长期费用。']:['利润质量或杠杆发生变化时，重新核对经营判断。'])],
    disclaimer:'明镜根据公开方法推演。指标、阈值和分数由本站定义，仅用于研究。分数不代表收益概率。'};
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
  const {quote:q, financials:[f],deep,techDiag:t}=args;
  return reportFor({price:q.price,pe:q.peTtm,pb:q.pbMrq,roe:args.annRoe,reportDate:f?.report_date,
    rank:args.pe5yPct??args.pb5yPct,rankType:args.pe5yPct!=null?'五年 PE':'五年 PB',
    sales:f?.revenue_yoy,profit:f?.profit_yoy,debt:f?.debt_ratio,cash:deep.ncoToProfit,
    ma20:t.ma20,vol:t.volAnn,cycle:args.thermometerTemp,financial:deep.isFinancial},args.stylePref,'stock');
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
  return reportFor({price:args.quote.price,etf:true,premium:args.etfMetrics.premiumRate,rank:args.matchedIndex?.pe_pct,
    rankType:'指数 PE',ma20:args.techDiag.ma20,vol:args.techDiag.volAnn,cycle:args.thermometerTemp},args.stylePref,'etf');
}

export function evaluateCuratedStockMasters(
  stock: StockItem,
  globalSnap: GlobalSnapshot,
  stylePref: MasterStylePref,
): MasterReport {
  const f = stock.financials[0];
  return reportFor({price:stock.price,roe:stock.ann_roe,pe:stock.pe_ttm,pb:stock.pb_mrq,
    rank:stock.pe_5y_pct??stock.pb_5y_pct,rankType:stock.pe_5y_pct!=null?'五年 PE':'五年 PB',
    sales:f?.revenue_yoy,profit:f?.profit_yoy,debt:f?.debt_ratio,sector:stock.sector,
    cycle:stock.exch==='HK'?null:globalSnap.thermometer.temperature},stylePref,'curated_lite');
}
