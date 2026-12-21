import type { NewsKind, NewsPlatform, Tone } from './types';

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

export function chgClass(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v) || Math.abs(v) < 1e-6) return 'flat';
  return v > 0 ? 'up' : 'down';
}

export function toneColor(tone: Tone): string {
  switch (tone) {
    case 'cold':
      return '#0284c7';
    case 'cool':
      return '#0f766e';
    case 'neutral':
      return '#16a34a';
    case 'warm':
      return '#d97706';
    case 'hot':
      return '#dc2626';
  }
}

export function tempColor(pct0to100: number | null | undefined): string {
  if (pct0to100 === null || pct0to100 === undefined || !Number.isFinite(pct0to100)) return '#94a3b8';
  if (pct0to100 < 20) return '#0284c7';
  if (pct0to100 < 40) return '#0f766e';
  if (pct0to100 < 60) return '#16a34a';
  if (pct0to100 < 80) return '#d97706';
  return '#dc2626';
}

export function kindLabel(kind: NewsKind): string {
  switch (kind) {
    case 'video':
      return '🎬 视频';
    case 'community':
      return '💬 社区';
    case 'essay':
      return '📝 专栏';
    case 'flash':
      return '⚡ 快讯';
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
      return '大师博客';
    case 'wallstreetcn':
      return '华尔街见闻';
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
