import React, { useEffect, useRef, useState } from 'react';
import type { GlobalAsset, GlobalSnapshot, NewsItem, NewsSnapshot, ThsPulseSnapshot, Tone, WatchItem } from '../types';
import {
  buildDailyBrief,
  chgClass,
  fmtCompact,
  fmtPct,
  fmtPrice,
  fmtYi,
  kindLabel,
  platformLabel,
  todayDateKey,
  toneColor,
} from '../format';
import { searchAShareAndEtf, type SearchCandidate } from '../services/eastmoney';
import type { TabKey } from '../App';

interface Props {
  globalSnap: GlobalSnapshot;
  newsSnap: NewsSnapshot;
  thsPulse?: ThsPulseSnapshot | null;
  onOpenNews: (item: NewsItem) => void;
  onJump: (tab: TabKey) => void;
  onOpenChart?: (item: WatchItem) => void;
  onOpenProChart?: (item: WatchItem) => void;
  onToast: (msg: string) => void;
}

/** Plan D + A fusion: Howard Marks dynamic SVG Market Cycle Pendulum */
function MarketPendulumSvg({
  value,
  regime,
  tone,
}: {
  value: number;
  regime: string;
  tone: Tone;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  // Pivot centered at top (160, 26), arc radius 116; 0 -> left (-60°), 50 -> down (0°), 100 -> right (+60°)
  const cx = 160;
  const cy = 26;
  const r = 104;
  const angleDeg = (clamped - 50) * 1.18;
  const rad = ((90 - angleDeg) * Math.PI) / 180;
  const bobX = cx + r * Math.cos(rad);
  const bobY = cy + r * Math.sin(rad);
  const accent = toneColor(tone);

  const arcPt = (pct: number, radius = r) => {
    const a = ((90 - (pct - 50) * 1.18) * Math.PI) / 180;
    return [cx + radius * Math.cos(a), cy + radius * Math.sin(a)] as const;
  };

  const makeSeg = (p0: number, p1: number, color: string) => {
    const [x0, y0] = arcPt(p0);
    const [x1, y1] = arcPt(p1);
    return (
      <path
        key={`${p0}-${p1}`}
        d={`M ${x0.toFixed(1)} ${y0.toFixed(1)} A ${r} ${r} 0 0 0 ${x1.toFixed(1)} ${y1.toFixed(1)}`}
        fill="none"
        stroke={color}
        strokeWidth="4"
      />
    );
  };

  return (
    <div className="pendulum-wrap">
      <svg viewBox="0 0 320 156" className="pendulum-svg" role="img" aria-label={`市场周期摆锤 ${clamped.toFixed(1)}° ${regime}`}>
        {/* Subtle outer compass ring */}
        <path
          d={`M ${arcPt(0, r + 12)[0].toFixed(1)} ${arcPt(0, r + 12)[1].toFixed(1)} A ${r + 12} ${r + 12} 0 0 0 ${arcPt(100, r + 12)[0].toFixed(1)} ${arcPt(100, r + 12)[1].toFixed(1)}`}
          fill="none"
          stroke="#DDD6C9"
          strokeWidth="1"
          strokeDasharray="2 3"
        />
        {/* 5 low-saturation editorial segments */}
        {makeSeg(0, 20, '#1D4E68')}
        {makeSeg(20, 40, '#1B6B4F')}
        {makeSeg(40, 60, '#B8B0A2')}
        {makeSeg(60, 80, '#9A5B13')}
        {makeSeg(80, 100, '#8C2D19')}

        {/* Equilibrium vertical axis */}
        <line x1={cx} y1={cy} x2={cx} y2={cy + r + 10} stroke="#CFC7B8" strokeWidth="1" strokeDasharray="3 3" />

        {/* Pendulum ticks */}
        {[0, 25, 50, 75, 100].map((t) => {
          const [tx0, ty0] = arcPt(t, r - 6);
          const [tx1, ty1] = arcPt(t, r + 7);
          return <line key={t} x1={tx0} y1={ty0} x2={tx1} y2={ty1} stroke="#767168" strokeWidth={t === 50 ? 1.5 : 1} />;
        })}

        {/* Pendulum rod */}
        <line x1={cx} y1={cy} x2={bobX.toFixed(1)} y2={bobY.toFixed(1)} stroke="#141413" strokeWidth="1.6" />
        {/* Top pivot */}
        <circle cx={cx} cy={cy} r="4.5" fill="#141413" />
        <circle cx={cx} cy={cy} r="1.8" fill="#FAF8F4" />
        {/* Moving bob */}
        <circle cx={bobX.toFixed(1)} cy={bobY.toFixed(1)} r="9.5" fill="#FAF8F4" stroke={accent} strokeWidth="2.4" />
        <circle cx={bobX.toFixed(1)} cy={bobY.toFixed(1)} r="3.6" fill={accent} />

        {/* Edge labels */}
        <text x={arcPt(0, r + 18)[0]} y={arcPt(0, r + 18)[1] + 4} textAnchor="end" fontSize="10" fill="#1D4E68" fontFamily="ui-monospace, monospace">
          极寒 0°
        </text>
        <text x={cx} y={cy + r + 24} textAnchor="middle" fontSize="10" fill="#767168" fontFamily="ui-monospace, monospace">
          均衡中枢 50°
        </text>
        <text x={arcPt(100, r + 18)[0]} y={arcPt(100, r + 18)[1] + 4} textAnchor="start" fontSize="10" fill="#8C2D19" fontFamily="ui-monospace, monospace">
          100° 过热
        </text>
      </svg>
    </div>
  );
}

/** Mini ERP Equity-vs-Bond trend SVG */
function HeroErpMini({ erp }: { erp: GlobalSnapshot['erp'] }) {
  const pts = (erp.series || []).slice(-90);
  if (pts.length < 2) return null;
  const vals = pts.map((p) => p.erp * 100);
  const meanV = (erp.mean ?? 0) * 100;
  const minV = Math.min(...vals, meanV) - 0.3;
  const maxV = Math.max(...vals, meanV) + 0.3;
  const span = Math.max(0.5, maxV - minV);
  const W = 320;
  const H = 64;
  const padX = 4;
  const padY = 8;
  const xOf = (i: number) => padX + (i / (pts.length - 1)) * (W - padX * 2);
  const yOf = (v: number) => padY + ((maxV - v) / span) * (H - padY * 2);
  const d = vals.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`).join(' ');
  const lastX = xOf(pts.length - 1);
  const lastY = yOf(vals[vals.length - 1]);
  const meanY = yOf(meanV);
  const area = `${d} L ${lastX.toFixed(1)} ${H - padY} L ${xOf(0).toFixed(1)} ${H - padY} Z`;

  return (
    <div className="hero-erp-mini">
      <div className="hero-cockpit-subhead">
        <span>沪深300 股债性价比 ERP</span>
        <span className="mono">
          <strong className="accent-ink">{(erp.current * 100).toFixed(2)}%</strong> · {Math.round(erp.percentile * 100)}% 分位
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="hero-erp-svg" aria-hidden="true">
        <path d={area} fill="rgba(20, 20, 19, 0.05)" />
        <line x1={padX} y1={meanY.toFixed(1)} x2={W - padX} y2={meanY.toFixed(1)} stroke="#B8B0A2" strokeDasharray="3 3" strokeWidth="1" />
        <path d={d} fill="none" stroke="#141413" strokeWidth="1.5" strokeLinejoin="round" />
        <circle cx={lastX.toFixed(1)} cy={lastY.toFixed(1)} r="3.4" fill="#8C2D19" stroke="#FAF8F4" strokeWidth="1.4" />
      </svg>
    </div>
  );
}

/** Swiss-watch architectural horizontal thermometer ledger (zero rainbow arcs) */
function LinearThermometer({
  value,
  tone,
  eyebrow,
  title,
  regime,
  summary,
  metrics,
}: {
  value: number;
  tone: Tone;
  eyebrow: string;
  title: string;
  regime: string;
  summary: string;
  metrics: { label: string; value: string }[];
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const color = toneColor(tone);
  return (
    <div className="thermo-ledger">
      <div className="thermo-ledger-head">
        <span className="eyebrow">{eyebrow}</span>
        <span className="thermo-status" style={{ color, borderColor: color }}>
          {regime}
        </span>
      </div>
      <div className="thermo-reading-row">
        <span className="thermo-num" style={{ color }}>
          {clamped.toFixed(1)}
          <span className="thermo-unit">°</span>
        </span>
        <span className="thermo-title">{title}</span>
      </div>

      {/* Architectural 3px linear scale */}
      <div className="scale-wrap" role="img" aria-label={`${title} ${clamped.toFixed(1)} ${regime}`}>
        <div className="scale-track">
          <div className="scale-seg" style={{ background: '#1D4E68' }} />
          <div className="scale-seg" style={{ background: '#1B6B4F' }} />
          <div className="scale-seg" style={{ background: '#B8B0A2' }} />
          <div className="scale-seg" style={{ background: '#9A5B13' }} />
          <div className="scale-seg" style={{ background: '#8C2D19' }} />
          <div className="scale-marker" style={{ left: `${clamped}%` }} />
        </div>
        <div className="scale-ticks mono">
          <span>0 极寒</span>
          <span>20</span>
          <span>40</span>
          <span>60</span>
          <span>80</span>
          <span>100 过热</span>
        </div>
      </div>

      <p className="thermo-summary">{summary}</p>

      <div className="thermo-metrics">
        {metrics.map((m) => (
          <div key={m.label} className="thermo-metric-cell">
            <span>{m.label}</span>
            <strong className="mono">{m.value}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

function Sparkline({ pts, up }: { pts: number[]; up: boolean }) {
  if (pts.length < 2) return null;
  const W = 56;
  const H = 18;
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const span = Math.max(1e-6, max - min);
  const d = pts
    .map((v, i) => `${((i / (pts.length - 1)) * W).toFixed(1)},${(2 + ((max - v) / span) * (H - 4)).toFixed(1)}`)
    .join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="asset-spark" aria-hidden="true">
      <polyline points={d} fill="none" stroke={up ? '#B83227' : '#1B6B4F'} strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

function AssetCell({ a }: { a: GlobalAsset }) {
  return (
    <div className="asset-cell" title={a.plain_note}>
      <div className="asset-cell-top">
        <span className="asset-cell-name">{a.name}</span>
        <Sparkline pts={a.sparkline} up={a.change_1d >= 0} />
      </div>
      <div className="asset-cell-mid">
        <span className="mono asset-px">{fmtPrice(a.price)}</span>
        <span className={`mono asset-chg ${chgClass(a.change_1d)}`}>{fmtPct(a.change_1d, 2, true)}</span>
      </div>
      <p className="asset-note">{a.plain_note}</p>
    </div>
  );
}

export function OverviewTab({
  globalSnap,
  newsSnap,
  thsPulse = null,
  onOpenNews,
  onJump,
  onOpenChart,
  onOpenProChart,
  onToast,
}: Props) {
  const [copied, setCopied] = useState(false);
  const [masterCount, setMasterCount] = useState<number | null>(null);
  const [quickQ, setQuickQ] = useState('');
  const [quickHits, setQuickHits] = useState<SearchCandidate[]>([]);
  const [quickOpen, setQuickOpen] = useState(false);
  const quickBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alive = true;
    import('../data/mastersLibrary')
      .then((m) => {
        if (alive) setMasterCount(m.MASTERS_LIBRARY.length);
      })
      .catch(() => { /* ignore optional count load error */ });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (quickBoxRef.current && !quickBoxRef.current.contains(e.target as Node)) {
        setQuickOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  useEffect(() => {
    const q = quickQ.trim();
    if (!q) {
      setQuickHits([]);
      return;
    }
    let alive = true;
    const t = window.setTimeout(() => {
      searchAShareAndEtf(q)
        .then((res) => {
          if (!alive) return;
          setQuickHits(res.slice(0, 6));
          setQuickOpen(true);
        })
        .catch(() => {
          if (alive) setQuickHits([]);
        });
    }, 220);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [quickQ]);

  const jumpToSymbol = (item: WatchItem) => {
    setQuickQ('');
    setQuickHits([]);
    setQuickOpen(false);
    if (onOpenChart) onOpenChart(item);
    else onJump('chart');
  };

  const th = globalSnap.thermometer;
  const us = globalSnap.us_sentiment;
  const br = globalSnap.breadth;
  const totalBreadth = Math.max(1, br.up_count + br.flat_count + br.down_count);
  const upW = (br.up_count / totalBreadth) * 100;
  const flatW = (br.flat_count / totalBreadth) * 100;
  const downW = Math.max(0, 100 - upW - flatW);

  const pickIds = newsSnap.stats.today_picks || [];
  const itemMap = new Map(newsSnap.items.map((x) => [x.id, x]));
  const topicMap = new Map(newsSnap.topics.map((t) => [t.id, t]));
  const picks = pickIds.map((id) => itemMap.get(id)).filter((x): x is NewsItem => Boolean(x));
  const leadPick = picks[0] || null;
  const leftSubPicks = picks.slice(1, 3);
  const rightPicks = picks.slice(3, 6);
  const leadTakeaways = (leadPick?.takeaways_zh || [])
    .filter((t) => t && t.trim() && t.trim() !== (leadPick?.summary_zh || '').trim())
    .slice(0, 2);

  const aPlain =
    th.temperature < 40
      ? `处于历史偏冷区间，沪深300盈利收益率比 10 年国债高出 ${(globalSnap.erp.current * 100).toFixed(2)}%，适合以闲钱分批积累宽基与优质公司。`
      : th.temperature < 60
      ? '处于不贵不便宜的常态中枢，维持既定定投纪律与合理现金垫即可。'
      : '情绪与估值偏热，留意回撤风险，避免盲目追高热门板块。';

  const heroToneLine =
    th.temperature < 25
      ? '情绪极寒 · 赔率偏向长期买方'
      : th.temperature < 40
      ? '偏冷打折区 · 宜按纪律分批攒筹码'
      : th.temperature < 60
      ? '估值中枢 · 维持定投与现金缓冲'
      : th.temperature < 75
      ? '情绪偏热 · 忌追高并留意再平衡'
      : '明显过热 · 严控回撤留足安全垫';

  const handleCopyBrief = async () => {
    const text = buildDailyBrief(globalSnap, newsSnap);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    onToast('已复制今日简报，可直接粘贴分享');
    window.setTimeout(() => setCopied(false), 2200);
  };

  return (
    <div className="editorial-flow">
      {/* Plan A + D Fusion: Live Data Broadsheet Hero + Dynamic Market Cycle Pendulum Cockpit */}
      <section className="broadsheet-hero">
        <div className="broadsheet-hero-text">
          <div className="eyebrow accent-ink">
            第 {globalSnap.meta.latest_date.replace(/-/g, '')} 期 · {heroToneLine}
          </div>
          <h1 className="hero-headline">
            {th.temperature < 40 ? (
              <>冷清处留安全边际，<br />长文里见真实价值。</>
            ) : th.temperature < 60 ? (
              <>每天五分钟，<br />看懂全球冷暖与真实价值。</>
            ) : (
              <>喧嚣处守住纪律，<br />周期里分辨贵与便宜。</>
            )}
          </h1>
          <p className="hero-deck">
            {aPlain}
          </p>

          {/* Direct stock / ETF quick search right from the front page */}
          <div className="hero-quick-search" ref={quickBoxRef}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (quickHits[0]) jumpToSymbol(quickHits[0]);
              }}
            >
              <input
                type="search"
                className="input hero-search-input"
                placeholder="直达看盘：搜 A 股 / ETF（如 600519、茅台、510300）…"
                value={quickQ}
                onFocus={() => { if (quickHits.length) setQuickOpen(true); }}
                onChange={(e) => setQuickQ(e.target.value)}
              />
              <button type="submit" className="btn-ink hero-search-btn">看盘 →</button>
            </form>
            {quickOpen && quickHits.length > 0 && (
              <div className="search-dropdown">
                {quickHits.map((h) => (
                  <button
                    key={h.secid}
                    type="button"
                    className="search-option"
                    onClick={() => jumpToSymbol({ code: h.code, name: h.name, secid: h.secid, exch: h.exch, isEtf: h.isEtf })}
                  >
                    <span className="search-opt-name">
                      <strong>{h.name}</strong>
                      <span className="mono muted-sm">{h.code}</span>
                    </span>
                    <span className={`search-type ${h.isEtf ? 'is-etf' : ''}`}>{h.typeLabel}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="hero-quick-chips">
              <button
                type="button"
                className="hero-chip-link"
                onClick={() => jumpToSymbol({ code: '600519', name: '贵州茅台', secid: '1.600519', exch: 'SH', isEtf: false })}
              >
                贵州茅台
              </button>
              <button
                type="button"
                className="hero-chip-link"
                onClick={() => jumpToSymbol({ code: '510300', name: '沪深300ETF', secid: '1.510300', exch: 'SH', isEtf: true })}
              >
                沪深300ETF
              </button>
              <button
                type="button"
                className="hero-chip-link"
                onClick={() => {
                  if (onOpenProChart) onOpenProChart({ code: '600519', name: '贵州茅台', secid: '1.600519', exch: 'SH', isEtf: false });
                  else onJump('pro');
                }}
              >
                盲测回放练习
              </button>
              <button type="button" className="hero-chip-link" onClick={() => onJump('news')}>
                {masterCount ? `${masterCount} 篇大师文库` : '大师文库'}
              </button>
            </div>
          </div>

          <div className="hero-actions">
            <button type="button" className="btn-soft" onClick={handleCopyBrief}>
              {copied ? '已复制今日简报' : '复制今日简报'}
            </button>
            <button type="button" className="link-arrow" onClick={() => onJump('news')}>
              浏览全网精选 ({newsSnap.stats.total_items}) →
            </button>
          </div>
        </div>

        {/* Right: Zero-photo Live Market Pendulum & Breadth Cockpit */}
        <div
          className="hero-cockpit"
          onClick={() => onJump('markets')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onJump('markets');
            }
          }}
        >
          <div className="hero-cockpit-head">
            <div>
              <span className="eyebrow">MARKET PENDULUM · {globalSnap.meta.ashare_trade_date}</span>
              <div className="hero-cockpit-title-row">
                <strong className="mono hero-cockpit-temp" style={{ color: toneColor(th.tone) }}>
                  {th.temperature.toFixed(1)}°
                </strong>
                <span className="hero-cockpit-regime" style={{ color: toneColor(th.tone), borderColor: toneColor(th.tone) }}>
                  A股 {th.regime}
                </span>
              </div>
            </div>
            <div className="hero-cockpit-us mono">
              <span>美股 CNN</span>
              <strong style={{ color: toneColor(us.tone) }}>{us.score.toFixed(0)} · {us.regime}</strong>
            </div>
          </div>

          <MarketPendulumSvg value={th.temperature} regime={th.regime} tone={th.tone} />

          <HeroErpMini erp={globalSnap.erp} />

          <div className="hero-breadth-box">
            <div className="hero-cockpit-subhead">
              <span>今日市场宽度（涨 / 跌）</span>
              <span className="mono">
                <strong className="up">{br.up_count}</strong> / <strong className="down">{br.down_count}</strong>
              </span>
            </div>
            <div className="hero-breadth-bar" aria-hidden="true">
              <span className="hb-up" style={{ width: `${upW}%` }} />
              <span className="hb-flat" style={{ width: `${flatW}%` }} />
              <span className="hb-down" style={{ width: `${downW}%` }} />
            </div>
            <div className="hero-breadth-meta mono">
              <span>两市成交 {fmtYi(br.turnover_yi, 0)}</span>
              <span>破净 {br.broken_net_count} 家</span>
              <span className="accent-ink">详情 →</span>
            </div>
          </div>
        </div>
      </section>

      {/* Dual Global Thermometer Ledger */}
      <section className="editorial-section">
        <div className="section-head">
          <div>
            <span className="eyebrow">MARKET TEMPERATURE</span>
            <h2 className="section-title">全球双温度计</h2>
          </div>
          <button type="button" className="link-arrow" onClick={() => onJump('markets')}>
            五因子拆解与 ERP 曲线 →
          </button>
        </div>
        <div className="dual-ledger-grid">
          <LinearThermometer
            value={th.temperature}
            tone={th.tone}
            eyebrow={`A股综合 · ${globalSnap.meta.ashare_trade_date}`}
            title="A股冷暖温度"
            regime={th.regime}
            summary={aPlain}
            metrics={[
              { label: 'ERP 差值', value: `${(globalSnap.erp.current * 100).toFixed(2)}%` },
              { label: '两市成交', value: fmtYi(globalSnap.breadth.turnover_yi, 0) },
              { label: '两融余额', value: globalSnap.margin ? fmtYi(globalSnap.margin.balance_yi, 0) : '—' },
            ]}
          />
          <LinearThermometer
            value={us.score}
            tone={us.tone}
            eyebrow={`CNN FEAR & GREED · ${us.date || '最新'}`}
            title="美股市场情绪"
            regime={us.regime}
            summary={us.plain_summary}
            metrics={[
              { label: '昨日收盘', value: `${us.prev_close.toFixed(0)}` },
              { label: '一周前', value: `${us.prev_1w.toFixed(0)}` },
              { label: '一月前', value: `${us.prev_1m.toFixed(0)}` },
            ]}
          />
        </div>
        {thsPulse?.stats && (
          <button
            type="button"
            className="overview-ths-strip"
            onClick={() => onJump('markets')}
          >
            <span className="eyebrow">THS 短线脉搏</span>
            <span className="mono">
              涨停 <strong className="up">{thsPulse.stats.limit_up_stock_count ?? '—'}</strong>
              {' / '}跌停 <strong className="down">{thsPulse.stats.limit_down_stock_count ?? '—'}</strong>
              {' · '}封板率{' '}
              <strong>
                {thsPulse.stats.seal_rate !== null
                  ? `${(thsPulse.stats.seal_rate <= 1 ? thsPulse.stats.seal_rate * 100 : thsPulse.stats.seal_rate).toFixed(1)}%`
                  : '—'}
              </strong>
              {thsPulse.stats.max_continue_days ? ` · 最高 ${thsPulse.stats.max_continue_days} 板` : ''}
            </span>
            <span className="overview-ths-verdict">{thsPulse.stats.mood_label} · 详情 →</span>
          </button>
        )}
      </section>

      {/* Top 6 Editorial Picks — Asymmetric Lead + Hairline List */}
      {leadPick && (
        <section className="editorial-section">
          <div className="section-head">
            <div>
              <span className="eyebrow">TODAY&apos;S EDITION</span>
              <h2 className="section-title">今日选读</h2>
            </div>
            <button type="button" className="link-arrow" onClick={() => onJump('news')}>
              全部 {newsSnap.stats.total_items} 条精选 →
            </button>
          </div>

          <div className={`lead-split-grid ${rightPicks.length ? '' : 'is-single'}`}>
            {/* Primary Column: Lead Story + 2 Balanced Sub-stories */}
            <div className="lead-primary-col">
              <article
                className="lead-story"
                role="button"
                tabIndex={0}
                onClick={() => onOpenNews(leadPick)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenNews(leadPick);
                  }
                }}
              >
                {leadPick.thumbnail && (
                  <div className="story-thumb">
                    <img src={leadPick.thumbnail} alt={leadPick.title_zh || leadPick.title} loading="lazy" />
                    <span className="thumb-tag">VIDEO</span>
                  </div>
                )}
                <div className="story-eyebrow-row">
                  <span className="accent-ink">{platformLabel(leadPick.platform)}</span>
                  <span className="sep">/</span>
                  <span>{topicMap.get(leadPick.topic)?.label || kindLabel(leadPick.kind)}</span>
                  {leadPick.read_minutes ? (
                    <>
                      <span className="sep">/</span>
                      <span className="mono">{leadPick.read_minutes} 分钟阅读</span>
                    </>
                  ) : null}
                  {leadPick.has_full_article && (!leadPick.full_expires_at || leadPick.full_expires_at >= todayDateKey()) && (
                    <>
                      <span className="sep">/</span>
                      <span className="full-tag">站内全文</span>
                    </>
                  )}
                </div>
                <h3 className="lead-story-title">{leadPick.title_zh || leadPick.title}</h3>
                <p className="lead-story-deck">
                  {leadPick.summary_zh || leadPick.takeaways_zh?.[0] || leadPick.summary}
                </p>
                {leadTakeaways.length > 0 && (
                  <ul className="lead-takeaways">
                    {leadTakeaways.map((tk, i) => (
                      <li key={i}>{tk}</li>
                    ))}
                  </ul>
                )}
                <div className="story-byline">
                  <span>{leadPick.author}</span>
                  <span className="mono">{leadPick.published_date}</span>
                </div>
              </article>

              {leftSubPicks.length > 0 && (
                <div className="lead-sub-grid">
                  {leftSubPicks.map((it, idx) => {
                    const tp = topicMap.get(it.topic);
                    return (
                      <article
                        key={it.id}
                        className="lead-sub-card"
                        role="button"
                        tabIndex={0}
                        onClick={() => onOpenNews(it)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onOpenNews(it);
                          }
                        }}
                      >
                        <div className="story-eyebrow-row">
                          <span className="sec-story-idx mono">{String(idx + 2).padStart(2, '0')}</span>
                          <span>{platformLabel(it.platform)}</span>
                          {tp && (
                            <>
                              <span className="sep">/</span>
                              <span>{tp.label}</span>
                            </>
                          )}
                        </div>
                        <h4>{it.title_zh || it.title}</h4>
                        <p className="clamp-2">{it.takeaways_zh?.[0] || it.summary_zh || it.summary}</p>
                        <div className="story-byline">
                          <span>{it.author}</span>
                          <span className="mono">{it.published_date}</span>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Secondary Stories separated cleanly by hairlines */}
            {rightPicks.length > 0 && (
              <div className="secondary-stories">
                {rightPicks.map((it, idx) => {
                  const tp = topicMap.get(it.topic);
                  const pts = it.engagement?.points || it.engagement?.likes;
                  return (
                    <article
                      key={it.id}
                      className="sec-story"
                      role="button"
                      tabIndex={0}
                      onClick={() => onOpenNews(it)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onOpenNews(it);
                        }
                      }}
                    >
                      <span className="sec-story-idx mono">{String(idx + 4).padStart(2, '0')}</span>
                      <div className="sec-story-body">
                        <div className="story-eyebrow-row">
                          <span>{platformLabel(it.platform)}</span>
                          {tp && (
                            <>
                              <span className="sep">/</span>
                              <span>{tp.label}</span>
                            </>
                          )}
                        </div>
                        <h4>{it.title_zh || it.title}</h4>
                        <p className="clamp-2">{it.takeaways_zh?.[0] || it.summary_zh || it.summary}</p>
                        <div className="story-byline">
                          <span>{it.author} · {it.published_date}</span>
                          {pts ? <span className="mono">{fmtCompact(pts)} 互动</span> : null}
                        </div>
                      </div>
                      {it.thumbnail && (
                        <div className="sec-story-thumb">
                          <img src={it.thumbnail} alt="" loading="lazy" />
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* 15 Global Assets Hairline Ledger */}
      <section className="editorial-section">
        <div className="section-head">
          <div>
            <span className="eyebrow">GLOBAL MARKETS</span>
            <h2 className="section-title">全球 15 项资产晴雨表</h2>
          </div>
          <button type="button" className="link-arrow" onClick={() => onJump('markets')}>
            24 只指数估值 →
          </button>
        </div>
        <div className="assets-ledger">
          {globalSnap.global_assets.map((a) => (
            <AssetCell key={a.id} a={a} />
          ))}
        </div>
      </section>

      {/* Quiet 3-Column Index Strip */}
      <section className="editorial-section index-strip-3">
        <button type="button" className="index-col" onClick={() => onJump('stocks')}>
          <span className="index-num mono">01</span>
          <h3>公司与价值库</h3>
          <p>{globalSnap.stocks.length} 家 A 股蓝筹、白马、硬科技与港股独角兽：四维大白话体检、5 年估值通道与 8 期财报。</p>
          <span className="link-arrow">查看公司库 →</span>
        </button>
        <button type="button" className="index-col" onClick={() => onJump('books')}>
          <span className="index-num mono">02</span>
          <h3>书单与学习频道</h3>
          <p>4 阶 24 本公认经典理财书单，每本提炼 3 句精华与行动建议，搭配 12 个免费优质频道。</p>
          <span className="link-arrow">打开书房 →</span>
        </button>
        <button type="button" className="index-col" onClick={() => onJump('tools')}>
          <span className="index-num mono">03</span>
          <h3>工具与新手学院</h3>
          <p>定投复利曲线、1 分钟风险配置自测、退休自由测算、防骗红线、7 步入门与 32 词词典。</p>
          <span className="link-arrow">开始测算 →</span>
        </button>
      </section>
    </div>
  );
}
