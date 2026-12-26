import type { MasterStylePref, NewsItem, SavedDrawing, SmcPrefs, UserState, WatchItem } from './types';
import { computeStreak, todayDateKey } from './format';

const KEY = 'wealth_compass_state_v1';
const CLIPS_KEY = 'wealth_compass_clips_v1';
const DRAWINGS_KEY = 'wealth_compass_drawings_v1';
const BOOKS_PERSONAL_KEY = 'mingjing.books.personal.v1';

const MAX_CLIPS = 200;
const MAX_DRAWING_SYMBOLS = 100;
const MAX_DRAWINGS_PER_SYMBOL = 50;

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
const VALID_BOOK_STATUS = new Set(['want', 'reading', 'done']);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function isStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

function sanitizeNotes(v: unknown): Record<string, string> {
  if (!isPlainObject(v)) return {};
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v)) {
    if (typeof val === 'string') out[k] = val;
  }
  return out;
}

function sanitizeBookStatus(v: unknown): UserState['bookStatus'] {
  if (!isPlainObject(v)) return {};
  const out: UserState['bookStatus'] = {};
  for (const [k, val] of Object.entries(v)) {
    if (typeof val === 'string' && VALID_BOOK_STATUS.has(val)) {
      out[k] = val as UserState['bookStatus'][string];
    }
  }
  return out;
}

function sanitizeClips(v: unknown): NewsItem[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter(
      (it): it is NewsItem =>
        isPlainObject(it) && typeof it.id === 'string' && (typeof it.title === 'string' || typeof it.url === 'string'),
    )
    .slice(0, MAX_CLIPS);
}

function sanitizeDrawingsMap(v: unknown): Record<string, SavedDrawing[]> {
  if (!isPlainObject(v)) return {};
  const entries = Object.entries(v);
  const out: Record<string, SavedDrawing[]> = {};
  const trimmedEntries = entries.length > MAX_DRAWING_SYMBOLS ? entries.slice(-MAX_DRAWING_SYMBOLS) : entries;
  for (const [secid, list] of trimmedEntries) {
    if (!Array.isArray(list)) continue;
    const valid = list
      .filter((d): d is SavedDrawing => isPlainObject(d) && typeof d.name === 'string' && Array.isArray(d.points))
      .slice(-MAX_DRAWINGS_PER_SYMBOL);
    if (valid.length > 0) out[secid] = valid;
  }
  return out;
}

function sanitizeCostLines(v: unknown): Record<string, number> {
  if (!isPlainObject(v)) return {};
  const out: Record<string, number> = {};
  for (const [secid, val] of Object.entries(v)) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) out[secid] = val;
  }
  return out;
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014
  );
}

function clampInt(v: unknown, fallback: number, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, Math.round(v)));
}

function sanitizeSmcConfig(v: unknown): SmcPrefs {
  if (!isPlainObject(v)) return DEFAULT_SMC_PREFS;
  const s = v as Partial<SmcPrefs>;
  return {
    enabled: s.enabled !== undefined ? Boolean(s.enabled) : DEFAULT_SMC_PREFS.enabled,
    swingLength: clampInt(s.swingLength, DEFAULT_SMC_PREFS.swingLength, 5, 200),
    internalLength: clampInt(s.internalLength, DEFAULT_SMC_PREFS.internalLength, 2, 50),
    showSwingStructure: s.showSwingStructure !== undefined ? Boolean(s.showSwingStructure) : DEFAULT_SMC_PREFS.showSwingStructure,
    showInternalStructure: s.showInternalStructure !== undefined ? Boolean(s.showInternalStructure) : DEFAULT_SMC_PREFS.showInternalStructure,
    showSwingOB: s.showSwingOB !== undefined ? Boolean(s.showSwingOB) : DEFAULT_SMC_PREFS.showSwingOB,
    showInternalOB: s.showInternalOB !== undefined ? Boolean(s.showInternalOB) : DEFAULT_SMC_PREFS.showInternalOB,
    maxOBCount: clampInt(s.maxOBCount, DEFAULT_SMC_PREFS.maxOBCount, 1, 20),
    showFVG: s.showFVG !== undefined ? Boolean(s.showFVG) : DEFAULT_SMC_PREFS.showFVG,
    showEQHL: s.showEQHL !== undefined ? Boolean(s.showEQHL) : DEFAULT_SMC_PREFS.showEQHL,
    showZones: s.showZones !== undefined ? Boolean(s.showZones) : DEFAULT_SMC_PREFS.showZones,
  };
}

export function loadUserState(): UserState {
  // Parse main key in its own try/catch so corruption never discards intact split keys
  let p: Record<string, unknown> = {};
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (isPlainObject(parsed)) p = parsed;
    }
  } catch {
    p = {};
  }

  // Read split keys first; fall back to legacy single-key fields for seamless migration
  let customClips: NewsItem[] = [];
  try {
    const clipsRaw = localStorage.getItem(CLIPS_KEY);
    if (clipsRaw !== null) {
      customClips = sanitizeClips(JSON.parse(clipsRaw));
    } else if (Array.isArray(p.customClips)) {
      customClips = sanitizeClips(p.customClips);
    }
  } catch {
    customClips = sanitizeClips(p.customClips);
  }

  let proDrawings: Record<string, SavedDrawing[]> = {};
  try {
    const drawingsRaw = localStorage.getItem(DRAWINGS_KEY);
    if (drawingsRaw !== null) {
      proDrawings = sanitizeDrawingsMap(JSON.parse(drawingsRaw));
    } else if (isPlainObject(p.proDrawings)) {
      proDrawings = sanitizeDrawingsMap(p.proDrawings);
    }
  } catch {
    proDrawings = sanitizeDrawingsMap(p.proDrawings);
  }

  const wl = Array.isArray(p.chartWatchlist)
    ? p.chartWatchlist.filter(
        (w): w is WatchItem =>
          isPlainObject(w) &&
          typeof w.code === 'string' &&
          typeof w.secid === 'string' &&
          (w.exch === 'SH' || w.exch === 'SZ'),
      )
    : DEFAULT_WATCHLIST;

  const styleRaw = p.masterStylePref;

  return {
    readNewsIds: isStringArray(p.readNewsIds),
    favNewsIds: isStringArray(p.favNewsIds),
    notesById: sanitizeNotes(p.notesById),
    bookStatus: sanitizeBookStatus(p.bookStatus),
    doneSteps: isStringArray(p.doneSteps),
    favStocks: isStringArray(p.favStocks),
    streakDates: isStringArray(p.streakDates),
    customClips,
    chartWatchlist: wl.length > 0 ? wl : DEFAULT_WATCHLIST,
    chartDark: Boolean(p.chartDark),
    proDark: p.proDark !== undefined ? Boolean(p.proDark) : true,
    proDrawings,
    proCostLines: sanitizeCostLines(p.proCostLines),
    proSmcConfig: sanitizeSmcConfig(p.proSmcConfig),
    masterStylePref:
      typeof styleRaw === 'string' && VALID_MASTER_STYLES.has(styleRaw as MasterStylePref)
        ? (styleRaw as MasterStylePref)
        : 'balanced',
  };
}

export function saveUserState(s: UserState): { ok: boolean; quotaExceeded: boolean } {
  let quotaExceeded = false;
  let ok = true;
  const trimmedClips = sanitizeClips(s.customClips);
  const trimmedDrawings = sanitizeDrawingsMap(s.proDrawings);
  const { customClips: _omitClips, proDrawings: _omitDrawings, ...coreState } = s;
  void _omitClips;
  void _omitDrawings;

  try {
    localStorage.setItem(KEY, JSON.stringify(coreState));
  } catch (err) {
    ok = false;
    if (isQuotaError(err)) quotaExceeded = true;
  }

  try {
    localStorage.setItem(CLIPS_KEY, JSON.stringify(trimmedClips));
  } catch (err) {
    ok = false;
    if (isQuotaError(err)) quotaExceeded = true;
  }

  try {
    localStorage.setItem(DRAWINGS_KEY, JSON.stringify(trimmedDrawings));
  } catch (err) {
    ok = false;
    if (isQuotaError(err)) quotaExceeded = true;
  }

  return { ok, quotaExceeded };
}

export function markStreakToday(dates: string[]): string[] {
  const today = todayDateKey();
  if (dates.includes(today)) return dates;
  return [...dates, today].sort().slice(-180);
}

interface BookPersonalRecord {
  status?: string;
  stars?: number;
  note?: string;
  book?: { title?: string; author?: string; isbn?: string };
}

function readBookPersonalNotes(): Record<string, BookPersonalRecord> {
  try {
    const raw = localStorage.getItem(BOOKS_PERSONAL_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return isPlainObject(parsed) ? (parsed as Record<string, BookPersonalRecord>) : {};
  } catch {
    return {};
  }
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

  // Append personal book notes / ratings from mingjing.books.personal.v1
  const bookNotes = Object.entries(readBookPersonalNotes()).filter(
    ([, rec]) =>
      isPlainObject(rec) &&
      ((typeof rec.note === 'string' && rec.note.trim().length > 0) ||
        (typeof rec.stars === 'number' && rec.stars > 0) ||
        (typeof rec.status === 'string' && rec.status.length > 0)),
  );
  if (bookNotes.length > 0) {
    const statusLabel: Record<string, string> = { want: '想读', reading: '在读', done: '已读' };
    lines.push('');
    lines.push('# 读书笔记与书架记录');
    lines.push('');
    for (const [id, rec] of bookNotes) {
      const title = rec.book?.title ? `《${rec.book.title}》` : id;
      const meta: string[] = [];
      if (rec.status && statusLabel[rec.status]) meta.push(`书架：${statusLabel[rec.status]}`);
      if (rec.stars && rec.stars > 0) meta.push(`评分：${rec.stars} 星`);
      if (rec.book?.author) meta.push(`作者：${rec.book.author}`);
      lines.push(`## ${title}`);
      if (meta.length) lines.push(`- ${meta.join(' · ')}`);
      if (rec.note?.trim()) lines.push(`- 笔记：${rec.note.trim()}`);
      lines.push('');
    }
  }

  return lines.join('\n');
}
