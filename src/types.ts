export type Tone = 'cold' | 'cool' | 'neutral' | 'warm' | 'hot';
export type StockStyle = 'blue_chip' | 'white_horse' | 'hard_tech' | 'hk_unicorn';
export type IndexGroup = 'broad' | 'dividend_style' | 'sector' | 'hk';
export type NewsKind = 'video' | 'community' | 'essay' | 'flash';
export type NewsPlatform =
  | 'youtube'
  | 'xueqiu'
  | 'x'
  | 'blog'
  | 'hn'
  | 'wallstreetcn'
  | 'web'
  | 'douyin'
  | 'taoguba'
  | 'classic';
export type BookStage = 'mindset' | 'index' | 'value' | 'cycle';
export type BookStatus = 'none' | 'want' | 'reading' | 'done';

export interface GlobalAsset {
  id: string;
  name: string;
  group: 'cn_hk' | 'us' | 'intl' | 'macro';
  unit: string;
  plain_note: string;
  price: number;
  change_1d: number;
  sparkline: number[];
  date: string;
}

export interface UsSentiment {
  score: number;
  rating_en: string;
  regime: string;
  tone: Tone;
  plain_summary: string;
  prev_close: number;
  prev_1w: number;
  prev_1m: number;
  date: string;
  series: { d: string; v: number }[];
}

export interface ThermometerFactor {
  id: string;
  label: string;
  weight: number;
  score: number;
  raw_text: string;
  desc: string;
}

export interface Thermometer {
  temperature: number;
  regime: string;
  tone: Tone;
  guidance: string;
  factors: ThermometerFactor[];
}

export interface Treasury {
  date?: string;
  cn2y?: number | null;
  cn5y?: number | null;
  cn10y?: number | null;
  cn30y?: number | null;
  us10y?: number | null;
}

export interface ErpSummary {
  date?: string;
  current: number;
  pe_300?: number;
  cn10y?: number;
  earnings_yield?: number;
  percentile: number;
  mean: number;
  std: number;
  plus1: number;
  minus1: number;
  series: { d: string; erp: number; pe: number; cn10y: number }[];
}

export interface MarginPoint {
  d: string;
  bal_yi: number;
  ratio: number;
}

export interface MarginSummary {
  date?: string;
  balance_yi: number;
  rz_balance_yi: number;
  rq_balance_yi?: number;
  chg_5d_yi: number;
  ratio_pct_raw: number;
  ratio_pct: number;
  series: MarginPoint[];
}

export interface MarketBreadth {
  total_stocks: number;
  up_count: number;
  down_count: number;
  flat_count: number;
  limit_up: number;
  limit_down: number;
  turnover_yi: number;
  median_pe_ttm: number | null;
  broken_net_count: number;
  broken_net_ratio: number;
}

export interface IndexItem {
  dj: string;
  code: string;
  name: string;
  group: IndexGroup;
  pe: number | null;
  pb: number | null;
  pe_pct: number | null;
  pb_pct: number | null;
  dividend_yield: number;
  roe: number;
  eva_type: string;
  date?: string;
  close?: number;
  change_1d?: number;
  change_ytd?: number | null;
  above_ma20?: boolean | null;
  above_ma60?: boolean | null;
  above_ma250?: boolean | null;
}

export interface StockBands {
  p20: number;
  p50: number;
  p80: number;
}

export interface StockFinancial {
  report_date: string;
  period: string;
  revenue_yi: number | null;
  revenue_yoy: number | null;
  profit_yi: number | null;
  profit_yoy: number | null;
  roe: number | null;
  gross_margin: number | null;
  net_margin: number | null;
  debt_ratio: number | null;
  eps: number | null;
  bps: number | null;
  deduct_profit_yi?: number | null;
  deduct_profit_yoy?: number | null;
  roic?: number | null;
  roa?: number | null;
  current_ratio?: number | null;
  quick_ratio?: number | null;
  ar_days?: number | null;
  inv_days?: number | null;
  asset_turn_days?: number | null;
  ocf_per_share?: number | null;
  ocf_to_rev?: number | null;
  ocf_to_profit?: number | null;
  ocf_yi?: number | null;
  total_assets_yi?: number | null;
  total_equity_yi?: number | null;
}

export interface StockCashflowRow {
  report_date: string;
  period: string;
  ocf_yi: number | null;
  capex_yi: number | null;
  fcf_yi: number | null;
  invest_cf_yi: number | null;
  finance_cf_yi: number | null;
}

export interface StockDividendRow {
  report_date: string;
  ex_date: string | null;
  pretax_rmb_per_10: number;
  plan: string;
  progress: string;
}

export type MasterStylePref = 'balanced' | 'value' | 'growth' | 'momentum';

export interface PlainDiagnosis {
  valuation_badge: string;
  valuation_tone: 'low' | 'mid' | 'high' | 'warn';
  valuation_text: string;
  profit_badge: string;
  profit_tone: 'low' | 'mid' | 'high' | 'warn';
  profit_text: string;
  growth_badge: string;
  growth_tone: 'low' | 'mid' | 'high' | 'warn';
  growth_text: string;
  safety_badge: string;
  safety_tone: 'low' | 'mid' | 'high' | 'warn';
  safety_text: string;
  action_hint: string;
}

export interface StockItem {
  stale?: boolean;
  code: string;
  exch: string;
  currency?: 'CNY' | 'HKD';
  name: string;
  style: StockStyle;
  sector: string;
  one_liner?: string;
  moat?: string;
  date: string;
  price: number;
  change_1d: number;
  market_cap_yi: number;
  pe_ttm: number | null;
  pe_5y_pct: number | null;
  pb_mrq: number | null;
  pb_5y_pct: number | null;
  price_5y_pct?: number | null;
  price_bands?: StockBands;
  pe_bands: StockBands;
  val_series: { d: string; px: number; pe: number | null; pb: number | null }[];
  financials: StockFinancial[];
  ann_roe: number | null;
  tags: string[];
  ref_score: number;
  plain_diagnosis?: PlainDiagnosis;
}

export interface GlobalSnapshot {
  meta: {
    generated_at: string;
    latest_date: string;
    ashare_trade_date: string;
    global_asset_count: number;
    index_count: number;
    stock_count: number;
    stock_errors: string[];
    sources: string[];
    version: string;
  };
  global_assets: GlobalAsset[];
  us_sentiment: UsSentiment;
  thermometer: Thermometer;
  treasury: Treasury;
  erp: ErpSummary;
  margin?: MarginSummary;
  breadth: MarketBreadth;
  indices: IndexItem[];
  stocks: StockItem[];
}

export interface TopicMeta {
  id: string;
  label: string;
  color: string;
}

export interface NewsEngagement {
  likes?: number;
  retweets?: number;
  replies?: number;
  points?: number;
}

export interface NewsItem {
  id: string;
  title: string;
  title_zh?: string;
  summary: string;
  summary_zh?: string;
  body_excerpt: string;
  body_excerpt_zh?: string;
  url: string;
  author: string;
  source_name: string;
  platform: NewsPlatform;
  kind: NewsKind;
  topic: string;
  tags: string[];
  lang: 'zh' | 'en';
  thumbnail?: string;
  published_at: string;
  published_date: string;
  quality_score: number;
  takeaways: string[];
  takeaways_zh?: string[];
  engagement?: NewsEngagement;
  read_minutes?: number;
  has_full_article?: boolean;
  full_expires_at?: string;
  full_char_count?: number;
  source_char_count?: number;
  source_media?: boolean;
  editorial_note?: boolean;
}

export interface FullArticlePayload {
  id: string;
  url: string;
  lang: 'zh' | 'en';
  published_date: string;
  expires_date: string;
  source_name: string;
  title: string;
  title_zh?: string;
  paragraphs: string[];
  paragraphs_zh?: string[];
  char_count: number;
  is_truncated?: boolean;
}

export interface NewsSnapshot {
  meta: {
    generated_at: string;
    latest_date: string;
    new_this_run: number;
    translated_this_run: number;
    version: string;
  };
  topics: TopicMeta[];
  stats: {
    total_items: number;
    by_topic: Record<string, number>;
    by_kind: Record<string, number>;
    by_platform: Record<string, number>;
    today_picks: string[];
    daily_14d?: { date: string; count: number }[];
    source_health: Record<string, { name: string; status: string; count: number; last_success?: string | null; error?: string }>;
  };
  items: NewsItem[];
}

export interface WatchItem {
  code: string;
  name: string;
  secid: string;
  exch: 'SH' | 'SZ';
  isEtf: boolean;
}

export interface SavedDrawing {
  id?: string;
  lock?: boolean;
  styles?: import('klinecharts').OverlayCreate['styles'];
  extendData?: { text?: string; direction?: 'up' | 'down' };
  name: string;
  points: { timestamp?: number; value?: number; dataIndex?: number }[];
}

export interface SmcPrefs {
  enabled: boolean;
  swingLength: number;
  internalLength: number;
  showSwingStructure: boolean;
  showInternalStructure: boolean;
  showSwingOB: boolean;
  showInternalOB: boolean;
  maxOBCount: number;
  showFVG: boolean;
  showEQHL: boolean;
  showZones: boolean;
}

export interface StockReportItem {
  title: string;
  orgSName: string;
  researcher: string;
  publishDate: string;
  emRatingName: string;
  sRatingName: string;
  ratingChange: string;
  predictThisYearEps: number | null;
  predictThisYearPe: number | null;
  predictNextYearEps: number | null;
  predictNextYearPe: number | null;
  url: string;
  infoCode: string;
  plainHint: string;
}

export interface StockNoticeItem {
  artCode: string;
  title: string;
  noticeDate: string;
  columnName: string;
  url: string;
  sentiment: 'good' | 'neutral' | 'warn';
  plainTag: string;
  plainExplain: string;
}

export interface StockNewsItem {
  title: string;
  date: string;
  mediaName: string;
  url: string;
  summary: string;
}

export type MasterLibraryCategory = 'legends' | 'cn_masters' | 'modern_wealth';

export interface MasterLibrarySection {
  heading: string;
  body: string;
  quote?: string;
}

export interface MasterLibraryArticle {
  id: string;
  category: MasterLibraryCategory;
  author: string;
  era: string;
  title: string;
  subtitle: string;
  source_note: string;
  risk_note?: string;
  read_minutes: number;
  tags: string[];
  takeaways: string[];
  sections: MasterLibrarySection[];
  checklist: string[];
}

export interface UserState {
  readNewsIds: string[];
  favNewsIds: string[];
  notesById: Record<string, string>;
  bookStatus: Record<string, BookStatus>;
  doneSteps: string[];
  favStocks: string[];
  streakDates: string[];
  customClips: NewsItem[];
  chartWatchlist: WatchItem[];
  chartDark: boolean;
  proDark: boolean;
  proDrawings: Record<string, SavedDrawing[]>;
  proCostLines: Record<string, number>;
  proSmcConfig: SmcPrefs;
  masterStylePref: MasterStylePref;
}

export interface ThsLimitUpItem {
  thscode: string;
  ticker: string;
  name: string;
  is_st: boolean;
  is_new: boolean;
  last_price: number | null;
  change_pct: number | null;
  limit_up_time: string;
  reason: string;
  continue_day_text: string;
  continue_day_cnt: number | null;
  seal_money: number | null;
  max_seal_money: number | null;
}

export interface ThsDragonTigerItem {
  thscode: string;
  ticker: string;
  name: string;
  change_pct: number | null;
  net_value: number | null;
  net_rate: number | null;
  buy_value: number | null;
  sell_value: number | null;
  hot_rank: number | null;
  limit_reason: string;
  range_days: string;
}

export interface ThsHotStockItem {
  thscode: string;
  ticker: string;
  name: string;
  rank: number | null;
  heat: number | null;
  rank_change: number | null;
  rank_trend: string;
  anomaly_tag: string;
  anomaly_text: string;
  keywords: string[];
}

export interface ThsTopicItem {
  id: string;
  title: string;
  url: string;
  type: string;
  cover: string;
  updated_at: string;
  propagation_chain: string[];
}

export interface ThsPageBoardItem {
  board_level: string;
  stock_count: number;
  promotion_rate: number | null;
}

export interface ThsPulseSnapshot {
  meta: {
    generated_at: string;
    trade_date: string;
    source: string;
    request_count: number;
    degraded: boolean;
    pct_unit?: 'pct' | 'ratio';
    stale_sections?: string[];
    notes?: string[];
    errors?: string[];
  };
  stats: {
    trade_date: string;
    seal_rate: number | null;
    open_stock_count: number | null;
    limit_up_stock_count: number | null;
    touched_limit_up_stock_count: number | null;
    limit_down_stock_count: number | null;
    max_continue_days: number | null;
    mood_label: string;
    mood_note: string;
    page_boards?: ThsPageBoardItem[];
  };
  limit_up_pool: ThsLimitUpItem[];
  dragon_tiger: {
    trade_date: string;
    board_type: string;
    items: ThsDragonTigerItem[];
  };
  hot_stocks: ThsHotStockItem[];
  topics: ThsTopicItem[];
}

export interface EtfHoldingItem {
  thscode: string;
  ticker: string;
  stock_name: string;
  hold_ratio: number | null;
  asset_type: string;
  position_capital: number | null;
  position_count: number | null;
  market_value_rate_pct: number | null;
  period_increase_rate_pct: number | null;
  rank: number | null;
}

export interface EtfHoldersDetail {
  report_date: string | null;
  ins_position: number | null;
  psnl_rate: number | null;
  mgmt_staff_hold_rate: number | null;
  holder_amount: number | null;
  avg_holder_share: number | null;
  merge_scope: string;
}

export interface EtfProfileItem {
  thscode: string;
  code: string;
  report_date: string | null;
  total_stock_ratio_pct: number | null;
  total_bond_ratio_pct: number | null;
  total_fund_ratio_pct: number | null;
  stock_ratio_pct: number | null;
  turnover_rate_pct: number | null;
  main_industry: string;
  concentration_ratio: number | null;
  top_holdings: EtfHoldingItem[];
  holders: EtfHoldersDetail | null;
  fetched_at: string;
  pct_unit?: 'pct' | 'decimal';
}

export interface EtfProfileSnapshot {
  meta: {
    generated_at: string;
    source: string;
    target_count: number;
    cached_count: number;
    updated_this_run: number;
    request_count: number;
    degraded: boolean;
    pct_unit?: 'pct' | 'ratio';
    notes?: string[];
    errors?: string[];
  };
  items: Record<string, EtfProfileItem>;
}

export interface LiveFuyaoAnomaly {
  thscode: string;
  stock_name?: string;
  tag_name?: string;
  analysis_content?: string;
  keyword_list?: string[];
}

export interface LiveFuyaoNoticeItem {
  seq: string;
  title: string;
  date?: string;
  time?: string;
  type?: string;
  pc_url?: string;
  note_type?: string;
}

export interface LiveFuyaoStockIntel {
  thscode: string;
  anomaly: LiveFuyaoAnomaly | null;
  notices: LiveFuyaoNoticeItem[];
  fetched_at: string;
  degraded?: boolean;
}

export interface LiveFuyaoNoticeDetail {
  seq: string;
  title?: string;
  content?: string;
  summary?: string;
  ai_summary?: string;
  date?: string;
  pc_url?: string;
}

/* ==========================================================================
   Financial Reader Room (财报深度讲读室) — Normalized Statement Contracts
   All monetary fields are in 亿元 (1e8 CNY/HKD) unless explicitly noted.
   ========================================================================== */

export type OrgAccountingType = 'general' | 'bank' | 'insurance' | 'securities';

export interface IncomePeriod {
  reportDate: string;          // YYYY-MM-DD
  periodName: string;          // e.g. '2025年报' / '2026三季报'
  reportType: string;          // '年报' | '中报' | '一季报' | '三季报' | etc.
  noticeDate: string | null;
  isAnnual: boolean;
  // Core general / common (亿元)
  totalOperateIncome: number | null;
  operateIncome: number | null;
  totalOperateCost: number | null;
  operateCost: number | null;
  operateTaxAdd: number | null;
  saleExpense: number | null;
  manageExpense: number | null;
  researchExpense: number | null;
  financeExpense: number | null;
  feInterestExpense: number | null;
  feInterestIncome: number | null;
  otherIncome: number | null;
  investIncome: number | null;
  investJointIncome: number | null;
  fairvalueChangeIncome: number | null;
  creditImpairmentIncome: number | null;
  assetImpairmentIncome: number | null;
  assetDisposalIncome: number | null;
  operateProfit: number | null;
  nonbusinessIncome: number | null;
  nonbusinessExpense: number | null;
  totalProfit: number | null;
  incomeTax: number | null;
  netProfit: number | null;
  parentNetProfit: number | null;
  minorityInterest: number | null;
  deductParentNetProfit: number | null;
  basicEps: number | null;
  // Bank-specific (亿元)
  interestIncome?: number | null;
  interestExpense?: number | null;
  interestNetIncome?: number | null;
  feeCommissionIncome?: number | null;
  feeCommissionExpense?: number | null;
  feeCommissionNetIncome?: number | null;
  businessManageExpense?: number | null;
  creditImpairmentLoss?: number | null;
  // Insurance-specific (亿元)
  earnedPremium?: number | null;
  insuranceIncome?: number | null;
  // Securities-specific (亿元)
  agentSecurityNi?: number | null;
  securityUnderwriteNi?: number | null;
  assetManageNi?: number | null;
}

export interface BalancePeriod {
  reportDate: string;
  periodName: string;
  reportType: string;
  noticeDate: string | null;
  isAnnual: boolean;
  // Cash & financial assets (亿元)
  monetaryFunds: number | null;
  tradeFinAsset: number | null;     // TRADE_FINASSET_NOTFVTPL
  lendFund: number | null;          // LEND_FUND (e.g. Moutai finance company deposits!)
  // Working capital & operating assets (亿元)
  noteAccountsRece: number | null;
  accountsRece: number | null;
  noteRece: number | null;
  financeRece: number | null;
  prepayment: number | null;
  totalOtherRece: number | null;
  inventory: number | null;
  contractAsset: number | null;
  otherCurrentAsset: number | null;
  totalCurrentAssets: number | null;
  // Non-current assets (亿元)
  longEquityInvest: number | null;
  otherEquityInvest: number | null;
  otherNoncurrentFinAsset: number | null;
  investRealestate: number | null;
  fixedAsset: number | null;
  cip: number | null;               // 在建工程
  useRightAsset: number | null;
  intangibleAsset: number | null;
  developExpense: number | null;
  goodwill: number | null;
  longPrepaidExpense: number | null;
  deferTaxAsset: number | null;
  otherNoncurrentAsset: number | null;
  totalNoncurrentAssets: number | null;
  totalAssets: number | null;
  // Current liabilities (亿元)
  shortLoan: number | null;
  noteAccountsPayable: number | null;
  accountsPayable: number | null;
  notePayable: number | null;
  contractLiab: number | null;
  advanceReceivables: number | null;
  staffSalaryPayable: number | null;
  taxPayable: number | null;
  totalOtherPayable: number | null;
  noncurrentLiab1Year: number | null;
  otherCurrentLiab: number | null;
  totalCurrentLiab: number | null;
  // Non-current liabilities (亿元)
  longLoan: number | null;
  bondPayable: number | null;
  leaseLiab: number | null;
  longPayable: number | null;
  predictLiab: number | null;
  deferIncome: number | null;
  deferTaxLiab: number | null;
  totalNoncurrentLiab: number | null;
  totalLiabilities: number | null;
  // Equity (亿元)
  shareCapital: number | null;
  capitalReserve: number | null;
  treasuryShares: number | null;
  surplusReserve: number | null;
  unassignProfit: number | null;    // 未分配利润 (UNASSIGN_RPOFIT)
  totalParentEquity: number | null;
  minorityEquity: number | null;
  totalEquity: number | null;
  // Bank-specific (亿元)
  cashDepositPbc?: number | null;
  depositInterbank?: number | null;
  loanAdvance?: number | null;
  fvtplFinAsset?: number | null;
  amortizeCostFinAsset?: number | null;
  fvtociFinAsset?: number | null;
  acceptDeposit?: number | null;
  iofiDeposit?: number | null;
  borrowFund?: number | null;
  otherEquityTool?: number | null;
  // Insurance / Securities specific (亿元)
  advancePremium?: number | null;
  agentTradeSecurity?: number | null;
}

export interface CashflowPeriod {
  reportDate: string;
  periodName: string;
  reportType: string;
  noticeDate: string | null;
  isAnnual: boolean;
  // Operating (亿元)
  salesServices: number | null;
  receiveTaxRefund: number | null;
  receiveOtherOperate: number | null;
  totalOperateInflow: number | null;
  buyServices: number | null;
  payStaffCash: number | null;
  payAllTax: number | null;
  payOtherOperate: number | null;
  totalOperateOutflow: number | null;
  netCashOperate: number | null;    // OCF
  // Investing (亿元)
  withdrawInvest: number | null;
  receiveInvestIncome: number | null;
  disposalLongAsset: number | null;
  totalInvestInflow: number | null;
  constructLongAsset: number | null; // Capex
  investPayCash: number | null;
  obtainSubsidiaryOther: number | null;
  totalInvestOutflow: number | null;
  netCashInvest: number | null;
  // Financing (亿元)
  acceptInvestCash: number | null;
  receiveLoanCash: number | null;
  issueBond: number | null;
  totalFinanceInflow: number | null;
  payDebtCash: number | null;
  assignDividendProfit: number | null; // ASSIGN_DIVIDEND_PORFIT
  payOtherFinance: number | null;
  totalFinanceOutflow: number | null;
  netCashFinance: number | null;
  // Summary & indirect D&A (亿元)
  rateChangeEffect: number | null;
  cceAdd: number | null;
  beginCce: number | null;
  endCce: number | null;
  faIrDepr: number | null;          // 固定资产及投资性房地产折旧
  iaAmortize: number | null;        // 无形资产摊销
  lpeAmortize: number | null;       // 长期待摊费用摊销
  // Bank-specific (亿元)
  customerDepositAdd?: number | null;
  loanAdvanceAdd?: number | null;
}

export interface BankMetrics {
  reportDate: string;
  periodName: string;
  /** 扣非加权 ROE (%) */
  roeDeductWeightedPct: number | null;
  /** 不良贷款率 (%) */
  nonPerLoanPct: number | null;
  /** 拨备覆盖率 (%) */
  provisionCoveragePct: number | null;
  /** 拨贷比 (%) */
  loanProvisionRatioPct: number | null;
  /** 净息差 (%) */
  netInterestMarginPct: number | null;
  /** 净利差 (%) */
  netInterestSpreadPct: number | null;
  /** 资本充足率 (%) */
  capitalAdequacyPct: number | null;
  /** 核心一级资本充足率 (%) */
  coreTier1AdequacyPct: number | null;
  /** 一级资本充足率 (%) */
  tier1AdequacyPct: number | null;
  /** 存贷比 (小数比率如 0.7265 = 72.65%，切勿再除以 100) */
  loanToDepositRatio: number | null;
}

export interface EarningsPreviewItem {
  reportDate: string;
  noticeDate: string | null;
  predictType: string;              // 预增 / 略增 / 首亏 / 减亏 / 扭亏 etc.
  predictContent: string;
  changeReason: string;
  profitLowerYi: number | null;
  profitUpperYi: number | null;
  chgLowerPct: number | null;
  chgUpperPct: number | null;
}

export interface FinancialCrossCheckDiff {
  metric: 'operateIncome' | 'parentNetProfit' | 'netCashOperate';
  label: string;
  emYi: number;
  thsYi: number;
  absDiffYi: number;
  relDiffPct: number;
}

export interface FinancialCrossCheck {
  source: 'fuyao';
  reportDate: string;
  checkedAt: string;
  status: 'matched' | 'minor_diff' | 'mismatch';
  diffs: FinancialCrossCheckDiff[];
}

export interface FinancialStatementBundle {
  code: string;
  secucode: string;                 // e.g. '600519.SH' or '00700.HK'
  exch: 'SH' | 'SZ' | 'HK';
  name: string;
  currency: 'CNY' | 'HKD';
  orgType: OrgAccountingType;
  orgTypeLabel: string;             // '通用' | '银行' | '保险' | '证券'
  source: 'snapshot' | 'live_eastmoney' | 'live_hk' | 'fuyao_fallback';
  fetchedAt: string;
  latestReportDate: string;
  latestNoticeDate: string | null;
  /** Recent quarterly/interim/annual periods, newest first */
  recentIncome: IncomePeriod[];
  recentBalance: BalancePeriod[];
  recentCashflow: CashflowPeriod[];
  /** Last ~5 annual reports, newest first */
  annualIncome: IncomePeriod[];
  annualBalance: BalancePeriod[];
  annualCashflow: CashflowPeriod[];
  /** Bank regulatory KPIs (newest first), empty for non-banks */
  bankMetrics: BankMetrics[];
  /** Main indicator summary rows (for ROE/gross/net margin/debt ratio fallback or HK) */
  previews: EarningsPreviewItem[];
  warnings: string[];
  crossCheck?: FinancialCrossCheck;
}
