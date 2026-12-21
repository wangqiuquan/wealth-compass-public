import React, { useMemo, useState } from 'react';
import type { GlobalSnapshot, StockItem, StockStyle } from '../types';
import { chgClass, fmtNum, fmtPct, fmtPrice, fmtYi, tempColor } from '../format';

interface Props {
  globalSnap: GlobalSnapshot;
  favStocks: Set<string>;
  onToggleFavStock: (code: string) => void;
}

type SubView = 'global' | 'indices' | 'stocks';

const STYLE_MAP: Record<StockStyle, string> = {
  blue_chip: '稳健蓝筹',
  white_horse: '核心白马',
  hard_tech: 'A股硬科技',
  hk_unicorn: '港股独角兽',
};

function ChannelSvg({ stock }: { stock: StockItem }) {
  const isPe = stock.val_series.filter((p) => p.pe !== null && p.pe > 0 && p.pe < 200).length >= 2;
  const pts = isPe ? stock.val_series.filter((p) => p.pe !== null && p.pe > 0 && p.pe < 200) : stock.val_series.filter((p) => p.px > 0);
  if (pts.length < 2) return null;
  const bands = isPe ? stock.pe_bands : (stock.price_bands || { p20: 0, p50: 0, p80: 0 });
  const vals = pts.map((p) => (isPe ? (p.pe as number) : p.px));
  const minV = Math.max(0, Math.min(...vals, bands.p20 || vals[0]) * 0.9);
  const maxV = Math.max(...vals, bands.p80 || vals[0]) * 1.08;
  const span = Math.max(1, maxV - minV);
  const W = 580;
  const H = 180;
  const padL = 42;
  const padR = 14;
  const padT = 14;
  const padB = 24;
  const iW = W - padL - padR;
  const iH = H - padT - padB;
  const xOf = (i: number) => padL + (i / (pts.length - 1)) * iW;
  const yOf = (v: number) => padT + ((maxV - v) / span) * iH;
  const line = vals.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`).join(' ');
  const sym = stock.currency === 'HKD' ? 'HK$' : '¥';
  return (
    <div>
      <div className="muted-sm" style={{ marginBottom: 4 }}>
        {isPe ? `5年PE估值通道（便宜线 ${bands.p20} · 中位 ${bands.p50} · 偏贵线 ${bands.p80}）` : `5年股价位置通道（低位 ${sym}${bands.p20} · 中位 ${sym}${bands.p50} · 高位 ${sym}${bands.p80}）`}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="svg-chart">
        {bands.p80 > bands.p20 && <rect x={padL} y={yOf(bands.p80)} width={iW} height={Math.max(0, yOf(bands.p20) - yOf(bands.p80))} fill="#f1f5f9" />}
        {bands.p80 > 0 && <line x1={padL} y1={yOf(bands.p80)} x2={W - padR} y2={yOf(bands.p80)} stroke="#d97706" strokeDasharray="4 4" />}
        {bands.p50 > 0 && <line x1={padL} y1={yOf(bands.p50)} x2={W - padR} y2={yOf(bands.p50)} stroke="#64748b" strokeDasharray="3 3" />}
        {bands.p20 > 0 && <line x1={padL} y1={yOf(bands.p20)} x2={W - padR} y2={yOf(bands.p20)} stroke="#16a34a" strokeDasharray="4 4" />}
        <path d={line} fill="none" stroke="#0f766e" strokeWidth="2" />
        <text x={padL - 5} y={yOf(maxV) + 8} textAnchor="end" fontSize="10" fill="#64748b">{maxV.toFixed(0)}</text>
        <text x={padL - 5} y={yOf(minV)} textAnchor="end" fontSize="10" fill="#64748b">{minV.toFixed(0)}</text>
        <text x={padL} y={H - 5} fontSize="10" fill="#64748b">{pts[0].d.slice(0, 7)}</text>
        <text x={W - padR} y={H - 5} textAnchor="end" fontSize="10" fill="#64748b">{pts[pts.length - 1].d.slice(0, 7)}</text>
      </svg>
    </div>
  );
}

export function GlobalMarketsTab({ globalSnap, favStocks, onToggleFavStock }: Props) {
  const [view, setView] = useState<SubView>('global');
  const [style, setStyle] = useState<'all' | StockStyle>('all');
  const [stockQ, setStockQ] = useState('');
  const [selCode, setSelCode] = useState(globalSnap.stocks[0]?.code || '');

  const stocks = useMemo(() => {
    const q = stockQ.trim().toLowerCase();
    return globalSnap.stocks
      .filter((s) => (style === 'all' || s.style === style) && (!q || `${s.name} ${s.code} ${s.sector} ${s.one_liner || ''}`.toLowerCase().includes(q)))
      .sort((a, b) => b.ref_score - a.ref_score);
  }, [globalSnap.stocks, style, stockQ]);

  const sel = globalSnap.stocks.find((s) => s.code === selCode) || stocks[0] || null;
  const pxSym = (s: StockItem) => (s.currency === 'HKD' ? 'HK$' : '¥');

  return (
    <div className="stack">
      <section className="card">
        <div className="chip-row wrap">
          <button type="button" className={`chip-btn ${view === 'global' ? 'active' : ''}`} onClick={() => setView('global')}>
            🌍 全球市场全景 ({globalSnap.global_assets.length})
          </button>
          <button type="button" className={`chip-btn ${view === 'indices' ? 'active' : ''}`} onClick={() => setView('indices')}>
            📊 重点指数估值 ({globalSnap.indices.length})
          </button>
          <button type="button" className={`chip-btn ${view === 'stocks' ? 'active' : ''}`} onClick={() => setView('stocks')}>
            🏢 优质公司体检 ({globalSnap.stocks.length})
          </button>
        </div>
      </section>

      {view === 'global' && (
        <section className="card">
          <div className="card-head compact">
            <div>
              <h2>全球股市与核心宏观资产一览</h2>
              <p className="card-sub">覆盖中美港日欧股市、黄金、美债收益率、恐慌指数与汇率，右侧附大白话含义。</p>
            </div>
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>资产</th>
                  <th className="num">最新报价</th>
                  <th className="num">日涨跌</th>
                  <th>大白话含义</th>
                </tr>
              </thead>
              <tbody>
                {globalSnap.global_assets.map((a) => (
                  <tr key={a.id}>
                    <td><strong>{a.name}</strong></td>
                    <td className="num mono">{fmtPrice(a.price)} {a.unit}</td>
                    <td className={`num mono ${chgClass(a.change_1d)}`}>{fmtPct(a.change_1d, 2, true)}</td>
                    <td className="wrap-cell muted-sm">{a.plain_note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {view === 'indices' && (
        <section className="card">
          <div className="card-head compact">
            <div>
              <h2>24 只重点指数估值与大白话信号</h2>
              <p className="card-sub">优先关注标着「便宜可定投」（历史PE分位≤30%）的宽基或红利指数，少追「偏贵别追高」。</p>
            </div>
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>指数</th>
                  <th>信号</th>
                  <th className="num">PE</th>
                  <th className="num">PE分位</th>
                  <th className="num">PB分位</th>
                  <th className="num">股息率</th>
                  <th className="num">ROE</th>
                  <th className="num">日涨跌</th>
                </tr>
              </thead>
              <tbody>
                {[...globalSnap.indices]
                  .sort((a, b) => (a.pe_pct ?? 9) - (b.pe_pct ?? 9))
                  .map((i) => {
                    const isLow = i.eva_type === 'low' || (i.pe_pct !== null && i.pe_pct <= 0.3);
                    const isHigh = i.eva_type === 'high' || (i.pe_pct !== null && i.pe_pct >= 0.7);
                    const sig = isLow ? { t: '便宜可定投', c: 'low' } : isHigh ? { t: '偏贵别追高', c: 'high' } : { t: '合理可拿着', c: 'mid' };
                    return (
                      <tr key={i.dj}>
                        <td><strong>{i.name}</strong> <span className="muted-sm mono">{i.code}</span></td>
                        <td><span className={`diag-badge tone-${sig.c}`}>{sig.t}</span></td>
                        <td className="num mono">{fmtNum(i.pe, 1)}</td>
                        <td className="num mono" style={{ color: tempColor(i.pe_pct !== null ? i.pe_pct * 100 : null) }}>
                          {i.pe_pct !== null ? `${(i.pe_pct * 100).toFixed(1)}%` : '—'}
                        </td>
                        <td className="num mono">{i.pb_pct !== null ? `${(i.pb_pct * 100).toFixed(1)}%` : '—'}</td>
                        <td className="num mono">{i.dividend_yield ? `${(i.dividend_yield * 100).toFixed(2)}%` : '—'}</td>
                        <td className="num mono">{i.roe ? `${(i.roe * 100).toFixed(1)}%` : '—'}</td>
                        <td className={`num mono ${chgClass(i.change_1d)}`}>{fmtPct(i.change_1d, 2, true)}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {view === 'stocks' && (
        <div className="stack">
          <section className="card">
            <div className="toolbar-line">
              <div className="chip-row wrap">
                <button type="button" className={`chip-btn ${style === 'all' ? 'active' : ''}`} onClick={() => setStyle('all')}>全部 ({globalSnap.stocks.length})</button>
                {(['blue_chip', 'white_horse', 'hard_tech', 'hk_unicorn'] as StockStyle[]).map((st) => (
                  <button key={st} type="button" className={`chip-btn ${style === st ? 'active' : ''}`} onClick={() => setStyle(st)}>
                    {STYLE_MAP[st]} ({globalSnap.stocks.filter((x) => x.style === st).length})
                  </button>
                ))}
              </div>
              <input type="search" className="input search-sm" placeholder="搜索公司/业务…" value={stockQ} onChange={(e) => setStockQ(e.target.value)} />
            </div>
          </section>

          <div className="stocks-split">
            <div className="card stock-list-box">
              {stocks.map((st) => (
                <button
                  key={`${st.exch}.${st.code}`}
                  type="button"
                  className={`s-row ${sel?.code === st.code ? 'active' : ''}`}
                  onClick={() => setSelCode(st.code)}
                >
                  <div className="s-row-top">
                    <strong>{st.name} <small className="muted-sm mono">{st.code}</small></strong>
                    <span className="mono">{pxSym(st)}{st.price.toFixed(2)}</span>
                  </div>
                  <div className="s-row-sub">
                    <span className="pill">{STYLE_MAP[st.style]}</span>
                    <span className={`mono ${chgClass(st.change_1d)}`}>{fmtPct(st.change_1d, 2, true)}</span>
                    <span className="mono">参考分 {st.ref_score.toFixed(0)}</span>
                    {favStocks.has(st.code) && <span style={{ color: '#d97706' }}>★</span>}
                  </div>
                </button>
              ))}
            </div>

            {sel && (
              <div className="stack">
                <section className="card">
                  <div className="card-head compact">
                    <div>
                      <h2>{sel.name} <span className="muted-sm mono">{sel.exch}.{sel.code}</span></h2>
                      <p className="card-sub">{sel.sector} · 市值 {fmtYi(sel.market_cap_yi)}{sel.currency === 'HKD' ? '港元' : ''}</p>
                    </div>
                    <button type="button" className={`btn-soft ${favStocks.has(sel.code) ? 'is-gold' : ''}`} onClick={() => onToggleFavStock(sel.code)}>
                      {favStocks.has(sel.code) ? '★ 已收藏' : '☆ 收藏'}
                    </button>
                  </div>
                  {(sel.one_liner || sel.moat) && (
                    <div className="intro-strip">
                      <p><strong>一句话看懂：</strong>{sel.one_liner}</p>
                      <p><strong>核心护城河：</strong>{sel.moat}</p>
                    </div>
                  )}
                  {sel.plain_diagnosis && (
                    <div className="diag-4">
                      {[
                        ['贵不贵？', sel.plain_diagnosis.valuation_badge, sel.plain_diagnosis.valuation_tone, sel.plain_diagnosis.valuation_text],
                        ['赚不赚钱？', sel.plain_diagnosis.profit_badge, sel.plain_diagnosis.profit_tone, sel.plain_diagnosis.profit_text],
                        ['增不增长？', sel.plain_diagnosis.growth_badge, sel.plain_diagnosis.growth_tone, sel.plain_diagnosis.growth_text],
                        ['稳不稳？', sel.plain_diagnosis.safety_badge, sel.plain_diagnosis.safety_tone, sel.plain_diagnosis.safety_text],
                      ].map(([q, b, t, txt]) => (
                        <div key={q} className="diag-cell">
                          <div className="diag-top"><strong>{q}</strong><span className={`diag-badge tone-${t}`}>{b}</span></div>
                          <p>{txt}</p>
                        </div>
                      ))}
                    </div>
                  )}
                  {sel.plain_diagnosis && (
                    <div className="hint-strip"><strong>观察结论：</strong>{sel.plain_diagnosis.action_hint}</div>
                  )}
                </section>

                <section className="card">
                  <ChannelSvg stock={sel} />
                </section>

                <section className="card">
                  <div className="card-head compact"><h3>近 8 期核心财报（人话：ROE高=赚钱强，毛利率高=壁垒深）</h3></div>
                  <div className="table-scroll">
                    <table className="data-table compact">
                      <thead>
                        <tr>
                          <th>报告期</th><th className="num">营收(亿)</th><th className="num">营收YoY</th><th className="num">净利(亿)</th><th className="num">净利YoY</th><th className="num">ROE</th><th className="num">毛利率</th><th className="num">负债率</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sel.financials.map((f) => (
                          <tr key={f.report_date}>
                            <td className="mono">{f.period}</td>
                            <td className="num mono">{fmtNum(f.revenue_yi, 1)}</td>
                            <td className={`num mono ${chgClass(f.revenue_yoy)}`}>{fmtPct(f.revenue_yoy, 1, true)}</td>
                            <td className="num mono">{fmtNum(f.profit_yi, 1)}</td>
                            <td className={`num mono ${chgClass(f.profit_yoy)}`}>{fmtPct(f.profit_yoy, 1, true)}</td>
                            <td className="num mono">{fmtPct(f.roe, 1)}</td>
                            <td className="num mono">{fmtPct(f.gross_margin, 1)}</td>
                            <td className="num mono">{fmtPct(f.debt_ratio, 1)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
