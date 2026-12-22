import React, { useState } from 'react';
import type { GlobalAsset, GlobalSnapshot, NewsItem, NewsSnapshot, Tone } from '../types';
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
import type { TabKey } from '../App';

interface Props {
  globalSnap: GlobalSnapshot;
  newsSnap: NewsSnapshot;
  onOpenNews: (item: NewsItem) => void;
  onJump: (tab: TabKey) => void;
  onToast: (msg: string) => void;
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

export function OverviewTab({ globalSnap, newsSnap, onOpenNews, onJump, onToast }: Props) {
  const [copied, setCopied] = useState(false);

  const th = globalSnap.thermometer;
  const us = globalSnap.us_sentiment;
  const pickIds = newsSnap.stats.today_picks || [];
  const itemMap = new Map(newsSnap.items.map((x) => [x.id, x]));
  const topicMap = new Map(newsSnap.topics.map((t) => [t.id, t]));
  const picks = pickIds.map((id) => itemMap.get(id)).filter((x): x is NewsItem => Boolean(x));
  const leadPick = picks[0] || null;
  const sidePicks = picks.slice(1, 6);

  const aPlain =
    th.temperature < 40
      ? `处于历史偏冷区间，沪深300盈利收益率比 10 年国债高出 ${(globalSnap.erp.current * 100).toFixed(2)}%，适合以闲钱分批积累宽基与优质公司。`
      : th.temperature < 60
      ? '处于不贵不便宜的常态中枢，维持既定定投纪律与合理现金垫即可。'
      : '情绪与估值偏热，留意回撤风险，避免盲目追高热门板块。';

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
      {/* Split Broadsheet Hero — pure warm paper left + un-scrimmed framed cover right */}
      <section className="broadsheet-hero">
        <div className="broadsheet-hero-text">
          <div className="eyebrow accent-ink">
            第 {globalSnap.meta.latest_date.replace(/-/g, '')} 期 · 每日市场简报
          </div>
          <h1 className="hero-headline">
            每天五分钟，<br />看懂全球冷暖与真实价值。
          </h1>
          <p className="hero-deck">
            聚合 A 股与美股温度计、15 项全球资产、50 家核心企业估值，以及 X、雪球、YouTube 与大师专栏中文精选——剔除噪音，只留常识。
          </p>

          <div className="hero-telemetry">
            <button type="button" className="hero-stat" onClick={() => onJump('markets')}>
              <span className="hero-stat-label">A股温度</span>
              <strong className="mono">{th.temperature.toFixed(1)}°</strong>
              <span className="hero-stat-sub">{th.regime}</span>
            </button>
            <button type="button" className="hero-stat" onClick={() => onJump('markets')}>
              <span className="hero-stat-label">美股情绪</span>
              <strong className="mono">{us.score.toFixed(0)}</strong>
              <span className="hero-stat-sub">{us.regime}</span>
            </button>
            <button type="button" className="hero-stat" onClick={() => onJump('markets')}>
              <span className="hero-stat-label">股债收益差 ERP</span>
              <strong className="mono">{(globalSnap.erp.current * 100).toFixed(2)}%</strong>
              <span className="hero-stat-sub">{Math.round(globalSnap.erp.percentile * 100)}% 分位</span>
            </button>
          </div>

          <div className="hero-actions">
            <button type="button" className="btn-ink" onClick={handleCopyBrief}>
              {copied ? '已复制今日简报' : '复制今日简报'}
            </button>
            <button type="button" className="link-arrow" onClick={() => onJump('news')}>
              浏览全网精选 ({newsSnap.stats.total_items}) →
            </button>
          </div>
        </div>

        <figure className="broadsheet-hero-media">
          <div className="photo-frame">
            <img src="./images/hero-cover.png" alt="晨光下的现代金融建筑倒影" />
          </div>
          <figcaption className="photo-caption">
            明镜编辑部 · 每日北京时间 08:00 / 17:30 / 21:00 自动更新
          </figcaption>
        </figure>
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

          <div className="lead-split-grid">
            {/* Lead Story */}
            <article className="lead-story" onClick={() => onOpenNews(leadPick)}>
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
              <div className="story-byline">
                <span>{leadPick.author}</span>
                <span className="mono">{leadPick.published_date}</span>
              </div>
            </article>

            {/* 5 Secondary Stories separated cleanly by hairlines */}
            <div className="secondary-stories">
              {sidePicks.map((it, idx) => {
                const tp = topicMap.get(it.topic);
                const pts = it.engagement?.points || it.engagement?.likes;
                return (
                  <article key={it.id} className="sec-story" onClick={() => onOpenNews(it)}>
                    <span className="sec-story-idx mono">{String(idx + 2).padStart(2, '0')}</span>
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
          <p>50 家 A 股蓝筹、白马、硬科技与港股独角兽：四维大白话体检、5 年估值通道与 8 期财报。</p>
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
