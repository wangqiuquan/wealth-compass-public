import type { MasterStylePref, NewsItem, SmcPrefs, UserState, WatchItem } from './types';
import { computeStreak, todayDateKey } from './format';

const KEY = 'wealth_compass_state_v1';

export const DEFAULT_SMC_PREFS: SmcPrefs = {
  enabled: true,
  swingLength: 50,
  internalLength: 5,
  showSwingStructure: true,
  showInternalStructure: false,
  showSwingOB: true,
  showInternalOB: false,
  maxOBCount: 5,
  showFVG: true,
  showEQHL: false,
  showZones: false,
};

export const DEFAULT_WATCHLIST: WatchItem[] = [
  { code: '600519', name: '贵州茅台', secid: '1.600519', exch: 'SH', isEtf: false },
  { code: '300750', name: '宁德时代', secid: '0.300750', exch: 'SZ', isEtf: false },
  { code: '600900', name: '长江电力', secid: '1.600900', exch: 'SH', isEtf: false },
  { code: '600036', name: '招商银行', secid: '1.600036', exch: 'SH', isEtf: false },
  { code: '510300', name: '沪深300ETF华泰柏瑞', secid: '1.510300', exch: 'SH', isEtf: true },
  { code: '510880', name: '红利ETF', secid: '1.510880', exch: 'SH', isEtf: true },
  { code: '159915', name: '创业板ETF', secid: '0.159915', exch: 'SZ', isEtf: true },
];

const DEFAULT_STATE: UserState = {
  readNewsIds: [],
  favNewsIds: [],
  notesById: {},
  bookStatus: {},
  doneSteps: [],
  favStocks: [],
  streakDates: [],
  customClips: [],
  chartWatchlist: DEFAULT_WATCHLIST,
  chartDark: false,
  proDark: true,
  proDrawings: {},
  proCostLines: {},
  proSmcConfig: DEFAULT_SMC_PREFS,
  masterStylePref: 'balanced',
};

const VALID_MASTER_STYLES = new Set<MasterStylePref>(['balanced', 'value', 'growth', 'momentum']);

export function loadUserState(): UserState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_STATE;
    const p = JSON.parse(raw) as Partial<UserState>;
    const wl = Array.isArray(p.chartWatchlist)
      ? p.chartWatchlist.filter(
          (w): w is WatchItem =>
            Boolean(w && typeof w.code === 'string' && typeof w.secid === 'string' && (w.exch === 'SH' || w.exch === 'SZ')),
        )
      : DEFAULT_WATCHLIST;
    return {
      readNewsIds: Array.isArray(p.readNewsIds) ? p.readNewsIds : [],
      favNewsIds: Array.isArray(p.favNewsIds) ? p.favNewsIds : [],
      notesById: p.notesById && typeof p.notesById === 'object' ? p.notesById : {},
      bookStatus: p.bookStatus && typeof p.bookStatus === 'object' ? p.bookStatus : {},
      doneSteps: Array.isArray(p.doneSteps) ? p.doneSteps : [],
      favStocks: Array.isArray(p.favStocks) ? p.favStocks : [],
      streakDates: Array.isArray(p.streakDates) ? p.streakDates.filter((x) => typeof x === 'string') : [],
      customClips: Array.isArray(p.customClips) ? p.customClips : [],
      chartWatchlist: wl.length > 0 ? wl : DEFAULT_WATCHLIST,
      chartDark: Boolean(p.chartDark),
      proDark: p.proDark !== undefined ? Boolean(p.proDark) : true,
      proDrawings: p.proDrawings && typeof p.proDrawings === 'object' ? p.proDrawings : {},
      proCostLines: p.proCostLines && typeof p.proCostLines === 'object' ? p.proCostLines : {},
      proSmcConfig: p.proSmcConfig && typeof p.proSmcConfig === 'object' ? { ...DEFAULT_SMC_PREFS, ...p.proSmcConfig } : DEFAULT_SMC_PREFS,
      masterStylePref: p.masterStylePref && VALID_MASTER_STYLES.has(p.masterStylePref) ? p.masterStylePref : 'balanced',
    };
  } catch {
    return DEFAULT_STATE;
  }
}

export function saveUserState(s: UserState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // ignore quota errors
  }
}

export function markStreakToday(dates: string[]): string[] {
  const today = todayDateKey();
  if (dates.includes(today)) return dates;
  return [...dates, today].sort().slice(-180);
}

export function exportNotesMarkdown(items: NewsItem[], state: UserState): string {
  const streak = computeStreak(state.streakDates);
  const lines = [
    '# 明镜理财 · 我的学习笔记与收藏',
    '',
    `> 已读 ${state.readNewsIds.length} 篇 · 收藏 ${state.favNewsIds.length} 篇 · 当前连续学习 ${streak} 天 · 个人剪藏 ${state.customClips.length} 条`,
    '',
  ];
  const merged = [...state.customClips, ...items];
  const seen = new Set<string>();
  const favSet = new Set(state.favNewsIds);
  const picked = merged.filter((it) => {
    if (seen.has(it.id)) return false;
    seen.add(it.id);
    return favSet.has(it.id) || (state.notesById[it.id] || '').trim() || it.id.startsWith('clip-');
  });

  if (!picked.length) {
    lines.push('暂无收藏、笔记或剪藏。');
  } else {
    picked.forEach((it) => {
      lines.push(`## ${it.title_zh || it.title}`);
      lines.push(`- 来源：${it.source_name}（${it.published_date}）`);
      lines.push(`- 链接：${it.url}`);
      if (state.notesById[it.id]?.trim()) {
        lines.push(`- 笔记：${state.notesById[it.id].trim()}`);
      }
      lines.push('');
    });
  }
  return lines.join('\n');
}
