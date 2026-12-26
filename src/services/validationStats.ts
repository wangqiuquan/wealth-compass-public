export interface ValidationTrial {
  months: number;
  count: number;
  pending: number;
  missing: number;
  avg: number | null;
  wins: number;
  dd: number | null;
  worst?: { name: string; date: string; excess: number; benchmark: string } | null;
}

export interface ValidationGroup {
  title: string;
  missingScore?: number;
  data: ValidationTrial[];
}

export interface SamePoolEmpirical {
  cutoff: string;
  stocks: number;
  samples12m: number;
  lowPeMedian: number | null;
  lowPeMean: number | null;
  lowPePosRate: number | null;
  midPeMedian: number | null;
  midPeMean: number | null;
  midPePosRate: number | null;
  highPeMedian: number | null;
  highPeMean: number | null;
  highPePosRate: number | null;
  comboHighMedian?: number | null;
  comboHighPosRate?: number | null;
  fromSnapshot?: boolean;
}

export interface ValidationRaw {
  cutoff: string;
  rule: string;
  covered: number;
  history: number;
  tracking: number;
  tracking_scored?: number;
  settled_forward_unique?: number;
  same_pool_empirical?: SamePoolEmpirical;
  groups: ValidationGroup[];
  byKind: ValidationGroup[];
  byLens: ValidationGroup[];
}

export interface Lens12mStat {
  count: number;
  wins: number;
  winRate: number | null;
  avgExcess: number | null;
  avgDd: number | null;
  worst: { name: string; date: string; excess: number; benchmark: string } | null;
}

export interface ValidationSummary {
  cutoff: string;
  rule: string;
  covered: number;
  history: number;
  tracking: number;
  trackingScored: number;
  settledForwardCount: number;
  graham12m: Lens12mStat | null;
  oneil12m: Lens12mStat | null;
  samePoolEmpirical: SamePoolEmpirical;
}

/**
 * Compatibility fallback: frozen expanding-window zero-lookahead diagnostic
 * computed on 2026-12-23 (150-stock curated pool, 5,424 12M samples).
 * Live UI prefers validation.json -> same_pool_empirical whenever available.
 */
export const SAME_POOL_EMPIRICAL: SamePoolEmpirical = {
  cutoff: '2026-12-23',
  stocks: 150,
  samples12m: 5424,
  lowPeMedian: -0.028,
  lowPeMean: 0.065,
  lowPePosRate: 0.46,
  midPeMedian: 0.045,
  midPeMean: 0.142,
  midPePosRate: 0.557,
  highPeMedian: 0.009,
  highPeMean: 0.097,
  highPePosRate: 0.513,
  comboHighMedian: -0.041,
  comboHighPosRate: 0.433,
  fromSnapshot: false,
};

function extract12m(groups: ValidationGroup[], keyword: string): Lens12mStat | null {
  const grp = groups.find((g) => g.title.includes(keyword));
  const t = grp?.data.find((x) => x.months === 12);
  if (!t) return null;
  return {
    count: t.count,
    wins: t.wins,
    winRate: t.count > 0 ? t.wins / t.count : null,
    avgExcess: t.avg,
    avgDd: t.dd,
    worst: t.worst ?? null,
  };
}

let cachedPromise: Promise<ValidationSummary | null> | null = null;

export function fetchValidationSummary(): Promise<ValidationSummary | null> {
  if (!cachedPromise) {
    cachedPromise = fetch('./data/research/validation.json', {
      cache: 'no-cache',
      referrerPolicy: 'no-referrer',
    })
      .then((res) => {
        if (!res.ok) throw new Error('validation.json failed');
        return res.json() as Promise<ValidationRaw>;
      })
      .then((raw) => {
        const missingTotal = (raw.byKind || []).reduce((acc, g) => acc + (g.missingScore ?? 0), 0);
        const trackingScored = raw.tracking_scored ?? Math.max(0, (raw.tracking ?? 0) - missingTotal);
        // Avoid double-counting across 4 dynamic styles when settled_forward_unique isn't present in an older snapshot
        let settledForwardCount = raw.settled_forward_unique;
        if (settledForwardCount === undefined) {
          let nonDyn = 0;
          let maxDyn = 0;
          for (const g of raw.byKind || []) {
            const t1 = g.data.find((x) => x.months === 1);
            const c = t1?.count ?? 0;
            if (g.title.startsWith('动态')) maxDyn = Math.max(maxDyn, c);
            else nonDyn += c;
          }
          settledForwardCount = nonDyn + maxDyn;
        }
        const samePoolEmpirical: SamePoolEmpirical = raw.same_pool_empirical
          ? { ...raw.same_pool_empirical, fromSnapshot: true }
          : SAME_POOL_EMPIRICAL;
        return {
          cutoff: raw.cutoff,
          rule: raw.rule,
          covered: raw.covered,
          history: raw.history,
          tracking: raw.tracking,
          trackingScored,
          settledForwardCount,
          graham12m: extract12m(raw.groups || [], 'PE') ?? extract12m(raw.groups || [], '格雷厄姆'),
          oneil12m: extract12m(raw.groups || [], '趋势') ?? extract12m(raw.groups || [], '欧奈尔'),
          samePoolEmpirical,
        };
      })
      .catch(() => {
        cachedPromise = null;
        return null;
      });
  }
  return cachedPromise;
}

export function fmtStatPct(v: number | null | undefined, signed = false, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const sign = signed && v > 0 ? '+' : '';
  return `${sign}${(v * 100).toFixed(digits)}%`;
}

export function formatWinRateRange(summary: ValidationSummary | null): string {
  const vals = [summary?.oneil12m?.winRate, summary?.graham12m?.winRate].filter(
    (v): v is number => v !== null && v !== undefined && Number.isFinite(v),
  );
  if (vals.length === 0) return '待加载';
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  return lo === hi ? fmtStatPct(lo) : `${fmtStatPct(lo)}–${fmtStatPct(hi)}`;
}

export function formatDrawdownRange(summary: ValidationSummary | null): string {
  const vals = [summary?.graham12m?.avgDd, summary?.oneil12m?.avgDd].filter(
    (v): v is number => v !== null && v !== undefined && Number.isFinite(v),
  );
  if (vals.length === 0) return '待加载';
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  return lo === hi ? fmtStatPct(lo) : `${fmtStatPct(lo)} ~ ${fmtStatPct(hi)}`;
}

export function formatForwardSettlementNote(summary: ValidationSummary | null): string {
  if (!summary) return '前向追踪统计读取中…';
  const scored = summary.trackingScored;
  const settled = summary.settledForwardCount;
  if (settled <= 0) {
    return `上线前向已归档 ${scored} 条已评分记录（含总归档 ${summary.tracking} 条），当前尚未满首个验证周期`;
  }
  return `上线前向已归档 ${scored} 条已评分记录，已到期去重结算 ${settled} 条`;
}

export function formatSamePoolNote(summary: ValidationSummary | null): string {
  const sp = summary?.samePoolEmpirical ?? SAME_POOL_EMPIRICAL;
  const tag = sp.fromSnapshot ? `截至 ${sp.cutoff}` : `冻结快照 ${sp.cutoff}`;
  return `同池 ${sp.samples12m} 个 12M 扩展窗口样本（${tag}），低 PE 高分组中位收益 ${fmtStatPct(sp.lowPeMedian, true)}（胜率 ${fmtStatPct(sp.lowPePosRate)}）vs 中位估值组 ${fmtStatPct(sp.midPeMedian, true)}`;
}
