import type { NewsItem, UserState } from './types';

const KEY = 'wealth_compass_state_v1';

const DEFAULT_STATE: UserState = {
  readNewsIds: [],
  favNewsIds: [],
  notesById: {},
  bookStatus: {},
  doneSteps: [],
  favStocks: [],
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

export function exportNotesMarkdown(items: NewsItem[], state: UserState): string {
  const lines = ['# 明镜理财 · 我的学习笔记与收藏', ''];
  const favSet = new Set(state.favNewsIds);
  const picked = items.filter((it) => favSet.has(it.id) || (state.notesById[it.id] || '').trim());
  if (!picked.length) {
    lines.push('暂无收藏或笔记。');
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
