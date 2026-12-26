import type {
  EtfProfileItem,
  EtfProfileSnapshot,
  LiveFuyaoNoticeDetail,
  LiveFuyaoStockIntel,
  ThsPulseSnapshot,
} from '../types';

export const FUYAO_PROXY_BASE = 'https://mingjing-fuyao-proxy.wangqiuquan.workers.dev';

const CACHE_MAX = 100;
const NEGATIVE_TTL_MS = 30_000;
const INTEL_TTL_MS = 5 * 60_000;
const ETF_TTL_MS = 10 * 60_000;
const NOTICE_TTL_MS = 30 * 60_000;
const SNAP_TTL_MS = 5 * 60_000;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

class TtlLruCache<T> {
  private map = new Map<string, CacheEntry<T>>();
  constructor(private readonly maxSize: number) {}
  get(key: string): { hit: true; value: T } | { hit: false } {
    const entry = this.map.get(key);
    if (!entry) return { hit: false };
    if (Date.now() > entry.expiresAt) {
      this.map.delete(key);
      return { hit: false };
    }
    // Refresh recency for LRU eviction
    this.map.delete(key);
    this.map.set(key, entry);
    return { hit: true, value: entry.value };
  }
  set(key: string, value: T, ttlMs: number): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, { value, expiresAt: Date.now() + ttlMs });
    while (this.map.size > this.maxSize) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }
}

let pulseCache: { value: ThsPulseSnapshot; expiresAt: number } | null = null;
let pulseInFlight: Promise<ThsPulseSnapshot | null> | null = null;
let pulseRetryAfter = 0;

let etfSnapCache: { value: Record<string, EtfProfileItem>; pctUnit: string | null; expiresAt: number } | null = null;
let etfSnapInFlight: Promise<Record<string, EtfProfileItem> | null> | null = null;
let etfSnapRetryAfter = 0;

const liveEtfCache = new TtlLruCache<EtfProfileItem | null>(CACHE_MAX);
const liveStockIntelCache = new TtlLruCache<LiveFuyaoStockIntel | null>(CACHE_MAX);
const liveNoticeDetailCache = new TtlLruCache<LiveFuyaoNoticeDetail | null>(CACHE_MAX);

const inFlightEtf = new Map<string, Promise<EtfProfileItem | null>>();
const inFlightIntel = new Map<string, Promise<LiveFuyaoStockIntel | null>>();
const inFlightNotice = new Map<string, Promise<LiveFuyaoNoticeDetail | null>>();

interface FetchResult<T> {
  data: T | null;
  status: number; // 0 = network/timeout, 200..599 = HTTP status
}

async function fetchJsonWithStatus<T>(url: string, timeoutMs = 9000): Promise<FetchResult<T>> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      cache: 'no-cache',
      signal: controller.signal,
      referrerPolicy: 'no-referrer',
    });
    if (!resp.ok) return { data: null, status: resp.status };
    const data = (await resp.json()) as T;
    return { data, status: resp.status };
  } catch {
    return { data: null, status: 0 };
  } finally {
    window.clearTimeout(timer);
  }
}

export function fetchThsPulse(): Promise<ThsPulseSnapshot | null> {
  const now = Date.now();
  if (pulseCache && now < pulseCache.expiresAt) return Promise.resolve(pulseCache.value);
  if (now < pulseRetryAfter) return Promise.resolve(null);
  if (!pulseInFlight) {
    pulseInFlight = fetchJsonWithStatus<ThsPulseSnapshot>('./data/ths-pulse.json', 8000)
      .then(({ data, status }) => {
        if (data && data.stats && data.meta?.generated_at) {
          pulseCache = { value: data, expiresAt: Date.now() + SNAP_TTL_MS };
          return data;
        }
        // Only apply a short cooldown on failures; never cache null permanently
        if (status === 404 || status >= 500 || status === 0) {
          pulseRetryAfter = Date.now() + NEGATIVE_TTL_MS;
        }
        return null;
      })
      .finally(() => {
        pulseInFlight = null;
      });
  }
  return pulseInFlight;
}

export function getEtfProfilesPctUnit(): string | null {
  return etfSnapCache?.pctUnit ?? null;
}

export function fetchEtfProfilesMap(): Promise<Record<string, EtfProfileItem> | null> {
  const now = Date.now();
  if (etfSnapCache && now < etfSnapCache.expiresAt) return Promise.resolve(etfSnapCache.value);
  if (now < etfSnapRetryAfter) return Promise.resolve(null);
  if (!etfSnapInFlight) {
    etfSnapInFlight = fetchJsonWithStatus<EtfProfileSnapshot>('./data/etf-profiles.json', 8000)
      .then(({ data, status }) => {
        if (data && data.items && typeof data.items === 'object') {
          const pctUnit = (data.meta as { pct_unit?: string } | undefined)?.pct_unit ?? null;
          etfSnapCache = { value: data.items, pctUnit, expiresAt: Date.now() + SNAP_TTL_MS };
          return data.items;
        }
        if (status === 404 || status >= 500 || status === 0) {
          etfSnapRetryAfter = Date.now() + NEGATIVE_TTL_MS;
        }
        return null;
      })
      .finally(() => {
        etfSnapInFlight = null;
      });
  }
  return etfSnapInFlight;
}

export function toThscode(code: string, exch: 'SH' | 'SZ'): string {
  return `${code}.${exch}`;
}

export function fetchLiveEtfProfile(code: string, exch: 'SH' | 'SZ'): Promise<EtfProfileItem | null> {
  const thscode = toThscode(code, exch);
  const cached = liveEtfCache.get(thscode);
  if (cached.hit) return Promise.resolve(cached.value);
  const existing = inFlightEtf.get(thscode);
  if (existing) return existing;
  const req = fetchJsonWithStatus<{ ok?: boolean; profile?: EtfProfileItem | null }>(
    `${FUYAO_PROXY_BASE}/api/etf-profile?thscode=${encodeURIComponent(thscode)}`,
    9500,
  )
    .then(({ data, status }) => {
      const profile = data && data.ok && data.profile ? data.profile : null;
      if (profile) {
        liveEtfCache.set(thscode, profile, ETF_TTL_MS);
      } else if (status === 404) {
        liveEtfCache.set(thscode, null, ETF_TTL_MS);
      } else {
        // Short negative cache for transient network / timeout / 5xx errors
        liveEtfCache.set(thscode, null, NEGATIVE_TTL_MS);
      }
      return profile;
    })
    .finally(() => {
      inFlightEtf.delete(thscode);
    });
  inFlightEtf.set(thscode, req);
  return req;
}

export function fetchLiveStockIntel(code: string, exch: 'SH' | 'SZ'): Promise<LiveFuyaoStockIntel | null> {
  const thscode = toThscode(code, exch);
  const cached = liveStockIntelCache.get(thscode);
  if (cached.hit) return Promise.resolve(cached.value);
  const existing = inFlightIntel.get(thscode);
  if (existing) return existing;
  const req = fetchJsonWithStatus<{ ok?: boolean; intel?: LiveFuyaoStockIntel | null }>(
    `${FUYAO_PROXY_BASE}/api/stock-intel?thscode=${encodeURIComponent(thscode)}`,
    9500,
  )
    .then(({ data, status }) => {
      const intel = data && data.ok && data.intel ? data.intel : null;
      if (intel) {
        liveStockIntelCache.set(thscode, intel, INTEL_TTL_MS);
      } else if (status === 404) {
        liveStockIntelCache.set(thscode, null, INTEL_TTL_MS);
      } else {
        liveStockIntelCache.set(thscode, null, NEGATIVE_TTL_MS);
      }
      return intel;
    })
    .finally(() => {
      inFlightIntel.delete(thscode);
    });
  inFlightIntel.set(thscode, req);
  return req;
}

export function fetchLiveNoticeDetail(seq: string): Promise<LiveFuyaoNoticeDetail | null> {
  const key = seq.trim();
  if (!key) return Promise.resolve(null);
  const cached = liveNoticeDetailCache.get(key);
  if (cached.hit) return Promise.resolve(cached.value);
  const existing = inFlightNotice.get(key);
  if (existing) return existing;
  const req = fetchJsonWithStatus<{ ok?: boolean; detail?: LiveFuyaoNoticeDetail | null }>(
    `${FUYAO_PROXY_BASE}/api/notice-detail?seq=${encodeURIComponent(key)}`,
    9500,
  )
    .then(({ data, status }) => {
      const detail = data && data.ok && data.detail ? data.detail : null;
      if (detail) {
        liveNoticeDetailCache.set(key, detail, NOTICE_TTL_MS);
      } else if (status === 404) {
        liveNoticeDetailCache.set(key, null, NOTICE_TTL_MS);
      } else {
        liveNoticeDetailCache.set(key, null, NEGATIVE_TTL_MS);
      }
      return detail;
    })
    .finally(() => {
      inFlightNotice.delete(key);
    });
  inFlightNotice.set(key, req);
  return req;
}
