export interface Env {
  HITHINK_FINANCE_API_KEY?: string;
}

interface CacheApi {
  default: Cache;
}

const FUYAO_BASE = 'https://fuyao.aicubes.cn';
const THSCODE_RE = /^\d{6}\.(SH|SZ)$/;
const SEQ_RE = /^[A-Za-z0-9_-]{1,64}$/;
const ALLOWED_LOCAL_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

function resolveAllowedOrigin(origin: string | null): string | null {
  if (!origin) return null;
  if (origin === 'https://wangqiuquan.github.io') return origin;
  if (ALLOWED_LOCAL_RE.test(origin)) return origin;
  return null;
}

function corsHeaders(allowedOrigin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
  if (allowedOrigin) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin;
  }
  return headers;
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  allowedOrigin: string | null,
  cacheControl = 'public, max-age=60',
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      ...corsHeaders(allowedOrigin),
    },
  });
}

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || typeof v === 'boolean') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).trim().replace(/,/g, '').replace(/%$/, '');
  if (!s || s === '-' || s === '--' || s === 'null') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function intOrNull(v: unknown): number | null {
  const n = numOrNull(v);
  return n === null ? null : Math.round(n);
}

const HTTP_URL_RE = /^https?:\/\//i;
const MAX_UPSTREAM_BYTES = 2_000_000;

function toPctFromDecimal(v: unknown): number | null {
  const n = numOrNull(v);
  return n === null ? null : Number((n * 100).toFixed(4));
}

function sanitizeHttpUrl(v: unknown): string {
  const s = String(v ?? '').trim();
  return HTTP_URL_RE.test(s) ? s : '';
}

function msToDate(v: unknown): string | null {
  const raw = numOrNull(v);
  if (raw === null || raw <= 0) return null;
  const ms = raw > 1e11 ? raw : raw * 1000;
  try {
    return new Date(ms + 8 * 3600_000).toISOString().slice(0, 10);
  } catch {
    return null;
  }
}

interface UpstreamResult {
  ok: boolean;
  data?: unknown;
  dailyLimited?: boolean;
  status?: number;
  error?: string;
}

async function fuyaoGet(apiKey: string, path: string, params?: Record<string, string>): Promise<UpstreamResult> {
  const url = new URL(path, FUYAO_BASE);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, v);
    }
  }
  try {
    const resp = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        'X-api-key': apiKey,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });
    const contentLen = Number(resp.headers.get('content-length') ?? '0');
    if (Number.isFinite(contentLen) && contentLen > MAX_UPSTREAM_BYTES) {
      return { ok: false, status: 502, error: 'response_too_large' };
    }
    const payload = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
    const code = payload?.code;
    const msg = String(payload?.message ?? '');
    const lower = msg.toLowerCase();
    if (lower.includes('daily_limited') || (resp.status === 429 && String(code) === '4001' && lower.includes('daily'))) {
      return { ok: false, dailyLimited: true, status: 429, error: 'daily_limited' };
    }
    if (!resp.ok || !payload || code !== 0) {
      return {
        ok: false,
        status: resp.status,
        error: resp.status === 429 ? 'rate_limited' : `upstream_${resp.status}`,
      };
    }
    return { ok: true, data: payload.data };
  } catch {
    return { ok: false, status: 502, error: 'network_error' };
  }
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function asArray(v: unknown): Record<string, unknown>[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object');
}

function normalizeEtfProfile(
  thscode: string,
  holdingsRaw: unknown,
  holdersRaw: unknown,
  degraded = false,
): Record<string, unknown> {
  const h = asRecord(holdingsRaw) ?? {};
  const rows = asArray(h.item ?? h.items).slice(0, 12);
  let reportDate: string | null = null;
  const topHoldings = rows.map((row) => {
    if (!reportDate) reportDate = msToDate(row.end_date_ms);
    const hths = String(row.thscode ?? '').trim();
    const ticker = String(row.ticker ?? (hths.includes('.') ? hths.split('.')[0] : hths)).trim();
    return {
      thscode: hths,
      ticker,
      stock_name: String(row.stock_name ?? ticker),
      hold_ratio: numOrNull(row.hold_ratio),
      asset_type: String(row.asset_type ?? '').trim(),
      position_capital: numOrNull(row.position_capital),
      position_count: numOrNull(row.position_count),
      market_value_rate_pct: toPctFromDecimal(row.security_market_value_rate_pct),
      period_increase_rate_pct: numOrNull(row.period_increase_rate_pct),
      rank: intOrNull(row.investment_rank),
    };
  });

  const hd = asRecord(holdersRaw) ?? {};
  const hdRows = asArray(hd.item ?? hd.items);
  let holders: Record<string, unknown> | null = null;
  if (hdRows.length > 0) {
    const first = hdRows[0];
    holders = {
      report_date: msToDate(first.report_date_ms),
      ins_position: numOrNull(first.ins_position),
      psnl_rate: numOrNull(first.psnl_rate),
      mgmt_staff_hold_rate: numOrNull(first.mgmt_staff_hold_rate),
      holder_amount: intOrNull(first.holder_amount),
      avg_holder_share: numOrNull(first.avg_holder_share),
      merge_scope: String(first.merge_scope ?? '').trim(),
    };
  }

  return {
    thscode,
    code: thscode.split('.')[0],
    report_date: reportDate ?? (holders ? (holders.report_date as string | null) : null),
    pct_unit: 'pct',
    total_stock_ratio_pct: numOrNull(h.total_stock_ratio_pct),
    total_bond_ratio_pct: numOrNull(h.total_bond_ratio_pct),
    total_fund_ratio_pct: numOrNull(h.total_fund_ratio_pct),
    stock_ratio_pct: numOrNull(h.stock_ratio_pct),
    turnover_rate_pct: numOrNull(h.turnover_rate_pct),
    main_industry: String(h.main_industry ?? '').trim(),
    concentration_ratio: toPctFromDecimal(h.concentration_ratio),
    top_holdings: topHoldings,
    holders,
    fetched_at: new Date().toISOString(),
    degraded,
  };
}

function normalizeStockIntel(thscode: string, anomRaw: unknown, noticeRaw: unknown, degraded: boolean): Record<string, unknown> {
  const anomObj = asRecord(anomRaw);
  const anomList = anomObj ? asArray(anomObj.item ?? anomObj.items) : asArray(anomRaw);
  const firstAnom = anomList[0] ?? (anomObj && (anomObj.analysis_content || anomObj.tag_name) ? anomObj : null);
  const anomaly = firstAnom
    ? {
        thscode: String(firstAnom.thscode ?? thscode),
        stock_name: String(firstAnom.stock_name ?? ''),
        tag_name: String(firstAnom.tag_name ?? '').trim(),
        analysis_content: String(firstAnom.analysis_content ?? '').trim(),
        keyword_list: Array.isArray(firstAnom.keyword_list)
          ? firstAnom.keyword_list.map((x) => String(x).trim()).filter(Boolean).slice(0, 6)
          : [],
      }
    : null;

  const nObj = asRecord(noticeRaw);
  const nList = nObj ? asArray(nObj.items ?? nObj.item) : [];
  const notices = nList.slice(0, 6).map((n) => ({
    seq: String(n.seq ?? '').trim(),
    title: String(n.title ?? '').trim(),
    date: String(n.date ?? '').trim(),
    time: String(n.time ?? '').trim(),
    type: String(n.type ?? '').trim(),
    pc_url: sanitizeHttpUrl(n.pc_url),
    note_type: String(n.note_type ?? '').trim(),
  })).filter((n) => n.seq || n.title);

  return {
    thscode,
    anomaly,
    notices,
    fetched_at: new Date().toISOString(),
    degraded,
  };
}

function normalizeNoticeDetail(seq: string, raw: unknown): Record<string, unknown> | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  const content = String(obj.content ?? obj.text ?? obj.body ?? '').trim();
  const summary = String(obj.summary ?? obj.abstract ?? '').trim();
  const aiSummary = String(
    obj.ai_summary ?? obj.interpretation ?? obj.monthly_report_interpretation ?? '',
  ).trim();
  return {
    seq,
    title: String(obj.title ?? '').trim(),
    content: content.slice(0, 6000),
    summary: summary.slice(0, 1200),
    ai_summary: aiSummary.slice(0, 1200),
    date: String(obj.date ?? '').trim(),
    pc_url: sanitizeHttpUrl(obj.pc_url),
  };
}

async function handleWithCache(
  canonicalCacheUrl: string,
  ctx: ExecutionContext,
  ttlSec: number,
  allowedOrigin: string | null,
  producer: () => Promise<{ body: Record<string, unknown>; status: number; ttlOverride?: number }>,
): Promise<Response> {
  const cache = (caches as unknown as CacheApi).default;
  const cacheKey = new Request(canonicalCacheUrl, { method: 'GET' });
  const hit = await cache.match(cacheKey);
  if (hit) {
    const out = new Response(hit.body, hit);
    const cors = corsHeaders(allowedOrigin);
    for (const [k, v] of Object.entries(cors)) {
      out.headers.set(k, v);
    }
    out.headers.set('X-Cache', 'HIT');
    return out;
  }

  const produced = await producer();
  const ttl = produced.ttlOverride ?? ttlSec;
  const resp = jsonResponse(produced.body, produced.status, allowedOrigin, `public, max-age=${ttl}`);
  resp.headers.set('X-Cache', 'MISS');

  if (ttl > 0 && produced.status < 500) {
    const toStore = resp.clone();
    toStore.headers.delete('Access-Control-Allow-Origin');
    ctx.waitUntil(cache.put(cacheKey, toStore));
  }
  return resp;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const allowedOrigin = resolveAllowedOrigin(origin);

    if (request.method === 'OPTIONS') {
      if (origin && !allowedOrigin) {
        return new Response(null, { status: 403 });
      }
      return new Response(null, { status: 204, headers: corsHeaders(allowedOrigin) });
    }

    if (request.method !== 'GET') {
      return jsonResponse({ ok: false, error: 'method_not_allowed' }, 405, allowedOrigin, 'no-store');
    }

    if (url.pathname === '/health') {
      if (origin && !allowedOrigin) {
        return jsonResponse({ ok: false, error: 'origin_forbidden' }, 403, null, 'no-store');
      }
      return jsonResponse(
        {
          ok: true,
          service: 'mingjing-fuyao-proxy',
          configured: Boolean(env.HITHINK_FINANCE_API_KEY && env.HITHINK_FINANCE_API_KEY.trim()),
        },
        200,
        allowedOrigin,
        'no-store',
      );
    }

    // All /api/* data endpoints strictly require an allowlisted browser Origin
    if (!allowedOrigin) {
      return jsonResponse({ ok: false, error: 'origin_forbidden' }, 403, null, 'no-store');
    }

    const apiKey = (env.HITHINK_FINANCE_API_KEY ?? '').trim();
    if (!apiKey) {
      return jsonResponse({ ok: false, error: 'key_not_configured' }, 503, allowedOrigin, 'no-store');
    }

    if (url.pathname === '/api/stock-intel') {
      const thscode = (url.searchParams.get('thscode') ?? '').trim().toUpperCase();
      if (!THSCODE_RE.test(thscode)) {
        return jsonResponse({ ok: false, error: 'invalid_thscode' }, 400, allowedOrigin, 'no-store');
      }
      const cacheUrl = `${url.origin}${url.pathname}?thscode=${encodeURIComponent(thscode)}`;
      return handleWithCache(cacheUrl, ctx, 180, allowedOrigin, async () => {
        const [anomRes, noticeRes] = await Promise.all([
          fuyaoGet(apiKey, '/api/a-share/special-data/anomaly-analysis-stock', { thscodes: thscode }),
          fuyaoGet(apiKey, '/api/news/notice/list', { thscode, ctime: '0', limit: '6', classify: 'all' }),
        ]);
        if (anomRes.dailyLimited || noticeRes.dailyLimited) {
          console.log(JSON.stringify({ event: 'daily_limited', route: 'stock-intel', thscode }));
          return { body: { ok: false, error: 'daily_limited' }, status: 429, ttlOverride: 120 };
        }
        if (!anomRes.ok && !noticeRes.ok) {
          return { body: { ok: false, error: anomRes.error ?? noticeRes.error ?? 'upstream_failed' }, status: 502, ttlOverride: 30 };
        }
        const degraded = !anomRes.ok || !noticeRes.ok;
        return {
          body: {
            ok: true,
            intel: normalizeStockIntel(thscode, anomRes.ok ? anomRes.data : null, noticeRes.ok ? noticeRes.data : null, degraded),
          },
          status: 200,
          ttlOverride: degraded ? 60 : undefined,
        };
      });
    }

    if (url.pathname === '/api/notice-detail') {
      const seq = (url.searchParams.get('seq') ?? '').trim();
      if (!SEQ_RE.test(seq)) {
        return jsonResponse({ ok: false, error: 'invalid_seq' }, 400, allowedOrigin, 'no-store');
      }
      const cacheUrl = `${url.origin}${url.pathname}?seq=${encodeURIComponent(seq)}`;
      return handleWithCache(cacheUrl, ctx, 1800, allowedOrigin, async () => {
        const res = await fuyaoGet(apiKey, '/api/news/notice/detail', { seq });
        if (res.dailyLimited) {
          console.log(JSON.stringify({ event: 'daily_limited', route: 'notice-detail', seq }));
          return { body: { ok: false, error: 'daily_limited' }, status: 429, ttlOverride: 120 };
        }
        if (!res.ok) {
          return { body: { ok: false, error: res.error ?? 'upstream_failed' }, status: 502, ttlOverride: 30 };
        }
        return { body: { ok: true, detail: normalizeNoticeDetail(seq, res.data) }, status: 200 };
      });
    }

    if (url.pathname === '/api/etf-profile') {
      const thscode = (url.searchParams.get('thscode') ?? '').trim().toUpperCase();
      if (!THSCODE_RE.test(thscode)) {
        return jsonResponse({ ok: false, error: 'invalid_thscode' }, 400, allowedOrigin, 'no-store');
      }
      const cacheUrl = `${url.origin}${url.pathname}?thscode=${encodeURIComponent(thscode)}`;
      return handleWithCache(cacheUrl, ctx, 21600, allowedOrigin, async () => {
        const [holdingsRes, holdersRes] = await Promise.all([
          fuyaoGet(apiKey, '/api/fund/portfolio/holdings', { thscode }),
          fuyaoGet(apiKey, '/api/fund/holders/detail', { thscode }),
        ]);
        if (holdingsRes.dailyLimited || holdersRes.dailyLimited) {
          console.log(JSON.stringify({ event: 'daily_limited', route: 'etf-profile', thscode }));
          return { body: { ok: false, error: 'daily_limited' }, status: 429, ttlOverride: 120 };
        }
        if (!holdingsRes.ok && !holdersRes.ok) {
          return { body: { ok: false, error: holdingsRes.error ?? holdersRes.error ?? 'upstream_failed' }, status: 502, ttlOverride: 30 };
        }
        const degraded = !holdingsRes.ok || !holdersRes.ok;
        return {
          body: {
            ok: true,
            profile: normalizeEtfProfile(
              thscode,
              holdingsRes.ok ? holdingsRes.data : null,
              holdersRes.ok ? holdersRes.data : null,
              degraded,
            ),
          },
          status: 200,
          ttlOverride: degraded ? 60 : undefined,
        };
      });
    }

    return jsonResponse({ ok: false, error: 'not_found' }, 404, allowedOrigin, 'no-store');
  },
} satisfies ExportedHandler<Env>;
