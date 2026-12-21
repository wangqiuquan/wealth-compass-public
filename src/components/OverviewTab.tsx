import React from 'react';
import type { GlobalAsset, GlobalSnapshot, NewsItem, NewsSnapshot, Tone } from '../types';
import { chgClass, fmtPct, fmtPrice, kindLabel, platformLabel, toneColor } from '../format';
import type { TabKey } from '../App';

interface Props {
  globalSnap: GlobalSnapshot;
  newsSnap: NewsSnapshot;
  onOpenNews: (item: NewsItem) => void;
  onJump: (tab: TabKey) => void;
}

function MiniGauge({
  value,
  tone,
  label,
  regime,
  sub,
  summary,
}: {
  value: number;
  tone: Tone;
  label: string;
  regime: string;
  sub: string;
  summary: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const rad = ((180 - (clamped / 100) * 180) * Math.PI) / 180;
  const cx = 120;
  const cy = 110;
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
    return <path key={`${a}-${b}`} d={`M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`} fill="none" stroke={c} strokeWidth="15" />;
  };

  return (
    <div className="dual-card card">
      <div className="card-head compact">
        <div>
          <span className="muted-sm">{sub}</span>
          <h3>{label}</h3>
        </div>
        <span className="regime-pill" style={{ color, background: `${color}16`, borderColor: `${color}3a` }}>
          {regime}
        </span>
      </div>
      <div className="gauge-center">
        <svg viewBox="0 0 240 162" className="mini-gauge-svg" role="img" aria-label={`${label} ${clamped.toFixed(1)} ${regime}`}>
          {seg(0, 20, '#0284c7')}
          {seg(20, 40, '#0f766e')}
          {seg(40, 60, '#16a34a')}
          {seg(60, 80, '#d97706')}
          {seg(80, 100, '#dc2626')}
          <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="#0f172a" strokeWidth="3.2" strokeLinecap="round" />
          <circle cx={cx} cy={cy} r="6" fill="#0f172a" />
          <circle cx={cx} cy={cy} r="2.6" fill="#fff" />
          <text x={cx} y={cy + 30} textAnchor="middle" className="mini-gauge-num" fill={color}>
            {clamped.toFixed(1)}
          </text>
          <text x={cx} y={cy + 47} textAnchor="middle" fontSize="10.5" fill="#64748b">
            0 极寒/恐慌 · 50 中性 · 100 过热/贪婪
          </text>
        </svg>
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
      <polyline points={d} fill="none" stroke={up ? '#dc2626' : '#16a34a'} strokeWidth="1.8" strokeLinejoin="round" />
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

export function OverviewTab({ globalSnap, newsSnap, onOpenNews, onJump }: Props) {
  const th = globalSnap.thermometer;
  const us = globalSnap.us_sentiment;
  const pickIds = newsSnap.stats.today_picks || [];
  const itemMap = new Map(newsSnap.items.map((x) => [x.id, x]));
  const topicMap = new Map(newsSnap.topics.map((t) => [t.id, t]));
  const picks = pickIds.map((id) => itemMap.get(id)).filter((x): x is NewsItem => Boolean(x));

  const aPlain =
    th.temperature < 40
      ? `今天打折区间（比国债多赚 ${(globalSnap.erp.current * 100).toFixed(2)}% 盈利回报），别慌，适合用闲钱分批攒宽基或好公司。`
      : th.temperature < 60
      ? '不贵不便宜的正常原价区间，维持定投、保持耐心就好。'
      : '市场情绪偏热或拥挤，注意控制回撤、别盲目追高。';

  return (
    <div className="stack">
      <section className="hero-intro card">
        <div>
          <span className="kicker">面向普通人的理财降噪站</span>
          <h1>每天 3 分钟，看懂全球冷暖、远离垃圾噪音</h1>
          <p className="muted">
            汇总 A股 / 美股 / 港股 / 黄金 / 国债 / 雪球 / YouTube / 大师专栏 —— 全部说大白话、英文自动中译、免费开源零广告。
          </p>
        </div>
        <div className="hero-cta-group">
          <button type="button" className="btn-primary" onClick={() => onJump('tools')}>
            用定投/配置计算器
          </button>
          <button type="button" className="btn-soft" onClick={() => onJump('academy')}>
            零基础 7 步入门
          </button>
        </div>
      </section>

      {/* Dual Global Thermometer */}
      <section className="grid-2">
        <MiniGauge
          value={th.temperature}
          tone={th.tone}
          sub={`A股综合温度计 · ${globalSnap.meta.ashare_trade_date}`}
          label="A股冷暖（0–100°）"
          regime={th.regime}
          summary={aPlain}
        />
        <MiniGauge
          value={us.score}
          tone={us.tone}
          sub={`美股 CNN Fear & Greed · ${us.date || '最新'}`}
          label="美股情绪（0–100）"
          regime={us.regime}
          summary={us.plain_summary}
        />
      </section>

      {/* Global Assets Strip */}
      <section className="card">
        <div className="card-head compact">
          <div>
            <h2>全球大类资产每日晴雨表</h2>
            <p className="card-sub">红涨绿跌（含近 5 日迷你走势）· 一眼看完股、债、金、汇与恐慌指数</p>
          </div>
          <button type="button" className="link-btn" onClick={() => onJump('markets')}>
            看指数估值与50家公司 →
          </button>
        </div>
        <div className="assets-grid">
          {globalSnap.global_assets.map((a) => (
            <AssetCard key={a.id} a={a} />
          ))}
        </div>
      </section>

      {/* Today Top 6 Noise-Filtered Picks */}
      <section className="card">
        <div className="card-head compact">
          <div>
            <h2>今日降噪 Top {picks.length} 精选</h2>
            <p className="card-sub">自动平衡挑选 YouTube 视频、雪球/X 社区与大师长文，英文全部中译</p>
          </div>
          <button type="button" className="link-btn" onClick={() => onJump('news')}>
            去全部消息广场 ({newsSnap.stats.total_items}) →
          </button>
        </div>
        <div className="news-grid-3">
          {picks.map((it) => {
            const tp = topicMap.get(it.topic);
            return (
              <article key={it.id} className="news-card" onClick={() => onOpenNews(it)}>
                {it.thumbnail && (
                  <div className="thumb-wrap">
                    <img src={it.thumbnail} alt={it.title_zh || it.title} loading="lazy" />
                    <span className="play-badge">▶ 视频</span>
                  </div>
                )}
                <div className="news-card-body">
                  <div className="chip-row">
                    {tp && (
                      <span className="pill" style={{ color: tp.color, background: `${tp.color}14`, borderColor: `${tp.color}38` }}>
                        {tp.label}
                      </span>
                    )}
                    <span className="pill">{platformLabel(it.platform)}</span>
                    {!it.thumbnail && <span className="pill">{kindLabel(it.kind)}</span>}
                  </div>
                  <h3>{it.title_zh || it.title}</h3>
                  <p className="clamp-2">{it.takeaways_zh?.[0] || it.summary_zh || it.summary}</p>
                  <div className="news-foot">
                    <span>{it.source_name} · {it.published_date}</span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Quick Entry Cards */}
      <section className="grid-3">
        <button type="button" className="entry-card card" onClick={() => onJump('books')}>
          <span className="entry-icon">📚</span>
          <h3>4 阶经典理财书单</h3>
          <p>精选 24 本公认好书 + 3 句大白话精华 + 免费 YouTube/博客学习清单。</p>
          <span className="link-btn">开始阅读打卡 →</span>
        </button>
        <button type="button" className="entry-card card" onClick={() => onJump('tools')}>
          <span className="entry-icon">🧮</span>
          <h3>小白互动理财工具箱</h3>
          <p>定投复利曲线、1 分钟风险配置自测、退休自由测算、10 条防骗红线自检。</p>
          <span className="link-btn">打开工具箱 →</span>
        </button>
        <button type="button" className="entry-card card" onClick={() => onJump('academy')}>
          <span className="entry-icon">🧭</span>
          <h3>新手 7 步通关 &amp; 词典</h3>
          <p>从存应急金到第一笔宽基定投，配 32 个随时可搜的金融大白话词条。</p>
          <span className="link-btn">查看路线图 →</span>
        </button>
      </section>
    </div>
  );
}
