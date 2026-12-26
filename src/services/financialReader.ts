import type {
  BalancePeriod,
  BankMetrics,
  CashflowPeriod,
  EarningsPreviewItem,
  FinancialStatementBundle,
  IncomePeriod,
  OrgAccountingType,
} from '../types';

const EM_DATACENTER_URL = 'https://datacenter.eastmoney.com/securities/api/data/v1/get';
const REQUEST_TIMEOUT_MS = 12_000;
const CACHE_TTL_MS = 20 * 60 * 1000;
const CACHE_MAX_ENTRIES = 40;
const SNAPSHOT_DIRECT_TTL_MS = 24 * 60 * 60 * 1000;

interface CacheEntry {
  expiresAt: number;
  bundle: FinancialStatementBundle;
}

const memoryCache = new Map<string, CacheEntry>();

// Verified 100% PASS whitelists from Eastmoney datacenter probe (#58 + IBALANCE/IINCOME/SBALANCE/SINCOME/BINCOME check)
const MAIN_COLUMNS = [
  'SECUCODE',
  'SECURITY_NAME_ABBR',
  'ORG_TYPE',
  'REPORT_DATE',
  'REPORT_TYPE',
  'REPORT_DATE_NAME',
  'NOTICE_DATE',
  'ROEKCJQ',
  'NONPERLOAN',
  'BLDKBBL',
  'LOAN_PROVISION_RATIO',
  'NET_INTEREST_MARGIN',
  'NET_INTEREST_SPREAD',
  'NEWCAPITALADER',
  'HXYJBCZL',
  'FIRST_ADEQUACY_RATIO',
  'LTDRR',
].join(',');

const GBALANCE_COLUMNS = [
  'SECUCODE', 'REPORT_DATE', 'REPORT_DATE_NAME', 'REPORT_TYPE', 'NOTICE_DATE', 'ORG_TYPE',
  'MONETARYFUNDS', 'TRADE_FINASSET_NOTFVTPL', 'LEND_FUND',
  'NOTE_ACCOUNTS_RECE', 'ACCOUNTS_RECE', 'NOTE_RECE', 'FINANCE_RECE', 'PREPAYMENT',
  'TOTAL_OTHER_RECE', 'INVENTORY', 'CONTRACT_ASSET', 'OTHER_CURRENT_ASSET', 'TOTAL_CURRENT_ASSETS',
  'LONG_EQUITY_INVEST', 'OTHER_EQUITY_INVEST', 'OTHER_NONCURRENT_FINASSET', 'INVEST_REALESTATE',
  'FIXED_ASSET', 'CIP', 'USERIGHT_ASSET', 'INTANGIBLE_ASSET', 'DEVELOP_EXPENSE', 'GOODWILL',
  'LONG_PREPAID_EXPENSE', 'DEFER_TAX_ASSET', 'OTHER_NONCURRENT_ASSET', 'TOTAL_NONCURRENT_ASSETS',
  'TOTAL_ASSETS',
  'SHORT_LOAN', 'NOTE_ACCOUNTS_PAYABLE', 'ACCOUNTS_PAYABLE', 'NOTE_PAYABLE', 'CONTRACT_LIAB',
  'ADVANCE_RECEIVABLES', 'STAFF_SALARY_PAYABLE', 'TAX_PAYABLE', 'TOTAL_OTHER_PAYABLE',
  'NONCURRENT_LIAB_1YEAR', 'OTHER_CURRENT_LIAB', 'TOTAL_CURRENT_LIAB',
  'LONG_LOAN', 'BOND_PAYABLE', 'LEASE_LIAB', 'LONG_PAYABLE', 'PREDICT_LIAB', 'DEFER_INCOME',
  'DEFER_TAX_LIAB', 'TOTAL_NONCURRENT_LIAB', 'TOTAL_LIABILITIES',
  'SHARE_CAPITAL', 'CAPITAL_RESERVE', 'TREASURY_SHARES', 'SURPLUS_RESERVE', 'UNASSIGN_RPOFIT',
  'TOTAL_PARENT_EQUITY', 'MINORITY_EQUITY', 'TOTAL_EQUITY',
].join(',');

const GINCOME_COLUMNS = [
  'SECUCODE', 'REPORT_DATE', 'REPORT_DATE_NAME', 'REPORT_TYPE', 'NOTICE_DATE', 'ORG_TYPE',
  'TOTAL_OPERATE_INCOME', 'OPERATE_INCOME', 'TOTAL_OPERATE_COST', 'OPERATE_COST',
  'OPERATE_TAX_ADD', 'SALE_EXPENSE', 'MANAGE_EXPENSE', 'RESEARCH_EXPENSE',
  'FINANCE_EXPENSE', 'FE_INTEREST_EXPENSE', 'FE_INTEREST_INCOME',
  'OTHER_INCOME', 'INVEST_INCOME', 'INVEST_JOINT_INCOME', 'FAIRVALUE_CHANGE_INCOME',
  'CREDIT_IMPAIRMENT_INCOME', 'ASSET_IMPAIRMENT_INCOME', 'ASSET_DISPOSAL_INCOME',
  'OPERATE_PROFIT', 'NONBUSINESS_INCOME', 'NONBUSINESS_EXPENSE', 'TOTAL_PROFIT',
  'INCOME_TAX', 'NETPROFIT', 'PARENT_NETPROFIT', 'MINORITY_INTEREST',
  'DEDUCT_PARENT_NETPROFIT', 'BASIC_EPS',
].join(',');

const GCASHFLOW_COLUMNS = [
  'SECUCODE', 'REPORT_DATE', 'REPORT_DATE_NAME', 'REPORT_TYPE', 'NOTICE_DATE', 'ORG_TYPE',
  'SALES_SERVICES', 'RECEIVE_TAX_REFUND', 'RECEIVE_OTHER_OPERATE', 'TOTAL_OPERATE_INFLOW',
  'BUY_SERVICES', 'PAY_STAFF_CASH', 'PAY_ALL_TAX', 'PAY_OTHER_OPERATE', 'TOTAL_OPERATE_OUTFLOW',
  'NETCASH_OPERATE',
  'WITHDRAW_INVEST', 'RECEIVE_INVEST_INCOME', 'DISPOSAL_LONG_ASSET', 'TOTAL_INVEST_INFLOW',
  'CONSTRUCT_LONG_ASSET', 'INVEST_PAY_CASH', 'OBTAIN_SUBSIDIARY_OTHER', 'TOTAL_INVEST_OUTFLOW',
  'NETCASH_INVEST',
  'ACCEPT_INVEST_CASH', 'RECEIVE_LOAN_CASH', 'ISSUE_BOND', 'TOTAL_FINANCE_INFLOW',
  'PAY_DEBT_CASH', 'ASSIGN_DIVIDEND_PORFIT', 'PAY_OTHER_FINANCE', 'TOTAL_FINANCE_OUTFLOW',
  'NETCASH_FINANCE',
  'RATE_CHANGE_EFFECT', 'CCE_ADD', 'BEGIN_CCE', 'END_CCE',
  'FA_IR_DEPR', 'IA_AMORTIZE', 'LPE_AMORTIZE',
].join(',');

const BBALANCE_COLUMNS = [
  'SECUCODE', 'REPORT_DATE', 'REPORT_DATE_NAME', 'REPORT_TYPE', 'NOTICE_DATE', 'ORG_TYPE',
  'CASH_DEPOSIT_PBC', 'DEPOSIT_INTERBANK', 'LEND_FUND', 'LOAN_ADVANCE',
  'FVTPL_FINASSET', 'AMORTIZE_COST_FINASSET', 'FVTOCI_FINASSET',
  'LONG_EQUITY_INVEST', 'INVEST_REALESTATE', 'FIXED_ASSET', 'USERIGHT_ASSET',
  'INTANGIBLE_ASSET', 'DEFER_TAX_ASSET',
  'ACCEPT_DEPOSIT', 'IOFI_DEPOSIT', 'BORROW_FUND', 'BOND_PAYABLE', 'LEASE_LIAB', 'DEFER_TAX_LIAB',
  'OTHER_EQUITY_TOOL', 'TOTAL_ASSETS', 'TOTAL_LIABILITIES',
  'TOTAL_PARENT_EQUITY', 'MINORITY_EQUITY', 'TOTAL_EQUITY',
].join(',');

const BINCOME_COLUMNS = [
  'SECUCODE', 'REPORT_DATE', 'REPORT_DATE_NAME', 'REPORT_TYPE', 'NOTICE_DATE', 'ORG_TYPE',
  'OPERATE_INCOME', 'INTEREST_INCOME', 'INTEREST_EXPENSE', 'INTEREST_NI',
  'FEE_COMMISSION_INCOME', 'FEE_COMMISSION_EXPENSE', 'FEE_COMMISSION_NI',
  'INVEST_INCOME', 'FAIRVALUE_CHANGE_INCOME',
  'OPERATE_EXPENSE', 'BUSINESS_MANAGE_EXPENSE', 'CREDIT_IMPAIRMENT_LOSS',
  'OPERATE_PROFIT', 'NONBUSINESS_INCOME', 'NONBUSINESS_EXPENSE', 'TOTAL_PROFIT',
  'INCOME_TAX', 'NETPROFIT', 'PARENT_NETPROFIT', 'MINORITY_INTEREST',
  'DEDUCT_PARENT_NETPROFIT', 'BASIC_EPS',
].join(',');

const BCASHFLOW_COLUMNS = [
  'SECUCODE', 'REPORT_DATE', 'REPORT_DATE_NAME', 'REPORT_TYPE', 'NOTICE_DATE', 'ORG_TYPE',
  'CUSTOMER_DEPOSIT_ADD', 'LOAN_ADVANCE_ADD', 'PAY_STAFF_CASH',
  'NETCASH_OPERATE',
  'WITHDRAW_INVEST', 'RECEIVE_INVEST_INCOME', 'DISPOSAL_LONG_ASSET', 'TOTAL_INVEST_INFLOW',
  'CONSTRUCT_LONG_ASSET', 'INVEST_PAY_CASH', 'TOTAL_INVEST_OUTFLOW', 'NETCASH_INVEST',
  'ISSUE_BOND', 'ASSIGN_DIVIDEND_PORFIT', 'NETCASH_FINANCE',
  'CCE_ADD', 'BEGIN_CCE', 'END_CCE',
].join(',');

const IBALANCE_COLUMNS = [
  'SECUCODE', 'REPORT_DATE', 'REPORT_DATE_NAME', 'REPORT_TYPE', 'NOTICE_DATE', 'ORG_TYPE',
  'LEND_FUND', 'ADVANCE_PREMIUM', 'LONG_EQUITY_INVEST', 'OTHER_EQUITY_INVEST',
  'INVEST_REALESTATE', 'ACCEPT_DEPOSIT', 'IOFI_DEPOSIT', 'LEASE_LIAB',
  'CAPITAL_RESERVE', 'SURPLUS_RESERVE', 'DEFER_TAX_LIAB',
  'TOTAL_ASSETS', 'TOTAL_LIABILITIES', 'TOTAL_PARENT_EQUITY', 'MINORITY_EQUITY', 'TOTAL_EQUITY',
].join(',');

const IINCOME_COLUMNS = [
  'SECUCODE', 'REPORT_DATE', 'REPORT_DATE_NAME', 'REPORT_TYPE', 'NOTICE_DATE', 'ORG_TYPE',
  'OPERATE_INCOME', 'EARNED_PREMIUM', 'INSURANCE_INCOME',
  'INVEST_INCOME', 'INVEST_JOINT_INCOME', 'FAIRVALUE_CHANGE',
  'OPERATE_EXPENSE', 'OPERATE_TAX_ADD', 'BUSINESS_MANAGE_EXPENSE', 'INTEREST_EXPENSE',
  'OPERATE_PROFIT', 'INCOME_TAX', 'NETPROFIT', 'PARENT_NETPROFIT', 'MINORITY_INTEREST',
  'DEDUCT_PARENT_NETPROFIT', 'BASIC_EPS',
].join(',');

const ICASHFLOW_COLUMNS = [
  'SECUCODE', 'REPORT_DATE', 'REPORT_DATE_NAME', 'REPORT_TYPE', 'NOTICE_DATE', 'ORG_TYPE',
  'NETCASH_OPERATE', 'CONSTRUCT_LONG_ASSET', 'NETCASH_INVEST',
  'ACCEPT_INVEST_CASH', 'ASSIGN_DIVIDEND_PORFIT', 'NETCASH_FINANCE',
  'CCE_ADD', 'BEGIN_CCE', 'END_CCE',
].join(',');

const SBALANCE_COLUMNS = [
  'SECUCODE', 'REPORT_DATE', 'REPORT_DATE_NAME', 'REPORT_TYPE', 'NOTICE_DATE', 'ORG_TYPE',
  'SETTLE_EXCESS_RESERVE', 'LONG_EQUITY_INVEST', 'OTHER_EQUITY_INVEST', 'INVEST_REALESTATE',
  'SHORT_LOAN', 'BORROW_FUND', 'AGENT_TRADE_SECURITY', 'LONG_LOAN', 'BOND_PAYABLE',
  'LEASE_LIAB', 'PREDICT_LIAB', 'DEFER_TAX_LIAB', 'OTHER_EQUITY_TOOL',
  'TOTAL_ASSETS', 'TOTAL_LIABILITIES', 'TOTAL_PARENT_EQUITY', 'MINORITY_EQUITY', 'TOTAL_EQUITY',
].join(',');

const SINCOME_COLUMNS = [
  'SECUCODE', 'REPORT_DATE', 'REPORT_DATE_NAME', 'REPORT_TYPE', 'NOTICE_DATE', 'ORG_TYPE',
  'OPERATE_INCOME', 'FEE_COMMISSION_NI', 'AGENT_SECURITY_NI', 'SECURITY_UNDERWRITE_NI',
  'ASSET_MANAGE_NI', 'INTEREST_NI', 'INVEST_INCOME', 'INVEST_JOINT_INCOME',
  'FAIRVALUE_CHANGE_INCOME', 'OPERATE_EXPENSE', 'OPERATE_TAX_ADD', 'BUSINESS_MANAGE_EXPENSE',
  'OPERATE_PROFIT', 'INCOME_TAX', 'NETPROFIT', 'PARENT_NETPROFIT',
  'DEDUCT_PARENT_NETPROFIT', 'BASIC_EPS',
].join(',');

const SCASHFLOW_COLUMNS = [
  'SECUCODE', 'REPORT_DATE', 'REPORT_DATE_NAME', 'REPORT_TYPE', 'NOTICE_DATE', 'ORG_TYPE',
  'NETCASH_OPERATE', 'CONSTRUCT_LONG_ASSET', 'NETCASH_INVEST',
  'ACCEPT_INVEST_CASH', 'ASSIGN_DIVIDEND_PORFIT', 'NETCASH_FINANCE',
  'CCE_ADD', 'BEGIN_CCE', 'END_CCE',
].join(',');

const PREDICT_COLUMNS = [
  'SECUCODE', 'REPORT_DATE', 'NOTICE_DATE', 'PREDICT_TYPE',
  'PREDICT_AMT_LOWER', 'PREDICT_AMT_UPPER', 'ADD_AMP_LOWER', 'ADD_AMP_UPPER',
  'PREDICT_CONTENT', 'CHANGE_REASON_EXPLAIN', 'PREDICT_FINANCE',
].join(',');

interface ReportTableSpec {
  balance: string;
  income: string;
  cashflow: string;
  balanceCols: string;
  incomeCols: string;
  cashflowCols: string;
}

const REPORT_TABLE_BY_ORG: Record<OrgAccountingType, ReportTableSpec> = {
  general: {
    balance: 'RPT_F10_FINANCE_GBALANCE',
    income: 'RPT_F10_FINANCE_GINCOME',
    cashflow: 'RPT_F10_FINANCE_GCASHFLOW',
    balanceCols: GBALANCE_COLUMNS,
    incomeCols: GINCOME_COLUMNS,
    cashflowCols: GCASHFLOW_COLUMNS,
  },
  bank: {
    balance: 'RPT_F10_FINANCE_BBALANCE',
    income: 'RPT_F10_FINANCE_BINCOME',
    cashflow: 'RPT_F10_FINANCE_BCASHFLOW',
    balanceCols: BBALANCE_COLUMNS,
    incomeCols: BINCOME_COLUMNS,
    cashflowCols: BCASHFLOW_COLUMNS,
  },
  insurance: {
    balance: 'RPT_F10_FINANCE_IBALANCE',
    income: 'RPT_F10_FINANCE_IINCOME',
    cashflow: 'RPT_F10_FINANCE_ICASHFLOW',
    balanceCols: IBALANCE_COLUMNS,
    incomeCols: IINCOME_COLUMNS,
    cashflowCols: ICASHFLOW_COLUMNS,
  },
  securities: {
    balance: 'RPT_F10_FINANCE_SBALANCE',
    income: 'RPT_F10_FINANCE_SINCOME',
    cashflow: 'RPT_F10_FINANCE_SCASHFLOW',
    balanceCols: SBALANCE_COLUMNS,
    incomeCols: SINCOME_COLUMNS,
    cashflowCols: SCASHFLOW_COLUMNS,
  },
};

type RawRow = Record<string, unknown>;

function toNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function toYi(v: unknown): number | null {
  const n = toNum(v);
  if (n === null) return null;
  return Math.round((n / 1e8) * 10000) / 10000;
}

function toRound(v: unknown, digits = 4): number | null {
  const n = toNum(v);
  if (n === null) return null;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function toDateStr(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.slice(0, 10);
}

function toOptDateStr(v: unknown): string | null {
  const s = toDateStr(v);
  return s ? s : null;
}

function toStr(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

export function normalizeOrgType(raw: unknown): OrgAccountingType {
  const s = toStr(raw);
  if (s.includes('银行')) return 'bank';
  if (s.includes('保险')) return 'insurance';
  if (s.includes('证券')) return 'securities';
  return 'general';
}

function orgTypeLabel(t: OrgAccountingType): string {
  switch (t) {
    case 'bank':
      return '银行';
    case 'insurance':
      return '保险';
    case 'securities':
      return '证券';
    default:
      return '通用';
  }
}

function cacheGet(key: string): FinancialStatementBundle | null {
  const hit = memoryCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt < Date.now()) {
    memoryCache.delete(key);
    return null;
  }
  // Refresh LRU order
  memoryCache.delete(key);
  memoryCache.set(key, hit);
  return hit.bundle;
}

function cacheSet(key: string, bundle: FinancialStatementBundle): void {
  if (memoryCache.has(key)) memoryCache.delete(key);
  memoryCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, bundle });
  if (memoryCache.size > CACHE_MAX_ENTRIES) {
    const oldest = memoryCache.keys().next().value;
    if (oldest !== undefined) memoryCache.delete(oldest);
  }
}

export function clearFinancialReaderCache(): void {
  memoryCache.clear();
}

function makeTimeoutSignal(parent?: AbortSignal, timeoutMs = REQUEST_TIMEOUT_MS): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Request timeout')), timeoutMs);
  const onParentAbort = () => controller.abort(parent?.reason);
  if (parent) {
    if (parent.aborted) {
      clearTimeout(timer);
      controller.abort(parent.reason);
    } else {
      parent.addEventListener('abort', onParentAbort, { once: true });
    }
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (parent) parent.removeEventListener('abort', onParentAbort);
    },
  };
}

async function fetchEmRows(
  reportName: string,
  columns: string,
  filter: string,
  pageSize: number,
  options?: {
    sortColumns?: string;
    sortTypes?: string;
    signal?: AbortSignal;
  },
): Promise<RawRow[]> {
  const params = new URLSearchParams({
    reportName,
    columns,
    filter,
    pageNumber: '1',
    pageSize: String(pageSize),
    source: 'HSF10',
    client: 'PC',
  });
  if (options?.sortColumns) {
    params.set('sortColumns', options.sortColumns);
    params.set('sortTypes', options.sortTypes ?? '-1');
  }
  const url = `${EM_DATACENTER_URL}?${params.toString()}`;
  const { signal, cleanup } = makeTimeoutSignal(options?.signal);
  try {
    const res = await fetch(url, {
      method: 'GET',
      referrerPolicy: 'no-referrer',
      signal,
    });
    if (!res.ok) {
      throw new Error(`${reportName} HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      success?: boolean;
      result?: { data?: RawRow[] } | null;
      message?: string;
    };
    const rows = json?.result?.data;
    return Array.isArray(rows) ? rows : [];
  } finally {
    cleanup();
  }
}

function mapIncomeRow(row: RawRow, orgType: OrgAccountingType): IncomePeriod {
  const reportDate = toDateStr(row.REPORT_DATE);
  const reportType = toStr(row.REPORT_TYPE);
  const isAnnual = reportType === '年报' || reportDate.endsWith('-12-31');
  const periodName = toStr(row.REPORT_DATE_NAME) || `${reportDate.slice(0, 4)}${reportType || '报'}`;
  const totalOperateIncome = toYi(row.TOTAL_OPERATE_INCOME ?? row.OPERATE_INCOME);
  const operateIncome = toYi(row.OPERATE_INCOME ?? row.TOTAL_OPERATE_INCOME);

  const base: IncomePeriod = {
    reportDate,
    periodName,
    reportType,
    noticeDate: toOptDateStr(row.NOTICE_DATE),
    isAnnual,
    totalOperateIncome,
    operateIncome,
    totalOperateCost: toYi(row.TOTAL_OPERATE_COST ?? row.OPERATE_EXPENSE),
    operateCost: toYi(row.OPERATE_COST),
    operateTaxAdd: toYi(row.OPERATE_TAX_ADD),
    saleExpense: toYi(row.SALE_EXPENSE),
    manageExpense: toYi(row.MANAGE_EXPENSE ?? row.BUSINESS_MANAGE_EXPENSE),
    researchExpense: toYi(row.RESEARCH_EXPENSE),
    financeExpense: toYi(row.FINANCE_EXPENSE),
    feInterestExpense: toYi(row.FE_INTEREST_EXPENSE),
    feInterestIncome: toYi(row.FE_INTEREST_INCOME),
    otherIncome: toYi(row.OTHER_INCOME),
    investIncome: toYi(row.INVEST_INCOME),
    investJointIncome: toYi(row.INVEST_JOINT_INCOME),
    // Note: IINCOME uses FAIRVALUE_CHANGE instead of FAIRVALUE_CHANGE_INCOME
    fairvalueChangeIncome: toYi(row.FAIRVALUE_CHANGE_INCOME ?? row.FAIRVALUE_CHANGE),
    creditImpairmentIncome: toYi(row.CREDIT_IMPAIRMENT_INCOME),
    assetImpairmentIncome: toYi(row.ASSET_IMPAIRMENT_INCOME),
    assetDisposalIncome: toYi(row.ASSET_DISPOSAL_INCOME),
    operateProfit: toYi(row.OPERATE_PROFIT),
    nonbusinessIncome: toYi(row.NONBUSINESS_INCOME),
    nonbusinessExpense: toYi(row.NONBUSINESS_EXPENSE),
    totalProfit: toYi(row.TOTAL_PROFIT),
    incomeTax: toYi(row.INCOME_TAX),
    netProfit: toYi(row.NETPROFIT),
    parentNetProfit: toYi(row.PARENT_NETPROFIT),
    minorityInterest: toYi(row.MINORITY_INTEREST),
    deductParentNetProfit: toYi(row.DEDUCT_PARENT_NETPROFIT),
    basicEps: toRound(row.BASIC_EPS, 4),
  };

  if (orgType === 'bank') {
    const ii = toYi(row.INTEREST_INCOME);
    const ie = toYi(row.INTEREST_EXPENSE);
    const fi = toYi(row.FEE_COMMISSION_INCOME);
    const fe = toYi(row.FEE_COMMISSION_EXPENSE);
    base.interestIncome = ii;
    base.interestExpense = ie;
    base.interestNetIncome =
      toYi(row.INTEREST_NI) ?? (ii !== null && ie !== null ? Math.round((ii - ie) * 10000) / 10000 : null);
    base.feeCommissionIncome = fi;
    base.feeCommissionExpense = fe;
    base.feeCommissionNetIncome =
      toYi(row.FEE_COMMISSION_NI) ?? (fi !== null && fe !== null ? Math.round((fi - fe) * 10000) / 10000 : null);
    base.businessManageExpense = toYi(row.BUSINESS_MANAGE_EXPENSE);
    base.creditImpairmentLoss = toYi(row.CREDIT_IMPAIRMENT_LOSS);
  } else if (orgType === 'insurance') {
    base.earnedPremium = toYi(row.EARNED_PREMIUM);
    base.insuranceIncome = toYi(row.INSURANCE_INCOME);
    base.interestExpense = toYi(row.INTEREST_EXPENSE);
    base.businessManageExpense = toYi(row.BUSINESS_MANAGE_EXPENSE);
  } else if (orgType === 'securities') {
    base.feeCommissionNetIncome = toYi(row.FEE_COMMISSION_NI);
    base.agentSecurityNi = toYi(row.AGENT_SECURITY_NI);
    base.securityUnderwriteNi = toYi(row.SECURITY_UNDERWRITE_NI);
    base.assetManageNi = toYi(row.ASSET_MANAGE_NI);
    base.interestNetIncome = toYi(row.INTEREST_NI);
    base.businessManageExpense = toYi(row.BUSINESS_MANAGE_EXPENSE);
  }

  return base;
}

function mapBalanceRow(row: RawRow, orgType: OrgAccountingType): BalancePeriod {
  const reportDate = toDateStr(row.REPORT_DATE);
  const reportType = toStr(row.REPORT_TYPE);
  const isAnnual = reportType === '年报' || reportDate.endsWith('-12-31');
  const periodName = toStr(row.REPORT_DATE_NAME) || `${reportDate.slice(0, 4)}${reportType || '报'}`;

  const base: BalancePeriod = {
    reportDate,
    periodName,
    reportType,
    noticeDate: toOptDateStr(row.NOTICE_DATE),
    isAnnual,
    monetaryFunds: toYi(row.MONETARYFUNDS),
    tradeFinAsset: toYi(row.TRADE_FINASSET_NOTFVTPL),
    lendFund: toYi(row.LEND_FUND),
    noteAccountsRece: toYi(row.NOTE_ACCOUNTS_RECE),
    accountsRece: toYi(row.ACCOUNTS_RECE),
    noteRece: toYi(row.NOTE_RECE),
    financeRece: toYi(row.FINANCE_RECE),
    prepayment: toYi(row.PREPAYMENT),
    totalOtherRece: toYi(row.TOTAL_OTHER_RECE),
    inventory: toYi(row.INVENTORY),
    contractAsset: toYi(row.CONTRACT_ASSET),
    otherCurrentAsset: toYi(row.OTHER_CURRENT_ASSET),
    totalCurrentAssets: toYi(row.TOTAL_CURRENT_ASSETS),
    longEquityInvest: toYi(row.LONG_EQUITY_INVEST),
    otherEquityInvest: toYi(row.OTHER_EQUITY_INVEST),
    otherNoncurrentFinAsset: toYi(row.OTHER_NONCURRENT_FINASSET),
    investRealestate: toYi(row.INVEST_REALESTATE),
    fixedAsset: toYi(row.FIXED_ASSET),
    cip: toYi(row.CIP),
    useRightAsset: toYi(row.USERIGHT_ASSET),
    intangibleAsset: toYi(row.INTANGIBLE_ASSET),
    developExpense: toYi(row.DEVELOP_EXPENSE),
    goodwill: toYi(row.GOODWILL),
    longPrepaidExpense: toYi(row.LONG_PREPAID_EXPENSE),
    deferTaxAsset: toYi(row.DEFER_TAX_ASSET),
    otherNoncurrentAsset: toYi(row.OTHER_NONCURRENT_ASSET),
    totalNoncurrentAssets: toYi(row.TOTAL_NONCURRENT_ASSETS),
    totalAssets: toYi(row.TOTAL_ASSETS),
    shortLoan: toYi(row.SHORT_LOAN),
    noteAccountsPayable: toYi(row.NOTE_ACCOUNTS_PAYABLE),
    accountsPayable: toYi(row.ACCOUNTS_PAYABLE),
    notePayable: toYi(row.NOTE_PAYABLE),
    contractLiab: toYi(row.CONTRACT_LIAB),
    advanceReceivables: toYi(row.ADVANCE_RECEIVABLES),
    staffSalaryPayable: toYi(row.STAFF_SALARY_PAYABLE),
    taxPayable: toYi(row.TAX_PAYABLE),
    totalOtherPayable: toYi(row.TOTAL_OTHER_PAYABLE),
    noncurrentLiab1Year: toYi(row.NONCURRENT_LIAB_1YEAR),
    otherCurrentLiab: toYi(row.OTHER_CURRENT_LIAB),
    totalCurrentLiab: toYi(row.TOTAL_CURRENT_LIAB),
    longLoan: toYi(row.LONG_LOAN),
    bondPayable: toYi(row.BOND_PAYABLE),
    leaseLiab: toYi(row.LEASE_LIAB),
    longPayable: toYi(row.LONG_PAYABLE),
    predictLiab: toYi(row.PREDICT_LIAB),
    deferIncome: toYi(row.DEFER_INCOME),
    deferTaxLiab: toYi(row.DEFER_TAX_LIAB),
    totalNoncurrentLiab: toYi(row.TOTAL_NONCURRENT_LIAB),
    totalLiabilities: toYi(row.TOTAL_LIABILITIES),
    shareCapital: toYi(row.SHARE_CAPITAL),
    capitalReserve: toYi(row.CAPITAL_RESERVE),
    treasuryShares: toYi(row.TREASURY_SHARES),
    surplusReserve: toYi(row.SURPLUS_RESERVE),
    // Exact Eastmoney field spelling: UNASSIGN_RPOFIT
    unassignProfit: toYi(row.UNASSIGN_RPOFIT),
    totalParentEquity: toYi(row.TOTAL_PARENT_EQUITY),
    minorityEquity: toYi(row.MINORITY_EQUITY),
    totalEquity: toYi(row.TOTAL_EQUITY),
  };

  if (orgType === 'bank') {
    base.cashDepositPbc = toYi(row.CASH_DEPOSIT_PBC);
    base.depositInterbank = toYi(row.DEPOSIT_INTERBANK);
    base.loanAdvance = toYi(row.LOAN_ADVANCE);
    base.fvtplFinAsset = toYi(row.FVTPL_FINASSET);
    base.amortizeCostFinAsset = toYi(row.AMORTIZE_COST_FINASSET);
    base.fvtociFinAsset = toYi(row.FVTOCI_FINASSET);
    base.acceptDeposit = toYi(row.ACCEPT_DEPOSIT);
    base.iofiDeposit = toYi(row.IOFI_DEPOSIT);
    base.borrowFund = toYi(row.BORROW_FUND);
    base.otherEquityTool = toYi(row.OTHER_EQUITY_TOOL);
  } else if (orgType === 'insurance') {
    base.advancePremium = toYi(row.ADVANCE_PREMIUM);
    base.acceptDeposit = toYi(row.ACCEPT_DEPOSIT);
    base.iofiDeposit = toYi(row.IOFI_DEPOSIT);
  } else if (orgType === 'securities') {
    base.agentTradeSecurity = toYi(row.AGENT_TRADE_SECURITY);
    base.borrowFund = toYi(row.BORROW_FUND);
    base.otherEquityTool = toYi(row.OTHER_EQUITY_TOOL);
    base.monetaryFunds = toYi(row.SETTLE_EXCESS_RESERVE);
  }

  return base;
}

function mapCashflowRow(row: RawRow, orgType: OrgAccountingType): CashflowPeriod {
  const reportDate = toDateStr(row.REPORT_DATE);
  const reportType = toStr(row.REPORT_TYPE);
  const isAnnual = reportType === '年报' || reportDate.endsWith('-12-31');
  const periodName = toStr(row.REPORT_DATE_NAME) || `${reportDate.slice(0, 4)}${reportType || '报'}`;

  const base: CashflowPeriod = {
    reportDate,
    periodName,
    reportType,
    noticeDate: toOptDateStr(row.NOTICE_DATE),
    isAnnual,
    salesServices: toYi(row.SALES_SERVICES),
    receiveTaxRefund: toYi(row.RECEIVE_TAX_REFUND),
    receiveOtherOperate: toYi(row.RECEIVE_OTHER_OPERATE),
    totalOperateInflow: toYi(row.TOTAL_OPERATE_INFLOW),
    buyServices: toYi(row.BUY_SERVICES),
    payStaffCash: toYi(row.PAY_STAFF_CASH),
    payAllTax: toYi(row.PAY_ALL_TAX),
    payOtherOperate: toYi(row.PAY_OTHER_OPERATE),
    totalOperateOutflow: toYi(row.TOTAL_OPERATE_OUTFLOW),
    netCashOperate: toYi(row.NETCASH_OPERATE),
    withdrawInvest: toYi(row.WITHDRAW_INVEST),
    receiveInvestIncome: toYi(row.RECEIVE_INVEST_INCOME),
    disposalLongAsset: toYi(row.DISPOSAL_LONG_ASSET),
    totalInvestInflow: toYi(row.TOTAL_INVEST_INFLOW),
    constructLongAsset: toYi(row.CONSTRUCT_LONG_ASSET),
    investPayCash: toYi(row.INVEST_PAY_CASH),
    obtainSubsidiaryOther: toYi(row.OBTAIN_SUBSIDIARY_OTHER),
    totalInvestOutflow: toYi(row.TOTAL_INVEST_OUTFLOW),
    netCashInvest: toYi(row.NETCASH_INVEST),
    acceptInvestCash: toYi(row.ACCEPT_INVEST_CASH),
    receiveLoanCash: toYi(row.RECEIVE_LOAN_CASH),
    issueBond: toYi(row.ISSUE_BOND),
    totalFinanceInflow: toYi(row.TOTAL_FINANCE_INFLOW),
    payDebtCash: toYi(row.PAY_DEBT_CASH),
    // Exact Eastmoney field spelling: ASSIGN_DIVIDEND_PORFIT
    assignDividendProfit: toYi(row.ASSIGN_DIVIDEND_PORFIT),
    payOtherFinance: toYi(row.PAY_OTHER_FINANCE),
    totalFinanceOutflow: toYi(row.TOTAL_FINANCE_OUTFLOW),
    netCashFinance: toYi(row.NETCASH_FINANCE),
    rateChangeEffect: toYi(row.RATE_CHANGE_EFFECT),
    cceAdd: toYi(row.CCE_ADD),
    beginCce: toYi(row.BEGIN_CCE),
    endCce: toYi(row.END_CCE),
    faIrDepr: toYi(row.FA_IR_DEPR),
    iaAmortize: toYi(row.IA_AMORTIZE),
    lpeAmortize: toYi(row.LPE_AMORTIZE),
  };

  if (orgType === 'bank') {
    base.customerDepositAdd = toYi(row.CUSTOMER_DEPOSIT_ADD);
    base.loanAdvanceAdd = toYi(row.LOAN_ADVANCE_ADD);
  }

  return base;
}

function mapBankMetricsRow(row: RawRow): BankMetrics {
  const reportDate = toDateStr(row.REPORT_DATE);
  const reportType = toStr(row.REPORT_TYPE);
  return {
    reportDate,
    periodName: toStr(row.REPORT_DATE_NAME) || `${reportDate.slice(0, 4)}${reportType || '报'}`,
    roeDeductWeightedPct: toRound(row.ROEKCJQ, 2),
    nonPerLoanPct: toRound(row.NONPERLOAN, 2),
    provisionCoveragePct: toRound(row.BLDKBBL, 2),
    loanProvisionRatioPct: toRound(row.LOAN_PROVISION_RATIO, 2),
    netInterestMarginPct: toRound(row.NET_INTEREST_MARGIN, 2),
    netInterestSpreadPct: toRound(row.NET_INTEREST_SPREAD, 2),
    capitalAdequacyPct: toRound(row.NEWCAPITALADER, 2),
    coreTier1AdequacyPct: toRound(row.HXYJBCZL, 2),
    tier1AdequacyPct: toRound(row.FIRST_ADEQUACY_RATIO, 2),
    // CRITICAL (#58): LTDRR is already a decimal ratio (e.g. 0.7265 = 72.65%). NEVER divide by 100!
    loanToDepositRatio: toRound(row.LTDRR, 4),
  };
}

function mapPreviewRow(row: RawRow): EarningsPreviewItem {
  return {
    reportDate: toDateStr(row.REPORT_DATE),
    noticeDate: toOptDateStr(row.NOTICE_DATE),
    predictType: toStr(row.PREDICT_TYPE),
    predictContent: toStr(row.PREDICT_CONTENT),
    changeReason: toStr(row.CHANGE_REASON_EXPLAIN),
    profitLowerYi: toYi(row.PREDICT_AMT_LOWER),
    profitUpperYi: toYi(row.PREDICT_AMT_UPPER),
    chgLowerPct: toRound(row.ADD_AMP_LOWER, 2),
    chgUpperPct: toRound(row.ADD_AMP_UPPER, 2),
  };
}

function dedupeByDateDesc<T extends { reportDate: string }>(rows: T[], limit: number): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  const sorted = [...rows].sort((a, b) => (a.reportDate < b.reportDate ? 1 : a.reportDate > b.reportDate ? -1 : 0));
  for (const r of sorted) {
    if (!r.reportDate || seen.has(r.reportDate)) continue;
    seen.add(r.reportDate);
    out.push(r);
    if (out.length >= limit) break;
  }
  return out;
}

function pivotHkVertical(rows: RawRow[]): Map<string, { name: string; items: Map<string, number | null>; dateType: string }> {
  const byDate = new Map<string, { name: string; items: Map<string, number | null>; dateType: string }>();
  for (const row of rows) {
    const d = toDateStr(row.REPORT_DATE);
    if (!d) continue;
    const itemName = toStr(row.STD_ITEM_NAME);
    if (!itemName) continue;
    let bucket = byDate.get(d);
    if (!bucket) {
      bucket = {
        name: toStr(row.SECURITY_NAME_ABBR),
        items: new Map<string, number | null>(),
        dateType: toStr(row.DATE_TYPE_CODE),
      };
      byDate.set(d, bucket);
    }
    bucket.items.set(itemName, toNum(row.AMOUNT));
  }
  return byDate;
}

function hkYi(items: Map<string, number | null>, ...keys: string[]): number | null {
  for (const k of keys) {
    const v = items.get(k);
    if (v !== undefined && v !== null) return Math.round((v / 1e8) * 10000) / 10000;
  }
  return null;
}

function hkSumYi(items: Map<string, number | null>, ...keys: string[]): number | null {
  let found = false;
  let total = 0;
  for (const k of keys) {
    const v = items.get(k);
    if (v !== undefined && v !== null) {
      found = true;
      total += v;
    }
  }
  return found ? Math.round((total / 1e8) * 10000) / 10000 : null;
}

function hkPeriodLabel(reportDate: string, isAnnual: boolean): string {
  const y = reportDate.slice(0, 4);
  const mm = reportDate.slice(5, 7);
  if (isAnnual || mm === '12') return `${y}年报`;
  if (mm === '06') return `${y}中报`;
  if (mm === '03') return `${y}一季报`;
  if (mm === '09') return `${y}三季报`;
  return `${reportDate}报`;
}

async function loadHkLive(code: string, secucode: string, signal?: AbortSignal): Promise<FinancialStatementBundle> {
  const flt = `(SECUCODE="${secucode}")`;
  const [incRows, balRows, cfRows] = await Promise.all([
    fetchEmRows('RPT_HKF10_FN_INCOME_PC', 'SECURITY_NAME_ABBR,REPORT_DATE,DATE_TYPE_CODE,STD_ITEM_NAME,AMOUNT', flt, 500, {
      sortColumns: 'REPORT_DATE',
      sortTypes: '-1',
      signal,
    }),
    fetchEmRows('RPT_HKF10_FN_BALANCE_PC', 'SECURITY_NAME_ABBR,REPORT_DATE,DATE_TYPE_CODE,STD_ITEM_NAME,AMOUNT', flt, 600, {
      sortColumns: 'REPORT_DATE',
      sortTypes: '-1',
      signal,
    }),
    fetchEmRows('RPT_HKF10_FN_CASHFLOW_PC', 'SECURITY_NAME_ABBR,REPORT_DATE,DATE_TYPE_CODE,STD_ITEM_NAME,AMOUNT', flt, 600, {
      sortColumns: 'REPORT_DATE',
      sortTypes: '-1',
      signal,
    }),
  ]);

  const incMap = pivotHkVertical(incRows);
  const balMap = pivotHkVertical(balRows);
  const cfMap = pivotHkVertical(cfRows);

  const stockName =
    [...incMap.values()][0]?.name || [...balMap.values()][0]?.name || [...cfMap.values()][0]?.name || code;

  const allIncomes: IncomePeriod[] = [...incMap.entries()].map(([reportDate, b]) => {
    const isAnnual = b.dateType === '001' || reportDate.endsWith('-12-31');
    const revenue = hkYi(b.items, '营业额', '营运收入');
    const grossProfit = hkYi(b.items, '毛利');
    const operateCost =
      revenue !== null && grossProfit !== null ? Math.round((revenue - grossProfit) * 10000) / 10000 : hkYi(b.items, '营运支出');
    const rawEps = b.items.get('每股基本盈利');
    return {
      reportDate,
      periodName: hkPeriodLabel(reportDate, isAnnual),
      reportType: isAnnual ? '年报' : hkPeriodLabel(reportDate, false).slice(4),
      noticeDate: null,
      isAnnual,
      totalOperateIncome: revenue,
      operateIncome: revenue,
      totalOperateCost: null,
      operateCost,
      operateTaxAdd: null,
      saleExpense: hkYi(b.items, '销售及分销费用'),
      manageExpense: hkYi(b.items, '行政开支'),
      researchExpense: null,
      financeExpense: hkYi(b.items, '融资成本'),
      feInterestExpense: hkYi(b.items, '融资成本'),
      feInterestIncome: hkYi(b.items, '利息收入'),
      otherIncome: hkYi(b.items, '其他营业收入', '其他收益'),
      investIncome: null,
      investJointIncome: hkYi(b.items, '应占联营公司溢利'),
      fairvalueChangeIncome: null,
      creditImpairmentIncome: null,
      assetImpairmentIncome: null,
      assetDisposalIncome: null,
      operateProfit: hkYi(b.items, '经营溢利'),
      nonbusinessIncome: null,
      nonbusinessExpense: null,
      totalProfit: hkYi(b.items, '除税前溢利'),
      incomeTax: hkYi(b.items, '税项'),
      netProfit: hkYi(b.items, '除税后溢利', '持续经营业务税后利润'),
      parentNetProfit: hkYi(b.items, '股东应占溢利'),
      minorityInterest: hkYi(b.items, '少数股东损益'),
      deductParentNetProfit: null,
      basicEps: rawEps !== undefined && rawEps !== null ? toRound(rawEps, 4) : null,
    };
  });

  const allBalances: BalancePeriod[] = [...balMap.entries()].map(([reportDate, b]) => {
    const isAnnual = b.dateType === '001' || reportDate.endsWith('-12-31');
    const shortDep = hkYi(b.items, '短期存款');
    return {
      reportDate,
      periodName: hkPeriodLabel(reportDate, isAnnual),
      reportType: isAnnual ? '年报' : hkPeriodLabel(reportDate, false).slice(4),
      noticeDate: null,
      isAnnual,
      monetaryFunds: hkYi(b.items, '现金及等价物'),
      tradeFinAsset: hkSumYi(b.items, '短期存款', '指定以公允价值记账之金融资产(流动)'),
      lendFund: null,
      noteAccountsRece: hkYi(b.items, '应收帐款'),
      accountsRece: hkYi(b.items, '应收帐款'),
      noteRece: null,
      financeRece: null,
      prepayment: hkYi(b.items, '预付款按金及其他应收款', '预付款项'),
      totalOtherRece: null,
      inventory: hkYi(b.items, '存货'),
      contractAsset: null,
      otherCurrentAsset: shortDep,
      totalCurrentAssets: hkYi(b.items, '流动资产合计'),
      longEquityInvest: hkSumYi(b.items, '联营公司权益', '合营公司权益'),
      otherEquityInvest: hkYi(b.items, '其他金融资产(非流动)'),
      otherNoncurrentFinAsset: hkYi(b.items, '指定以公允价值记账之金融资产'),
      investRealestate: hkYi(b.items, '投资物业'),
      fixedAsset: hkYi(b.items, '物业厂房及设备'),
      cip: hkYi(b.items, '在建工程'),
      useRightAsset: hkYi(b.items, '土地使用权'),
      intangibleAsset: hkYi(b.items, '无形资产'),
      developExpense: null,
      goodwill: hkYi(b.items, '商誉'),
      longPrepaidExpense: null,
      deferTaxAsset: hkYi(b.items, '递延税项资产'),
      otherNoncurrentAsset: null,
      totalNoncurrentAssets: hkYi(b.items, '非流动资产合计'),
      totalAssets: hkYi(b.items, '总资产'),
      shortLoan: hkYi(b.items, '短期贷款'),
      noteAccountsPayable: hkSumYi(b.items, '应付帐款', '应付票据'),
      accountsPayable: hkYi(b.items, '应付帐款'),
      notePayable: hkYi(b.items, '应付票据'),
      contractLiab: hkYi(b.items, '递延收入(流动)'),
      advanceReceivables: null,
      staffSalaryPayable: null,
      taxPayable: hkYi(b.items, '应付税项'),
      totalOtherPayable: hkYi(b.items, '其他应付款及应计费用'),
      noncurrentLiab1Year: hkYi(b.items, '融资租赁负债(流动)'),
      otherCurrentLiab: null,
      totalCurrentLiab: hkYi(b.items, '流动负债合计'),
      longLoan: hkYi(b.items, '长期贷款'),
      bondPayable: hkYi(b.items, '应付票据(非流动)'),
      leaseLiab: hkYi(b.items, '融资租赁负债(非流动)'),
      longPayable: hkYi(b.items, '长期应付款'),
      predictLiab: null,
      deferIncome: hkYi(b.items, '递延收入(非流动)'),
      deferTaxLiab: hkYi(b.items, '递延税项负债'),
      totalNoncurrentLiab: hkYi(b.items, '非流动负债合计'),
      totalLiabilities: hkYi(b.items, '总负债'),
      shareCapital: hkYi(b.items, '股本'),
      capitalReserve: hkYi(b.items, '股本溢价'),
      treasuryShares: hkYi(b.items, '库存股'),
      surplusReserve: null,
      unassignProfit: hkYi(b.items, '保留溢利(累计亏损)'),
      totalParentEquity: hkYi(b.items, '股东权益', '净资产'),
      minorityEquity: hkYi(b.items, '少数股东权益'),
      totalEquity: hkYi(b.items, '总权益'),
    };
  });

  const allCashflows: CashflowPeriod[] = [...cfMap.entries()].map(([reportDate, b]) => {
    const isAnnual = b.dateType === '001' || reportDate.endsWith('-12-31');
    const capexRaw = hkYi(b.items, '购建无形资产及其他资产', '购建固定资产');
    const divRaw = hkYi(b.items, '已付股息(融资)');
    return {
      reportDate,
      periodName: hkPeriodLabel(reportDate, isAnnual),
      reportType: isAnnual ? '年报' : hkPeriodLabel(reportDate, false).slice(4),
      noticeDate: null,
      isAnnual,
      salesServices: null,
      receiveTaxRefund: null,
      receiveOtherOperate: null,
      totalOperateInflow: null,
      buyServices: null,
      payStaffCash: null,
      payAllTax: hkYi(b.items, '已付税项'),
      payOtherOperate: null,
      totalOperateOutflow: null,
      netCashOperate: hkYi(b.items, '经营业务现金净额'),
      withdrawInvest: hkYi(b.items, '收回投资所得现金'),
      receiveInvestIncome: hkYi(b.items, '已收股息(投资)'),
      disposalLongAsset: hkYi(b.items, '处置固定资产'),
      totalInvestInflow: null,
      // Normalize HK cash outflow magnitudes to positive to match A-share CONSTRUCT_LONG_ASSET convention
      constructLongAsset: capexRaw !== null ? Math.abs(capexRaw) : null,
      investPayCash: hkYi(b.items, '投资支付现金'),
      obtainSubsidiaryOther: hkYi(b.items, '收购附属公司'),
      totalInvestOutflow: null,
      netCashInvest: hkYi(b.items, '投资业务现金净额'),
      acceptInvestCash: hkYi(b.items, '发行股份'),
      receiveLoanCash: hkYi(b.items, '新增借款'),
      issueBond: hkYi(b.items, '发行债券'),
      totalFinanceInflow: null,
      payDebtCash: hkYi(b.items, '偿还借款'),
      assignDividendProfit: divRaw !== null ? Math.abs(divRaw) : null,
      payOtherFinance: null,
      totalFinanceOutflow: null,
      netCashFinance: hkYi(b.items, '融资业务现金净额'),
      rateChangeEffect: hkYi(b.items, '期间变动其他项目'),
      cceAdd: hkYi(b.items, '现金净额'),
      beginCce: hkYi(b.items, '期初现金'),
      endCce: hkYi(b.items, '期末现金'),
      faIrDepr: hkYi(b.items, '加:折旧及摊销'),
      iaAmortize: null,
      lpeAmortize: null,
    };
  });

  const recentIncome = dedupeByDateDesc(allIncomes, 4);
  const annualIncome = dedupeByDateDesc(allIncomes.filter((x) => x.isAnnual), 5);
  const recentBalance = dedupeByDateDesc(allBalances, 4);
  const annualBalance = dedupeByDateDesc(allBalances.filter((x) => x.isAnnual), 5);
  const recentCashflow = dedupeByDateDesc(allCashflows, 4);
  const annualCashflow = dedupeByDateDesc(allCashflows.filter((x) => x.isAnnual), 5);

  return {
    code,
    secucode,
    exch: 'HK',
    name: stockName,
    currency: 'HKD',
    orgType: 'general',
    orgTypeLabel: '通用',
    source: 'live_hk',
    fetchedAt: new Date().toISOString(),
    latestReportDate: recentIncome[0]?.reportDate || recentBalance[0]?.reportDate || '',
    latestNoticeDate: null,
    recentIncome,
    recentBalance,
    recentCashflow,
    annualIncome,
    annualBalance,
    annualCashflow,
    bankMetrics: [],
    previews: [],
    warnings: ['港股采用竖表核心映射：研发费用、扣非净利与收现明细在公开竖表中可能缺失，已保留为空值。'],
  };
}

async function fetchSnapshotIfExists(code: string, signal?: AbortSignal): Promise<FinancialStatementBundle | null> {
  const { signal: tSignal, cleanup } = makeTimeoutSignal(signal, 5_000);
  try {
    const res = await fetch(`./data/financials/${encodeURIComponent(code)}.json`, {
      method: 'GET',
      signal: tSignal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<FinancialStatementBundle>;
    if (!data || !data.code || !Array.isArray(data.recentIncome) || data.recentIncome.length === 0) {
      return null;
    }
    const parsed = data as FinancialStatementBundle;
    const preservedSource = parsed.source === 'fuyao_fallback' ? 'fuyao_fallback' : 'snapshot';
    return { ...parsed, source: preservedSource };
  } catch {
    return null;
  } finally {
    cleanup();
  }
}

async function loadAShareLive(
  code: string,
  exch: 'SH' | 'SZ',
  secucode: string,
  signal?: AbortSignal,
): Promise<FinancialStatementBundle> {
  const warnings: string[] = [];
  const flt = `(SECUCODE="${secucode}")`;
  const annualFlt = `(SECUCODE="${secucode}")(REPORT_TYPE="年报")`;

  const mainRows = await fetchEmRows('RPT_F10_FINANCE_MAINFINADATA', MAIN_COLUMNS, flt, 8, {
    sortColumns: 'REPORT_DATE',
    sortTypes: '-1',
    signal,
  });

  if (mainRows.length === 0) {
    throw new Error(`未查询到 ${secucode} 的主要财务指标`);
  }

  const latestMain = mainRows[0];
  const orgType = normalizeOrgType(latestMain.ORG_TYPE);
  const spec = REPORT_TABLE_BY_ORG[orgType];
  const stockName = toStr(latestMain.SECURITY_NAME_ABBR) || code;

  const [
    recentIncRows,
    annualIncRows,
    recentBalRows,
    annualBalRows,
    recentCfRows,
    annualCfRows,
    predictRows,
  ] = await Promise.all([
    fetchEmRows(spec.income, spec.incomeCols, flt, 4, { sortColumns: 'REPORT_DATE', sortTypes: '-1', signal }),
    fetchEmRows(spec.income, spec.incomeCols, annualFlt, 5, { sortColumns: 'REPORT_DATE', sortTypes: '-1', signal }),
    fetchEmRows(spec.balance, spec.balanceCols, flt, 4, { sortColumns: 'REPORT_DATE', sortTypes: '-1', signal }),
    fetchEmRows(spec.balance, spec.balanceCols, annualFlt, 5, { sortColumns: 'REPORT_DATE', sortTypes: '-1', signal }),
    fetchEmRows(spec.cashflow, spec.cashflowCols, flt, 4, { sortColumns: 'REPORT_DATE', sortTypes: '-1', signal }),
    fetchEmRows(spec.cashflow, spec.cashflowCols, annualFlt, 5, { sortColumns: 'REPORT_DATE', sortTypes: '-1', signal }),
    fetchEmRows('RPT_PUBLIC_OP_NEWPREDICT', PREDICT_COLUMNS, `(SECURITY_CODE="${code}")`, 2, {
      sortColumns: 'REPORT_DATE,NOTICE_DATE',
      sortTypes: '-1,-1',
      signal,
    }).catch(() => {
      warnings.push('业绩预告暂未拉取成功，不影响三表核心讲读。');
      return [] as RawRow[];
    }),
  ]);

  const recentIncome = dedupeByDateDesc(recentIncRows.map((r) => mapIncomeRow(r, orgType)), 4);
  const annualIncome = dedupeByDateDesc(annualIncRows.map((r) => mapIncomeRow(r, orgType)), 5);
  const recentBalance = dedupeByDateDesc(recentBalRows.map((r) => mapBalanceRow(r, orgType)), 4);
  const annualBalance = dedupeByDateDesc(annualBalRows.map((r) => mapBalanceRow(r, orgType)), 5);
  const recentCashflow = dedupeByDateDesc(recentCfRows.map((r) => mapCashflowRow(r, orgType)), 4);
  const annualCashflow = dedupeByDateDesc(annualCfRows.map((r) => mapCashflowRow(r, orgType)), 5);

  const bankMetrics: BankMetrics[] =
    orgType === 'bank' ? dedupeByDateDesc(mainRows.map(mapBankMetricsRow), 8) : [];

  const previews = predictRows
    .map(mapPreviewRow)
    .filter((p) => p.predictType || p.predictContent);

  return {
    code,
    secucode,
    exch,
    name: stockName,
    currency: 'CNY',
    orgType,
    orgTypeLabel: orgTypeLabel(orgType),
    source: 'live_eastmoney',
    fetchedAt: new Date().toISOString(),
    latestReportDate: toDateStr(latestMain.REPORT_DATE) || recentIncome[0]?.reportDate || '',
    latestNoticeDate: toOptDateStr(latestMain.NOTICE_DATE),
    recentIncome,
    recentBalance,
    recentCashflow,
    annualIncome,
    annualBalance,
    annualCashflow,
    bankMetrics,
    previews,
    warnings,
  };
}

export async function loadFinancialStatements(
  code: string,
  exch: 'SH' | 'SZ' | 'HK',
  signal?: AbortSignal,
): Promise<FinancialStatementBundle> {
  const cleanCode = code.trim().toUpperCase().replace(/\.(SH|SZ|HK)$/i, '');
  const inferredExch: 'SH' | 'SZ' | 'HK' =
    exch === 'HK' || cleanCode.length === 5 ? 'HK' : exch;
  const secucode = `${cleanCode}.${inferredExch}`;

  const cached = cacheGet(secucode);
  if (cached) return cached;

  // Track A: Try local static snapshot first
  const snapshot = await fetchSnapshotIfExists(cleanCode, signal);
  if (snapshot) {
    const snapTs = Date.parse(snapshot.fetchedAt);
    const isVeryFresh = Number.isFinite(snapTs) && Date.now() - snapTs < SNAPSHOT_DIRECT_TTL_MS;
    if (isVeryFresh || inferredExch === 'HK') {
      cacheSet(secucode, snapshot);
      return snapshot;
    }
    // Lightweight check against MAINFINADATA to detect newly released filings
    try {
      const probe = await fetchEmRows(
        'RPT_F10_FINANCE_MAINFINADATA',
        'REPORT_DATE,NOTICE_DATE',
        `(SECUCODE="${secucode}")`,
        1,
        { sortColumns: 'REPORT_DATE', sortTypes: '-1', signal },
      );
      const liveDate = toDateStr(probe[0]?.REPORT_DATE);
      const liveNotice = toOptDateStr(probe[0]?.NOTICE_DATE);
      if (
        probe.length === 0 ||
        (liveDate === snapshot.latestReportDate && (liveNotice === null || liveNotice === snapshot.latestNoticeDate))
      ) {
        cacheSet(secucode, snapshot);
        return snapshot;
      }
    } catch {
      snapshot.warnings = [...(snapshot.warnings || []), '实时校验新财报暂不可用，当前展示本地最新快照。'];
      cacheSet(secucode, snapshot);
      return snapshot;
    }
  }

  // Track B: Full live fetch from Eastmoney datacenter
  const liveBundle =
    inferredExch === 'HK'
      ? await loadHkLive(cleanCode, secucode, signal)
      : await loadAShareLive(cleanCode, inferredExch, secucode, signal);

  cacheSet(secucode, liveBundle);
  return liveBundle;
}
