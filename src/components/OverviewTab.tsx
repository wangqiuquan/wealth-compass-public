import React, { useState } from 'react';
import type { GlobalAsset, GlobalSnapshot, NewsItem, NewsSnapshot, Tone } from '../types';
import {
  buildDailyBrief,
  chgClass,
  editorialPlateStyle,
  fmtCompact,
  fmtPct,
  fmtPrice,
  fmtYi,
  kindLabel,
  platformLabel,
  toneColor,
} from '../format';
import type { TabKey } from '../App';

interface Props {
  globalSnap: GlobalSnapshot;
  newsSnap: NewsSnapshot;
  onOpenNews: (item: NewsItem) => void;
  onJump: (tab: TabKey) => void;
  onToast: (msg: string) => void;
}

function MiniGauge({
  value,
  tone,
  label,
  regime,
  sub,
  summary,
  metaRow,
}: {
  value: number;
  tone: Tone;
  label: string;
  regime: string;
  sub: string;
  summary: string;
  metaRow: { label: string; value: string }[];
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const rad = ((180 - (clamped / 100) * 180) * Math.PI) / 180;
  const cx = 120;
  const cy = 108;
  const r = 84;
  const nx = cx + Math.cos(rad) * (r - 12);
  const ny = cy - Math.sin(rad) * (r - 12);
  const color = toneColor(tone);

  const seg = (a: number, b: number, c: string) => {
    const a1 = ((180 - a * 1.8) * Math.PI) / 180;
    const a2 = ((180 - b * 1.8) * Math.PI) / 180;
    const x1 = cx + Math.cos(a1) * r;
    const y1 = cy - Math.sin(a1) * r;
    const x2 = cx + Math.cos(a2) * r;
    const y2 = cy - Math.sin(a2) * r;
    return (
      <path
        key={`${a}-${b}`}
        d={`M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`}
        fill="none"
        stroke={c}
        strokeWidth="14"
      />
    );
  };

  return (
    <div className="dual-card card">
      <div className="card-head compact">
        <div>
          <span className="eyebrow-muted">{sub}</span>
          <h3 className="serif-heading">{label}</h3>
        </div>
        <span className="regime-pill" style={{ color, background: `${color}14`, borderColor: `${color}3a` }}>
          {regime}
        </span>
      </div>
      <div className="gauge-center">
        <svg viewBox="0 0 240 166" className="mini-gauge-svg" role="img" aria-label={`${label} ${clamped.toFixed(1)} ${regime}`}>
          {seg(0, 20, '#0369a1')}
          {seg(20, 40, '#0f514a')}
          {seg(40, 60, '#15803d')}
          {seg(60, 80, '#b45309')}
          {seg(80, 100, '#b91c1c')}
          <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="#141b1a" strokeWidth="3" strokeLinecap="round" />
          <circle cx={cx} cy={cy} r="6" fill="#141b1a" />
          <circle cx={cx} cy={cy} r="2.4" fill="#d4b46f" />
          <text x={cx} y={cy + 34} textAnchor="middle" className="mini-gauge-num" fill={color}>
            {clamped.toFixed(1)}
          </text>
          <text x={cx} y={cy + 52} textAnchor="middle" fontSize="10.2" fill="#66706d">
            0 极寒/恐慌 · 50 中性 · 100 过热/贪婪
          </text>
        </svg>
      </div>
      <div className="gauge-meta-strip">
        {metaRow.map((m) => (
          <div key={m.label} className="gauge-meta-cell">
            <span>{m.label}</span>
            <strong className="mono">{m.value}</strong>
          </div>
        ))}
      </div>
      <p className="dual-summary">{summary}</p>
    </div>
  );
}

function Sparkline({ pts, up }: { pts: number[]; up: boolean }) {
  if (pts.length < 2) return null;
  const W = 72;
  const H = 24;
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const span = Math.max(1e-6, max - min);
  const d = pts
    .map((v, i) => `${((i / (pts.length - 1)) * W).toFixed(1)},${(3 + ((max - v) / span) * (H - 6)).toFixed(1)}`)
    .join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="asset-spark" aria-hidden="true">
      <polyline points={d} fill="none" stroke={up ? '#b91c1c' : '#0f766e'} strokeWidth="1.75" strokeLinejoin="round" />
    </svg>
  );
}

function AssetCard({ a }: { a: GlobalAsset }) {
  return (
    <div className="asset-card" title={a.plain_note}>
      <div className="asset-top">
        <strong>{a.name}</strong>
        <Sparkline pts={a.sparkline} up={a.change_1d >= 0} />
      </div>
      <div className="asset-mid">
        <span className="mono asset-px">{fmtPrice(a.price)}</span>
        <span className={`mono asset-chg ${chgClass(a.change_1d)}`}>{fmtPct(a.change_1d, 2, true)}</span>
      </div>
      <p className="asset-note">{a.plain_note}</p>
    </div>
  );
}

export function OverviewTab({ globalSnap, newsSnap, onOpenNews, onJump, onToast }: Props) {
  const [copied, setCopied] = useState(false);

  const th = globalSnap.thermometer;
  const us = globalSnap.us_sentiment;
  const pickIds = newsSnap.stats.today_picks || [];
  const itemMap = new Map(newsSnap.items.map((x) => [x.id, x]));
  const topicMap = new Map(newsSnap.topics.map((t) => [t.id, t]));
  const picks = pickIds.map((id) => itemMap.get(id)).filter((x): x is NewsItem => Boolean(x));

  const aPlain =
    th.temperature < 40
      ? `当前处于历史打折区间（比 10 年国债多赚 ${(globalSnap.erp.current * 100).toFixed(2)}% 盈利回报），适合用闲钱从容分批攒宽基或好公司。`
      : th.temperature < 60
      ? '不贵不便宜的常态区间，保持既定定投节奏与现金安全垫，耐心等待赔率更好的机会。'
      : '市场情绪偏热或局部拥挤，克制追高冲动，优先检查仓位与回撤边界。';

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
    onToast('已复制今日理财简报，可直接粘贴分享');
    window.setTimeout(() => setCopied(false), 2200);
  };

  return (
    <div className="stack">
      {/* Full-Bleed Editorial Magazine Hero Cover */}
      <section className="hero-cover">
        <img src="./images/hero-cover.png" alt="" className="hero-cover-bg" aria-hidden="true" />
        <div className="hero-cover-scrim" aria-hidden="true" />
        <div className="hero-cover-inner">
          <div className="hero-cover-copy">
            <span className="editorial-kicker">
              MINGJING WEALTH REVIEW · ISSUE {globalSnap.meta.latest_date}
            </span>
            <h1 className="hero-display">
              每天五分钟，看懂全球冷暖，屏蔽市场噪音
            </h1>
            <p className="hero-lead">
              为长期主义者打造的私人研究级财经阅读站：聚合 A 股/美股温度计、15 项全球资产、50 家核心企业估值与全网精选观点，全部去噪并附大白话解读。
            </p>
            <div className="hero-temp-pills">
              <button type="button" className="hero-pill" onClick={() => onJump('markets')}>
                <span className="hero-pill-label">A股温度</span>
                <strong className="mono">{th.temperature.toFixed(1)}°</strong>
                <span className="hero-pill-tag">{th.regime}</span>
              </button>
              <button type="button" className="hero-pill" onClick={() => onJump('markets')}>
                <span className="hero-pill-label">美股情绪</span>
                <strong className="mono">{us.score.toFixed(0)}</strong>
                <span className="hero-pill-tag">{us.regime}</span>
              </button>
              <button type="button" className="hero-pill" onClick={() => onJump('markets')}>
                <span className="hero-pill-label">股债收益差 ERP</span>
                <strong className="mono">{(globalSnap.erp.current * 100).toFixed(2)}%</strong>
                <span className="hero-pill-tag">分位 {Math.round(globalSnap.erp.percentile * 100)}%</span>
              </button>
            </div>
          </div>

          <div className="hero-cover-actions">
            <button type="button" className="btn-gold" onClick={handleCopyBrief}>
              {copied ? '✓ 已复制今日简报' : '一键复制今日理财简报'}
            </button>
            <div className="hero-cta-row">
              <button type="button" className="btn-hero-primary" onClick={() => onJump('news')}>
                浏览全网精选
              </button>
              <button type="button" className="btn-hero-ghost" onClick={() => onJump('stocks')}>
                看 50 家核心公司
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Dual Global Thermometer */}
      <section className="grid-2">
        <MiniGauge
          value={th.temperature}
          tone={th.tone}
          sub={`A-SHARE COMPOSITE · ${globalSnap.meta.ashare_trade_date}`}
          label="A股综合温度计"
          regime={th.regime}
          summary={aPlain}
          metaRow={[
            { label: 'ERP 盈利回报差', value: `${(globalSnap.erp.current * 100).toFixed(2)}%` },
            { label: '两市成交额', value: fmtYi(globalSnap.breadth.turnover_yi, 0) },
            {
              label: '两融余额',
              value: globalSnap.margin ? fmtYi(globalSnap.margin.balance_yi, 0) : `${globalSnap.breadth.total_stocks} 只标的`,
            },
          ]}
        />
        <MiniGauge
          value={us.score}
          tone={us.tone}
          sub={`US SENTIMENT · CNN FEAR & GREED · ${us.date || '最新'}`}
          label="美股市场情绪"
          regime={us.regime}
          summary={us.plain_summary}
          metaRow={[
            { label: '昨日收盘', value: `${us.prev_close.toFixed(0)}` },
            { label: '一周前', value: `${us.prev_1w.toFixed(0)}` },
            { label: '一月前', value: `${us.prev_1m.toFixed(0)}` },
          ]}
        />
      </section>

      {/* 15 Global Assets Strip */}
      <section className="card">
        <div className="card-head compact">
          <div>
            <span className="section-eyebrow">GLOBAL ASSET PULSE</span>
            <h2 className="serif-heading">全球 15 项核心资产晴雨表</h2>
            <p className="card-sub">红涨绿跌（含近 5 日迷你走势）· 股、债、金、汇与波动率一目了然</p>
          </div>
          <button type="button" className="link-btn" onClick={() => onJump('markets')}>
            展开 24 指数与宏观明细 →
          </button>
        </div>
        <div className="assets-grid">
          {globalSnap.global_assets.map((a) => (
            <AssetCard key={a.id} a={a} />
          ))}
        </div>
      </section>

      {/* Top 6 Noise-Filtered Picks */}
      <section className="card">
        <div className="card-head compact">
          <div>
            <span className="section-eyebrow">CURATED EDITION</span>
            <h2 className="serif-heading">今日降噪 Top {picks.length} 精选</h2>
            <p className="card-sub">平衡覆盖 YouTube 视频、雪球/X 社区观点、HN 与大师长文，英文自动中译</p>
          </div>
          <button type="button" className="link-btn" onClick={() => onJump('news')}>
            进入全网精选 ({newsSnap.stats.total_items}) →
          </button>
        </div>
        <div className="news-grid-3">
          {picks.map((it) => {
            const tp = topicMap.get(it.topic);
            const plate = editorialPlateStyle(it.platform, it.kind);
            const pts = it.engagement?.points || it.engagement?.likes;
            return (
              <article key={it.id} className="news-card" onClick={() => onOpenNews(it)}>
                {it.thumbnail ? (
                  <div className="thumb-wrap">
                    <img src={it.thumbnail} alt={it.title_zh || it.title} loading="lazy" />
                    <span className="play-badge">▶ 视频</span>
                  </div>
                ) : (
                  <div className="editorial-plate" style={{ background: plate.bg }}>
                    <span className="plate-eyebrow" style={{ color: plate.accent }}>{plate.eyebrow}</span>
                    <span className="plate-monogram" style={{ color: plate.accent }} aria-hidden="true">
                      {plate.monogram}
                    </span>
                    <div className="plate-foot">
                      <span>{it.source_name}</span>
                      {it.read_minutes ? <span className="mono">{it.read_minutes} min</span> : null}
                    </div>
                  </div>
                )}
                <div className="news-card-body">
                  <div className="chip-row wrap">
                    {tp && (
                      <span className="pill" style={{ color: tp.color, background: `${tp.color}14`, borderColor: `${tp.color}36` }}>
                        {tp.label}
                      </span>
                    )}
                    <span className="pill dark">{platformLabel(it.platform)}</span>
                    {!it.thumbnail && <span className="pill">{kindLabel(it.kind)}</span>}
                  </div>
                  <h3>{it.title_zh || it.title}</h3>
                  <p className="clamp-2">{it.takeaways_zh?.[0] || it.summary_zh || it.summary}</p>
                  <div className="news-foot">
                    <span className="meta-ellipsis">{it.author} · {it.published_date}</span>
                    {pts ? <span className="mono eng-chip">{fmtCompact(pts)} 赞</span> : null}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Editorial Entry Grid */}
      <section className="grid-3">
        <button type="button" className="entry-card card" onClick={() => onJump('stocks')}>
          <span className="entry-num mono">01</span>
          <h3 className="serif-heading">50 家核心公司价值库</h3>
          <p>稳健蓝筹、白马、硬科技与港股独角兽，配 5 年估值通道、4 维大白话体检与财报趋势。</p>
          <span className="link-btn">查看公司估值 →</span>
        </button>
        <button type="button" className="entry-card card" onClick={() => onJump('books')}>
          <span className="entry-num mono">02</span>
          <h3 className="serif-heading">4 阶经典书单与频道</h3>
          <p>24 本投资经典书脊式卡片、3 句核心精华、本地阅读打卡与 12 个免费优质学习频道。</p>
          <span className="link-btn">开始阅读打卡 →</span>
        </button>
        <button type="button" className="entry-card card" onClick={() => onJump('tools')}>
          <span className="entry-num mono">03</span>
          <h3 className="serif-heading">工具箱与新手学院</h3>
          <p>定投复利曲线、1 分钟配置自测、FIRE 测算、10 条防骗红线、7 步入门与 32 词词典。</p>
          <span className="link-btn">打开工具与学院 →</span>
        </button>
      </section>

      {/* Trust & Methodology Bar */}
      <section className="trust-bar">
        <div className="trust-item">
          <span className="trust-label">自动更新机制</span>
          <strong>北京时间每日 3 次云端刷新</strong>
          <small>覆盖早盘前、A 股收盘后与美股开盘前核心节点</small>
        </div>
        <div className="trust-item">
          <span className="trust-label">去噪与中译原则</span>
          <strong>过滤短水帖 · 英文自动中译</strong>
          <small>保留一手信源链接、原文对照与质量评分透明可查</small>
        </div>
        <div className="trust-item">
          <span className="trust-label">中立与隐私承诺</span>
          <strong>零广告 · 不荐股 · 数据留本地</strong>
          <small>所有收藏、剪藏、笔记与进度仅存于当前浏览器</small>
        </div>
      </section>
    </div>
  );
}
