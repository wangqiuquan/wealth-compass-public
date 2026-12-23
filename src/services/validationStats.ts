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

export interface ValidationRaw {
  cutoff: string;
  rule: string;
  covered: number;
  history: number;
  tracking: number;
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
  settledForwardCount: number;
  graham12m: Lens12mStat | null;
  oneil12m: Lens12mStat | null;
}

/**
 * Verified expanding-window zero-lookahead diagnostic on the 150-stock curated pool
 * (5,424 12M samples as of 2026-12-23, unadjusted for survivorship bias).
 */
export const SAME_POOL_EMPIRICAL = {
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
} as const;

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
        const settledForwardCount = (raw.byKind || []).reduce((acc, g) => {
          const t1 = g.data.find((x) => x.months === 1);
          return acc + (t1?.count ?? 0);
        }, 0);
        return {
          cutoff: raw.cutoff,
          rule: raw.rule,
          covered: raw.covered,
          history: raw.history,
          tracking: raw.tracking,
          settledForwardCount,
          graham12m: extract12m(raw.groups || [], '格雷厄姆'),
          oneil12m: extract12m(raw.groups || [], '欧奈尔'),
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
