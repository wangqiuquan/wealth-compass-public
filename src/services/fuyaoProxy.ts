import type {
  EtfProfileItem,
  EtfProfileSnapshot,
  LiveFuyaoNoticeDetail,
  LiveFuyaoStockIntel,
  ThsPulseSnapshot,
} from '../types';

export const FUYAO_PROXY_BASE = 'https://mingjing-fuyao-proxy.wangqiuquan.workers.dev';

let pulsePromise: Promise<ThsPulseSnapshot | null> | null = null;
let etfSnapPromise: Promise<Record<string, EtfProfileItem> | null> | null = null;

const liveEtfCache = new Map<string, EtfProfileItem | null>();
const liveStockIntelCache = new Map<string, LiveFuyaoStockIntel | null>();
const liveNoticeDetailCache = new Map<string, LiveFuyaoNoticeDetail | null>();

async function fetchJsonSafe<T>(url: string, timeoutMs = 9000): Promise<T | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      cache: 'no-cache',
      signal: controller.signal,
      referrerPolicy: 'no-referrer',
    });
    if (!resp.ok) return null;
    return (await resp.json()) as T;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export function fetchThsPulse(): Promise<ThsPulseSnapshot | null> {
  if (!pulsePromise) {
    pulsePromise = fetchJsonSafe<ThsPulseSnapshot>('./data/ths-pulse.json', 8000).then((data) => {
      if (!data || !data.stats || !data.meta?.generated_at) return null;
      return data;
    });
  }
  return pulsePromise;
}

export function fetchEtfProfilesMap(): Promise<Record<string, EtfProfileItem> | null> {
  if (!etfSnapPromise) {
    etfSnapPromise = fetchJsonSafe<EtfProfileSnapshot>('./data/etf-profiles.json', 8000).then((data) => {
      if (!data || !data.items || typeof data.items !== 'object') return null;
      return data.items;
    });
  }
  return etfSnapPromise;
}

export function toThscode(code: string, exch: 'SH' | 'SZ'): string {
  return `${code}.${exch}`;
}

export async function fetchLiveEtfProfile(code: string, exch: 'SH' | 'SZ'): Promise<EtfProfileItem | null> {
  const thscode = toThscode(code, exch);
  if (liveEtfCache.has(thscode)) return liveEtfCache.get(thscode) ?? null;
  const data = await fetchJsonSafe<{ ok?: boolean; profile?: EtfProfileItem | null }>(
    `${FUYAO_PROXY_BASE}/api/etf-profile?thscode=${encodeURIComponent(thscode)}`,
    9500,
  );
  const profile = data && data.ok && data.profile ? data.profile : null;
  liveEtfCache.set(thscode, profile);
  return profile;
}

export async function fetchLiveStockIntel(code: string, exch: 'SH' | 'SZ'): Promise<LiveFuyaoStockIntel | null> {
  const thscode = toThscode(code, exch);
  if (liveStockIntelCache.has(thscode)) return liveStockIntelCache.get(thscode) ?? null;
  const data = await fetchJsonSafe<{ ok?: boolean; intel?: LiveFuyaoStockIntel | null }>(
    `${FUYAO_PROXY_BASE}/api/stock-intel?thscode=${encodeURIComponent(thscode)}`,
    9500,
  );
  const intel = data && data.ok && data.intel ? data.intel : null;
  liveStockIntelCache.set(thscode, intel);
  return intel;
}

export async function fetchLiveNoticeDetail(seq: string): Promise<LiveFuyaoNoticeDetail | null> {
  const key = seq.trim();
  if (!key) return null;
  if (liveNoticeDetailCache.has(key)) return liveNoticeDetailCache.get(key) ?? null;
  const data = await fetchJsonSafe<{ ok?: boolean; detail?: LiveFuyaoNoticeDetail | null }>(
    `${FUYAO_PROXY_BASE}/api/notice-detail?seq=${encodeURIComponent(key)}`,
    9500,
  );
  const detail = data && data.ok && data.detail ? data.detail : null;
  liveNoticeDetailCache.set(key, detail);
  return detail;
}
