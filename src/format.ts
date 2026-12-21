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

export function fmtPrice(v: number): string {
  if (!Number.isFinite(v)) return '—';
  if (v >= 10000) return v.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (v >= 100) return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return v.toFixed(v < 10 ? 3 : 2);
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

export function toneColor(tone: Tone): string {
  switch (tone) {
    case 'cold':
      return '#0369a1';
    case 'cool':
      return '#0f514a';
    case 'neutral':
      return '#15803d';
    case 'warm':
      return '#b45309';
    case 'hot':
      return '#b91c1c';
  }
}

export function tempColor(pct0to100: number | null | undefined): string {
  if (pct0to100 === null || pct0to100 === undefined || !Number.isFinite(pct0to100)) return '#8a9491';
  if (pct0to100 < 20) return '#0369a1';
  if (pct0to100 < 40) return '#0f514a';
  if (pct0to100 < 60) return '#15803d';
  if (pct0to100 < 80) return '#b45309';
  return '#b91c1c';
}

export function kindLabel(kind: NewsKind): string {
  switch (kind) {
    case 'video':
      return '视频';
    case 'community':
      return '社区';
    case 'essay':
      return '长文';
    case 'flash':
      return '快讯';
  }
}

export function kindIcon(kind: NewsKind): string {
  switch (kind) {
    case 'video':
      return '▶';
    case 'community':
      return '❝';
    case 'essay':
      return '§';
    case 'flash':
      return '✦';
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
      return '大师长文';
    case 'hn':
      return 'Hacker News';
    case 'wallstreetcn':
      return '华尔街见闻';
    default:
      return '精选';
  }
}

export function editorialPlateStyle(platform: NewsPlatform, kind: NewsKind): {
  bg: string;
  accent: string;
  eyebrow: string;
  monogram: string;
} {
  if (platform === 'x') {
    return {
      bg: 'linear-gradient(135deg, #161c1b 0%, #243330 60%, #102a27 100%)',
      accent: '#d4b46f',
      eyebrow: 'DISPATCH · X',
      monogram: '𝕏',
    };
  }
  if (platform === 'xueqiu') {
    return {
      bg: 'linear-gradient(135deg, #0d3b38 0%, #145852 60%, #1c6b61 100%)',
      accent: '#e2c587',
      eyebrow: 'COMMUNITY · 雪球',
      monogram: '雪',
    };
  }
  if (platform === 'hn') {
    return {
      bg: 'linear-gradient(135deg, #3b2615 0%, #6a3d17 60%, #8f531d 100%)',
      accent: '#f3d2a2',
      eyebrow: 'TECH · HN',
      monogram: 'Y',
    };
  }
  if (platform === 'wallstreetcn' || kind === 'flash') {
    return {
      bg: 'linear-gradient(135deg, #1b2838 0%, #263b52 60%, #163042 100%)',
      accent: '#d4b46f',
      eyebrow: 'WIRE · 宏观快讯',
      monogram: '电',
    };
  }
  if (platform === 'blog' || kind === 'essay') {
    return {
      bg: 'linear-gradient(135deg, #2d251b 0%, #4b3d2b 60%, #3d3121 100%)',
      accent: '#e4c785',
      eyebrow: 'ESSAY · 大师长文',
      monogram: '§',
    };
  }
  return {
    bg: 'linear-gradient(135deg, #0f514a 0%, #18645b 60%, #0a3833 100%)',
    accent: '#d4b46f',
    eyebrow: 'CURATED · 精选',
    monogram: '镜',
  };
}

export function formatTimeShort(iso: string | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace('T', ' ');
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function todayDateKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function computeStreak(dates: string[]): number {
  if (!dates.length) return 0;
  const set = new Set(dates);
  const now = new Date();
  let cur = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  if (!set.has(fmt(cur))) {
    cur.setDate(cur.getDate() - 1);
    if (!set.has(fmt(cur))) return 0;
  }
  let streak = 0;
  while (set.has(fmt(cur))) {
    streak += 1;
    cur.setDate(cur.getDate() - 1);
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
    `【明镜理财 · 今日市场简报】${globalSnap.meta.latest_date}`,
    '',
    `▸ 全球双温度计`,
    `  A股温度：${th.temperature.toFixed(1)}°（${th.regime}）· 股债收益差 ERP ${(globalSnap.erp.current * 100).toFixed(2)}%`,
    `  美股情绪：${us.score.toFixed(0)} / 100（${us.regime}）`,
  ];

  if (globalSnap.margin) {
    lines.push(
      `  两融余额：${fmtYi(globalSnap.margin.balance_yi, 0)}（近5日 ${globalSnap.margin.chg_5d_yi >= 0 ? '+' : ''}${fmtYi(globalSnap.margin.chg_5d_yi, 0)}）`,
    );
  }

  if (keyAssets.length) {
    lines.push('', `▸ 核心资产晴雨表`);
    keyAssets.forEach((a) => {
      lines.push(`  ${a.name}：${fmtPrice(a.price)}（${fmtPct(a.change_1d, 2, true)}）`);
    });
  }

  if (picks.length) {
    lines.push('', `▸ 今日降噪必看`);
    picks.forEach((it, idx) => {
      lines.push(`  ${idx + 1}. [${platformLabel(it.platform)}] ${it.title_zh || it.title}`);
    });
  }

  lines.push(
    '',
    `数据仅供科普参考，不构成投资建议。`,
    `完整版：https://wangqiuquan.github.io/wealth-compass-public/`,
  );
  return lines.join('\n');
}
