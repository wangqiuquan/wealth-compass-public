import type { GlobalSnapshot, NewsKind, NewsPlatform, NewsSnapshot, Tone } from './types';

export function fmtPct(v: number | null | undefined, digits = 2, signed = false): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const val = v * 100;
  return `${signed && val > 0 ? '+' : ''}${val.toFixed(digits)}%`;
}

export function fmtNum(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return v.toFixed(digits);
}

export function fmtYi(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  if (Math.abs(v) >= 10000) return `${(v / 10000).toFixed(2)}万亿`;
  return `${v.toFixed(digits)}亿`;
}

export function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return /^https?:\/\//i.test(url.trim());
}

export function fmtPrice(v: number): string {
  if (!Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  if (abs >= 10000) return v.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (abs >= 100) return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return v.toFixed(abs < 10 ? 3 : 2);
}

export function fmtCompact(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v) || v <= 0) return '';
  if (v >= 10000) return `${(v / 10000).toFixed(1)}w`;
  if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
  return String(Math.round(v));
}

export function chgClass(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v) || Math.abs(v) < 1e-6) return 'flat';
  return v > 0 ? 'up' : 'down';
}

/** Restrained editorial print palette for temperature states */
export function toneColor(tone: Tone): string {
  switch (tone) {
    case 'cold':
      return '#1D4E68';
    case 'cool':
      return '#1B6B4F';
    case 'neutral':
      return '#3A3835';
    case 'warm':
      return '#9A5B13';
    case 'hot':
      return '#8C2D19';
    default:
      return '#5A554E';
  }
}

export function tempColor(pct0to100: number | null | undefined): string {
  if (pct0to100 === null || pct0to100 === undefined || !Number.isFinite(pct0to100)) return '#8F897F';
  if (pct0to100 < 20) return '#1D4E68';
  if (pct0to100 < 40) return '#1B6B4F';
  if (pct0to100 < 60) return '#5A554E';
  if (pct0to100 < 80) return '#9A5B13';
  return '#8C2D19';
}

export function kindLabel(kind: NewsKind): string {
  switch (kind) {
    case 'video':
      return '视频';
    case 'community':
      return '社区';
    case 'essay':
      return '专栏';
    case 'flash':
      return '快讯';
  }
}

export function platformLabel(p: NewsPlatform): string {
  switch (p) {
    case 'youtube':
      return 'YouTube';
    case 'xueqiu':
      return '雪球';
    case 'x':
      return 'X';
    case 'blog':
      return '专栏';
    case 'hn':
      return 'Hacker News';
    case 'wallstreetcn':
      return '华尔街见闻';
    case 'douyin':
      return '抖音';
    case 'taoguba':
      return '淘股吧';
    case 'classic':
      return '大师文库';
    default:
      return '精选';
  }
}

export function formatTimeShort(iso: string | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace('T', ' ');
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const SHANGHAI_DATE_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function todayDateKey(now: Date = new Date()): string {
  return SHANGHAI_DATE_FMT.format(now);
}

export function computeStreak(dates: string[]): number {
  if (!dates.length) return 0;
  const set = new Set(dates);
  const [y, m, d] = todayDateKey().split('-').map(Number);
  const cur = new Date(Date.UTC(y, m - 1, d));
  const fmt = (dt: Date) =>
    `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;

  if (!set.has(fmt(cur))) {
    cur.setUTCDate(cur.getUTCDate() - 1);
    if (!set.has(fmt(cur))) return 0;
  }
  let streak = 0;
  while (set.has(fmt(cur))) {
    streak += 1;
    cur.setUTCDate(cur.getUTCDate() - 1);
  }
  return streak;
}

export function buildDailyBrief(globalSnap: GlobalSnapshot, newsSnap: NewsSnapshot): string {
  const th = globalSnap.thermometer;
  const us = globalSnap.us_sentiment;
  const byId = new Map(globalSnap.global_assets.map((a) => [a.id, a]));
  const keyAssets = ['sh_comp', 'csi300', 'sp500', 'nasdaq', 'hstech', 'gold', 'us10y']
    .map((id) => byId.get(id))
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const itemMap = new Map(newsSnap.items.map((x) => [x.id, x]));
  const picks = (newsSnap.stats.today_picks || [])
    .slice(0, 3)
    .map((id) => itemMap.get(id))
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const lines: string[] = [
    `【明镜 · 今日市场简报】${globalSnap.meta.latest_date}`,
    '',
    `A股温度：${th.temperature.toFixed(1)}°（${th.regime}）· 股债收益差 ERP ${(globalSnap.erp.current * 100).toFixed(2)}%（${Math.round(globalSnap.erp.percentile * 100)}%分位）`,
    `美股情绪：${us.score.toFixed(0)} / 100（${us.regime}）`,
  ];

  if (globalSnap.margin) {
    lines.push(
      `两融余额：${fmtYi(globalSnap.margin.balance_yi, 0)}（近5日 ${globalSnap.margin.chg_5d_yi >= 0 ? '+' : ''}${fmtYi(globalSnap.margin.chg_5d_yi, 0)}）`,
    );
  }

  if (keyAssets.length) {
    lines.push('', `核心资产`);
    keyAssets.forEach((a) => {
      lines.push(`- ${a.name}：${fmtPrice(a.price)}（${fmtPct(a.change_1d, 2, true)}）`);
    });
  }

  if (picks.length) {
    lines.push('', `今日选读`);
    picks.forEach((it, idx) => {
      lines.push(`${idx + 1}. [${platformLabel(it.platform)}] ${it.title_zh || it.title}`);
    });
  }

  lines.push('', `仅供研究参考，不构成投资建议。`, `https://wangqiuquan.github.io/wealth-compass-public/`);
  return lines.join('\n');
}
