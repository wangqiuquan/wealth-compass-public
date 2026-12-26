import React, { useEffect, useState } from 'react';
import type { ThsPulseSnapshot, WatchItem } from '../types';
import { inferIsEtf, inferSecid } from '../services/eastmoney';
import { isSafeHttpUrl } from '../format';

interface Props {
  pulse: ThsPulseSnapshot | null;
  onOpenChart?: (item: WatchItem) => void;
  onOpenProChart?: (item: WatchItem) => void;
}

type PulseTab = 'limit_up' | 'dragon_tiger' | 'hot' | 'topics';

function pickDefaultTab(pulse: ThsPulseSnapshot | null): PulseTab {
  if (!pulse) return 'limit_up';
  if (pulse.limit_up_pool.length > 0) return 'limit_up';
  if (pulse.dragon_tiger.items.length > 0) return 'dragon_tiger';
  if (pulse.hot_stocks.length > 0) return 'hot';
  if (pulse.topics.length > 0) return 'topics';
  return 'limit_up';
}

function fmtMoneyYi(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  if (abs >= 1e8) return `${(v / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${(v / 1e4).toFixed(0)}万`;
  return v.toFixed(0);
}

function fmtPctValue(v: number | null | undefined, pctUnit?: 'pct' | 'ratio'): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const pct = pctUnit === 'pct' ? v : pctUnit === 'ratio' ? v * 100 : (Math.abs(v) <= 1.2 ? v * 100 : v);
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
}

function fmtSealRate(v: number | null | undefined, pctUnit?: 'pct' | 'ratio'): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const pct = pctUnit === 'pct' ? v : pctUnit === 'ratio' ? v * 100 : (v <= 1.0 ? v * 100 : v);
  return `${pct.toFixed(1)}%`;
}

const STALE_SECTION_LABELS: Record<string, string> = {
  limit_up_pool: '涨停梯队',
  limit_down_stock_count: '跌停统计',
  hot_stocks_anomaly: '热股异动',
  dragon_tiger: '龙虎榜',
  topics: '深度专题',
  stats: '涨停统计',
};

function labelStaleSection(key: string): string {
  return STALE_SECTION_LABELS[key] || key;
}

function toWatchItem(thscode: string, ticker: string, name: string): WatchItem | null {
  const code = /^\d{6}$/.test(ticker) ? ticker : (thscode || '').split('.')[0];
  if (!/^\d{6}$/.test(code)) return null;
  const exchRaw = (thscode || '').split('.')[1]?.toUpperCase();
  const inferred = inferSecid(code);
  const exch: 'SH' | 'SZ' = exchRaw === 'SH' || exchRaw === 'SZ' ? exchRaw : inferred.exch;
  const secid = `${exch === 'SH' ? '1' : '0'}.${code}`;
  return {
    code,
    name: name || code,
    secid,
    exch,
    isEtf: inferIsEtf(code),
  };
}

export function ThsPulseSection({ pulse, onOpenChart, onOpenProChart }: Props) {
  const [activeTab, setActiveTab] = useState<PulseTab>(() => pickDefaultTab(pulse));

  useEffect(() => {
    if (!pulse) return;
    const countMap: Record<PulseTab, number> = {
      limit_up: pulse.limit_up_pool.length,
      dragon_tiger: pulse.dragon_tiger.items.length,
      hot: pulse.hot_stocks.length,
      topics: pulse.topics.length,
    };
    setActiveTab((prev) => (countMap[prev] > 0 ? prev : pickDefaultTab(pulse)));
  }, [pulse]);

  if (!pulse) {
    return (
      <section id="sec-ths-pulse" className="editorial-section ths-pulse-section">
        <div className="section-head">
          <div>
            <span className="eyebrow">TONGHUASHUN FUYAO PULSE</span>
            <h2 className="section-title">同花顺短线情绪与机构龙虎榜</h2>
            <p className="section-sub">连板梯队、封板率、机构净买入龙虎榜、热股异动原因与深度专题</p>
          </div>
        </div>
        <div className="ths-pulse-empty">
          <strong>待激活同花顺扶摇密钥（HITHINK_FINANCE_API_KEY）</strong>
          <p className="muted-sm">
            在 GitHub 仓库 Secrets 中配置 <code>HITHINK_FINANCE_API_KEY</code> 并手动触发一次{' '}
            <code>Daily Wealth Compass Update</code> 后，本模块将随每日定时任务自动展示涨停梯队、封板率、机构龙虎榜与异动解读。
          </p>
        </div>
      </section>
    );
  }

  const st = pulse.stats;
  const pctUnit = pulse.meta.pct_unit;
  const staleSections = pulse.meta.stale_sections?.filter(Boolean) ?? [];
  const limitUpCount = st.limit_up_stock_count;
  const limitDownCount = st.limit_down_stock_count;
  const maxDays = st.max_continue_days;

  const renderJumpButtons = (thscode: string, ticker: string, name: string) => {
    const watch = toWatchItem(thscode, ticker, name);
    if (!watch || (!onOpenChart && !onOpenProChart)) return null;
    return (
      <span className="ths-jump-actions">
        {onOpenChart && (
          <button type="button" className="ths-jump-btn" onClick={() => onOpenChart(watch)}>
            看盘
          </button>
        )}
        {onOpenProChart && (
          <button type="button" className="ths-jump-btn is-pro" onClick={() => onOpenProChart(watch)}>
            专业
          </button>
        )}
      </span>
    );
  };

  return (
    <section id="sec-ths-pulse" className="editorial-section ths-pulse-section">
      <div className="section-head">
        <div>
          <span className="eyebrow">TONGHUASHUN FUYAO PULSE · {st.trade_date || pulse.meta.trade_date}</span>
          <h2 className="section-title">同花顺短线情绪与机构龙虎榜</h2>
          <p className="section-sub">{st.mood_note}</p>
        </div>
        <div className="erp-callout mono">
          <strong>{st.mood_label}</strong>
          <span>{pulse.meta.degraded ? '部分接口降级' : '扶摇官方源'}</span>
        </div>
      </div>

      {staleSections.length > 0 && (
        <div className="ths-stale-note mono" role="status">
          以下栏目暂沿用缓存或数据暂缺：{staleSections.map(labelStaleSection).join('、')}
        </div>
      )}

      {/* 5-Cell Mood Ledger */}
      <div className="ths-mood-grid">
        <div className="ths-mood-cell">
          <span>涨停家数</span>
          <strong className="mono up">{limitUpCount ?? '—'}</strong>
          <small>含触及 {st.touched_limit_up_stock_count ?? '—'} 家</small>
        </div>
        <div className="ths-mood-cell">
          <span>跌停家数</span>
          <strong className="mono down">{limitDownCount ?? '—'}</strong>
          <small>亏钱效应观察</small>
        </div>
        <div className="ths-mood-cell">
          <span>封板率</span>
          <strong className="mono">{fmtSealRate(st.seal_rate, pctUnit)}</strong>
          <small>开板 {st.open_stock_count ?? '—'} 家</small>
        </div>
        <div className="ths-mood-cell">
          <span>最高连板</span>
          <strong className="mono accent-ink">{maxDays ? `${maxDays} 板` : '—'}</strong>
          <small>短线情绪标杆</small>
        </div>
        <div className="ths-mood-cell">
          <span>短线判定</span>
          <strong>{st.mood_label}</strong>
          <small className="mono">{st.trade_date || pulse.meta.trade_date}</small>
        </div>
      </div>

      {/* 4 Sub-tabs */}
      <div className="ths-pulse-tabs" role="tablist" aria-label="同花顺短线情绪分类">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'limit_up'}
          className={`ths-tab-btn ${activeTab === 'limit_up' ? 'active' : ''}`}
          onClick={() => setActiveTab('limit_up')}
        >
          连板与涨停 <span className="mono">{pulse.limit_up_pool.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'dragon_tiger'}
          className={`ths-tab-btn ${activeTab === 'dragon_tiger' ? 'active' : ''}`}
          onClick={() => setActiveTab('dragon_tiger')}
        >
          {pulse.dragon_tiger.board_type === 'org' ? '机构龙虎榜' : '全市场龙虎榜'}{' '}
          <span className="mono">{pulse.dragon_tiger.items.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'hot'}
          className={`ths-tab-btn ${activeTab === 'hot' ? 'active' : ''}`}
          onClick={() => setActiveTab('hot')}
        >
          热股与异动原因 <span className="mono">{pulse.hot_stocks.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'topics'}
          className={`ths-tab-btn ${activeTab === 'topics' ? 'active' : ''}`}
          onClick={() => setActiveTab('topics')}
        >
          同花顺深度专题 <span className="mono">{pulse.topics.length}</span>
        </button>
      </div>

      {/* Tab Content */}
      {activeTab === 'limit_up' && (
        <div className="ths-pulse-list">
          {pulse.limit_up_pool.length === 0 ? (
            <div className="ths-pulse-empty muted-sm">暂无涨停梯队数据。</div>
          ) : (
            <div className="table-scroll">
              <table className="data-table compact">
                <thead>
                  <tr>
                    <th>股票</th>
                    <th>连板高度</th>
                    <th className="num">现价 / 涨幅</th>
                    <th className="num">封板资金</th>
                    <th>涨停时间</th>
                    <th>涨停原因</th>
                    <th>跳转</th>
                  </tr>
                </thead>
                <tbody>
                  {pulse.limit_up_pool.map((row) => (
                    <tr key={row.thscode || row.ticker}>
                      <td>
                        <strong>{row.name}</strong>{' '}
                        <span className="mono muted-sm">{row.ticker}</span>
                      </td>
                      <td>
                        <span className="signal-tag tone-high mono">
                          {row.continue_day_text || (row.continue_day_cnt ? `${row.continue_day_cnt}连板` : '首板')}
                        </span>
                      </td>
                      <td className="num mono up">
                        {row.last_price !== null ? row.last_price.toFixed(2) : '—'}{' '}
                        <small>{fmtPctValue(row.change_pct, pctUnit)}</small>
                      </td>
                      <td className="num mono">{fmtMoneyYi(row.seal_money)}</td>
                      <td className="mono muted-sm">{row.limit_up_time || '—'}</td>
                      <td className="wrap-cell muted-sm">{row.reason || '—'}</td>
                      <td>{renderJumpButtons(row.thscode, row.ticker, row.name)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === 'dragon_tiger' && (
        <div className="ths-pulse-list">
          {pulse.dragon_tiger.items.length === 0 ? (
            <div className="ths-pulse-empty muted-sm">暂无龙虎榜数据。</div>
          ) : (
            <div className="table-scroll">
              <table className="data-table compact">
                <thead>
                  <tr>
                    <th>股票</th>
                    <th className="num">涨跌幅</th>
                    <th className="num">净买入额</th>
                    <th className="num">买入 / 卖出</th>
                    <th className="num">净占比</th>
                    <th>上榜原因</th>
                    <th>跳转</th>
                  </tr>
                </thead>
                <tbody>
                  {pulse.dragon_tiger.items.map((row) => {
                    const isNetBuy = (row.net_value ?? 0) >= 0;
                    return (
                      <tr key={`${row.thscode || row.ticker}-${row.range_days}`}>
                        <td>
                          <strong>{row.name}</strong>{' '}
                          <span className="mono muted-sm">{row.ticker}</span>
                        </td>
                        <td className={`num mono ${(row.change_pct ?? 0) >= 0 ? 'up' : 'down'}`}>
                          {fmtPctValue(row.change_pct, pctUnit)}
                        </td>
                        <td className={`num mono ${isNetBuy ? 'up' : 'down'}`}>
                          <strong>{fmtMoneyYi(row.net_value)}</strong>
                        </td>
                        <td className="num mono muted-sm">
                          {fmtMoneyYi(row.buy_value)} / {fmtMoneyYi(row.sell_value)}
                        </td>
                        <td className="num mono">{fmtPctValue(row.net_rate, pctUnit)}</td>
                        <td className="wrap-cell muted-sm">{row.limit_reason || '—'}</td>
                        <td>{renderJumpButtons(row.thscode, row.ticker, row.name)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === 'hot' && (
        <div className="ths-pulse-list ths-hot-grid">
          {pulse.hot_stocks.length === 0 ? (
            <div className="ths-pulse-empty muted-sm">暂无同花顺热股与异动数据。</div>
          ) : (
            pulse.hot_stocks.map((item) => (
              <article key={item.thscode || item.ticker} className="ths-hot-card">
                <div className="ths-hot-head">
                  <div className="ths-hot-title-row">
                    <span className="ths-rank mono">#{item.rank ?? '—'}</span>
                    <strong>{item.name}</strong>
                    <span className="mono muted-sm">{item.ticker}</span>
                    {item.anomaly_tag && (
                      <span className="ths-anom-tag">{item.anomaly_tag}</span>
                    )}
                  </div>
                  {renderJumpButtons(item.thscode, item.ticker, item.name)}
                </div>
                {item.anomaly_text ? (
                  <p className="ths-hot-text">{item.anomaly_text}</p>
                ) : (
                  <p className="ths-hot-text muted-sm">热度上榜标的，暂无单独异动归因文本。</p>
                )}
                {item.keywords.length > 0 && (
                  <div className="ths-kw-row">
                    {item.keywords.map((kw) => (
                      <span key={kw} className="ths-kw-chip">{kw}</span>
                    ))}
                  </div>
                )}
              </article>
            ))
          )}
        </div>
      )}

      {activeTab === 'topics' && (
        <div className="ths-pulse-list ths-topic-grid">
          {pulse.topics.length === 0 ? (
            <div className="ths-pulse-empty muted-sm">暂无同花顺深度专题。</div>
          ) : (
            pulse.topics.map((tp) => (
              <article key={tp.id} className="ths-topic-card">
                <div className="ths-topic-head">
                  <span className="eyebrow">{tp.type || '专题追踪'}</span>
                  <span className="mono muted-sm">{tp.updated_at ? tp.updated_at.slice(0, 10) : ''}</span>
                </div>
                <h4>
                  {isSafeHttpUrl(tp.url) ? (
                    <a href={tp.url} target="_blank" rel="noopener noreferrer">
                      {tp.title} ↗
                    </a>
                  ) : (
                    tp.title
                  )}
                </h4>
                {tp.propagation_chain.length > 0 && (
                  <div className="ths-chain-row">
                    {tp.propagation_chain.map((step, idx) => (
                      <span key={`${tp.id}-${idx}`} className="ths-chain-step">
                        {idx > 0 && <em className="sep">→</em>}
                        {step}
                      </span>
                    ))}
                  </div>
                )}
              </article>
            ))
          )}
        </div>
      )}
    </section>
  );
}
