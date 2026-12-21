import type { NewsItem, UserState } from './types';
import { computeStreak, todayDateKey } from './format';

const KEY = 'wealth_compass_state_v1';

const DEFAULT_STATE: UserState = {
  readNewsIds: [],
  favNewsIds: [],
  notesById: {},
  bookStatus: {},
  doneSteps: [],
  favStocks: [],
  streakDates: [],
  customClips: [],
};

export function loadUserState(): UserState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_STATE;
    const p = JSON.parse(raw) as Partial<UserState>;
    return {
      readNewsIds: Array.isArray(p.readNewsIds) ? p.readNewsIds : [],
      favNewsIds: Array.isArray(p.favNewsIds) ? p.favNewsIds : [],
      notesById: p.notesById && typeof p.notesById === 'object' ? p.notesById : {},
      bookStatus: p.bookStatus && typeof p.bookStatus === 'object' ? p.bookStatus : {},
      doneSteps: Array.isArray(p.doneSteps) ? p.doneSteps : [],
      favStocks: Array.isArray(p.favStocks) ? p.favStocks : [],
      streakDates: Array.isArray(p.streakDates) ? p.streakDates.filter((x) => typeof x === 'string') : [],
      customClips: Array.isArray(p.customClips) ? p.customClips : [],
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
