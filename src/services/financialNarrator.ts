import type {
  BalancePeriod,
  BankMetrics,
  CashflowPeriod,
  FinancialStatementBundle,
  IncomePeriod,
  OrgAccountingType,
} from '../types';

export type NarrationTone = 'good' | 'neutral' | 'warn' | 'bad';

export interface FormulaTrace {
  formula: string;
  numeratorLabel: string;
  numeratorValue: string;
  denominatorLabel: string;
  denominatorValue: string;
  sourceTable: string;
  note?: string;
}

export interface MetricReadItem {
  key: string;
  label: string;
  valueText: string;
  badge: string;
  tone: NarrationTone;
  comment: string;
  trace: FormulaTrace;
}

export interface SankeyNode {
  id: string;
  label: string;
  value: number;
  column: 0 | 1 | 2 | 3;
  tone: 'revenue' | 'cost' | 'profit' | 'tax' | 'expense' | 'neutral';
}

export interface SankeyLink {
  source: string;
  target: string;
  value: number;
  tone: 'revenue' | 'cost' | 'profit' | 'tax' | 'expense' | 'neutral';
}

export interface WaterfallBar {
  label: string;
  value: number;
  runningTotal: number;
  kind: 'start' | 'add' | 'sub' | 'end';
}

export interface IncomeSankeyData {
  periodName: string;
  currency: 'CNY' | 'HKD';
  revenue: number;
  grossProfit: number;
  netProfit: number;
  useWaterfallFallback: boolean;
  fallbackReason: string | null;
  nodes: SankeyNode[];
  links: SankeyLink[];
  waterfall: WaterfallBar[];
}

export interface CashflowPortrait {
  pattern: string; // e.g. '+ - -'
  label: string;   // e.g. '奶牛型'
  tone: NarrationTone;
  ocfSign: '+' | '-';
  icfSign: '+' | '-';
  fcfSign: '+' | '-';
  summary: string;
  watchout: string;
}

export interface ReconcileCheck {
  id: string;
  title: string;
  badge: string;
  light: 'green' | 'yellow' | 'red';
  valueText: string;
  summary: string;
  trace: FormulaTrace;
}

export interface TrendRow {
  reportDate: string;
  periodName: string;
  revenueYi: number | null;
  revenueYoyPct: number | null;
  grossMarginPct: number | null;
  netMarginPct: number | null;
  parentNetProfitYi: number | null;
  deductRatioPct: number | null;
  ocfYi: number | null;
  fcfYi: number | null;
  debtRatioPct: number | null;
  broadCashYi: number | null;
  interestDebtYi: number | null;
}

export interface SectorInsightBlock {
  orgType: OrgAccountingType;
  title: string;
  subtitle: string;
  tips: string[];
  metrics: MetricReadItem[];
}

export interface FinancialNarration {
  mode: 'latest' | 'annual';
  periodName: string;
  reportDate: string;
  currency: 'CNY' | 'HKD';
  step0: {
    orgType: OrgAccountingType;
    orgTypeLabel: string;
    title: string;
    lead: string;
    cautions: string[];
    bookRefs: { title: string; author: string; anchor: string }[];
  };
  step1: {
    headline: string;
    summary: string;
    metrics: MetricReadItem[];
    sankey: IncomeSankeyData;
  };
  step2: {
    headline: string;
    summary: string;
    assetProfile: 'light' | 'medium' | 'heavy' | 'financial';
    broadCashYi: number | null;
    interestDebtYi: number | null;
    netCashYi: number | null;
    cashToShortDebt: number | null;
    supplyChainGapYi: number | null;
    isCashDebtHigh: boolean;
    isArbitrageLike: boolean | null;
    metrics: MetricReadItem[];
    riskFlags: { label: string; tone: NarrationTone; detail: string }[];
  };
  step3: {
    headline: string;
    summary: string;
    portrait: CashflowPortrait | null;
    fcfYi: number | null;
    ownerEarningsYi: number | null;
    deprAmortYi: number | null;
    deprSourceNote: string;
    dividendCoveragePct: number | null;
    metrics: MetricReadItem[];
  };
  step4: {
    headline: string;
    summary: string;
    checks: ReconcileCheck[];
  };
  step5: {
    headline: string;
    summary: string;
    trendRows: TrendRow[];
    sectorInsight: SectorInsightBlock | null;
  };
}

function n0(v: number | null | undefined): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function isNum(v: number | null | undefined): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function fmtYi(v: number | null | undefined, digits = 2): string {
  if (!isNum(v)) return '—';
  const sign = v < 0 ? '-' : '';
  const abs = Math.abs(v);
  return `${sign}${abs.toFixed(digits)}亿`;
}

function fmtPct(v: number | null | undefined, digits = 1): string {
  if (!isNum(v)) return '—';
  return `${v.toFixed(digits)}%`;
}

function fmtRatio(v: number | null | undefined, digits = 2): string {
  if (!isNum(v)) return '—';
  return `${v.toFixed(digits)}x`;
}

function safeDiv(num: number | null | undefined, den: number | null | undefined): number | null {
  if (!isNum(num) || !isNum(den) || Math.abs(den) < 1e-6) return null;
  return num / den;
}

function safeYoyPct(cur: number | null | undefined, prev: number | null | undefined): number | null {
  if (!isNum(cur) || !isNum(prev) || Math.abs(prev) < 1e-6) return null;
  return ((cur - prev) / Math.abs(prev)) * 100;
}

function findPrevSameSeason<T extends { reportDate: string }>(rows: T[], current: T): T | null {
  const mmdd = current.reportDate.slice(5, 10);
  const year = Number(current.reportDate.slice(0, 4));
  const targetPrefix = `${year - 1}-${mmdd}`;
  return rows.find((r) => r.reportDate === targetPrefix) ?? null;
}

function matchByDate<T extends { reportDate: string }>(rows: T[], date: string): T | null {
  return rows.find((r) => r.reportDate === date) ?? rows[0] ?? null;
}

function computeBroadCash(bal: BalancePeriod | null): number | null {
  if (!bal) return null;
  const parts = [bal.monetaryFunds, bal.tradeFinAsset, bal.lendFund];
  if (parts.every((x) => !isNum(x))) return null;
  return n0(bal.monetaryFunds) + n0(bal.tradeFinAsset) + n0(bal.lendFund);
}

function computeShortDebt(bal: BalancePeriod | null): number | null {
  if (!bal) return null;
  const parts = [bal.shortLoan, bal.noncurrentLiab1Year];
  if (parts.every((x) => !isNum(x))) return null;
  return n0(bal.shortLoan) + n0(bal.noncurrentLiab1Year);
}

function computeInterestDebt(bal: BalancePeriod | null): number | null {
  if (!bal) return null;
  const parts = [bal.shortLoan, bal.noncurrentLiab1Year, bal.longLoan, bal.bondPayable, bal.leaseLiab];
  if (parts.every((x) => !isNum(x))) return null;
  return (
    n0(bal.shortLoan) +
    n0(bal.noncurrentLiab1Year) +
    n0(bal.longLoan) +
    n0(bal.bondPayable) +
    n0(bal.leaseLiab)
  );
}

function classifyCashflowPortrait(ocf: number, icf: number, fcf: number): CashflowPortrait {
  const o: '+' | '-' = ocf >= 0 ? '+' : '-';
  const i: '+' | '-' = icf >= 0 ? '+' : '-';
  const f: '+' | '-' = fcf >= 0 ? '+' : '-';
  const key = `${o} ${i} ${f}`;
  const table: Record<string, Omit<CashflowPortrait, 'pattern' | 'ocfSign' | 'icfSign' | 'fcfSign'>> = {
    '+ - -': {
      label: '奶牛型',
      tone: 'good',
      summary: '主业造血充沛，覆盖资本开支后还能分红或还债，是价值投资最青睐的健康形态。',
      watchout: '留意资本开支是否过低导致错失新周期，或分红回购是否匹配自由现金流。',
    },
    '+ - +': {
      label: '扩张型',
      tone: 'neutral',
      summary: '主业赚钱为正，但投资扩产胃口更大，需要借债或股权融资补齐扩张资金。',
      watchout: '重点追踪新产能投产后的 ROIC 与现金短债比，防止周期反转时杠杆反噬。',
    },
    '+ + -': {
      label: '收缩还债型',
      tone: 'neutral',
      summary: '主业产生现金并收回投资/变卖资产，净现金主要用于偿还债务与派息。',
      watchout: '判断是在主动优化资产负债表，还是因缺乏好项目而进入成熟收缩期。',
    },
    '+ + +': {
      label: '囤钱备战型',
      tone: 'warn',
      summary: '经营、投资、筹资三项现金流全部为正，账面现金快速堆积。',
      watchout: '需警惕资金使用效率下降，核查是否有大额并购计划或资本市场再融资稀释。',
    },
    '- - +': {
      label: '烧钱输血型',
      tone: 'warn',
      summary: '主业尚在失血且仍在大额投资，完全依赖外部融资维持运转。',
      watchout: '典型于高成长早期或行业低谷期，严查现金跑道与融资成本。',
    },
    '- + -': {
      label: '失血变卖型',
      tone: 'bad',
      summary: '主业亏损消耗现金，同时还要靠出售资产来偿还债务。',
      watchout: '高危警示形态：造血与外部融资通道同时承压，应重点评估流动性风险。',
    },
    '- + +': {
      label: '转型自救型',
      tone: 'bad',
      summary: '经营失血，依靠变卖资产与外部输血维持现金平衡。',
      watchout: '重点关注主业何时止血转正，避免长期靠一次性资产处置续命。',
    },
    '- - -': {
      label: '消耗老本型',
      tone: 'bad',
      summary: '三项现金流全部为负，完全依靠往期积累的账面现金支撑。',
      watchout: '若非短暂季节性波动，需高度警惕现金储备消耗速度与偿债压力。',
    },
  };
  const hit = table[key] ?? table['- - -'];
  return { pattern: key, ocfSign: o, icfSign: i, fcfSign: f, ...hit };
}

function buildIncomeSankey(
  inc: IncomePeriod | null,
  currency: 'CNY' | 'HKD',
  orgType: OrgAccountingType,
): IncomeSankeyData {
  const periodName = inc?.periodName ?? '';
  const revenue = n0(inc?.totalOperateIncome ?? inc?.operateIncome);
  const cost = n0(inc?.operateCost);
  const taxAdd = Math.max(0, n0(inc?.operateTaxAdd));
  const saleExp = Math.max(0, n0(inc?.saleExpense));
  const manageExp = Math.max(0, n0(inc?.manageExpense));
  const rdExp = Math.max(0, n0(inc?.researchExpense));
  const finExp = Math.max(0, n0(inc?.financeExpense));
  const incomeTax = Math.max(0, n0(inc?.incomeTax));
  const netProfit = n0(inc?.netProfit ?? inc?.parentNetProfit);
  const grossProfit = orgType === 'general' ? revenue - cost : revenue;

  const waterfall: WaterfallBar[] = [
    { label: '营业收入', value: revenue, runningTotal: revenue, kind: 'start' },
  ];
  let acc = revenue;
  if (orgType === 'general' && cost > 0) {
    acc -= cost;
    waterfall.push({ label: '营业成本', value: -cost, runningTotal: acc, kind: 'sub' });
  }
  if (taxAdd > 0) {
    acc -= taxAdd;
    waterfall.push({ label: '税金及附加', value: -taxAdd, runningTotal: acc, kind: 'sub' });
  }
  if (saleExp > 0) {
    acc -= saleExp;
    waterfall.push({ label: '销售费用', value: -saleExp, runningTotal: acc, kind: 'sub' });
  }
  if (manageExp > 0) {
    acc -= manageExp;
    waterfall.push({ label: '管理费用', value: -manageExp, runningTotal: acc, kind: 'sub' });
  }
  if (rdExp > 0) {
    acc -= rdExp;
    waterfall.push({ label: '研发费用', value: -rdExp, runningTotal: acc, kind: 'sub' });
  }
  if (isNum(inc?.financeExpense) && Math.abs(inc.financeExpense) > 0.01) {
    acc -= inc.financeExpense;
    waterfall.push({
      label: inc.financeExpense >= 0 ? '财务费用' : '利息净收益',
      value: -inc.financeExpense,
      runningTotal: acc,
      kind: inc.financeExpense >= 0 ? 'sub' : 'add',
    });
  }
  const otherAdj = netProfit + incomeTax - acc;
  if (Math.abs(otherAdj) > 0.05) {
    acc += otherAdj;
    waterfall.push({
      label: otherAdj >= 0 ? '其他收益/公允值' : '减值及其他支出',
      value: otherAdj,
      runningTotal: acc,
      kind: otherAdj >= 0 ? 'add' : 'sub',
    });
  }
  if (incomeTax > 0) {
    acc -= incomeTax;
    waterfall.push({ label: '所得税', value: -incomeTax, runningTotal: acc, kind: 'sub' });
  }
  waterfall.push({ label: '净利润', value: netProfit, runningTotal: netProfit, kind: 'end' });

  const useWaterfallFallback =
    revenue <= 0 || grossProfit <= 0 || netProfit <= 0 || orgType !== 'general';
  const fallbackReason =
    revenue <= 0
      ? '营业收入非正，切换为瀑布拆解图。'
      : orgType !== 'general'
        ? '金融行业无传统工业毛利概念，采用瀑布图呈现营收向净利润转化。'
        : grossProfit <= 0
          ? '本期出现负毛利（营业成本高于营收），已自动切换为水平瀑布图避免负宽 Sankey 失真。'
          : netProfit <= 0
            ? '本期净利润为负，已自动切换为水平瀑布图清晰呈现亏损来源。'
            : null;

  if (useWaterfallFallback) {
    return {
      periodName,
      currency,
      revenue,
      grossProfit,
      netProfit,
      useWaterfallFallback: true,
      fallbackReason,
      nodes: [],
      links: [],
      waterfall,
    };
  }

  const nodes: SankeyNode[] = [
    { id: 'rev', label: '营业收入', value: revenue, column: 0, tone: 'revenue' },
    { id: 'cost', label: '营业成本', value: cost, column: 1, tone: 'cost' },
    { id: 'gp', label: '毛利', value: grossProfit, column: 1, tone: 'profit' },
  ];
  const links: SankeyLink[] = [
    { source: 'rev', target: 'cost', value: cost, tone: 'cost' },
    { source: 'rev', target: 'gp', value: grossProfit, tone: 'profit' },
  ];

  const rawBuckets: { id: string; label: string; value: number; tone: SankeyNode['tone'] }[] = [
    { id: 'tax', label: '税金及附加', value: taxAdd, tone: 'tax' },
    { id: 'sale', label: '销售费用', value: saleExp, tone: 'expense' },
    { id: 'manage', label: '管理费用', value: manageExp, tone: 'expense' },
    { id: 'rd', label: '研发费用', value: rdExp, tone: 'expense' },
    { id: 'fin', label: '财务费用', value: finExp, tone: 'expense' },
    { id: 'itax', label: '所得税', value: incomeTax, tone: 'tax' },
    { id: 'np', label: '净利润', value: netProfit, tone: 'profit' },
  ];
  const expenseBuckets = rawBuckets.filter((b) => b.value > 0.01);

  for (const b of expenseBuckets) {
    nodes.push({ id: b.id, label: b.label, value: b.value, column: 2, tone: b.tone });
    links.push({ source: 'gp', target: b.id, value: b.value, tone: b.tone });
  }

  const sumOut = expenseBuckets.reduce((s, b) => s + b.value, 0);
  const gap = grossProfit - sumOut;
  if (gap > 0.05) {
    nodes.push({ id: 'other_out', label: '其他支出/减值', value: gap, column: 2, tone: 'neutral' });
    links.push({ source: 'gp', target: 'other_out', value: gap, tone: 'neutral' });
  }

  return {
    periodName,
    currency,
    revenue,
    grossProfit,
    netProfit,
    useWaterfallFallback: false,
    fallbackReason: null,
    nodes,
    links,
    waterfall,
  };
}

function buildSectorInsight(
  orgType: OrgAccountingType,
  inc: IncomePeriod | null,
  bal: BalancePeriod | null,
  bm: BankMetrics | null,
): SectorInsightBlock | null {
  if (orgType === 'bank') {
    const rev = inc?.operateIncome ?? inc?.totalOperateIncome ?? null;
    const nii = inc?.interestNetIncome ?? null;
    const nonIntShare =
      isNum(rev) && isNum(nii) && rev > 0 ? ((rev - nii) / rev) * 100 : null;
    const costToInc =
      isNum(rev) && isNum(inc?.businessManageExpense) && rev > 0
        ? (inc.businessManageExpense / rev) * 100
        : null;
    const ltdrrPct = isNum(bm?.loanToDepositRatio) ? bm.loanToDepositRatio * 100 : null;
    const metrics: MetricReadItem[] = [
      {
        key: 'nim',
        label: '净息差 (NIM)',
        valueText: fmtPct(bm?.netInterestMarginPct, 2),
        badge: !isNum(bm?.netInterestMarginPct) ? '待披露' : bm.netInterestMarginPct >= 1.8 ? '优' : bm.netInterestMarginPct >= 1.4 ? '中' : '承压',
        tone: !isNum(bm?.netInterestMarginPct) ? 'neutral' : bm.netInterestMarginPct >= 1.8 ? 'good' : bm.netInterestMarginPct >= 1.4 ? 'neutral' : 'warn',
        comment: '银行吸储放贷核心赚钱能力，息差越宽越能覆盖信用减值损失。',
        trace: {
          formula: '利息净收入 / 平均生息资产',
          numeratorLabel: '净息差口径值',
          numeratorValue: fmtPct(bm?.netInterestMarginPct, 2),
          denominatorLabel: '净利差参考',
          denominatorValue: fmtPct(bm?.netInterestSpreadPct, 2),
          sourceTable: 'RPT_F10_FINANCE_MAINFINADATA.NET_INTEREST_MARGIN',
        },
      },
      {
        key: 'npl',
        label: '不良贷款率',
        valueText: fmtPct(bm?.nonPerLoanPct, 2),
        badge: !isNum(bm?.nonPerLoanPct) ? '待披露' : bm.nonPerLoanPct <= 1.0 ? '优' : bm.nonPerLoanPct <= 1.5 ? '中' : '警惕',
        tone: !isNum(bm?.nonPerLoanPct) ? 'neutral' : bm.nonPerLoanPct <= 1.0 ? 'good' : bm.nonPerLoanPct <= 1.5 ? 'neutral' : 'warn',
        comment: '衡量资产质量底线，低不良率代表风控审慎、少暴雷。',
        trace: {
          formula: '不良贷款余额 / 贷款总额',
          numeratorLabel: '不良率',
          numeratorValue: fmtPct(bm?.nonPerLoanPct, 2),
          denominatorLabel: '拨贷比',
          denominatorValue: fmtPct(bm?.loanProvisionRatioPct, 2),
          sourceTable: 'RPT_F10_FINANCE_MAINFINADATA.NONPERLOAN',
        },
      },
      {
        key: 'prov_cov',
        label: '拨备覆盖率',
        valueText: fmtPct(bm?.provisionCoveragePct, 1),
        badge: !isNum(bm?.provisionCoveragePct) ? '待披露' : bm.provisionCoveragePct >= 300 ? '厚垫' : bm.provisionCoveragePct >= 180 ? '合格' : '偏薄',
        tone: !isNum(bm?.provisionCoveragePct) ? 'neutral' : bm.provisionCoveragePct >= 300 ? 'good' : bm.provisionCoveragePct >= 180 ? 'neutral' : 'warn',
        comment: '提前计提的减值准备对不良贷款的覆盖倍数，越高越有反周期调节利润的能力。',
        trace: {
          formula: '贷款减值准备 / 不良贷款余额',
          numeratorLabel: '拨备覆盖率',
          numeratorValue: fmtPct(bm?.provisionCoveragePct, 2),
          denominatorLabel: '监管底线',
          denominatorValue: '150.0%',
          sourceTable: 'RPT_F10_FINANCE_MAINFINADATA.BLDKBBL',
        },
      },
      {
        key: 'ct1',
        label: '核心一级资本充足率',
        valueText: fmtPct(bm?.coreTier1AdequacyPct, 2),
        badge: !isNum(bm?.coreTier1AdequacyPct) ? '待披露' : bm.coreTier1AdequacyPct >= 11 ? '充裕' : bm.coreTier1AdequacyPct >= 8.5 ? '达标' : '偏紧',
        tone: !isNum(bm?.coreTier1AdequacyPct) ? 'neutral' : bm.coreTier1AdequacyPct >= 11 ? 'good' : bm.coreTier1AdequacyPct >= 8.5 ? 'neutral' : 'warn',
        comment: '决定银行扩表空间和分红持续性，高于监管红线越安全。',
        trace: {
          formula: '核心一级资本净额 / 风险加权资产',
          numeratorLabel: '核心一级充足率',
          numeratorValue: fmtPct(bm?.coreTier1AdequacyPct, 2),
          denominatorLabel: '总资本充足率',
          denominatorValue: fmtPct(bm?.capitalAdequacyPct, 2),
          sourceTable: 'RPT_F10_FINANCE_MAINFINADATA.HXYJBCZL',
        },
      },
      {
        key: 'ltdrr',
        label: '存贷比',
        valueText: fmtPct(ltdrrPct, 1),
        badge: !isNum(ltdrrPct) ? '待披露' : ltdrrPct <= 75 ? '稳健' : ltdrrPct <= 85 ? '适中' : '偏高',
        tone: !isNum(ltdrrPct) ? 'neutral' : ltdrrPct <= 75 ? 'good' : ltdrrPct <= 85 ? 'neutral' : 'warn',
        comment: '发放贷款占吸收存款比例（接口原值为小数比率如 0.7265，已按 72.65% 展示）。',
        trace: {
          formula: '贷款总额 / 存款总额（原值已是小数比率）',
          numeratorLabel: '贷款及垫款',
          numeratorValue: fmtYi(bal?.loanAdvance),
          denominatorLabel: '吸收存款',
          denominatorValue: fmtYi(bal?.acceptDeposit),
          sourceTable: 'RPT_F10_FINANCE_MAINFINADATA.LTDRR',
          note: 'LTDRR 实测原值为小数比率（如招行 0.7265 = 72.65%），不二次除 100。',
        },
      },
      {
        key: 'non_int',
        label: '非息收入占比',
        valueText: fmtPct(nonIntShare, 1),
        badge: !isNum(nonIntShare) ? '—' : nonIntShare >= 30 ? '多元化' : '利息主导',
        tone: !isNum(nonIntShare) ? 'neutral' : nonIntShare >= 30 ? 'good' : 'neutral',
        comment: '非息收入占比高意味着财富管理、手续费与投资业务对冲利率下行的能力更强。',
        trace: {
          formula: '(营业收入 - 利息净收入) / 营业收入',
          numeratorLabel: '非息收入',
          numeratorValue: isNum(rev) && isNum(nii) ? fmtYi(rev - nii) : '—',
          denominatorLabel: '营业收入',
          denominatorValue: fmtYi(rev),
          sourceTable: 'RPT_F10_FINANCE_BINCOME',
        },
      },
      {
        key: 'cti',
        label: '成本收入比',
        valueText: fmtPct(costToInc, 1),
        badge: !isNum(costToInc) ? '—' : costToInc <= 32 ? '高效' : costToInc <= 40 ? '正常' : '偏高',
        tone: !isNum(costToInc) ? 'neutral' : costToInc <= 32 ? 'good' : costToInc <= 40 ? 'neutral' : 'warn',
        comment: '业务及管理费占营收比例，越低代表网点与科技效率越高。',
        trace: {
          formula: '业务及管理费 / 营业收入',
          numeratorLabel: '业务及管理费',
          numeratorValue: fmtYi(inc?.businessManageExpense),
          denominatorLabel: '营业收入',
          denominatorValue: fmtYi(rev),
          sourceTable: 'RPT_F10_FINANCE_BINCOME',
        },
      },
    ];
    return {
      orgType: 'bank',
      title: '银行专属讲读：别看负债率，要看资产质量与资本垫',
      subtitle: '存款对银行而言是经营原材料，核心矛盾是「净息差 × 资产质量 × 资本充足率」。',
      tips: [
        '不套用实体企业「货币资金 vs 有息负债」与「毛利率」框架；',
        '优先盯住不良率与拨备覆盖率剪刀差，识别利润是否真实；',
        '核心一级资本充足率决定银行未来分红可持续性与扩表能力。',
      ],
      metrics,
    };
  }

  if (orgType === 'insurance') {
    const rev = inc?.operateIncome ?? inc?.totalOperateIncome ?? null;
    const premShare = isNum(rev) && rev > 0 && isNum(inc?.earnedPremium) ? (inc.earnedPremium / rev) * 100 : null;
    const invTotal = (isNum(inc?.investIncome) || isNum(inc?.fairvalueChangeIncome))
      ? n0(inc?.investIncome) + n0(inc?.fairvalueChangeIncome)
      : null;
    const invShare = isNum(rev) && rev > 0 && isNum(invTotal) ? (invTotal / rev) * 100 : null;
    return {
      orgType: 'insurance',
      title: '保险专属讲读：承保端稳底盘，投资端定弹性',
      subtitle: '保险公司收入由保费承保与投资收益双轮驱动，利润受公允价值变动显著影响。',
      tips: [
        '重点区分「投资收益 + 公允价值变动」带来的短期纸面波动与稳健的已赚保费；',
        '高股息红利股或利率变动会直接扰动寿险利润表与净资产。',
      ],
      metrics: [
        {
          key: 'earned_prem',
          label: '已赚保费',
          valueText: fmtYi(inc?.earnedPremium),
          badge: fmtPct(premShare, 1),
          tone: 'neutral',
          comment: '已赚保费占营收比例越高，说明核心承保基本盘越扎实。',
          trace: {
            formula: '已赚保费 / 营业收入',
            numeratorLabel: '已赚保费',
            numeratorValue: fmtYi(inc?.earnedPremium),
            denominatorLabel: '营业收入',
            denominatorValue: fmtYi(rev),
            sourceTable: 'RPT_F10_FINANCE_IINCOME',
          },
        },
        {
          key: 'ins_inv',
          label: '投资+公允价值变动',
          valueText: fmtYi(invTotal),
          badge: isNum(invShare) ? `占营收 ${invShare.toFixed(1)}%` : '—',
          tone: isNum(invTotal) && invTotal >= 0 ? 'good' : 'warn',
          comment: '股债市场波动会直接放大保险公司当期盈利弹性，阅读时须结合多年均值。',
          trace: {
            formula: '投资收益 + 公允价值变动损益',
            numeratorLabel: '投资收益',
            numeratorValue: fmtYi(inc?.investIncome),
            denominatorLabel: '公允价值变动',
            denominatorValue: fmtYi(inc?.fairvalueChangeIncome),
            sourceTable: 'RPT_F10_FINANCE_IINCOME',
          },
        },
        {
          key: 'adv_prem',
          label: '预收保费',
          valueText: fmtYi(bal?.advancePremium),
          badge: '负债侧缓冲',
          tone: 'neutral',
          comment: '体现新单预收动向，可视作保险端的“合同负债”先行观察指标。',
          trace: {
            formula: '资产负债表预收保费原值',
            numeratorLabel: '预收保费',
            numeratorValue: fmtYi(bal?.advancePremium),
            denominatorLabel: '总资产',
            denominatorValue: fmtYi(bal?.totalAssets),
            sourceTable: 'RPT_F10_FINANCE_IBALANCE',
          },
        },
      ],
    };
  }

  if (orgType === 'securities') {
    const rev = inc?.operateIncome ?? inc?.totalOperateIncome ?? null;
    const propTotal = isNum(inc?.investIncome) || isNum(inc?.fairvalueChangeIncome)
      ? n0(inc?.investIncome) + n0(inc?.fairvalueChangeIncome)
      : null;
    const shareOf = (v: number | null | undefined) => (isNum(rev) && rev > 0 && isNum(v) ? (v / rev) * 100 : null);
    return {
      orgType: 'securities',
      title: '券商专属讲读：拆解四大业务线与自营弹性',
      subtitle: '券商是典型的强周期牌照生意，收入结构决定牛熊市盈利波动幅度。',
      tips: [
        '经纪、投行、资管属轻资本收费业务，自营投资则是牛熊弹性放大器；',
        '代理买卖证券款属于客户保证金，计算真实负债率时应单独审视。',
      ],
      metrics: [
        {
          key: 'sec_brok',
          label: '经纪业务净收入',
          valueText: fmtYi(inc?.agentSecurityNi),
          badge: fmtPct(shareOf(inc?.agentSecurityNi), 1),
          tone: 'neutral',
          comment: '与两市成交额高度联动的基础现金流业务。',
          trace: {
            formula: '经纪业务净收入 / 营业收入',
            numeratorLabel: '经纪净收入',
            numeratorValue: fmtYi(inc?.agentSecurityNi),
            denominatorLabel: '营业收入',
            denominatorValue: fmtYi(rev),
            sourceTable: 'RPT_F10_FINANCE_SINCOME',
          },
        },
        {
          key: 'sec_ib',
          label: '投行业务净收入',
          valueText: fmtYi(inc?.securityUnderwriteNi),
          badge: fmtPct(shareOf(inc?.securityUnderwriteNi), 1),
          tone: 'neutral',
          comment: 'IPO 与再融资、债券承销收入，头部券商集中度高。',
          trace: {
            formula: '投行业务净收入 / 营业收入',
            numeratorLabel: '投行净收入',
            numeratorValue: fmtYi(inc?.securityUnderwriteNi),
            denominatorLabel: '营业收入',
            denominatorValue: fmtYi(rev),
            sourceTable: 'RPT_F10_FINANCE_SINCOME',
          },
        },
        {
          key: 'sec_am',
          label: '资管业务净收入',
          valueText: fmtYi(inc?.assetManageNi),
          badge: fmtPct(shareOf(inc?.assetManageNi), 1),
          tone: 'neutral',
          comment: '费率较稳定、周期性弱于经纪和自营的财富管理底盘。',
          trace: {
            formula: '资管业务净收入 / 营业收入',
            numeratorLabel: '资管净收入',
            numeratorValue: fmtYi(inc?.assetManageNi),
            denominatorLabel: '营业收入',
            denominatorValue: fmtYi(rev),
            sourceTable: 'RPT_F10_FINANCE_SINCOME',
          },
        },
        {
          key: 'sec_prop',
          label: '自营（投资+公允值）',
          valueText: fmtYi(propTotal),
          badge: fmtPct(shareOf(propTotal), 1),
          tone: isNum(propTotal) && propTotal >= 0 ? 'good' : 'warn',
          comment: '受股债行情直接影响，是券商业绩季度间大幅波动的主要源头。',
          trace: {
            formula: '(投资收益 + 公允价值变动) / 营业收入',
            numeratorLabel: '自营合计',
            numeratorValue: fmtYi(propTotal),
            denominatorLabel: '营业收入',
            denominatorValue: fmtYi(rev),
            sourceTable: 'RPT_F10_FINANCE_SINCOME',
          },
        },
        {
          key: 'sec_client_cash',
          label: '代理买卖证券款',
          valueText: fmtYi(bal?.agentTradeSecurity),
          badge: '客户资金',
          tone: 'neutral',
          comment: '市场交投活跃度侧面映射，本身属于客户保证金而非券商债务。',
          trace: {
            formula: '资产负债表代理买卖证券款原值',
            numeratorLabel: '代理买卖证券款',
            numeratorValue: fmtYi(bal?.agentTradeSecurity),
            denominatorLabel: '总负债',
            denominatorValue: fmtYi(bal?.totalLiabilities),
            sourceTable: 'RPT_F10_FINANCE_SBALANCE',
          },
        },
      ],
    };
  }

  return null;
}

export function narrateFinancials(
  bundle: FinancialStatementBundle,
  mode: 'latest' | 'annual',
): FinancialNarration {
  const incSeries = mode === 'annual' && bundle.annualIncome.length > 0 ? bundle.annualIncome : bundle.recentIncome;
  const balSeries = mode === 'annual' && bundle.annualBalance.length > 0 ? bundle.annualBalance : bundle.recentBalance;
  const cfSeries = mode === 'annual' && bundle.annualCashflow.length > 0 ? bundle.annualCashflow : bundle.recentCashflow;

  const inc = incSeries[0] ?? null;
  const targetDate = inc?.reportDate ?? balSeries[0]?.reportDate ?? '';
  const bal = matchByDate(balSeries, targetDate);
  const cf = matchByDate(cfSeries, targetDate);

  const prevIncPool = mode === 'annual' ? bundle.annualIncome : [...bundle.recentIncome, ...bundle.annualIncome];
  const prevBalPool = mode === 'annual' ? bundle.annualBalance : [...bundle.recentBalance, ...bundle.annualBalance];
  const prevInc = inc
    ? (mode === 'annual' ? bundle.annualIncome[1] ?? null : findPrevSameSeason(prevIncPool, inc) ?? bundle.recentIncome[1] ?? null)
    : null;
  const prevBal = bal
    ? (mode === 'annual' ? bundle.annualBalance[1] ?? null : findPrevSameSeason(prevBalPool, bal) ?? bundle.recentBalance[1] ?? null)
    : null;

  const bankMetric =
    bundle.orgType === 'bank'
      ? (bundle.bankMetrics.find((m) => m.reportDate === targetDate) ?? bundle.bankMetrics[0] ?? null)
      : null;

  const isFinancial = bundle.orgType !== 'general';
  const currency = bundle.currency;

  // Step 0: Industry routing
  const step0Cautions: Record<OrgAccountingType, string[]> = {
    general: [
      '先看利润表的「钱怎么赚」，再核对资产负债表「家底厚不厚」，最后用现金流验真假。',
      '遇到有财务公司的企业（如贵州茅台），拆出资金（LEND_FUND）必须计入广义现金。',
      '季度报表通常不单独披露间接法折旧摊销，巴菲特所有者盈余优先以年报/中报为准。',
    ],
    bank: [
      '银行负债率天生高达 90% 左右，切勿用实体企业标准判高风险。',
      '重点转向：净息差、不良贷款率、拨备覆盖率、核心一级资本充足率与存贷比。',
      '存贷比 LTDRR 接口原值为小数比率（如 0.7265），前端已按百分比 72.65% 展示。',
    ],
    insurance: [
      '重点区分「承保端已赚保费」与受市场波动影响的「投资收益/公允价值变动」。',
      '短期净利润受权益市场涨跌影响大，宜拉长至 5 年维度观察盈利中枢。',
    ],
    securities: [
      '券商为强周期牌照生意，需拆分经纪、投行、资管收费与自营波动。',
      '代理买卖证券款是客户保证金，不能简单视作公司自有负债。',
    ],
  };

  const step0 = {
    orgType: bundle.orgType,
    orgTypeLabel: bundle.orgTypeLabel,
    title: `${bundle.name}（${bundle.code}）· ${bundle.orgTypeLabel}财报六步带读`,
    lead:
      bundle.orgType === 'general'
        ? `当前按「通用非金融企业」会计框架讲读，聚焦 ${inc?.periodName ?? '最新报告期'} 盈利壁垒、家底安全、现金含金量与三表勾稽。`
        : `系统识别该标的主体类型为「${bundle.orgTypeLabel}」，已自动切换专属金融分析框架，避免误套制造业毛利率/负债率模板。`,
    cautions: step0Cautions[bundle.orgType],
    bookRefs: [
      { title: '手把手教你读财报', author: '唐朝', anchor: '#books' },
      { title: '一本书读懂财报', author: '肖星', anchor: '#books' },
      { title: '巴菲特致股东的信', author: '巴菲特', anchor: '#books' },
    ],
  };

  // Step 1: Income statement
  const rev = inc?.totalOperateIncome ?? inc?.operateIncome ?? null;
  const prevRev = prevInc?.totalOperateIncome ?? prevInc?.operateIncome ?? null;
  const revYoy = safeYoyPct(rev, prevRev);
  const grossMargin =
    !isFinancial && isNum(rev) && isNum(inc?.operateCost) && rev > 0
      ? ((rev - inc.operateCost) / rev) * 100
      : null;
  const taxRatio = safeDiv(inc?.operateTaxAdd, rev);
  const saleRatio = safeDiv(inc?.saleExpense, rev);
  const manageRatio = safeDiv(inc?.manageExpense, rev);
  const rdRatio = safeDiv(inc?.researchExpense, rev);
  const finRatio = safeDiv(inc?.financeExpense, rev);
  const parentNp = inc?.parentNetProfit ?? null;
  const deductNp = inc?.deductParentNetProfit ?? null;
  const deductShare =
    isNum(parentNp) && isNum(deductNp) && Math.abs(parentNp) > 0.01
      ? parentNp > 0
        ? (deductNp / parentNp) * 100
        : null
      : null;
  const sankey = buildIncomeSankey(inc, currency, bundle.orgType);

  const step1Metrics: MetricReadItem[] = [
    {
      key: 'revenue',
      label: '营业总收入',
      valueText: fmtYi(rev),
      badge: isNum(revYoy) ? `同比 ${revYoy >= 0 ? '+' : ''}${revYoy.toFixed(1)}%` : '本期',
      tone: !isNum(revYoy) ? 'neutral' : revYoy >= 10 ? 'good' : revYoy >= 0 ? 'neutral' : 'warn',
      comment: isNum(revYoy) && revYoy < 0 ? '营收同比下滑，关注行业景气与量价变化。' : '衡量生意规模与需求扩张速度的起点。',
      trace: {
        formula: '(本期营收 - 去年同期营收) / |去年同期营收|',
        numeratorLabel: '本期营收',
        numeratorValue: fmtYi(rev),
        denominatorLabel: '去年同期',
        denominatorValue: fmtYi(prevRev),
        sourceTable: `RPT_F10_FINANCE_${bundle.orgType === 'bank' ? 'B' : bundle.orgType === 'insurance' ? 'I' : bundle.orgType === 'securities' ? 'S' : 'G'}INCOME`,
      },
    },
  ];

  if (!isFinancial) {
    step1Metrics.push({
      key: 'gross_margin',
      label: '毛利率',
      valueText: fmtPct(grossMargin, 1),
      badge: !isNum(grossMargin) ? '—' : grossMargin >= 40 ? '高壁垒' : grossMargin >= 20 ? '稳健' : grossMargin > 0 ? '薄利' : '负毛利',
      tone: !isNum(grossMargin) ? 'neutral' : grossMargin >= 40 ? 'good' : grossMargin >= 20 ? 'neutral' : grossMargin > 0 ? 'warn' : 'bad',
      comment:
        isNum(grossMargin) && grossMargin <= 0
          ? '售价已覆盖不了直接成本，典型如周期谷底养殖或产能出清阶段。'
          : '产品定价权与成本护城河的直观温度计。',
      trace: {
        formula: '(营业收入 - 营业成本) / 营业收入',
        numeratorLabel: '毛利额',
        numeratorValue: isNum(rev) && isNum(inc?.operateCost) ? fmtYi(rev - inc.operateCost) : '—',
        denominatorLabel: '营业收入',
        denominatorValue: fmtYi(rev),
        sourceTable: 'GINCOME',
      },
    });
    if (isNum(inc?.operateTaxAdd)) {
      step1Metrics.push({
        key: 'tax_add',
        label: '税金及附加率',
        valueText: fmtPct(taxRatio !== null ? taxRatio * 100 : null, 1),
        badge: fmtYi(inc.operateTaxAdd),
        tone: taxRatio !== null && taxRatio > 0.1 ? 'warn' : 'neutral',
        comment: '白酒消费税、资源税等刚性税负，消费行业读毛利率后必看此项。',
        trace: {
          formula: '税金及附加 / 营业收入',
          numeratorLabel: '税金及附加',
          numeratorValue: fmtYi(inc.operateTaxAdd),
          denominatorLabel: '营业收入',
          denominatorValue: fmtYi(rev),
          sourceTable: 'GINCOME',
        },
      });
    }
    const feeItems: [string, string, number | null | undefined, number | null, string][] = [
      ['sale_exp', '销售费率', inc?.saleExpense, saleRatio, '渠道营销投入强度'],
      ['manage_exp', '管理费率', inc?.manageExpense, manageRatio, '内部组织管控效率'],
      ['rd_exp', '研发费率', inc?.researchExpense, rdRatio, '技术壁垒与长期投入'],
      ['fin_exp', '财务费率', inc?.financeExpense, finRatio, '负值说明利息收入超过支出，现金充沛'],
    ];
    for (const [key, label, rawVal, ratio, note] of feeItems) {
      if (!isNum(rawVal)) continue;
      step1Metrics.push({
        key,
        label,
        valueText: fmtPct(ratio !== null ? ratio * 100 : null, 1),
        badge: fmtYi(rawVal),
        tone: key === 'fin_exp' && rawVal < 0 ? 'good' : key === 'rd_exp' && ratio !== null && ratio >= 0.05 ? 'good' : 'neutral',
        comment: note,
        trace: {
          formula: `${label.replace('率', '用')} / 营业收入`,
          numeratorLabel: label.replace('率', '用'),
          numeratorValue: fmtYi(rawVal),
          denominatorLabel: '营业收入',
          denominatorValue: fmtYi(rev),
          sourceTable: 'GINCOME',
        },
      });
    }
  }

  step1Metrics.push({
    key: 'deduct_share',
    label: '扣非归母占比',
    valueText: fmtPct(deductShare, 1),
    badge: !isNum(parentNp) ? '—' : parentNp <= 0 ? '本期亏损' : !isNum(deductShare) ? '待披露' : deductShare >= 85 ? '扎实' : deductShare >= 65 ? '尚可' : '含噪音',
    tone: !isNum(parentNp) ? 'neutral' : parentNp <= 0 ? 'bad' : !isNum(deductShare) ? 'neutral' : deductShare >= 85 ? 'good' : deductShare >= 65 ? 'neutral' : 'warn',
    comment: '剔除卖房卖股、政府补贴与公允价值变动后的主业纯度。',
    trace: {
      formula: '扣非归母净利润 / 归母净利润',
      numeratorLabel: '扣非归母净利润',
      numeratorValue: fmtYi(deductNp),
      denominatorLabel: '归母净利润',
      denominatorValue: fmtYi(parentNp),
      sourceTable: 'INCOME',
    },
  });

  const step1Headline =
    isNum(parentNp) && parentNp < 0
      ? `本期录得亏损（归母 ${fmtYi(parentNp)}），重点查明是毛利倒挂还是减值拖累`
      : isNum(grossMargin) && grossMargin >= 45
        ? `高毛利壁垒突出（毛利率 ${grossMargin.toFixed(1)}%），钱赚得相对轻松`
        : `主业营收 ${fmtYi(rev)}，归母净利润 ${fmtYi(parentNp)}`;

  // Step 2: Balance sheet
  const broadCashYi = computeBroadCash(bal);
  const shortDebtYi = computeShortDebt(bal);
  const interestDebtYi = computeInterestDebt(bal);
  const netCashYi = isNum(broadCashYi) && isNum(interestDebtYi) ? broadCashYi - interestDebtYi : null;
  const cashToShortDebt =
    isNum(broadCashYi) && isNum(shortDebtYi) && shortDebtYi > 0.01 ? broadCashYi / shortDebtYi : null;
  const totalAssets = bal?.totalAssets ?? null;
  const hardAssets =
    bal !== null ? n0(bal.fixedAsset) + n0(bal.cip) + n0(bal.useRightAsset) : null;
  const hardAssetRatio = safeDiv(hardAssets, totalAssets);
  const assetProfile: FinancialNarration['step2']['assetProfile'] = isFinancial
    ? 'financial'
    : hardAssetRatio !== null && hardAssetRatio >= 0.4
      ? 'heavy'
      : hardAssetRatio !== null && hardAssetRatio <= 0.18
        ? 'light'
        : 'medium';

  const opLiab = bal ? n0(bal.noteAccountsPayable) + n0(bal.contractLiab) : null;
  const opRece = bal ? n0(bal.noteAccountsRece) + n0(bal.prepayment) + n0(bal.financeRece) : null;
  const supplyChainGapYi = opLiab !== null && opRece !== null ? opLiab - opRece : null;

  const isCashDebtHigh =
    !isFinancial &&
    isNum(totalAssets) &&
    totalAssets > 0 &&
    isNum(broadCashYi) &&
    isNum(interestDebtYi) &&
    broadCashYi / totalAssets >= 0.15 &&
    interestDebtYi / totalAssets >= 0.1;

  let isArbitrageLike: boolean | null = null;
  if (isCashDebtHigh && isNum(inc?.feInterestIncome) && isNum(inc?.feInterestExpense)) {
    isArbitrageLike = inc.feInterestIncome >= inc.feInterestExpense;
  }

  const riskFlags: FinancialNarration['step2']['riskFlags'] = [];
  if (!isFinancial) {
    if (isNum(bal?.lendFund) && bal.lendFund >= 10) {
      riskFlags.push({
        label: '财务公司拆出资金',
        tone: 'good',
        detail: `检测到拆出资金 ${fmtYi(bal.lendFund)}（如集团财务公司存放同业），已纳入广义现金避免低估真实现金实力。`,
      });
    }
    const gwRatio = safeDiv(bal?.goodwill, bal?.totalParentEquity);
    if (gwRatio !== null && gwRatio >= 0.2) {
      riskFlags.push({
        label: '商誉偏高风险',
        tone: 'bad',
        detail: `商誉 ${fmtYi(bal?.goodwill)} 占归母净资产 ${(gwRatio * 100).toFixed(1)}%（≥20%），并购资产若不及预期可能大额减值。`,
      });
    } else if (gwRatio !== null && gwRatio >= 0.1) {
      riskFlags.push({
        label: '商誉关注',
        tone: 'warn',
        detail: `商誉 ${fmtYi(bal?.goodwill)} 占归母净资产 ${(gwRatio * 100).toFixed(1)}%，持续追踪并购标的业绩承诺。`,
      });
    }
    if (isNum(cashToShortDebt) && cashToShortDebt < 1.0) {
      riskFlags.push({
        label: '现金短债比红牌',
        tone: 'bad',
        detail: `广义现金 ${fmtYi(broadCashYi)} / 短期有息负债 ${fmtYi(shortDebtYi)} = ${cashToShortDebt.toFixed(2)}x (<1.0x)，短期偿债偏紧。`,
      });
    }
    if (isCashDebtHigh) {
      riskFlags.push(
        isArbitrageLike
          ? {
              label: '存贷双高辨伪：低息套利型',
              tone: 'good',
              detail: `利息收入（${fmtYi(inc?.feInterestIncome)}）≥ 利息支出（${fmtYi(inc?.feInterestExpense)}），多为低息融资+大额理财/备付金管理。`,
            }
          : {
              label: '存贷双高警示',
              tone: 'warn',
              detail: `广义现金与有息负债双高，且利息支出高于利息收入（或未披露明细），建议核查受限资金与存款真实性。`,
            },
      );
    }
    const invYoy = safeYoyPct(bal?.inventory, prevBal?.inventory);
    if (isNum(invYoy) && isNum(revYoy) && invYoy - revYoy >= 20 && invYoy > 15) {
      riskFlags.push({
        label: '存货增速远超营收',
        tone: 'warn',
        detail: `存货同比 +${invYoy.toFixed(1)}% 显著快于营收 ${revYoy.toFixed(1)}%，需辨别是主动备货还是滞销积压。`,
      });
    }
    const recYoy = safeYoyPct(bal?.noteAccountsRece, prevBal?.noteAccountsRece);
    if (isNum(recYoy) && isNum(revYoy) && recYoy - revYoy >= 20 && recYoy > 15) {
      riskFlags.push({
        label: '应收账款增速快于营收',
        tone: 'warn',
        detail: `应收款同比 +${recYoy.toFixed(1)}% 显著快于营收 ${revYoy.toFixed(1)}%，警惕放宽信用账期冲量。`,
      });
    }
  }

  const step2Metrics: MetricReadItem[] = isFinancial
    ? [
        {
          key: 'total_assets',
          label: '总资产',
          valueText: fmtYi(bal?.totalAssets),
          badge: bundle.orgTypeLabel,
          tone: 'neutral',
          comment: '金融机构的资产规模直接对应生息或投资底盘。',
          trace: {
            formula: '资产负债表总资产原值',
            numeratorLabel: '总资产',
            numeratorValue: fmtYi(bal?.totalAssets),
            denominatorLabel: '归母净资产',
            denominatorValue: fmtYi(bal?.totalParentEquity),
            sourceTable: 'BALANCE',
          },
        },
        {
          key: 'parent_eq',
          label: '归母净资产',
          valueText: fmtYi(bal?.totalParentEquity),
          badge: '安全垫',
          tone: 'good',
          comment: '吸收潜在信用损失与估值波动的资本基石。',
          trace: {
            formula: '归属于母公司所有者权益合计',
            numeratorLabel: '归母净资产',
            numeratorValue: fmtYi(bal?.totalParentEquity),
            denominatorLabel: '总权益',
            denominatorValue: fmtYi(bal?.totalEquity),
            sourceTable: 'BALANCE',
          },
        },
      ]
    : [
        {
          key: 'broad_cash',
          label: '广义现金',
          valueText: fmtYi(broadCashYi),
          badge: isNum(bal?.lendFund) && bal.lendFund > 1 ? '含拆出资金' : '含交易性金融',
          tone: 'good',
          comment: '货币资金 + 交易性金融资产 + 拆出资金（防止漏看财务公司存款）。',
          trace: {
            formula: 'MONETARYFUNDS + TRADE_FINASSET_NOTFVTPL + LEND_FUND',
            numeratorLabel: '货币资金',
            numeratorValue: fmtYi(bal?.monetaryFunds),
            denominatorLabel: '交易金融+拆出资金',
            denominatorValue: fmtYi(n0(bal?.tradeFinAsset) + n0(bal?.lendFund)),
            sourceTable: 'GBALANCE',
          },
        },
        {
          key: 'interest_debt',
          label: '有息负债',
          valueText: fmtYi(interestDebtYi),
          badge: isNum(netCashYi) && netCashYi >= 0 ? `净现金 ${fmtYi(netCashYi)}` : `净负债 ${fmtYi(netCashYi)}`,
          tone: isNum(netCashYi) && netCashYi >= 0 ? 'good' : 'warn',
          comment: '只统计需要付息的刚性借款（短借+一年内非流动+长借+债券+租赁）。',
          trace: {
            formula: '短借 + 一年内到期非流动 + 长借 + 应付债券 + 租赁负债',
            numeratorLabel: '短期有息债',
            numeratorValue: fmtYi(shortDebtYi),
            denominatorLabel: '长期有息债',
            denominatorValue: fmtYi(n0(bal?.longLoan) + n0(bal?.bondPayable) + n0(bal?.leaseLiab)),
            sourceTable: 'GBALANCE',
          },
        },
        {
          key: 'cash_short_ratio',
          label: '现金短债比',
          valueText: !isNum(shortDebtYi) || shortDebtYi < 0.01 ? '几乎无短债' : fmtRatio(cashToShortDebt, 2),
          badge:
            !isNum(shortDebtYi) || shortDebtYi < 0.01
              ? '极安全'
              : !isNum(cashToShortDebt)
                ? '—'
                : cashToShortDebt >= 1.5
                  ? '充裕'
                  : cashToShortDebt >= 1.0
                    ? '安全'
                    : '红牌',
          tone:
            !isNum(shortDebtYi) || shortDebtYi < 0.01
              ? 'good'
              : !isNum(cashToShortDebt)
                ? 'neutral'
                : cashToShortDebt >= 1.5
                  ? 'good'
                  : cashToShortDebt >= 1.0
                    ? 'neutral'
                    : 'bad',
          comment: '广义现金能否一次性覆盖一年内到期的有息借款。',
          trace: {
            formula: '广义现金 / (短期借款 + 一年内到期非流动负债)',
            numeratorLabel: '广义现金',
            numeratorValue: fmtYi(broadCashYi),
            denominatorLabel: '短期有息债',
            denominatorValue: fmtYi(shortDebtYi),
            sourceTable: 'GBALANCE',
          },
        },
        {
          key: 'supply_chain',
          label: '产业链话语权差',
          valueText: fmtYi(supplyChainGapYi),
          badge: !isNum(supplyChainGapYi) ? '—' : supplyChainGapYi > 0 ? '占别人款' : '被占款',
          tone: !isNum(supplyChainGapYi) ? 'neutral' : supplyChainGapYi > 0 ? 'good' : 'warn',
          comment: '正值说明能无息占用上下游资金（如预收合同负债+应付账款大于应收预付）。',
          trace: {
            formula: '(应付票据及账款 + 合同负债) - (应收票据及账款 + 预付 + 应收款项融资)',
            numeratorLabel: '无息占款',
            numeratorValue: fmtYi(opLiab),
            denominatorLabel: '被占款',
            denominatorValue: fmtYi(opRece),
            sourceTable: 'GBALANCE',
          },
        },
        {
          key: 'asset_weight',
          label: '重资产占比',
          valueText: fmtPct(hardAssetRatio !== null ? hardAssetRatio * 100 : null, 1),
          badge: assetProfile === 'heavy' ? '重资产' : assetProfile === 'light' ? '轻资产' : '均衡',
          tone: assetProfile === 'light' ? 'good' : assetProfile === 'heavy' ? 'warn' : 'neutral',
          comment: '固定资产 + 在建工程 + 使用权资产占总资产比重，越高折旧越刚性。',
          trace: {
            formula: '(固定资产 + 在建工程 + 使用权资产) / 总资产',
            numeratorLabel: '硬资产合计',
            numeratorValue: fmtYi(hardAssets),
            denominatorLabel: '总资产',
            denominatorValue: fmtYi(totalAssets),
            sourceTable: 'GBALANCE',
          },
        },
      ];

  const step2Headline = isFinancial
    ? `${bundle.orgTypeLabel}总资产 ${fmtYi(bal?.totalAssets)}，归母净资产 ${fmtYi(bal?.totalParentEquity)}`
    : isNum(cashToShortDebt) && cashToShortDebt < 1.0
      ? `短期偿债红牌：现金短债比仅 ${cashToShortDebt.toFixed(2)}x，需紧盯流动性`
      : isNum(netCashYi) && netCashYi > 0
        ? `家底厚实：净现金 ${fmtYi(netCashYi)}，${supplyChainGapYi && supplyChainGapYi > 0 ? '产业链话语权强势' : '资产结构稳健'}`
        : `广义现金 ${fmtYi(broadCashYi)} vs 有息负债 ${fmtYi(interestDebtYi)}`;

  // Step 3: Cash flow & 8 portraits
  const ocf = cf?.netCashOperate ?? null;
  const icf = cf?.netCashInvest ?? null;
  const fcfFin = cf?.netCashFinance ?? null;
  const capex = cf?.constructLongAsset ?? null;
  const fcfYi = isNum(ocf) && isNum(capex) ? ocf - Math.abs(capex) : null;
  const portrait = isNum(ocf) && isNum(icf) && isNum(fcfFin) ? classifyCashflowPortrait(ocf, icf, fcfFin) : null;

  const hasDepr =
    cf !== null && (isNum(cf.faIrDepr) || isNum(cf.iaAmortize) || isNum(cf.lpeAmortize));
  const deprAmortYi = hasDepr
    ? n0(cf?.faIrDepr) + n0(cf?.iaAmortize) + n0(cf?.lpeAmortize)
    : null;
  const ownerEarningsYi =
    !isFinancial && isNum(parentNp) && isNum(capex) && hasDepr
      ? parentNp + n0(deprAmortYi) - Math.abs(capex)
      : null;
  const deprSourceNote = hasDepr
    ? `含折旧摊销 ${fmtYi(deprAmortYi)}（固定资产折旧 ${fmtYi(cf?.faIrDepr)} + 无形摊销 ${fmtYi(cf?.iaAmortize)} + 长期待摊 ${fmtYi(cf?.lpeAmortize)}）`
    : '当前报告期未披露间接法折旧摊销明细，建议切换「近5年年报」查看完整巴菲特所有者盈余。';

  const divPaid = cf?.assignDividendProfit ?? null;
  const dividendCoveragePct =
    isNum(ocf) && isNum(divPaid) && Math.abs(divPaid) > 0.01 ? (ocf / Math.abs(divPaid)) * 100 : null;

  const step3Metrics: MetricReadItem[] = [
    {
      key: 'ocf',
      label: '经营现金流 (OCF)',
      valueText: fmtYi(ocf),
      badge: isNum(ocf) ? (ocf >= 0 ? '正造血' : '失血') : '—',
      tone: !isNum(ocf) ? 'neutral' : ocf >= 0 ? 'good' : 'bad',
      comment: '公司靠日常卖货/服务实际收回的真金白银净额。',
      trace: {
        formula: '经营现金流入 - 经营现金流出',
        numeratorLabel: '经营流入',
        numeratorValue: fmtYi(cf?.totalOperateInflow),
        denominatorLabel: '经营流出',
        denominatorValue: fmtYi(cf?.totalOperateOutflow),
        sourceTable: 'CASHFLOW',
      },
    },
    {
      key: 'fcf',
      label: '自由现金流 (FCF)',
      valueText: fmtYi(fcfYi),
      badge: isNum(fcfYi) ? (fcfYi >= 0 ? '可自由支配' : '依赖补血') : '—',
      tone: !isNum(fcfYi) ? 'neutral' : fcfYi >= 0 ? 'good' : 'warn',
      comment: '扣除维持/扩产资本开支后，真正能自由分红、回购或还债的现金。',
      trace: {
        formula: '经营现金流净额 (OCF) - 购建长期资产支出 (Capex)',
        numeratorLabel: 'OCF',
        numeratorValue: fmtYi(ocf),
        denominatorLabel: 'Capex',
        denominatorValue: fmtYi(capex),
        sourceTable: 'CASHFLOW',
      },
    },
  ];
  if (!isFinancial) {
    step3Metrics.push({
      key: 'owner_earnings',
      label: '巴菲特所有者盈余',
      valueText: fmtYi(ownerEarningsYi),
      badge: hasDepr ? '年报/中报口径' : '请切年报',
      tone: !isNum(ownerEarningsYi) ? 'neutral' : ownerEarningsYi >= 0 ? 'good' : 'warn',
      comment: deprSourceNote,
      trace: {
        formula: '归母净利润 + 折旧与摊销 - 资本开支',
        numeratorLabel: '归母净利 + D&A',
        numeratorValue: isNum(parentNp) && hasDepr ? fmtYi(parentNp + n0(deprAmortYi)) : '—',
        denominatorLabel: 'Capex',
        denominatorValue: fmtYi(capex),
        sourceTable: 'GINCOME + GCASHFLOW',
        note: deprSourceNote,
      },
    });
  }
  step3Metrics.push({
    key: 'div_cov',
    label: '分红现金覆盖度',
    valueText: fmtPct(dividendCoveragePct, 0),
    badge: !isNum(divPaid) || Math.abs(divPaid) < 0.01 ? '未派息/待查' : !isNum(dividendCoveragePct) ? '—' : dividendCoveragePct >= 150 ? '宽松' : dividendCoveragePct >= 100 ? '覆盖' : '透支',
    tone: !isNum(dividendCoveragePct) ? 'neutral' : dividendCoveragePct >= 150 ? 'good' : dividendCoveragePct >= 100 ? 'neutral' : 'warn',
    comment: 'OCF 对分配股利/偿付利息支出（ASSIGN_DIVIDEND_PORFIT）的覆盖倍数。',
    trace: {
      formula: 'OCF / 分配股利、利润或偿付利息支付的现金',
      numeratorLabel: 'OCF',
      numeratorValue: fmtYi(ocf),
      denominatorLabel: '分红及付息支出',
      denominatorValue: fmtYi(divPaid),
      sourceTable: 'CASHFLOW',
    },
  });

  // Step 4: 5 Three-statement reconciliation checks
  const checks: ReconcileCheck[] = [];

  // 1. 收现比
  const salesCashRatio = !isFinancial ? safeDiv(cf?.salesServices, rev) : null;
  checks.push({
    id: 'sales_cash',
    title: '① 收现比（营收真假）',
    badge: isFinancial ? '金融不适用' : salesCashRatio === null ? '缺收现数据' : salesCashRatio >= 1.0 ? '合格' : salesCashRatio >= 0.85 ? '关注' : '警示',
    light: isFinancial || salesCashRatio === null ? 'yellow' : salesCashRatio >= 1.0 ? 'green' : salesCashRatio >= 0.85 ? 'yellow' : 'red',
    valueText: isFinancial ? '—' : fmtRatio(salesCashRatio, 2),
    summary: isFinancial
      ? '金融企业采用净息/手续费确认口径，不适用实体「销售收现 / 营收」检验。'
      : salesCashRatio === null
        ? '当前报表未披露销售商品收到现金明细。'
        : salesCashRatio >= 1.0
          ? '卖货基本都能收回真金白银（含增值税影响，通常 ≥1.0 为优）。'
          : '收现低于营收，留意应收票据/账款上升或渠道压货风险。',
    trace: {
      formula: '销售商品提供劳务收到的现金 / 营业总收入',
      numeratorLabel: '销售收现',
      numeratorValue: fmtYi(cf?.salesServices),
      denominatorLabel: '营业收入',
      denominatorValue: fmtYi(rev),
      sourceTable: 'GCASHFLOW / GINCOME',
    },
  });

  // 2. 净现比
  const np = inc?.netProfit ?? inc?.parentNetProfit ?? null;
  const ocfToNp = isNum(ocf) && isNum(np) && np > 0.01 ? ocf / np : null;
  checks.push({
    id: 'ocf_to_np',
    title: '② 净现比（利润含金量）',
    badge: isFinancial ? '参考即可' : isNum(np) && np <= 0 ? '本期亏损' : ocfToNp === null ? '缺数据' : ocfToNp >= 1.0 ? '扎实' : ocfToNp >= 0.7 ? '尚可' : '偏弱',
    light: isFinancial ? 'yellow' : isNum(np) && np <= 0 ? 'yellow' : ocfToNp === null ? 'yellow' : ocfToNp >= 1.0 ? 'green' : ocfToNp >= 0.7 ? 'yellow' : 'red',
    valueText: isNum(np) && np <= 0 ? '亏损' : fmtRatio(ocfToNp, 2),
    summary: isFinancial
      ? '金融公司 OCF 受存贷款与自营保证金变动影响极剧烈，仅作辅助观察。'
      : isNum(np) && np <= 0
        ? `本期净利润 ${fmtYi(np)}，OCF ${fmtYi(ocf)}，重点关注经营现金流是否仍为正。`
        : ocfToNp !== null && ocfToNp >= 1.0
          ? '每赚 1 元纸面利润，至少对应 1 元以上真实现金流回笼。'
          : '纸面利润高于回笼现金，留意应收增加或存货积压占用资金。',
    trace: {
      formula: '经营现金流净额 (OCF) / 净利润',
      numeratorLabel: 'OCF',
      numeratorValue: fmtYi(ocf),
      denominatorLabel: '净利润',
      denominatorValue: fmtYi(np),
      sourceTable: 'CASHFLOW / INCOME',
    },
  });

  // 3. 货币资金 vs 期末现金等价物 END_CCE
  const endCce = cf?.endCce ?? null;
  const bookCashForCheck = bal ? n0(bal.monetaryFunds) + n0(bal.lendFund) : null;
  const cashGap = !isFinancial && isNum(bookCashForCheck) && isNum(endCce) ? bookCashForCheck - endCce : null;
  const cashGapPct = cashGap !== null && isNum(endCce) && Math.abs(endCce) > 1 ? Math.abs(cashGap) / Math.abs(endCce) : null;
  checks.push({
    id: 'cash_cce_gap',
    title: '③ 账面现金 vs 期末现金等价物',
    badge: isFinancial ? '金融不适用' : cashGap === null ? '缺数据' : (cashGapPct ?? 0) <= 0.08 ? '基本吻合' : isNum(bal?.lendFund) && bal.lendFund > 5 ? '含财务公司拆出' : '存在差异',
    light: isFinancial || cashGap === null ? 'yellow' : (cashGapPct ?? 0) <= 0.08 ? 'green' : isNum(bal?.lendFund) && bal.lendFund > 5 ? 'green' : (cashGapPct ?? 0) <= 0.2 ? 'yellow' : 'red',
    valueText: isFinancial || cashGap === null ? '—' : `差异 ${fmtYi(cashGap)}`,
    summary: isFinancial
      ? '金融企业现金科目含存放央行及同业资金，不与普通 END_CCE 直接对账。'
      : cashGap === null
        ? '缺失货币资金或期末现金等价物字段。'
        : isNum(bal?.lendFund) && bal.lendFund > 5
          ? `计入财务公司拆出资金 ${fmtYi(bal.lendFund)} 后与期末现金 ${fmtYi(endCce)} 对账，解释了「账面现金远高于单一货币资金」的现象。`
          : (cashGapPct ?? 0) <= 0.08
            ? '资产负债表与现金流量表期末现金基本一致，受限资金很少。'
            : '存在不可忽略的差额，通常为保证金/票据质押等受限货币资金，需核查附注。',
    trace: {
      formula: '(货币资金 + 拆出资金) - 现金流量表期末现金及等价物 (END_CCE)',
      numeratorLabel: '货币资金+拆出',
      numeratorValue: fmtYi(bookCashForCheck),
      denominatorLabel: 'END_CCE',
      denominatorValue: fmtYi(endCce),
      sourceTable: 'GBALANCE / GCASHFLOW',
    },
  });

  // 4. Capex vs 固定资产+在建工程增量
  const hardNow = bal ? n0(bal.fixedAsset) + n0(bal.cip) : null;
  const hardPrev = prevBal ? n0(prevBal.fixedAsset) + n0(prevBal.cip) : null;
  const hardDelta = isNum(hardNow) && isNum(hardPrev) ? hardNow - hardPrev : null;
  const capexDiff = !isFinancial && isNum(capex) && isNum(hardDelta) ? Math.abs(capex) - (hardDelta + n0(cf?.faIrDepr)) : null;
  checks.push({
    id: 'capex_ppe',
    title: '④ 资本开支 vs 固定资产/在建增量',
    badge: isFinancial ? '金融不适用' : capexDiff === null ? '缺对比期' : Math.abs(capexDiff) <= Math.max(10, Math.abs(n0(capex)) * 0.35) ? '匹配' : '关注差异',
    light: isFinancial || capexDiff === null ? 'yellow' : Math.abs(capexDiff) <= Math.max(10, Math.abs(n0(capex)) * 0.35) ? 'green' : 'yellow',
    valueText: isFinancial || hardDelta === null ? '—' : `Δ${fmtYi(hardDelta)}`,
    summary: isFinancial
      ? '金融行业资本开支占比极低，核心扩张体现在金融资产而非固定资产。'
      : hardDelta === null
        ? '缺乏上期对比数据，无法校验增量。'
        : `本期 Capex ${fmtYi(capex)}，同期固定资产+在建工程变化 ${fmtYi(hardDelta)}（未含当期折旧/处置部分仅作合理性参考）。`,
    trace: {
      formula: 'Capex vs [(固定资产+在建工程)期末 - 期初 + 当期折旧]',
      numeratorLabel: 'Capex 支出',
      numeratorValue: fmtYi(capex),
      denominatorLabel: '硬资产增量+折旧',
      denominatorValue: isNum(hardDelta) ? fmtYi(hardDelta + n0(cf?.faIrDepr)) : '—',
      sourceTable: 'GCASHFLOW / GBALANCE',
    },
  });

  // 5. 留存净利润 vs 未分配利润增量
  const retainedEst = isNum(parentNp) ? parentNp - Math.abs(n0(divPaid)) : null;
  const unassignDelta =
    isNum(bal?.unassignProfit) && isNum(prevBal?.unassignProfit)
      ? bal.unassignProfit - prevBal.unassignProfit
      : null;
  checks.push({
    id: 'retained_unassign',
    title: '⑤ 留存净利 vs 未分配利润增量',
    badge: retainedEst === null || unassignDelta === null ? '缺对比期' : Math.abs(retainedEst - unassignDelta) <= Math.max(5, Math.abs(n0(parentNp)) * 0.35) ? '逻辑相符' : '存在分项调整',
    light: retainedEst === null || unassignDelta === null ? 'yellow' : Math.abs(retainedEst - unassignDelta) <= Math.max(5, Math.abs(n0(parentNp)) * 0.35) ? 'green' : 'yellow',
    valueText: unassignDelta === null ? '—' : `Δ${fmtYi(unassignDelta)}`,
    summary:
      retainedEst === null || unassignDelta === null
        ? '缺少上期未分配利润字段或当期利润数据。'
        : `估算留存（归母净利-派息付息现金）约 ${fmtYi(retainedEst)}，未分配利润实际增加 ${fmtYi(unassignDelta)}（提取盈余公积与付息差异会造成合理偏离）。`,
    trace: {
      formula: '(归母净利润 - 分配股利付息现金) vs (未分配利润期末 - 期初)',
      numeratorLabel: '估算留存净利',
      numeratorValue: fmtYi(retainedEst),
      denominatorLabel: '未分配利润增量',
      denominatorValue: fmtYi(unassignDelta),
      sourceTable: 'INCOME + CASHFLOW + BALANCE',
    },
  });

  // Step 5: 5-year trend table + sector insight
  const annualIncs = bundle.annualIncome;
  const trendRows: TrendRow[] = annualIncs.map((ai, idx) => {
    const ab = bundle.annualBalance.find((b) => b.reportDate === ai.reportDate) ?? null;
    const ac = bundle.annualCashflow.find((c) => c.reportDate === ai.reportDate) ?? null;
    const prevAi = annualIncs[idx + 1] ?? null;
    const r = ai.totalOperateIncome ?? ai.operateIncome ?? null;
    const pr = prevAi?.totalOperateIncome ?? prevAi?.operateIncome ?? null;
    const gm =
      !isFinancial && isNum(r) && r > 0 && isNum(ai.operateCost)
        ? ((r - ai.operateCost) / r) * 100
        : null;
    const nm = isNum(r) && r > 0 && isNum(ai.netProfit) ? (ai.netProfit / r) * 100 : null;
    const dr =
      isNum(ai.parentNetProfit) && ai.parentNetProfit > 0.01 && isNum(ai.deductParentNetProfit)
        ? (ai.deductParentNetProfit / ai.parentNetProfit) * 100
        : null;
    const fcfVal =
      isNum(ac?.netCashOperate) && isNum(ac?.constructLongAsset)
        ? ac.netCashOperate - Math.abs(ac.constructLongAsset)
        : null;
    const debtR =
      isNum(ab?.totalAssets) && ab.totalAssets > 0 && isNum(ab?.totalLiabilities)
        ? (ab.totalLiabilities / ab.totalAssets) * 100
        : null;
    return {
      reportDate: ai.reportDate,
      periodName: ai.periodName,
      revenueYi: r,
      revenueYoyPct: safeYoyPct(r, pr),
      grossMarginPct: gm,
      netMarginPct: nm,
      parentNetProfitYi: ai.parentNetProfit,
      deductRatioPct: dr,
      ocfYi: ac?.netCashOperate ?? null,
      fcfYi: fcfVal,
      debtRatioPct: debtR,
      broadCashYi: computeBroadCash(ab),
      interestDebtYi: computeInterestDebt(ab),
    };
  });

  const sectorInsight = buildSectorInsight(bundle.orgType, inc, bal, bankMetric);
  const redCount = checks.filter((c) => c.light === 'red').length;
  const greenCount = checks.filter((c) => c.light === 'green').length;

  return {
    mode,
    periodName: inc?.periodName ?? targetDate,
    reportDate: targetDate,
    currency,
    step0,
    step1: {
      headline: step1Headline,
      summary: sankey.useWaterfallFallback
        ? (sankey.fallbackReason ?? '采用水平瀑布图展示收入向利润的转化过程。')
        : '通过桑基流向图一眼看清每一百元营收流向成本、税费、三费/研发与净利润的比例。',
      metrics: step1Metrics,
      sankey,
    },
    step2: {
      headline: step2Headline,
      summary: isFinancial
        ? '金融机构资产负债表结构与实体企业截然不同，重点结合下方专属指标面板判断资本与风控。'
        : '先看广义现金能不能盖住短期借款，再看产业链上是谁欠谁的钱，最后扫雷商誉/存货/应收异动。',
      assetProfile,
      broadCashYi,
      interestDebtYi,
      netCashYi,
      cashToShortDebt,
      supplyChainGapYi,
      isCashDebtHigh,
      isArbitrageLike,
      metrics: step2Metrics,
      riskFlags,
    },
    step3: {
      headline: portrait
        ? `现金流肖像：${portrait.label}（${portrait.pattern}）`
        : '现金流造血与所有者盈余拆解',
      summary: portrait
        ? portrait.summary
        : '利润是观点，现金是事实；重点比较 OCF、自由现金流与巴菲特所有者盈余。',
      portrait,
      fcfYi,
      ownerEarningsYi,
      deprAmortYi,
      deprSourceNote,
      dividendCoveragePct,
      metrics: step3Metrics,
    },
    step4: {
      headline:
        redCount > 0
          ? `三表勾稽发现 ${redCount} 项红灯警示（${greenCount} 项绿灯通过）`
          : `三表勾稽总体健康：${greenCount} 项绿灯通过，无红灯异常`,
      summary: '展开任意卡片可查看完整计算公式、分子/分母原值与报表字段出处，杜绝黑箱指标。',
      checks,
    },
    step5: {
      headline:
        bundle.orgType === 'bank'
          ? '5 年年报趋势与银行核心监管指标'
          : bundle.orgType !== 'general'
            ? `5 年年报趋势与${bundle.orgTypeLabel}专属结构拆解`
            : '5 年年报趋势：护城河是在加固还是侵蚀？',
      summary: '单期财报容易被季节性或一次性事件干扰，连续 5 年年报更能揭示企业真实周期位置。',
      trendRows,
      sectorInsight,
    },
  };
}
