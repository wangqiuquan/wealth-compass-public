import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({
  stdin: {
    contents: "export * from './src/services/financialNarrator'; export * from './src/services/analysis'; export * from './src/storage';",
    resolveDir: process.cwd(),
  },
  bundle: true,
  format: 'esm',
  write: false,
});
const api = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

function baseBundle(overrides = {}) {
  const income = overrides.income ?? [];
  const balance = overrides.balance ?? [];
  const cashflow = overrides.cashflow ?? [];
  return {
    code: '600519',
    secucode: '600519.SH',
    exch: 'SH',
    name: '测试公司',
    orgType: overrides.orgType ?? 'general',
    currency: 'CNY',
    source: 'live',
    updatedAt: '2026-12-26T12:00:00Z',
    recentIncome: income,
    annualIncome: income,
    recentBalance: balance,
    annualBalance: balance,
    recentCashflow: cashflow,
    annualCashflow: cashflow,
    bankMetrics: overrides.bankMetrics ?? [],
    earningsPreview: overrides.earningsPreview ?? [],
    ...(overrides.code ? { code: overrides.code } : {}),
    ...(overrides.secucode ? { secucode: overrides.secucode } : {}),
    ...(overrides.name ? { name: overrides.name } : {}),
  };
}

test('Moutai archetype: broad cash includes LEND_FUND and + - - cash cow portrait', () => {
  const b = baseBundle({
    name: '贵州茅台',
    income: [{
      reportDate: '2026-09-30', periodName: '2026三季报', reportType: '三季报',
      totalOperateIncome: 1332.84, operateIncome: 1332.84, operateCost: 136.46, operateTaxAdd: 207.76,
      saleExpense: 48.31, manageExpense: 53.23, researchExpense: 1.48, financeExpense: -10,
      feInterestExpense: 0.2, feInterestIncome: 12, parentNetProfit: 644.67, deductParentNetProfit: 640,
      netProfit: 660,
    }],
    balance: [{
      reportDate: '2026-09-30', periodName: '2026三季报', reportType: '三季报',
      monetaryFunds: 499.27, tradeFinAsset: 0, lendFund: 1560.56,
      noteAccountsRece: 3.65, prepayment: 1, inventory: 613.91,
      noteAccountsPayable: 25, contractLiab: 20.84,
      shortLoan: 0, nonCurrentLiab1Y: 0, longLoan: 0, bondPayable: 0, leaseLiab: 2.6,
      fixedAsset: 210, cip: 35, goodwill: 0, totalAssets: 2950, totalLiabilities: 420,
      totalParentEquity: 2450, totalEquity: 2530, unassignProfit: 1900,
    }],
    cashflow: [{
      reportDate: '2026-09-30', periodName: '2026三季报', reportType: '三季报',
      salesServices: 1400, netCashOperate: 840.59, constructLongAsset: 14.5,
      netCashInvest: -30, assignDividendProfit: 374.05, netCashFinance: -380,
      endCce: 1959.91, faIrDepr: 15, iaAmortize: 2, lpeAmortize: 0,
    }],
  });
  const n = api.narrateFinancials(b, 'latest');
  assert.equal(n.step0.orgType, 'general');
  assert.ok(Math.abs(n.step2.broadCashYi - (499.27 + 1560.56)) < 0.1, `broadCash=${n.step2.broadCashYi}`);
  assert.equal(n.step3.portrait.pattern, '+ - -');
  assert.match(n.step3.portrait.label, /奶牛/);
  assert.equal(n.step1.sankey.useWaterfallFallback, false);
});

test('Muyuan loss archetype: negative gross margin triggers waterfall fallback and cash/short-debt red flag', () => {
  const b = baseBundle({
    code: '002714', secucode: '002714.SZ', exch: 'SZ', name: '牧原股份',
    income: [{
      reportDate: '2026-09-30', periodName: '2026三季报', reportType: '三季报',
      operateIncome: 922, operateCost: 942.63, saleExpense: 8, manageExpense: 25,
      researchExpense: 12, financeExpense: 22, feInterestExpense: 24, feInterestIncome: 2,
      parentNetProfit: -93.19, deductParentNetProfit: -91.07, netProfit: -95,
    }],
    balance: [{
      reportDate: '2026-09-30', periodName: '2026三季报', reportType: '三季报',
      monetaryFunds: 228.88, tradeFinAsset: 0, lendFund: 0,
      shortLoan: 499.52, nonCurrentLiab1Y: 207.46, longLoan: 150, bondPayable: 80, leaseLiab: 40,
      fixedAsset: 946.04, cip: 20, inventory: 380, goodwill: 0,
      totalAssets: 1758, totalLiabilities: 1120, totalParentEquity: 610, totalEquity: 638,
    }],
    cashflow: [{
      reportDate: '2026-09-30', periodName: '2026三季报', reportType: '三季报',
      salesServices: 910, netCashOperate: 29.8, constructLongAsset: 90,
      netCashInvest: -85, netCashFinance: 40, endCce: 180,
    }],
  });
  const n = api.narrateFinancials(b, 'latest');
  assert.equal(n.step1.sankey.useWaterfallFallback, true);
  assert.ok(n.step1.sankey.waterfall.length >= 4);
  assert.ok(n.step2.cashToShortDebt !== null && n.step2.cashToShortDebt < 0.5);
  assert.equal(n.step3.portrait.pattern, '+ - +');
});

test('CMB bank archetype: dedicated bank template & decimal LTDRR preserved', () => {
  const b = baseBundle({
    code: '600036', secucode: '600036.SH', name: '招商银行', orgType: 'bank',
    income: [{
      reportDate: '2026-09-30', periodName: '2026三季报', reportType: '三季报',
      operateIncome: 2640, interestNetIncome: 1693.79, feeCommissionNetIncome: 586.14,
      creditImpairmentLoss: 417.75, parentNetProfit: 1150, deductParentNetProfit: 1140,
    }],
    balance: [{
      reportDate: '2026-09-30', periodName: '2026三季报', reportType: '三季报',
      loanAdvance: 71920, acceptDeposit: 103364, totalAssets: 118000, totalLiabilities: 106000,
      totalParentEquity: 11800, totalEquity: 12000,
    }],
    cashflow: [{
      reportDate: '2026-09-30', periodName: '2026三季报', reportType: '三季报',
      netCashOperate: 2100, netCashInvest: -1200, netCashFinance: -500, endCce: 5000,
    }],
    bankMetrics: [{
      reportDate: '2026-09-30', nonPerLoan: 0.94, bldkbbl: 389.39,
      netInterestMargin: 1.82, hxyjbczl: 14.39, newCapitalAder: 18.65,
      loanToDepositRatio: 0.7265,
    }],
  });
  const n = api.narrateFinancials(b, 'latest');
  assert.equal(n.step0.orgType, 'bank');
  assert.equal(n.step5.sectorInsight.orgType, 'bank');
  assert.match(n.step5.sectorInsight.title, /银行/);
  assert.ok(JSON.stringify(n.step5.sectorInsight).includes('72.7%') || JSON.stringify(n.step5.sectorInsight).includes('72.65%') || JSON.stringify(n.step5.sectorInsight).includes('72.6%'));
});

test('buildFinancialOneLiner loss-narrowing does not claim 利润反增', () => {
  const res = api.buildFinancialOneLiner({
    financials: [{
      report_date: '2026-09-30', period: '2026三季报',
      revenue_yi: 180, revenue_yoy: -0.145,
      profit_yi: -6.83, profit_yoy: 0.485,
      roe: -0.02, gross_margin: 0.15, net_margin: -0.04, debt_ratio: 0.35, eps: -0.28, bps: 10,
    }],
    annRoe: -0.03, ncoToProfit: null, deductRatio: null, isFinancial: false, dangerCount: 0,
  });
  assert.doesNotMatch(res.sentence, /利润反增/);
  assert.match(res.sentence, /减亏|亏损收窄/);
});

test('storage.ts corrupt main key preserves intact split clips and drawings', () => {
  const mem = new Map();
  const prevLS = globalThis.localStorage;
  try {
    mem.set('wealth_compass_state_v1', '{broken-json');
    mem.set('wealth_compass_clips_v1', JSON.stringify([{ id: 'clip-1', title: '保留剪藏', url: 'https://example.com', summary: 's', body_excerpt: 'b', author: 'a', source_name: 's', platform: 'blog', kind: 'essay', topic: 'value', tags: [], lang: 'zh', published_at: '2026-12-26', published_date: '2026-12-26', quality_score: 80, takeaways: [] }]));
    mem.set('wealth_compass_drawings_v1', JSON.stringify({ '1.600519': [{ name: 'segment', points: [{ value: 1500 }] }] }));
    globalThis.localStorage = {
      getItem: (k) => mem.get(k) ?? null,
      setItem: (k, v) => mem.set(k, v),
      removeItem: (k) => mem.delete(k),
    };
    const loaded = api.loadUserState();
    assert.equal(loaded.customClips.length, 1);
    assert.equal(loaded.customClips[0].id, 'clip-1');
    assert.equal(loaded.proDrawings['1.600519'].length, 1);
  } finally {
    globalThis.localStorage = prevLS;
  }
});
