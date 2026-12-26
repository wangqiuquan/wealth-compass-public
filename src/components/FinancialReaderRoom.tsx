import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  FinancialStatementBundle,
  GlobalSnapshot,
  OrgAccountingType,
  WatchItem,
} from '../types';
import { inferSecid, searchAShareAndEtf, type SearchCandidate } from '../services/eastmoney';
import { loadFinancialStatements } from '../services/financialReader';
import {
  narrateFinancials,
  type FormulaTrace,
  type MetricReadItem,
  type NarrationTone,
  type ReconcileCheck,
  type SankeyLink,
  type SankeyNode,
} from '../services/financialNarrator';
import {
  IncomeSankeySvg,
  type SankeyLinkData,
  type SankeyNodeData,
  type SankeyTone,
  type WaterfallStepData,
} from './IncomeSankeySvg';

export interface ReportTarget {
  code: string;
  exch: 'SH' | 'SZ' | 'HK';
  name?: string;
}

interface Props {
  initialTarget: ReportTarget | null;
  globalSnap: GlobalSnapshot | null;
  onOpenChart?: (item: WatchItem) => void;
  onOpenProChart?: (item: WatchItem) => void;
  onOpenStocks?: () => void;
  onSelectTarget?: (target: ReportTarget) => void;
}

const PRESETS: (ReportTarget & { tag: string })[] = [
  { code: '600519', exch: 'SH', name: '贵州茅台', tag: '奶牛/财务公司' },
  { code: '300750', exch: 'SZ', name: '宁德时代', tag: '扩张/高研发' },
  { code: '002714', exch: 'SZ', name: '牧原股份', tag: '周期/瀑布图' },
  { code: '600036', exch: 'SH', name: '招商银行', tag: '银行模板' },
  { code: '000333', exch: 'SZ', name: '美的集团', tag: '高商誉/家电' },
  { code: '601318', exch: 'SH', name: '中国平安', tag: '保险模板' },
  { code: '600030', exch: 'SH', name: '中信证券', tag: '券商模板' },
];

const DEFAULT_TARGET: ReportTarget = { code: '600519', exch: 'SH', name: '贵州茅台' };

const STEP_ANCHORS = [
  { id: 'fin-step-0', label: '0 · 定性' },
  { id: 'fin-step-1', label: '1 · 利润表' },
  { id: 'fin-step-2', label: '2 · 资产负债表' },
  { id: 'fin-step-3', label: '3 · 现金流与肖像' },
  { id: 'fin-step-4', label: '4 · 三表勾稽与排雷' },
  { id: 'fin-step-5', label: '5 · 5年趋势' },
] as const;

const ORG_TYPE_BADGE: Record<OrgAccountingType, string> = {
  general: '非金融通用企业',
  bank: '银行专属报表',
  insurance: '保险专属报表',
  securities: '券商专属报表',
};

const SOURCE_LABELS: Record<FinancialStatementBundle['source'], string> = {
  snapshot: '站内快照',
  live_eastmoney: '东财 F10 实时',
  live_hk: '港股 F10 实时',
  fuyao_fallback: '同花顺扶摇备源快照',
};

const CROSS_CHECK_META: Record<
  NonNullable<FinancialStatementBundle['crossCheck']>['status'],
  { label: string; className: string }
> = {
  matched: { label: '同花顺扶摇核验一致', className: 'signal-tag tone-low' },
  minor_diff: { label: '同花顺复核轻微差异', className: 'signal-tag tone-warn' },
  mismatch: { label: '同花顺复核存在差异', className: 'signal-tag tone-high' },
};

function mapToneToSignalClass(tone: NarrationTone): string {
  if (tone === 'good') return 'tone-low';
  if (tone === 'warn') return 'tone-warn';
  if (tone === 'bad') return 'tone-high';
  return 'tone-mid';
}

function mapLightToCardClass(light: ReconcileCheck['light']): string {
  if (light === 'green') return 'status-ok tone-good';
  if (light === 'yellow') return 'status-warn tone-warn';
  return 'status-bad tone-bad';
}

function mapLightLabel(light: ReconcileCheck['light']): string {
  if (light === 'green') return '一致';
  if (light === 'yellow') return '留意';
  return '警示';
}

function mapSankeyTone(tone: SankeyNode['tone'] | SankeyLink['tone']): SankeyTone {
  if (tone === 'revenue') return 'ink';
  if (tone === 'profit') return 'profit';
  if (tone === 'tax' || tone === 'neutral') return 'accent';
  return 'muted';
}

function fmtYi(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  if (abs >= 10000) return `${(v / 10000).toFixed(2)}万亿`;
  if (abs >= 100) return `${v.toFixed(1)}亿`;
  return `${v.toFixed(2)}亿`;
}

function fmtPctText(v: number | null | undefined, digits = 1, signed = false): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const prefix = signed && v > 0 ? '+' : '';
  return `${prefix}${v.toFixed(digits)}%`;
}

function toWatchItem(target: ReportTarget, resolvedName?: string): WatchItem {
  const isHk = target.exch === 'HK';
  const secid = isHk
    ? `116.${target.code}`
    : `${target.exch === 'SH' ? '1' : '0'}.${target.code}`;
  return {
    code: target.code,
    name: resolvedName || target.name || target.code,
    secid,
    exch: target.exch === 'SH' ? 'SH' : 'SZ',
    isEtf: false,
  };
}

function FormulaDetails({ trace }: { trace: FormulaTrace }) {
  return (
    <details className="fin-formula-details">
      <summary>公式与原始科目出处</summary>
      <div>
        <div><strong>公式：</strong>{trace.formula}</div>
        <div>
          <strong>分子：</strong>{trace.numeratorLabel} = {trace.numeratorValue}
        </div>
        <div>
          <strong>分母：</strong>{trace.denominatorLabel} = {trace.denominatorValue}
        </div>
        <div><strong>出处：</strong>{trace.sourceTable}</div>
        {trace.note && <div><strong>备注：</strong>{trace.note}</div>}
      </div>
    </details>
  );
}

function MetricCard({ item }: { item: MetricReadItem }) {
  return (
    <article
      style={{
        background: 'var(--surface)',
        border: '1px solid var(--rule)',
        borderRadius: 2,
        padding: '12px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        minWidth: 0,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12.5, color: 'var(--muted)', fontWeight: 600 }}>{item.label}</span>
        <span className={`signal-tag ${mapToneToSignalClass(item.tone)}`}>{item.badge}</span>
      </div>
      <div className="mono" style={{ fontSize: 20, fontWeight: 700, color: 'var(--ink)', lineHeight: 1.2 }}>
        {item.valueText}
      </div>
      <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.6, color: 'var(--ink-2)' }}>{item.comment}</p>
      <FormulaDetails trace={item.trace} />
    </article>
  );
}

const METRIC_GRID_STYLE: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))',
  gap: 10,
  minWidth: 0,
};

export function FinancialReaderRoom({
  initialTarget,
  globalSnap,
  onOpenChart,
  onOpenProChart,
  onOpenStocks,
  onSelectTarget,
}: Props) {
  const [target, setTarget] = useState<ReportTarget>(() => initialTarget || DEFAULT_TARGET);
  const [mode, setMode] = useState<'latest' | 'annual'>('latest');
  const [activeStep, setActiveStep] = useState<string>('fin-step-0');
  const [bundle, setBundle] = useState<FinancialStatementBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);

  // Search box state
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<(ReportTarget & { label: string })[]>([]);
  const [searching, setSearching] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);

  // Sync when parent changes initialTarget (e.g. via #report/300750 or CompaniesTab button)
  useEffect(() => {
    if (!initialTarget) return;
    setTarget((prev) =>
      prev.code === initialTarget.code && prev.exch === initialTarget.exch
        ? prev
        : initialTarget,
    );
  }, [initialTarget?.code, initialTarget?.exch, initialTarget?.name]);

  // Close search dropdown on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Load financial statements
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    loadFinancialStatements(target.code, target.exch, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setBundle(data);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const msg = err instanceof Error ? err.message : '读取财报失败，请稍后重试。';
        setError(msg);
        setBundle(null);
        setLoading(false);
      });
    return () => controller.abort();
  }, [target.code, target.exch, reloadSeq]);

  // Debounced search (local curated pool including HK + live A-share search)
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      setSearching(false);
      return;
    }
    const localHits: (ReportTarget & { label: string })[] = [];
    const seen = new Set<string>();
    const lower = q.toLowerCase();
    for (const s of globalSnap?.stocks || []) {
      if (
        s.code.includes(q) ||
        s.name.toLowerCase().includes(lower) ||
        s.sector.toLowerCase().includes(lower)
      ) {
        const exch: 'SH' | 'SZ' | 'HK' = s.exch === 'HK' ? 'HK' : s.exch === 'SH' ? 'SH' : 'SZ';
        const key = `${exch}.${s.code}`;
        if (!seen.has(key)) {
          seen.add(key);
          localHits.push({ code: s.code, exch, name: s.name, label: exch === 'HK' ? '港股' : exch });
        }
      }
    }
    if (localHits.length > 0) setResults(localHits.slice(0, 8));

    let alive = true;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const candidates: SearchCandidate[] = await searchAShareAndEtf(q);
        if (!alive) return;
        const merged = [...localHits];
        for (const c of candidates) {
          if (c.isEtf) continue;
          const key = `${c.exch}.${c.code}`;
          if (seen.has(key)) continue;
          seen.add(key);
          merged.push({ code: c.code, exch: c.exch, name: c.name, label: c.typeLabel || c.exch });
        }
        setResults(merged.slice(0, 10));
      } catch {
        if (alive) setResults(localHits.slice(0, 8));
      } finally {
        if (alive) setSearching(false);
      }
    }, 260);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [query, globalSnap?.stocks]);

  const narration = useMemo(() => {
    if (!bundle) return null;
    try {
      return narrateFinancials(bundle, mode);
    } catch {
      return null;
    }
  }, [bundle, mode]);

  const sankeyProps = useMemo(() => {
    const sk = narration?.step1.sankey;
    if (!sk) return null;
    const nodes: SankeyNodeData[] = sk.nodes.map((n) => ({
      id: n.id,
      label: n.label,
      value: n.value,
      column: n.column,
      tone: mapSankeyTone(n.tone),
    }));
    const links: SankeyLinkData[] = sk.links.map((l) => ({
      source: l.source,
      target: l.target,
      value: l.value,
      tone: mapSankeyTone(l.tone),
    }));
    const waterfall: WaterfallStepData[] = sk.waterfall.map((w) => ({
      label: w.label,
      value: w.value,
      isTotal: w.kind === 'start' || w.kind === 'end',
    }));
    return {
      periodLabel: sk.periodName,
      useWaterfallFallback: sk.useWaterfallFallback,
      revenue: sk.revenue,
      grossProfit: sk.grossProfit,
      netProfit: sk.netProfit,
      nodes,
      links,
      waterfall,
      fallbackReason: sk.fallbackReason || undefined,
    };
  }, [narration]);

  const selectStock = (next: ReportTarget) => {
    setTarget(next);
    setDropdownOpen(false);
    setQuery('');
    setResults([]);
    onSelectTarget?.(next);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = query.trim();
    if (!raw) return;
    if (results.length > 0) {
      selectStock(results[0]);
      return;
    }
    if (/^\d{5}$/.test(raw)) {
      selectStock({ code: raw, exch: 'HK', name: raw });
      return;
    }
    if (/^\d{6}$/.test(raw)) {
      const { exch } = inferSecid(raw);
      selectStock({ code: raw, exch, name: raw });
    }
  };

  const jumpStep = (id: string) => {
    setActiveStep(id);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const resolvedName =
    bundle?.name && bundle.name !== bundle.code
      ? bundle.name
      : target.name ||
        globalSnap?.stocks.find((s) => s.code === target.code)?.name ||
        target.code;

  const isAShare = target.exch === 'SH' || target.exch === 'SZ';
  const latestPreview = bundle?.previews?.[0] ?? null;

  return (
    <div className="fin-room">
      {/* Editorial Header + Search + Presets */}
      <header className="fin-room-head">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ minWidth: 0, flex: '1 1 320px' }}>
            <span className="eyebrow accent-ink">
              FINANCIAL READER ROOM · 六步老师带读财报专刊
            </span>
            <h1 style={{ fontSize: 'clamp(24px, 3vw, 32px)', marginTop: 4 }}>
              {resolvedName}{' '}
              <span className="mono" style={{ fontSize: '0.62em', color: 'var(--muted)', fontWeight: 500 }}>
                {target.code}.{target.exch}
              </span>
            </h1>
            <p style={{ marginTop: 6 }}>
              {bundle ? (
                <>
                  <span className="plain-tag" style={{ marginRight: 6 }}>{ORG_TYPE_BADGE[bundle.orgType]}</span>
                  <span>报告期 <strong className="mono">{narration?.periodName || bundle.latestReportDate}</strong></span>
                  {bundle.latestNoticeDate && (
                    <span className="mono muted-sm"> · 披露 {bundle.latestNoticeDate}</span>
                  )}
                  <span className="mono muted-sm"> · {SOURCE_LABELS[bundle.source]}</span>
                  {bundle.crossCheck && (() => {
                    const cc = bundle.crossCheck;
                    const meta = CROSS_CHECK_META[cc.status];
                    const tip = cc.diffs.length
                      ? `报告期 ${cc.reportDate} · ` +
                        cc.diffs
                          .map((d) => `${d.label}: 东财 ${d.emYi.toFixed(2)}亿 vs 扶摇 ${d.thsYi.toFixed(2)}亿 (${d.relDiffPct.toFixed(2)}%)`)
                          .join('；')
                      : `报告期 ${cc.reportDate} · 已完成同花顺扶摇交叉核验`;
                    return (
                      <span
                        className={`plain-tag ${meta.className}`}
                        style={{ marginLeft: 8, fontSize: 11 }}
                        title={tip}
                      >
                        {meta.label}
                      </span>
                    );
                  })()}
                </>
              ) : (
                '支持全市场任意 A 股实时拉取与港股核心独角兽，融合五套经典财报书方法论，点击任意指标可溯源公式与原始科目。'
              )}
            </p>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ display: 'inline-flex', border: '1px solid var(--rule-strong)', borderRadius: 2, overflow: 'hidden' }}>
              <button
                type="button"
                className={mode === 'latest' ? 'btn-ink' : 'btn-soft'}
                style={{ border: 0, borderRadius: 0 }}
                onClick={() => setMode('latest')}
              >
                最新报告期
              </button>
              <button
                type="button"
                className={mode === 'annual' ? 'btn-ink' : 'btn-soft'}
                style={{ border: 0, borderRadius: 0 }}
                onClick={() => setMode('annual')}
              >
                近5年年报
              </button>
            </div>
            {isAShare && onOpenChart && (
              <button type="button" className="btn-soft" onClick={() => onOpenChart(toWatchItem(target, resolvedName))}>
                看盘 →
              </button>
            )}
            {isAShare && onOpenProChart && (
              <button type="button" className="btn-soft" onClick={() => onOpenProChart(toWatchItem(target, resolvedName))}>
                专业看盘 →
              </button>
            )}
            {onOpenStocks && (
              <button type="button" className="btn-soft" onClick={onOpenStocks}>
                公司档案 →
              </button>
            )}
          </div>
        </div>

        {/* Search any A-share / HK stock */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginTop: 4 }}>
          <div ref={searchWrapRef} style={{ position: 'relative', flex: '1 1 260px', maxWidth: 380 }}>
            <form onSubmit={handleSearchSubmit} style={{ display: 'flex', gap: 6 }}>
              <input
                type="search"
                className="input"
                style={{ width: '100%' }}
                placeholder="搜任意 A 股 / 港股代码或简称（如 600519、比亚迪、00700）"
                value={query}
                onFocus={() => setDropdownOpen(true)}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setDropdownOpen(true);
                }}
                aria-label="搜索公司财报"
              />
              <button type="submit" className="btn-ink" style={{ flexShrink: 0 }}>
                带读
              </button>
            </form>
            {dropdownOpen && query.trim().length > 0 && (
              <div
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 4px)',
                  left: 0,
                  right: 0,
                  zIndex: 20,
                  background: 'var(--surface)',
                  border: '1px solid var(--rule-strong)',
                  borderRadius: 2,
                  maxHeight: 280,
                  overflowY: 'auto',
                }}
              >
                {searching && results.length === 0 && (
                  <div className="muted-sm" style={{ padding: '10px 12px' }}>正在检索 A 股 / 港股…</div>
                )}
                {!searching && results.length === 0 && (
                  <div className="muted-sm" style={{ padding: '10px 12px' }}>
                    未找到匹配股票，可输入 6 位 A 股或 5 位港股代码按回车直查。
                  </div>
                )}
                {results.map((r) => (
                  <button
                    key={`${r.exch}.${r.code}`}
                    type="button"
                    onClick={() => selectStock({ code: r.code, exch: r.exch, name: r.name })}
                    style={{
                      width: '100%',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '8px 12px',
                      border: 0,
                      borderBottom: '1px solid var(--rule)',
                      background: 'transparent',
                      color: 'var(--ink)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      fontSize: 13,
                    }}
                  >
                    <span>
                      <strong>{r.name}</strong>{' '}
                      <span className="mono muted-sm">{r.code}</span>
                    </span>
                    <span className="plain-tag mono">{r.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, flex: '2 1 360px' }}>
            {PRESETS.map((p) => {
              const active = target.code === p.code && target.exch === p.exch;
              return (
                <button
                  key={`${p.exch}.${p.code}`}
                  type="button"
                  className={active ? 'btn-ink' : 'btn-soft'}
                  style={{ fontSize: 12, padding: '4px 9px' }}
                  title={`${p.name} ${p.code} · ${p.tag}`}
                  onClick={() => selectStock({ code: p.code, exch: p.exch, name: p.name })}
                >
                  {p.name} <span className="mono" style={{ opacity: 0.72 }}>{p.code}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Earnings Preview Strip */}
      {latestPreview && (
        <div className="fin-preview-strip" role="status">
          <div>
            <strong>业绩预告前瞻 · {latestPreview.reportDate} · {latestPreview.predictType}</strong>
            {latestPreview.noticeDate && (
              <span className="mono muted-sm" style={{ marginLeft: 8 }}>披露 {latestPreview.noticeDate}</span>
            )}
            <div style={{ marginTop: 3 }}>
              {latestPreview.predictContent || latestPreview.changeReason}
              {(latestPreview.profitLowerYi !== null || latestPreview.profitUpperYi !== null) && (
                <span className="mono" style={{ marginLeft: 8 }}>
                  预计归母 {fmtYi(latestPreview.profitLowerYi)} ~ {fmtYi(latestPreview.profitUpperYi)}
                </span>
              )}
              {(latestPreview.chgLowerPct !== null || latestPreview.chgUpperPct !== null) && (
                <span className="mono" style={{ marginLeft: 8 }}>
                  同比 {fmtPctText(latestPreview.chgLowerPct, 1, true)} ~ {fmtPctText(latestPreview.chgUpperPct, 1, true)}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Warnings */}
      {bundle && bundle.warnings.length > 0 && (
        <div
          style={{
            border: '1px solid var(--rule)',
            borderLeft: '3px solid var(--warn)',
            background: 'var(--surface-tint)',
            padding: '8px 12px',
            fontSize: 12.5,
            lineHeight: 1.6,
            color: 'var(--ink-2)',
          }}
        >
          <strong>数据口径提示：</strong>{bundle.warnings.join('；')}
        </div>
      )}

      {/* Six-Step Anchor Nav */}
      <nav className="fin-step-nav" aria-label="六步财报带读导航">
        {STEP_ANCHORS.map((s) => (
          <button
            key={s.id}
            type="button"
            className={activeStep === s.id ? 'active' : ''}
            onClick={() => jumpStep(s.id)}
          >
            {s.label}
          </button>
        ))}
      </nav>

      {/* Loading / Error states */}
      {loading && (
        <div className="state-box">
          正在读取 {resolvedName}（{target.code}.{target.exch}）三表完整科目并生成六步讲读…
        </div>
      )}

      {!loading && error && (
        <div className="state-box" style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
          <div>{error}</div>
          <button type="button" className="btn-soft" onClick={() => setReloadSeq((n) => n + 1)}>
            重试读取
          </button>
        </div>
      )}

      {!loading && !error && bundle && narration && (
        <>
          {/* Step 0: Orientation & Industry Routing */}
          <section id="fin-step-0" className="fin-chapter">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <span className="eyebrow accent-ink">STEP 0 · 定性与行业路由</span>
                <h2>{narration.step0.title}</h2>
              </div>
              <span className="plain-tag mono">{narration.step0.orgTypeLabel} · {narration.periodName}</span>
            </div>
            <p style={{ fontSize: 15, color: 'var(--ink)', fontWeight: 500 }}>{narration.step0.lead}</p>
            {narration.step0.cautions.length > 0 && (
              <div
                style={{
                  background: 'var(--surface)',
                  border: '1px solid var(--rule)',
                  borderLeft: '3px solid var(--ink)',
                  padding: '10px 14px',
                  fontSize: 13,
                  lineHeight: 1.65,
                }}
              >
                <strong>老师先划重点：</strong>
                <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                  {narration.step0.cautions.map((c, idx) => (
                    <li key={idx}>{c}</li>
                  ))}
                </ul>
              </div>
            )}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 12.5 }}>
              <span className="muted-sm">方法论延伸阅读：</span>
              {(narration.step0.bookRefs.length > 0
                ? narration.step0.bookRefs
                : [
                    { title: '手把手教你读财报', author: '唐朝', anchor: '#books/手把手教你读财报' },
                    { title: '巴菲特致股东的信', author: '沃伦·巴菲特', anchor: '#books/巴菲特致股东的信' },
                  ]
              ).map((b) => (
                <a
                  key={b.title}
                  href={b.anchor || `#books/${encodeURIComponent(b.title)}`}
                  className="plain-tag"
                  style={{ color: 'var(--accent)', textDecoration: 'none' }}
                >
                  《{b.title}》→
                </a>
              ))}
            </div>
          </section>

          {/* Step 1: Income Statement & Sankey/Waterfall */}
          <section id="fin-step-1" className="fin-chapter">
            <div>
              <span className="eyebrow accent-ink">STEP 1 · 利润表：钱怎么赚、花哪去了</span>
              <h2>{narration.step1.headline}</h2>
              <p style={{ marginTop: 6 }}>{narration.step1.summary}</p>
            </div>

            {sankeyProps && <IncomeSankeySvg {...sankeyProps} />}

            <div style={METRIC_GRID_STYLE}>
              {narration.step1.metrics.map((m) => (
                <MetricCard key={m.key} item={m} />
              ))}
            </div>
          </section>

          {/* Step 2: Balance Sheet */}
          <section id="fin-step-2" className="fin-chapter">
            <div>
              <span className="eyebrow accent-ink">STEP 2 · 资产负债表：家底厚不厚、话语权强不强</span>
              <h2>{narration.step2.headline}</h2>
              <p style={{ marginTop: 6 }}>{narration.step2.summary}</p>
            </div>

            {/* Balance sheet quick ledger */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(170px, 100%), 1fr))',
                border: '1px solid var(--rule)',
                background: 'var(--surface)',
              }}
            >
              <div style={{ padding: '10px 12px', borderRight: '1px solid var(--rule)', borderBottom: '1px solid var(--rule)' }}>
                <div className="muted-sm" style={{ fontSize: 11.5 }}>资产属性</div>
                <strong style={{ fontSize: 15 }}>{narration.step2.assetProfile}</strong>
              </div>
              <div style={{ padding: '10px 12px', borderRight: '1px solid var(--rule)', borderBottom: '1px solid var(--rule)' }}>
                <div className="muted-sm" style={{ fontSize: 11.5 }}>广义现金</div>
                <strong className="mono" style={{ fontSize: 15 }}>{fmtYi(narration.step2.broadCashYi)}</strong>
              </div>
              <div style={{ padding: '10px 12px', borderRight: '1px solid var(--rule)', borderBottom: '1px solid var(--rule)' }}>
                <div className="muted-sm" style={{ fontSize: 11.5 }}>有息负债</div>
                <strong className="mono" style={{ fontSize: 15 }}>{fmtYi(narration.step2.interestDebtYi)}</strong>
              </div>
              <div style={{ padding: '10px 12px', borderRight: '1px solid var(--rule)', borderBottom: '1px solid var(--rule)' }}>
                <div className="muted-sm" style={{ fontSize: 11.5 }}>净现金</div>
                <strong className="mono" style={{ fontSize: 15, color: (narration.step2.netCashYi ?? 0) >= 0 ? 'var(--accent)' : 'var(--down)' }}>
                  {fmtYi(narration.step2.netCashYi)}
                </strong>
              </div>
              <div style={{ padding: '10px 12px', borderRight: '1px solid var(--rule)', borderBottom: '1px solid var(--rule)' }}>
                <div className="muted-sm" style={{ fontSize: 11.5 }}>现金短债比</div>
                <strong className="mono" style={{ fontSize: 15 }}>
                  {narration.step2.cashToShortDebt !== null ? `${narration.step2.cashToShortDebt.toFixed(2)}x` : '—'}
                </strong>
              </div>
              <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--rule)' }}>
                <div className="muted-sm" style={{ fontSize: 11.5 }}>产业链占款差</div>
                <strong className="mono" style={{ fontSize: 15 }}>{fmtYi(narration.step2.supplyChainGapYi)}</strong>
              </div>
            </div>

            {narration.step2.isCashDebtHigh && (
              <div
                style={{
                  border: '1px solid var(--rule)',
                  borderLeft: `3px solid ${narration.step2.isArbitrageLike ? 'var(--down)' : 'var(--accent)'}`,
                  background: 'var(--surface-tint)',
                  padding: '10px 14px',
                  fontSize: 13,
                  lineHeight: 1.65,
                }}
              >
                <strong>
                  {narration.step2.isArbitrageLike ? '存贷双高辨伪 · 偏向低息套利型' : '存贷双高辨伪 · 需重点核查受限资金'}
                </strong>
                ：{narration.step2.isArbitrageLike
                  ? '账面同时有大额现金与有息负债，但利息收入高于或接近利息支出，符合大型龙头利用低息信贷/票据管理现金流的特征。'
                  : '账面现金与有息负债双高，建议结合货币资金受限比例及利息收入/支出率进一步排查资金真实性。'}
              </div>
            )}

            {narration.step2.riskFlags.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {narration.step2.riskFlags.map((rf, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      gap: 8,
                      alignItems: 'baseline',
                      flexWrap: 'wrap',
                      background: 'var(--surface)',
                      border: '1px solid var(--rule)',
                      padding: '8px 12px',
                      fontSize: 12.5,
                    }}
                  >
                    <span className={`signal-tag ${mapToneToSignalClass(rf.tone)}`}>{rf.label}</span>
                    <span style={{ color: 'var(--ink-2)' }}>{rf.detail}</span>
                  </div>
                ))}
              </div>
            )}

            <div style={METRIC_GRID_STYLE}>
              {narration.step2.metrics.map((m) => (
                <MetricCard key={m.key} item={m} />
              ))}
            </div>
          </section>

          {/* Step 3: Cash Flow & 8 Portraits */}
          <section id="fin-step-3" className="fin-chapter">
            <div>
              <span className="eyebrow accent-ink">STEP 3 · 现金流量表：真金白银与 8 种企业肖像</span>
              <h2>{narration.step3.headline}</h2>
              <p style={{ marginTop: 6 }}>{narration.step3.summary}</p>
            </div>

            <div className={`fin-portrait-card ${narration.step3.portrait ? `tone-${narration.step3.portrait.tone}` : ''}`}>
              {narration.step3.portrait ? (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <span
                        className="mono"
                        style={{
                          fontSize: 18,
                          fontWeight: 700,
                          letterSpacing: '0.12em',
                          padding: '3px 10px',
                          border: '1px solid var(--ink)',
                          background: 'var(--surface-tint)',
                        }}
                      >
                        {narration.step3.portrait.pattern}
                      </span>
                      <strong style={{ fontSize: 19 }}>{narration.step3.portrait.label}</strong>
                    </div>
                    <span className={`signal-tag ${mapToneToSignalClass(narration.step3.portrait.tone)}`}>
                      经({narration.step3.portrait.ocfSign}) / 投({narration.step3.portrait.icfSign}) / 筹({narration.step3.portrait.fcfSign})
                    </span>
                  </div>
                  <p>{narration.step3.portrait.summary}</p>
                  <p className="muted-sm">
                    <strong>老师提醒：</strong>{narration.step3.portrait.watchout}
                  </p>
                </>
              ) : (
                <p className="muted-sm">本期现金流量表三大净额不全，暂无法判定 8 种现金流肖像。</p>
              )}

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(170px, 100%), 1fr))',
                  gap: 10,
                  paddingTop: 10,
                  borderTop: '1px solid var(--rule)',
                }}
              >
                <div>
                  <div className="muted-sm" style={{ fontSize: 11.5 }}>自由现金流 (OCF − Capex)</div>
                  <strong className="mono" style={{ fontSize: 16 }}>{fmtYi(narration.step3.fcfYi)}</strong>
                </div>
                <div>
                  <div className="muted-sm" style={{ fontSize: 11.5 }}>巴菲特所有者盈余</div>
                  <strong className="mono" style={{ fontSize: 16 }}>{fmtYi(narration.step3.ownerEarningsYi)}</strong>
                </div>
                <div>
                  <div className="muted-sm" style={{ fontSize: 11.5 }}>折旧与摊销（间接法）</div>
                  <strong className="mono" style={{ fontSize: 16 }}>{fmtYi(narration.step3.deprAmortYi)}</strong>
                  <div className="muted-sm" style={{ fontSize: 11 }}>{narration.step3.deprSourceNote}</div>
                </div>
                <div>
                  <div className="muted-sm" style={{ fontSize: 11.5 }}>分红占 OCF 覆盖率</div>
                  <strong className="mono" style={{ fontSize: 16 }}>
                    {fmtPctText(narration.step3.dividendCoveragePct, 1)}
                  </strong>
                </div>
              </div>
            </div>

            <div style={METRIC_GRID_STYLE}>
              {narration.step3.metrics.map((m) => (
                <MetricCard key={m.key} item={m} />
              ))}
            </div>
          </section>

          {/* Step 4: Three-Statement Reconciliation */}
          <section id="fin-step-4" className="fin-chapter">
            <div>
              <span className="eyebrow accent-ink">STEP 4 · 三表勾稽核验与排雷</span>
              <h2>{narration.step4.headline}</h2>
              <p style={{ marginTop: 6 }}>{narration.step4.summary}</p>
            </div>

            <div className="fin-reconcile-grid">
              {narration.step4.checks.map((ck) => (
                <article key={ck.id} className={`fin-reconcile-card ${mapLightToCardClass(ck.light)}`}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <strong>{ck.title}</strong>
                    <span className={`signal-tag ${ck.light === 'green' ? 'tone-low' : ck.light === 'yellow' ? 'tone-warn' : 'tone-high'}`}>
                      {mapLightLabel(ck.light)} · {ck.badge}
                    </span>
                  </div>
                  <div className="mono" style={{ fontSize: 18, fontWeight: 700, color: 'var(--ink)' }}>
                    {ck.valueText}
                  </div>
                  <p style={{ fontSize: 12.5 }}>{ck.summary}</p>
                  <FormulaDetails trace={ck.trace} />
                </article>
              ))}
            </div>
          </section>

          {/* Step 5: 5-Year Trend & Sector-Specific Insight */}
          <section id="fin-step-5" className="fin-chapter">
            <div>
              <span className="eyebrow accent-ink">STEP 5 · 行业专章与 5 年历史趋势</span>
              <h2>{narration.step5.headline}</h2>
              <p style={{ marginTop: 6 }}>{narration.step5.summary}</p>
            </div>

            {/* Sector-specific insight block (Bank / Insurance / Securities / General) */}
            {narration.step5.sectorInsight && (
              <div
                style={{
                  background: 'var(--surface)',
                  border: '1px solid var(--rule)',
                  borderLeft: '3px solid var(--accent)',
                  padding: '14px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div>
                  <span className="eyebrow">{ORG_TYPE_BADGE[narration.step5.sectorInsight.orgType]}</span>
                  <h3 style={{ marginTop: 2 }}>{narration.step5.sectorInsight.title}</h3>
                  <p className="muted-sm" style={{ marginTop: 4 }}>{narration.step5.sectorInsight.subtitle}</p>
                </div>
                {narration.step5.sectorInsight.metrics.length > 0 && (
                  <div style={METRIC_GRID_STYLE}>
                    {narration.step5.sectorInsight.metrics.map((m) => (
                      <MetricCard key={m.key} item={m} />
                    ))}
                  </div>
                )}
                {narration.step5.sectorInsight.tips.length > 0 && (
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, lineHeight: 1.65, color: 'var(--ink-2)' }}>
                    {narration.step5.sectorInsight.tips.map((tip, i) => (
                      <li key={i}>{tip}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* 5-Year Historical Trend Table */}
            <div className="fin-table-scroll">
              <table className="fin-trend-table">
                <thead>
                  <tr>
                    <th>报告期</th>
                    <th>营收</th>
                    <th>营收同比</th>
                    <th>毛利率</th>
                    <th>净利率</th>
                    <th>归母净利</th>
                    <th>扣非占比</th>
                    <th>OCF</th>
                    <th>FCF</th>
                    <th>负债率</th>
                    <th>广义现金</th>
                    <th>有息负债</th>
                  </tr>
                </thead>
                <tbody>
                  {narration.step5.trendRows.map((row) => (
                    <tr key={row.reportDate}>
                      <td>{row.periodName}</td>
                      <td>{fmtYi(row.revenueYi)}</td>
                      <td style={{ color: (row.revenueYoyPct ?? 0) >= 0 ? 'var(--accent)' : 'var(--down)' }}>
                        {fmtPctText(row.revenueYoyPct, 1, true)}
                      </td>
                      <td>{fmtPctText(row.grossMarginPct, 1)}</td>
                      <td>{fmtPctText(row.netMarginPct, 1)}</td>
                      <td style={{ color: (row.parentNetProfitYi ?? 0) < 0 ? 'var(--down)' : 'var(--ink)' }}>
                        {fmtYi(row.parentNetProfitYi)}
                      </td>
                      <td>{fmtPctText(row.deductRatioPct, 1)}</td>
                      <td>{fmtYi(row.ocfYi)}</td>
                      <td style={{ color: (row.fcfYi ?? 0) < 0 ? 'var(--down)' : 'var(--ink)' }}>
                        {fmtYi(row.fcfYi)}
                      </td>
                      <td>{fmtPctText(row.debtRatioPct, 1)}</td>
                      <td>{fmtYi(row.broadCashYi)}</td>
                      <td>{fmtYi(row.interestDebtYi)}</td>
                    </tr>
                  ))}
                  {narration.step5.trendRows.length === 0 && (
                    <tr>
                      <td colSpan={12} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                        暂无可展示的多期年报对比数据
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div
              style={{
                borderTop: '1px solid var(--rule)',
                paddingTop: 12,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 8,
                fontSize: 12.5,
              }}
            >
              <span className="muted-sm">
                数据免责声明：规则带读基于公开定期报告自动核算，仅作财报学习辅助，不构成任何买卖建议。
              </span>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <a href="#books/手把手教你读财报" style={{ color: 'var(--accent)', textDecoration: 'none' }}>
                  《手把手教你读财报》→
                </a>
                <a href="#books/巴菲特致股东的信" style={{ color: 'var(--accent)', textDecoration: 'none' }}>
                  《巴菲特致股东的信》→
                </a>
                <a href="#books/聪明的投资者" style={{ color: 'var(--accent)', textDecoration: 'none' }}>
                  《聪明的投资者》→
                </a>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
