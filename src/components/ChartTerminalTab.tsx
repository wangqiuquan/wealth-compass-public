import { acceptsQuote, analysisStamp, hasOverlapDrift, mergeBars, preciseDaily, quoteDay, quoteStatus, useAutoRefresh, useFeed } from '../services/live';
import MarketDepth from './MarketDepth';
import { ChartEvents } from './ChartEvents';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type Time,
} from 'lightweight-charts';
import type {
  EtfProfileItem,
  GlobalSnapshot,
  LiveFuyaoNoticeDetail,
  LiveFuyaoStockIntel,
  MasterStylePref,
  StockCashflowRow,
  StockDividendRow,
  StockItem,
  StockNewsItem,
  StockNoticeItem,
  StockReportItem,
  WatchItem,
} from '../types';
import {
  fetchEtfProfilesMap,
  fetchLiveEtfProfile,
  fetchLiveNoticeDetail,
  fetchLiveStockIntel,
  getEtfProfilesPctUnit,
} from '../services/fuyaoProxy';
import type { TabKey } from '../App';
import { chgClass, fmtNum, fmtPct, fmtYi, tempColor } from '../format';
import {
  fetchFullKline,
  fetchIntradayTrends,
  fetchKline,
  fetchLiveQuote,
  fetchStockCashflow,
  fetchStockDividends,
  fetchStockFinancials,
  fetchStockNews,
  fetchStockNotices,
  fetchStockReports,
  fetchZzshareValuationHistory,
  inferIsEtf,
  searchAShareAndEtf,
  type IntradayResult,
  type KlineBar,
  type LiveQuote,
  type SearchCandidate,
  type ValuationPoint,
} from '../services/eastmoney';
import {
  buildEtfMetrics,
  buildFinancialOneLiner,
  buildLiveStockAnalysis,
  buildTechnicalDiagnosis,
  calcBOLL,
  calcMACD,
  calcRSI,
  calcSMA,
  matchIndexForEtf,
} from '../services/analysis';
import {
  MASTER_STYLES,
  buildDeepHealth,
  evaluateCostBasis,
  evaluateEtfMasters,
  evaluateStockMasters,
  type MasterReport,
} from '../services/masters';
import { SAME_POOL_EMPIRICAL, fetchValidationSummary, fmtStatPct, type ValidationSummary } from '../services/validationStats';

interface Props {
  globalSnap: GlobalSnapshot | null;
  initialTarget: WatchItem | null;
  watchlist: WatchItem[];
  darkMode: boolean;
  costLines: Record<string, number>;
  masterStyle: MasterStylePref;
  onToggleDark: () => void;
  onToggleWatch: (item: WatchItem) => void;
  onSetCostLine: (secid: string, price: number | null) => void;
  onChangeMasterStyle: (pref: MasterStylePref) => void;
  onJump: (tab: TabKey) => void;
  onOpenProChart?: (item: WatchItem) => void;
  onToast: (msg: string) => void;
}

type TimeframeKey = 'intraday' | '5' | '15' | '60' | '101' | '102' | '103';
type SubPaneKey = 'macd' | 'rsi' | 'none';

const TIMEFRAMES: { key: TimeframeKey; label: string; limit: number }[] = [
  { key: 'intraday', label: '分时', limit: 242 },
  { key: '5', label: '5分', limit: 240 },
  { key: '15', label: '15分', limit: 240 },
  { key: '60', label: '60分', limit: 240 },
  { key: '101', label: '日K', limit: 420 },
  { key: '102', label: '周K', limit: 260 },
  { key: '103', label: '月K', limit: 180 },
];

const QUICK_PRESETS: WatchItem[] = [
  { code: '600519', name: '贵州茅台', secid: '1.600519', exch: 'SH', isEtf: false },
  { code: '300750', name: '宁德时代', secid: '0.300750', exch: 'SZ', isEtf: false },
  { code: '600900', name: '长江电力', secid: '1.600900', exch: 'SH', isEtf: false },
  { code: '510300', name: '沪深300ETF', secid: '1.510300', exch: 'SH', isEtf: true },
  { code: '510880', name: '红利ETF', secid: '1.510880', exch: 'SH', isEtf: true },
];

const FIN_GLOSSARY = [
  { k: '营收/扣非', v: '主业收入与剔除补贴/卖资产后的真实利润' },
  { k: 'YoY', v: '同比去年增减（红涨绿跌）' },
  { k: 'ROE/ROIC', v: '股东与总投入资本回报率，>15% 较优' },
  { k: '净现比', v: '经营现金流÷净利润，≥1.0 代表真金白银' },
  { k: '毛利/净利', v: '定价壁垒与最终留存比例' },
  { k: '负债率', v: '非金融 <45% 较稳健' },
  { k: 'EPS', v: '每股摊薄净利润' },
];

function MastersRoundtableBlock({
  report,
  stylePref,
  onChangeStyle,
}: {
  report: MasterReport;
  stylePref: MasterStylePref;
  onChangeStyle: (pref: MasterStylePref) => void;
}) {
  const [valSummary, setValSummary] = useState<ValidationSummary | null>(null);
  useEffect(() => {
    let alive = true;
    fetchValidationSummary().then((s) => {
      if (alive && s) setValSummary(s);
    });
    return () => {
      alive = false;
    };
  }, []);
  const g12 = valSummary?.graham12m;
  const o12 = valSummary?.oneil12m;
  const winTxt =
    g12 && o12
      ? `格雷厄姆 ${fmtStatPct(g12.winRate)} · 欧奈尔 ${fmtStatPct(o12.winRate)}`
      : g12
      ? `格雷厄姆 ${fmtStatPct(g12.winRate)}`
      : o12
      ? `欧奈尔 ${fmtStatPct(o12.winRate)}`
      : '暂无样本';
  const ddTxt =
    g12 && o12
      ? `${fmtStatPct(g12.avgDd)} ~ ${fmtStatPct(o12.avgDd)}`
      : g12?.avgDd != null
      ? fmtStatPct(g12.avgDd)
      : o12?.avgDd != null
      ? fmtStatPct(o12.avgDd)
      : '—';
  const winRates = [g12?.winRate, o12?.winRate].filter((x): x is number => x != null && Number.isFinite(x));
  const winRangeTxt =
    winRates.length >= 2
      ? `${fmtStatPct(Math.min(...winRates))}–${fmtStatPct(Math.max(...winRates))}`
      : winRates.length === 1
      ? fmtStatPct(winRates[0])
      : '待更新';
  const settledCount = valSummary?.settledForwardCount ?? 0;
  const forwardStatusTxt =
    valSummary === null
      ? '前向跟踪统计加载中。'
      : settledCount > 0
      ? `上线后无幸存者偏差的前向跟踪已到期结算 ${settledCount} 条。`
      : '上线后无幸存者偏差的前向跟踪尚未到期结算。';
  const colsClass = report.mode === 'etf' ? 'masters-grid-3' : 'masters-grid-6';
  return (
    <div className="sheet-section masters-section">
      <div className="sheet-sec-head masters-head-row">
        <div>
          <h3>投资大师圆桌 · 研究推演</h3>
          <span className="muted-sm">
            {report.mode === 'etf'
              ? 'ETF 多视角分析（指数配置 + 周期温度 + 趋势动量），随实时行情与溢折率动态重算'
              : '独立指标评分，联动实时股价、扣非、现金流、分红、大盘温度与技术均线'}
          </span>
        </div>
        <div className="style-switch-group" role="group" aria-label="投资风格权重">
          {MASTER_STYLES.map((st) => (
            <button
              key={st.key}
              type="button"
              className={`style-switch-btn ${stylePref === st.key ? 'active' : ''}`}
              title={st.desc}
              onClick={() => onChangeStyle(st.key)}
            >
              {st.label}
            </button>
          ))}
        </div>
      </div>

      {/* Composite Consensus Strip */}
      <div className={`masters-consensus tone-${report.verdictTone}`}>
        <div className="masters-comp-score-box">
          <span className="muted-sm">加权综合分（{report.styleLabel}）</span>
          <div className="masters-comp-num-row">
            <strong className="mono">{report.compositeScore}</strong>
            <span className={`verdict-pill tone-${report.verdictTone}`}>{report.verdictLabel}</span>
          </div>
          {report.dcaMultiple && (
            <div className="masters-dca-chip mono">参考定投：{report.dcaMultiple}</div>
          )}
        </div>
        <div className="masters-comp-plan">
          <p className="muted-sm">{report.evidence.axes.map(a=>a.name+' '+(a.score??'—')).join(' · ')} · 数据覆盖 {report.evidence.coverage}%</p>
          <p className="masters-action-text">
            <strong>判断依据 · </strong>{report.actionPlan}
          </p>
          {report.invalidationRules.length > 0 && (
            <ul className="masters-redlines">
              {report.invalidationRules.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Empirical Credibility & Validation Strip */}
      <div className="masters-credibility">
        <div className="masters-cred-top">
          <div className="masters-cred-title">
            <span className="masters-cred-badge">评分可信度实证</span>
            <strong>辅助筛查参考 · 不可直接跟单</strong>
          </div>
          {valSummary && (
            <span className="mono muted-sm">
              样本基准 {valSummary.cutoff} · 规则 {valSummary.rule}
            </span>
          )}
        </div>
        <div className="masters-cred-pills mono">
          <div className="masters-cred-pill">
            <span>12M 跑赢基准胜率</span>
            <strong>{winTxt}</strong>
          </div>
          <div className="masters-cred-pill">
            <span>历史平均最大回撤</span>
            <strong className="down">{ddTxt}</strong>
          </div>
          <div className="masters-cred-pill">
            <span>同池防陷阱实测 (12M)</span>
            <strong>
              低PE中位 {fmtStatPct(SAME_POOL_EMPIRICAL.lowPeMedian, true)} vs 中位PE {fmtStatPct(SAME_POOL_EMPIRICAL.midPeMedian, true)}
            </strong>
          </div>
          <div className="masters-cred-pill">
            <span>上线无偏前向跟踪</span>
            <strong>
              已归档 {valSummary?.tracking ?? '—'} 条 · 到期 {valSummary?.settledForwardCount ?? 0} 条
            </strong>
          </div>
        </div>
        <details className="masters-cred-details">
          <summary>查看实证拆解：能信什么 / 不能信什么 / 怎么用</summary>
          <div className="masters-cred-cols">
            <div className="masters-cred-col is-ok">
              <strong>可信度较高的用途</strong>
              <ul>
                <li>30 秒排雷体检：快速标出扣非虚胖、经营现金流背离、高负债与 ETF 高溢价风险。</li>
                <li>多维交叉核对：防止只盯单一低 PE 或单根均线产生盲区。</li>
                <li>缩短研究清单：把全市场筛成 10–20 只候选后再做精读。</li>
              </ul>
            </div>
            <div className="masters-cred-col is-warn">
              <strong>明确失灵与风险边界</strong>
              <ul>
                <li>
                  12M 跑赢基准胜率{winRates.length > 0 ? `约 ${winRangeTxt}` : '暂缺'}（接近抛硬币）；平均超额（如{' '}
                  {g12 ? fmtStatPct(g12.avgExcess, true) : '暂缺'}）受精选池幸存者偏差与少数大牛股右尾拉动。
                </li>
                <li>
                  防不住低估值陷阱：同池 {SAME_POOL_EMPIRICAL.samples12m} 个 12M 扩展窗口样本中，低 PE 高分组中位收益{' '}
                  {fmtStatPct(SAME_POOL_EMPIRICAL.lowPeMedian, true)}（胜率 {fmtStatPct(SAME_POOL_EMPIRICAL.lowPePosRate)}）反输中位估值组{' '}
                  {fmtStatPct(SAME_POOL_EMPIRICAL.midPeMedian, true)}
                  {g12?.worst ? `（最差案例如 ${g12.worst.name} ${fmtStatPct(g12.worst.excess, true)}）` : ''}。
                </li>
                <li>
                  {forwardStatusTxt}且财务指标无法识别管理层诚信、政策剧变与护城河瓦解。
                </li>
              </ul>
            </div>
          </div>
          <p className="masters-cred-rule">
            建议用法：仅作初筛与排雷（决策参考权重 ≤ 40%）；实盘买入前须核实 F10 主营构成、最新公告与商业模式，并做好分散与仓位纪律。
          </p>
        </details>
      </div>

      {/* Individual Distilled Master Verdicts */}
      <div className={colsClass}>
        {report.verdicts.map((v) => (
          <article key={v.id} className={`master-card tone-${v.tone}`}>
            <div className="master-card-top">
              <div>
                <strong>{v.name}</strong>
                <span className="master-school">{v.school} · {v.source}</span>
              </div>
              <span className={`verdict-pill tone-${v.tone}`}>{v.badge}</span>
            </div>
            {v.score!==null && <div className="master-score-row mono">
              <div className="master-bar-track">
                <div className={`master-bar-fill tone-${v.tone}`} style={{ width: `${v.score}%` }} />
              </div>
              <strong>{v.score}</strong>
            </div>}
            {v.signals.length > 0 && (
              <div className="master-signals mono">
                {v.signals.map((sig, idx) => (
                  <span key={idx}>{sig}</span>
                ))}
              </div>
            )}
            <p className="master-comment">{v.comment}</p>
            <a className="link-arrow" href={'#books/'+encodeURIComponent(
              v.name==='巴菲特与芒格'?'巴菲特致股东的信':v.source.match(/《([^》]+)》/)?.[1]??v.name
            )}>查阅相关书目 →</a>

          </article>
        ))}
      </div>

      <p className="masters-disclaimer">{report.disclaimer}</p>
    </div>
  );
}

function formatBarTime(t: Time, isIntraday: boolean): string {
  if (typeof t === 'string') return t;
  if (typeof t === 'number') {
    const dt = new Date(t * 1000);
    const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const da = String(dt.getUTCDate()).padStart(2, '0');
    if (!isIntraday) return `${dt.getUTCFullYear()}-${mo}-${da}`;
    const hh = String(dt.getUTCHours()).padStart(2, '0');
    const mi = String(dt.getUTCMinutes()).padStart(2, '0');
    return `${mo}-${da} ${hh}:${mi}`;
  }
  return '';
}

function PriceOrPeSvg({
  pts,
  bands,
  mode,
  decimals,
}: {
  pts: { d: string; val: number; px?: number }[];
  bands: { p20: number; p50: number; p80: number };
  mode: 'pe' | 'pb' | 'price';
  decimals: number;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const chart = useMemo(() => {
    if (pts.length < 2) return null;
    const W = 680;
    const H = 204;
    const padL = 52;
    const padR = 14;
    const padT = 16;
    const padB = 26;
    const iW = W - padL - padR;
    const iH = H - padT - padB;
    const vals = pts.map((p) => p.val);
    const bVals = [bands.p20, bands.p50, bands.p80].filter((x) => x > 0);
    const minV = Math.max(0, Math.min(...vals, ...bVals) * 0.9);
    const maxV = Math.max(...vals, ...bVals) * 1.08;
    const span = Math.max(0.01, maxV - minV);
    const xOf = (i: number) => padL + (i / (pts.length - 1)) * iW;
    const yOf = (v: number) => padT + ((maxV - v) / span) * iH;
    const lineD = vals.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`).join(' ');
    const yTicks = [0, 0.33, 0.66, 1].map((t) => minV + t * span);
    const xTicks = [0, Math.floor(pts.length * 0.5), pts.length - 1];
    return { W, H, padL, padR, padT, iW, iH, xOf, yOf, lineD, yTicks, xTicks };
  }, [pts, bands]);

  if (!chart) return <div className="muted-sm">暂无足够 5 年历史序列</div>;
  const active = hoverIdx !== null ? pts[hoverIdx] : pts[pts.length - 1];
  const metricLabel = mode === 'pe' ? 'PE' : mode === 'pb' ? 'PB' : '价格';
  const fmtVal = (v: number) => (mode === 'price' ? `¥${v.toFixed(decimals)}` : mode === 'pb' ? v.toFixed(2) : v.toFixed(1));

  return (
    <div>
      <div className="chart-bar-meta">
        <div className="chart-readout mono">
          <span><strong>{active.d}</strong></span>
          <span>{metricLabel} <strong className="accent-ink">{fmtVal(active.val)}</strong></span>
          {mode !== 'price' && active.px !== undefined && (
            <span>股价 <strong>¥{active.px.toFixed(decimals)}</strong></span>
          )}
        </div>
        <div className="chart-legend mono">
          <span>20分位({fmtVal(bands.p20)})</span>
          <span>中位({fmtVal(bands.p50)})</span>
          <span>80分位({fmtVal(bands.p80)})</span>
        </div>
      </div>
      <svg
        viewBox={`0 0 ${chart.W} ${chart.H}`}
        className="svg-chart"
        style={{ width: '100%', height: 'auto', display: 'block', cursor: 'crosshair' }}
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * chart.W;
          const t = (relX - chart.padL) / chart.iW;
          setHoverIdx(Math.max(0, Math.min(pts.length - 1, Math.round(t * (pts.length - 1)))));
        }}
      >
        {bands.p80 > bands.p20 && (
          <rect
            x={chart.padL}
            y={chart.yOf(bands.p80)}
            width={chart.iW}
            height={Math.max(0, chart.yOf(bands.p20) - chart.yOf(bands.p80))}
            fill="#F4F1EA"
          />
        )}
        {chart.yTicks.map((v, i) => (
          <g key={i}>
            <line x1={chart.padL} y1={chart.yOf(v)} x2={chart.W - chart.padR} y2={chart.yOf(v)} stroke="#EAE5DC" strokeWidth="1" />
            <text x={chart.padL - 7} y={chart.yOf(v) + 3.5} textAnchor="end" fontSize="10" fill="#767168" fontFamily="ui-monospace, monospace">
              {mode === 'pb' ? v.toFixed(1) : mode === 'pe' ? v.toFixed(0) : v.toFixed(decimals === 3 ? 2 : 0)}
            </text>
          </g>
        ))}
        {bands.p80 > 0 && <line x1={chart.padL} y1={chart.yOf(bands.p80)} x2={chart.W - chart.padR} y2={chart.yOf(bands.p80)} stroke="#8C2D19" strokeDasharray="4 4" strokeWidth="1" />}
        {bands.p50 > 0 && <line x1={chart.padL} y1={chart.yOf(bands.p50)} x2={chart.W - chart.padR} y2={chart.yOf(bands.p50)} stroke="#9A9389" strokeDasharray="3 3" strokeWidth="1" />}
        {bands.p20 > 0 && <line x1={chart.padL} y1={chart.yOf(bands.p20)} x2={chart.W - chart.padR} y2={chart.yOf(bands.p20)} stroke="#1B6B4F" strokeDasharray="4 4" strokeWidth="1" />}
        <path d={chart.lineD} fill="none" stroke="#141413" strokeWidth="1.7" strokeLinejoin="round" />
        {chart.xTicks.map((idx) => (
          <text
            key={idx}
            x={chart.xOf(idx)}
            y={chart.H - 7}
            textAnchor={idx === 0 ? 'start' : idx === pts.length - 1 ? 'end' : 'middle'}
            fontSize="10"
            fill="#767168"
            fontFamily="ui-monospace, monospace"
          >
            {pts[idx].d.slice(0, 7)}
          </text>
        ))}
        {hoverIdx !== null && (
          <g>
            <line x1={chart.xOf(hoverIdx)} y1={chart.padT} x2={chart.xOf(hoverIdx)} y2={chart.padT + chart.iH} stroke="#8C2D19" strokeWidth="1" strokeDasharray="2 2" />
            <circle cx={chart.xOf(hoverIdx)} cy={chart.yOf(active.val)} r="3.8" fill="#8C2D19" stroke="#FAF8F4" strokeWidth="1.5" />
          </g>
        )}
      </svg>
    </div>
  );
}

function RevProfitChart({ financials }: { financials: StockItem['financials'] }) {
  const periods = [...financials].slice(0, 6).reverse();
  if (!periods.length) return <div className="muted-sm">暂无财报数据</div>;
  const W = 680;
  const H = 192;
  const padL = 50;
  const padR = 14;
  const padT = 18;
  const padB = 34;
  const iW = W - padL - padR;
  const iH = H - padT - padB;
  const maxVal = Math.max(1, ...periods.map((p) => Math.max(p.revenue_yi || 0, Math.abs(p.profit_yi || 0)))) * 1.15;
  const slotW = iW / periods.length;
  const barW = Math.min(28, slotW * 0.34);

  return (
    <div>
      <div className="chart-bar-meta">
        <span className="muted-sm">单位：亿（报告期累计营业收入与归母净利润）</span>
        <div className="chart-legend">
          <span><i className="leg-box" style={{ background: '#141413' }} />营业收入</span>
          <span><i className="leg-box" style={{ background: '#8C2D19' }} />归母净利润</span>
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="svg-chart" style={{ width: '100%', height: 'auto', display: 'block' }}>
        {[0, 0.5, 1].map((t) => {
          const y = padT + (1 - t) * iH;
          const val = maxVal * t;
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#EAE5DC" strokeWidth="1" />
              <text x={padL - 7} y={y + 3.5} textAnchor="end" fontSize="10" fill="#767168" fontFamily="ui-monospace, monospace">
                {val >= 10000 ? `${(val / 10000).toFixed(1)}万` : val.toFixed(0)}
              </text>
            </g>
          );
        })}
        {periods.map((p, i) => {
          const cx = padL + i * slotW + slotW / 2;
          const revH = Math.max(2, ((p.revenue_yi || 0) / maxVal) * iH);
          const profH = Math.max(2, (Math.max(0, p.profit_yi || 0) / maxVal) * iH);
          return (
            <g key={p.report_date}>
              <rect x={cx - barW - 2} y={padT + iH - revH} width={barW} height={revH} fill="#141413" />
              <rect x={cx + 2} y={padT + iH - profH} width={barW} height={profH} fill="#8C2D19" />
              <text x={cx} y={H - 15} textAnchor="middle" fontSize="10" fill="#3A3835" fontFamily="ui-monospace, monospace">
                {p.period.replace('20', "'")}
              </text>
              {p.profit_yoy !== null && (
                <text x={cx} y={H - 2} textAnchor="middle" fontSize="9.5" fontWeight="600" fill={p.profit_yoy >= 0 ? '#B83227' : '#1B6B4F'} fontFamily="ui-monospace, monospace">
                  利{p.profit_yoy >= 0 ? '+' : ''}{(p.profit_yoy * 100).toFixed(0)}%
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function ChartTerminalTab({
  globalSnap,
  initialTarget,
  watchlist,
  darkMode,
  costLines,
  masterStyle,
  onToggleDark,
  onToggleWatch,
  onSetCostLine,
  onChangeMasterStyle,
  onJump,
  onOpenProChart,
  onToast,
}: Props) {
  const [target, setTarget] = useState<WatchItem>(() => initialTarget || watchlist[0] || QUICK_PRESETS[0]);
  const [timeframe, setTimeframe] = useState<TimeframeKey>('101');
  const [fqt, setFqt] = useState<0 | 1 | 2>(1);
  const [fullHistory, setFullHistory] = useState(false);
  const [showMA, setShowMA] = useState<{ ma5: boolean; ma20: boolean; ma60: boolean; ma250: boolean }>({
    ma5: true,
    ma20: true,
    ma60: true,
    ma250: false,
  });
  const [showEvents, setShowEvents] = useState(true);
  const eventChart = useRef<IChartApi | null>(null);
  const [chartRevision, bumpChart] = useState(0);
  const [showBoll, setShowBoll] = useState(false);
  const [showVol, setShowVol] = useState(true);
  const [subPane, setSubPane] = useState<SubPaneKey>('macd');
  const [sideTab, setSideTab] = useState<'watch' | 'tech'>('watch');

  // Search box state
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [dropOpen, setDropOpen] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  // Market data state
  const [latestQuote, setQuote] = useState<LiveQuote | null>(null);
  const quote = latestQuote?.secid === target.secid ? latestQuote : null;
  const [chartErr, setChartErr] = useState<string | null>(null);
  const [rawBars, setBars] = useState<KlineBar[]>([]);
  const [intraday, setIntraday] = useState<IntradayResult | null>(null);
  const [dailyHistory, setDailyBars] = useState<KlineBar[]>([]);
  const [weeklyBars, setWeeklyBars] = useState<KlineBar[]>([]);
  const [financials, setFinancials] = useState<StockItem['financials']>([]);
  const [cashflow, setCashflow] = useState<StockCashflowRow[]>([]);
  const [dividends, setDividends] = useState<StockDividendRow[]>([]);
  const [valHistory, setValHistory] = useState<ValuationPoint[]>([]);
  const navInfo = quote?.navInfo ?? null;
  const [quoteFailed,setQuoteFailed] = useState(false);
  const [flowTick,setFlowTick] = useState(-1);
  const [intelTick,setIntelTick] = useState(-1);
  const dailyBars = useMemo(() => preciseDaily(dailyHistory,quote,'101',1),[dailyHistory,quote]);
  const quoteOnly = Boolean(chartErr && !rawBars.length && !fullHistory);
  const bars = useMemo(() => quoteOnly ? quoteDay(quote,timeframe,fqt) : preciseDaily(rawBars,quote,timeframe,fqt),
    [rawBars,quote,quoteOnly,timeframe,fqt]);
  const [intelTab, setIntelTab] = useState<'reports' | 'notices' | 'news'>('reports');
  const [reports, setReports] = useState<StockReportItem[]>([]);
  const [notices, setNotices] = useState<StockNoticeItem[]>([]);
  const [stockNews, setStockNews] = useState<StockNewsItem[]>([]);
  const [loadingIntel, setLoadingIntel] = useState(false);
  const [etfProfile, setEtfProfile] = useState<EtfProfileItem | null>(null);
  const [etfProfilePctUnit, setEtfProfilePctUnit] = useState<string | null>(null);
  const [etfProfileLoading, setEtfProfileLoading] = useState(false);
  const [fuyaoIntel, setFuyaoIntel] = useState<LiveFuyaoStockIntel | null>(null);
  const [noticeDetails, setNoticeDetails] = useState<Record<string, LiveFuyaoNoticeDetail>>({});
  const [loadingNoticeSeq, setLoadingNoticeSeq] = useState<string | null>(null);
  const [expandedNoticeSeq, setExpandedNoticeSeq] = useState<string | null>(null);
  const prevIntelCodeRef = useRef<string>('');
  const targetCodeRef = useRef<string>(target.code);
  targetCodeRef.current = target.code;
  const [costDraft, setCostDraft] = useState('');
  const [loadingChart, setLoadingChart] = useState(true);
  const [loadingAnalysis, setLoadingAnalysis] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  const [autoRefresh, toggleAuto] = useAutoRefresh();
  const [hoverInfo, setHoverInfo] = useState<{
    label: string;
    open: number;
    high: number;
    low: number;
    close: number;
    pct: number;
    vol: number;
    avg?: number;
  } | null>(null);

  // Chart container refs
  const mainChartEl = useRef<HTMLDivElement | null>(null);
  const subChartEl = useRef<HTMLDivElement | null>(null);

  // Sync external initialTarget (e.g. jump from CompaniesTab)
  useEffect(() => {
    if (initialTarget && initialTarget.secid !== target.secid) {
      setTarget(initialTarget);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTarget?.secid]);

  // Close search dropdown on outside click
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setDropOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  // Debounced EastMoney search
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setHits([]);
      setSearching(false);
      return;
    }
    let alive = true;
    setSearching(true);
    const t = window.setTimeout(() => {
      searchAShareAndEtf(q)
        .then((res) => {
          if (!alive) return;
          setHits(res);
          setDropOpen(true);
        })
        .catch(() => {
          if (!alive) return;
          setHits([]);
        })
        .finally(() => {
          if (alive) setSearching(false);
        });
    }, 240);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [query]);


  // Sync costDraft with persisted costLine when switching symbol
  useEffect(() => {
    const saved = costLines[target.secid];
    setCostDraft(saved !== undefined && saved > 0 ? String(saved) : '');
  }, [target.secid, costLines]);

  const liveKey = target.secid + '/' + refreshTick;
  useEffect(() => { setQuote(null); setQuoteFailed(false); }, [target.secid]);
  useFeed(liveKey, 5, autoRefresh, async current => {
    try {
      const q = await fetchLiveQuote(target.secid,target.isEtf);
      if (current()) { setQuote(prev=>acceptsQuote(prev,q)?q:prev); setQuoteFailed(false); }
    } catch { if (current()) setQuoteFailed(true); return false; }
  });
  useFeed(String(refreshTick),30,autoRefresh,async () => setFlowTick(x=>x+1));
  useFeed(String(refreshTick),600,autoRefresh,async () => setIntelTick(x=>x+1));

  // Low-frequency analysis inputs are independent of the quote timer.
  useEffect(() => {
    setLoadingAnalysis(true);
    setDailyBars([]);
    setWeeklyBars([]);
    setFinancials([]);
    setCashflow([]);
    setDividends([]);
    setValHistory([]);
  }, [target.secid]);
  useFeed(liveKey+'/basis', 600, autoRefresh, async current => {
    const hasCuratedVal =
      !target.isEtf &&
      globalSnap?.stocks.some(
        (s) => s.code === target.code && s.val_series.filter((p) => p.pe !== null && p.pe > 0 && p.pe < 200).length >= 20,
      );

    await Promise.all([
      fetchKline(target.secid, 101, 1, 420).catch(()=>[]),
      fetchKline(target.secid, 102, 1, 265).catch(()=>[]),
      target.isEtf ? Promise.resolve([]) : fetchStockFinancials(target.code, target.exch).catch(() => []),
      !target.isEtf && !hasCuratedVal ? fetchZzshareValuationHistory(target.code, target.exch) : Promise.resolve([]),
      !target.isEtf ? fetchStockCashflow(target.code, target.exch) : Promise.resolve([]),
      !target.isEtf ? fetchStockDividends(target.code, target.exch) : Promise.resolve([]),
    ])
      .then(([dBars, wBars, extra, vHist, cfRows, divRows]) => {
        if (!current()) return;
        setDailyBars(dBars);
        setWeeklyBars(wBars);
        if (!target.isEtf) {
          setFinancials(extra as StockItem['financials']);
          setValHistory(vHist as ValuationPoint[]);
          setCashflow(cfRows as StockCashflowRow[]);
          setDividends(divRows as StockDividendRow[]);
        }
        setLoadingAnalysis(false);
      })
      .catch((e: unknown) => {
        if (!current()) return;
        console.warn('分析数据暂不可用',e);
        setLoadingAnalysis(false);
      });
  }, false);

  // Reset fullHistory mode whenever switching symbol or dropping into intraday/minute timeframe
  useEffect(() => {
    setFullHistory(false);
  }, [target.secid]);

  useEffect(() => {
    if (timeframe !== '101' && timeframe !== '102' && timeframe !== '103') {
      setFullHistory(false);
    }
  }, [timeframe]);

  // Parallel non-blocking stock intelligence fetch (reports / notices / news)
  useEffect(() => {
    if (intelTick < 0) return;
    if (target.isEtf) {
      prevIntelCodeRef.current = '';
      setReports([]);
      setNotices([]);
      setStockNews([]);
      setLoadingIntel(false);
      return;
    }
    let alive = true;
    const isNewSymbol = prevIntelCodeRef.current !== target.code;
    if (isNewSymbol) {
      prevIntelCodeRef.current = target.code;
      setReports([]);
      setNotices([]);
      setStockNews([]);
      setLoadingIntel(true);
    }
    Promise.all([
      fetchStockReports(target.code).catch(() => [] as StockReportItem[]),
      fetchStockNotices(target.code).catch(() => [] as StockNoticeItem[]),
      fetchStockNews(target.code).catch(() => [] as StockNewsItem[]),
    ]).then(([repRows, notRows, newsRows]) => {
      if (!alive) return;
      setReports(repRows);
      setNotices(notRows);
      setStockNews(newsRows);
      setLoadingIntel(false);
    });
    return () => {
      alive = false;
    };
  }, [target.code, target.isEtf, intelTick]);

  // Fuyao penetrating ETF profile (snapshot first, live Worker fallback) & live stock anomaly/notice detail
  useEffect(() => {
    let alive = true;
    setNoticeDetails({});
    setExpandedNoticeSeq(null);
    setLoadingNoticeSeq(null);
    if (target.isEtf) {
      setFuyaoIntel(null);
      setEtfProfile(null);
      setEtfProfileLoading(true);
      fetchEtfProfilesMap()
        .then(async (map) => {
          if (!alive) return;
          setEtfProfilePctUnit(getEtfProfilesPctUnit());
          const snapItem = map?.[target.code] ?? null;
          if (snapItem && (snapItem.top_holdings?.length || snapItem.holders)) {
            setEtfProfile(snapItem);
            setEtfProfileLoading(false);
            return;
          }
          setEtfProfilePctUnit(null);
          const liveItem = await fetchLiveEtfProfile(target.code, target.exch);
          if (!alive) return;
          setEtfProfile(liveItem);
          setEtfProfileLoading(false);
        })
        .catch(() => {
          if (alive) setEtfProfileLoading(false);
        });
    } else {
      setEtfProfile(null);
      setEtfProfileLoading(false);
      setFuyaoIntel(null);
      fetchLiveStockIntel(target.code, target.exch)
        .then((intel) => {
          if (alive && intel) setFuyaoIntel(intel);
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [target.code, target.exch, target.isEtf]);

  const toggleNoticeDetail = (seq: string) => {
    if (!seq) return;
    if (expandedNoticeSeq === seq) {
      setExpandedNoticeSeq(null);
      return;
    }
    const reqCode = target.code;
    setExpandedNoticeSeq(seq);
    if (noticeDetails[seq]) return;
    setLoadingNoticeSeq(seq);
    fetchLiveNoticeDetail(seq)
      .then((detail) => {
        if (targetCodeRef.current !== reqCode) return;
        if (detail) setNoticeDetails((prev) => ({ ...prev, [seq]: detail }));
      })
      .finally(() => {
        if (targetCodeRef.current !== reqCode) return;
        setLoadingNoticeSeq((cur) => (cur === seq ? null : cur));
      });
  };

  // Fetch active chart timeframe series
  const chartKey = [target.secid,timeframe,fqt,fullHistory].join('/');
  const loadedKey = useRef('');
  useEffect(() => {
    loadedKey.current = '';
    setBars([]); setIntraday(null); setHoverInfo(null);
    setLoadingChart(true); setChartErr(null);
  },[chartKey]);

  const rawBarsRef = useRef<KlineBar[]>(rawBars);
  rawBarsRef.current = rawBars;

  useFeed(liveKey+'/'+chartKey, timeframe==='intraday'? 10 : 15,autoRefresh,async (current, signal) => {
    const first = loadedKey.current !== chartKey;
    try {
      if (timeframe === 'intraday') {
        const next = await fetchIntradayTrends(target.secid);
        if (!current()) return;
        if (!next.points.length) throw new Error('未返回分时数据');
        setIntraday(old => old && old.points[old.points.length-1]?.time > next.points[next.points.length-1].time ? old : next);
      } else {
        const spec = TIMEFRAMES.find(t=>t.key===timeframe)!;
        const full = fullHistory && Number(timeframe)>=101;
        const next = full && first
          ? await fetchFullKline(target.secid, Number(timeframe) as 101|102|103,fqt,signal)
          : await fetchKline(target.secid,Number(timeframe),fqt,first?spec.limit:12);
        if (!current()) return;
        if (!next.length) throw new Error('未返回 K 线');
        if (!first && hasOverlapDrift(rawBarsRef.current, next)) {
          const refreshed = full
            ? await fetchFullKline(target.secid, Number(timeframe) as 101|102|103, fqt, signal)
            : await fetchKline(target.secid, Number(timeframe), fqt, spec.limit);
          if (!current()) return;
          setBars(refreshed);
          if (timeframe==='101' && fqt===1) setDailyBars(refreshed.slice(-420));
          if (timeframe==='102' && fqt===1) setWeeklyBars(refreshed.slice(-265));
        } else {
          setBars(prev => first ? next : mergeBars(prev,next));
          if (timeframe==='101' && fqt===1) setDailyBars(prev=>mergeBars(prev,next).slice(-420));
          if (timeframe==='102' && fqt===1) setWeeklyBars(prev=>mergeBars(prev,next).slice(-265));
        }
      }
      loadedKey.current = chartKey;
      setChartErr(null);
    } catch(e) {
      if ((e as { name?: string })?.name === 'AbortError' || signal.aborted) return;
      if (current()) setChartErr(first ? '图表暂缺，可切换分时或稍后重试' : '图表更新失败，保留上次数据');
      return false;
    } finally {
      if (current()) setLoadingChart(false);
    }
  });

  const updateSeries = useRef<((next: KlineBar[], trend: IntradayResult | null)=>void) | null>(null);
  const priceSeriesRef = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Area'> | null>(null);
  const ready = loadedKey.current === chartKey ? Boolean(intraday?.points.length || bars.length)
    : quoteOnly && bars.length === 1;
  const sessionDate = intraday?.points[0]?.label.slice(0,10);
  // Render TradingView lightweight-charts (main + optional MACD/RSI synced sub-pane)
  useEffect(() => {
    const el = mainChartEl.current;
    if (!el) return;
    if (!ready) return;
    const writers: Array<(rows: KlineBar[]) => void> = [];
    const draw = (write:(rows: KlineBar[])=>void) => { writers.push(write); write(bars); };
    const trends: Array<(data: IntradayResult) => void> = [];

    const isIntradayBar = timeframe === 'intraday' || timeframe === '5' || timeframe === '15' || timeframe === '60';
    const bg = darkMode ? '#141619' : '#FAF8F4';
    const text = darkMode ? '#C8C5BC' : '#3A3835';
    const grid = darkMode ? '#24272C' : '#EAE5DC';
    const border = darkMode ? '#2E3238' : '#E4DFD5';
    const upColor = darkMode ? '#E05248' : '#B83227';
    const downColor = darkMode ? '#2E9D76' : '#1B6B4F';
    // Use stable default decimals during chart creation so quote arrival never destroys/rebuilds the chart.
    const initDec = target.isEtf ? 3 : 2;

    const chart: IChartApi = createChart(el, {
      width: el.clientWidth,
      height: el.clientHeight,
      layout: {
        background: { type: ColorType.Solid, color: bg },
        textColor: text,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: grid },
        horzLines: { color: grid },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: darkMode ? '#6B7078' : '#8C2D19', width: 1, style: LineStyle.Dashed },
        horzLine: { color: darkMode ? '#6B7078' : '#8C2D19', width: 1, style: LineStyle.Dashed },
      },
      rightPriceScale: { borderColor: border },
      timeScale: {
        borderColor: border,
        timeVisible: isIntradayBar,
        secondsVisible: false,
      },
      localization: {
        timeFormatter: (t: Time) => formatBarTime(t, isIntradayBar),
      },
    });

    eventChart.current = chart;
    bumpChart((n) => n + 1);
    let priceSeries: ISeriesApi<'Candlestick'> | ISeriesApi<'Area'>;
    const barByTime = new Map<string | number, KlineBar>();
    const ptByTime = new Map<number, IntradayResult['points'][number]>();

    if (timeframe === 'intraday' && intraday) {
      const pre = intraday.preClose || intraday.points[0].price;
      const areaSeries = chart.addSeries(AreaSeries, {
        lineColor: darkMode ? '#E6C98A' : '#141413',
        topColor: darkMode ? 'rgba(230,201,138,0.20)' : 'rgba(20,20,19,0.10)',
        bottomColor: 'rgba(20,20,19,0.01)',
        lineWidth: 2,
        priceFormat: { type: 'price', precision: initDec, minMove: 1 / Math.pow(10, initDec) },
      });
      areaSeries.setData(intraday.points.map((p) => ({ time: p.time as Time, value: p.price })));
      priceSeries = areaSeries;
      trends.push(data => {
        const last = areaSeries.data().slice(-1)[0]?.time;
        for (const p of data.points) if (last === undefined || p.time >= Number(last)) {
          areaSeries.update({time:p.time as Time,value:p.price});
          avgSeries.update({time:p.time as Time,value:p.avgPrice});
        }
      });

      const avgSeries = chart.addSeries(LineSeries, {
        color: '#9A5B13',
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      avgSeries.setData(intraday.points.map((p) => ({ time: p.time as Time, value: p.avgPrice })));

      // Pre-close reference line
      areaSeries.createPriceLine({
        price: pre,
        color: darkMode ? '#6B7078' : '#767168',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: '昨收',
      });

      if (showVol) {
        const volSeries = chart.addSeries(HistogramSeries, {
          priceFormat: { type: 'volume' },
          priceScaleId: '',
        });
        volSeries.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
        trends.push(data => {
          const last = volSeries.data().slice(-1)[0]?.time;
          data.points.forEach((p,i) => {
            if (last === undefined || p.time >= Number(last)) volSeries.update({
              time:p.time as Time,value:p.volume,color:(p.price >= (data.points[i-1]?.price ?? pre) ? upColor : downColor)+'77'
            });
          });
        });
        volSeries.setData(
          intraday.points.map((p, i) => {
            const prevPx = i > 0 ? intraday.points[i - 1].price : pre;
            return {
              time: p.time as Time,
              value: p.volume,
              color: p.price >= prevPx ? `${upColor}77` : `${downColor}77`,
            };
          }),
        );
      }

      intraday.points.forEach((p) => ptByTime.set(p.time, p));
      chart.subscribeCrosshairMove((param) => {
        if (!param.time || typeof param.time !== 'number') {
          setHoverInfo(null);
          return;
        }
        const pt = ptByTime.get(param.time);
        if (!pt) return;
        setHoverInfo({
          label: pt.label.slice(5),
          open: pt.price, high: pt.price, low: pt.price,
          close: pt.price,
          pct: pre > 0 ? pt.price / pre - 1 : 0,
          vol: pt.volume,
          avg: pt.avgPrice,
        });
      });
    } else {
      const candle = chart.addSeries(CandlestickSeries, {
        upColor,
        downColor,
        borderUpColor: upColor,
        borderDownColor: downColor,
        wickUpColor: upColor,
        wickDownColor: downColor,
        priceFormat: { type: 'price', precision: initDec, minMove: 1 / Math.pow(10, initDec) },
      });
      candle.setData(
        bars.map((b) => ({
          time: b.time as Time,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
        })),
      );
      priceSeries = candle;
      writers.push(rows => {
        const last = candle.data().slice(-1)[0]?.time;
        for (const b of rows) if (last === undefined || b.time >= (last as number|string)) {
          candle.update({time:b.time as Time, open:b.open,close:b.close,high:b.high,low:b.low});
        }
      });
      bars.forEach((b) => barByTime.set(b.time, b));

      // Moving Averages
      const maConfigs: [boolean, number, string][] = [
        [showMA.ma5, 5, darkMode ? '#E5C07B' : '#9A5B13'],
        [showMA.ma20, 20, darkMode ? '#61AFEF' : '#1D4E68'],
        [showMA.ma60, 60, darkMode ? '#C678DD' : '#6B4272'],
        [showMA.ma250, 250, darkMode ? '#E06C75' : '#8C2D19'],
      ];
      for (const [on, p, color] of maConfigs) {
        if (!on) continue;
        const s = chart.addSeries(LineSeries, {
          color,
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
        draw(bars => {
          const pts = calcSMA(bars, p);
          s.setData(pts.map((x) => ({ time: x.time as Time, value: x.value })));
        });
      }

      // BOLL(20,2)
      if (showBoll) {
        const bollColor = darkMode ? '#98C379' : '#5A554E';
        const uS = chart.addSeries(LineSeries, { color: bollColor, lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false });
        const mS = chart.addSeries(LineSeries, { color: bollColor, lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
        const lS = chart.addSeries(LineSeries, { color: bollColor, lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false });
        draw(bars => {
          const boll = calcBOLL(bars, 20, 2);
          uS.setData(boll.upper.map((x) => ({ time: x.time as Time, value: x.value })));
          mS.setData(boll.mid.map((x) => ({ time: x.time as Time, value: x.value })));
          lS.setData(boll.lower.map((x) => ({ time: x.time as Time, value: x.value })));
        });
      }

      // Volume Histogram
      if (showVol) {
        const volSeries = chart.addSeries(HistogramSeries, {
          priceFormat: { type: 'volume' },
          priceScaleId: '',
        });
        volSeries.priceScale().applyOptions({ scaleMargins: { top: 0.78, bottom: 0 } });
        writers.push(rows=>{
          const last = volSeries.data().slice(-1)[0]?.time;
          for (const b of rows) if (last === undefined || b.time >= (last as number|string)) {
            volSeries.update({time:b.time as Time,value:b.volume,color:(b.close>=b.open?upColor:downColor)+'66'});
          }
        });
        volSeries.setData(
          bars.map((b) => ({
            time: b.time as Time,
            value: b.volume,
            color: b.close >= b.open ? `${upColor}66` : `${downColor}66`,
          })),
        );
      }

      chart.subscribeCrosshairMove((param) => {
        if (!param.time) {
          setHoverInfo(null);
          return;
        }
        const b = barByTime.get(param.time as string | number);
        if (!b) return;
        setHoverInfo({
          label: b.label,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
          pct: b.pctChg,
          vol: b.volume,
        });
      });
    }

    // Secondary MACD / RSI synchronized chart
    let subChart: IChartApi | null = null;
    const subEl = subChartEl.current;
    if (timeframe !== 'intraday' && subPane !== 'none' && subEl && bars.length > 2) {
      subChart = createChart(subEl, {
        width: subEl.clientWidth,
        height: 150,
        layout: {
          background: { type: ColorType.Solid, color: bg },
          textColor: text,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
          fontSize: 10.5,
        },
        grid: { vertLines: { color: grid }, horzLines: { color: grid } },
        crosshair: { mode: CrosshairMode.Normal },
        rightPriceScale: { borderColor: border },
        timeScale: { borderColor: border, timeVisible: isIntradayBar, secondsVisible: false },
      });

      if (subPane === 'macd') {
        const hS = subChart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false });
        const difS = subChart.addSeries(LineSeries, { color: darkMode ? '#E5C07B' : '#141413', lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
        const deaS = subChart.addSeries(LineSeries, { color: darkMode ? '#61AFEF' : '#8C2D19', lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
        draw(bars => {
          const macd = calcMACD(bars, 12, 26, 9, `${upColor}BB`, `${downColor}BB`);
          hS.setData(macd.hist.map((x) => ({ time: x.time as Time, value: x.value, color: x.color })));
          difS.setData(macd.dif.map((x) => ({ time: x.time as Time, value: x.value })));
          deaS.setData(macd.dea.map((x) => ({ time: x.time as Time, value: x.value })));
        });
      } else {
        const s6 = subChart.addSeries(LineSeries, { color: darkMode ? '#E5C07B' : '#141413', lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
        const s12 = subChart.addSeries(LineSeries, { color: darkMode ? '#61AFEF' : '#1D4E68', lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
        const s24 = subChart.addSeries(LineSeries, { color: darkMode ? '#E06C75' : '#8C2D19', lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
        draw(bars => {
          // Align RSI points to main chart logical indices by prepending whitespace { time } entries.
          const alignRsi = (pts: ReturnType<typeof calcRSI>) => {
            if (!pts.length) return [] as Array<{ time: Time } | { time: Time; value: number }>;
            const firstTime = pts[0].time;
            const out: Array<{ time: Time } | { time: Time; value: number }> = [];
            for (const b of bars) {
              if (b.time < firstTime) out.push({ time: b.time as Time });
              else break;
            }
            for (const x of pts) out.push({ time: x.time as Time, value: x.value });
            return out;
          };
          s6.setData(alignRsi(calcRSI(bars, 6)));
          s12.setData(alignRsi(calcRSI(bars, 12)));
          s24.setData(alignRsi(calcRSI(bars, 24)));
        });
        s12.createPriceLine({ price: 70, color: `${upColor}88`, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false });
        s12.createPriceLine({ price: 30, color: `${downColor}88`, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false });
      }

      // Sync visible logical range bidirectionally
      let syncing = false;
      chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        if (syncing || !range || !subChart) return;
        syncing = true;
        subChart.timeScale().setVisibleLogicalRange(range);
        syncing = false;
      });
      subChart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        if (syncing || !range) return;
        syncing = true;
        chart.timeScale().setVisibleLogicalRange(range);
        syncing = false;
      });
    }

    // Default visible zoom: full listing span when fullHistory is on, else recent ~120 bars
    if (bars.length > 120 && timeframe !== 'intraday' && !fullHistory) {
      chart.timeScale().setVisibleLogicalRange({ from: bars.length - 120, to: bars.length + 3 });
    } else {
      chart.timeScale().fitContent();
    }
    priceSeriesRef.current = priceSeries;
    updateSeries.current = (rows, trend) => {
      if (trend) {
        trend.points.forEach(p => ptByTime.set(p.time,p));
        trends.forEach(write=>write(trend));
      } else {
        rows.forEach(b=>barByTime.set(b.time,b));
        writers.forEach(write=>write(rows));
      }
    };

    const ro = new ResizeObserver(() => {
      if (mainChartEl.current)
        chart.applyOptions({ width: mainChartEl.current.clientWidth, height: mainChartEl.current.clientHeight });
      if (subChart && subChartEl.current) subChart.applyOptions({ width: subChartEl.current.clientWidth });
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      priceSeriesRef.current = null;
      updateSeries.current=null;
      eventChart.current=null;
      chart.remove();
      if (subChart) subChart.remove();
    };
  }, [ready,chartKey,sessionDate,quoteOnly,darkMode,showMA,showBoll,showVol,subPane,target.isEtf]);
  // Update price precision in place when live quote arrives without recreating the chart instance.
  useEffect(() => {
    const s = priceSeriesRef.current;
    const d = quote?.decimals;
    if (!s || d == null) return;
    s.applyOptions({ priceFormat: { type: 'price', precision: d, minMove: 1 / Math.pow(10, d) } });
  }, [quote?.decimals]);
  useEffect(() => { if (ready) updateSeries.current?.(bars,intraday); },[bars,intraday,ready]);

  // Derived analyses
  const curatedMatch = useMemo(
    () => (!target.isEtf ? globalSnap?.stocks.find((s) => s.code === target.code) ?? null : null),
    [globalSnap?.stocks, target.code, target.isEtf],
  );
  const techDiag = useMemo(() => buildTechnicalDiagnosis(dailyBars, quote), [dailyBars, quote]);
  const liveStockAnalysis = useMemo(
    () => (quote && !target.isEtf ? buildLiveStockAnalysis(quote, financials, weeklyBars, curatedMatch, valHistory) : null),
    [quote, target.isEtf, financials, weeklyBars, curatedMatch, valHistory],
  );
  const matchedIndex = useMemo(
    () => (target.isEtf ? matchIndexForEtf(target.code, quote?.name || target.name, globalSnap?.indices ?? []) : null),
    [target.isEtf, target.code, target.name, quote?.name, globalSnap?.indices ?? []],
  );
  const etfMetrics = useMemo(
    () => (quote && target.isEtf ? buildEtfMetrics(quote, weeklyBars, dailyBars, navInfo, matchedIndex) : null),
    [quote, target.isEtf, weeklyBars, dailyBars, navInfo, matchedIndex],
  );
  const deepHealth = useMemo(
    () =>
      quote && !target.isEtf && liveStockAnalysis
        ? buildDeepHealth({
            quote,
            financials,
            cashflow,
            dividends,
            peBands: liveStockAnalysis.peBands,
            pbBands: liveStockAnalysis.pbBands,
            priceBands: liveStockAnalysis.priceBands,
            pe5yPct: liveStockAnalysis.pe5yPct,
            pb5yPct: liveStockAnalysis.pb5yPct,
            cn10y: globalSnap?.treasury?.cn10y,
            sectorHint: curatedMatch?.sector || quote.sector,
          })
        : null,
    [quote, target.isEtf, liveStockAnalysis, financials, cashflow, dividends, globalSnap?.treasury?.cn10y, curatedMatch?.sector],
  );
  const finOneLiner = useMemo(
    () =>
      !target.isEtf && financials.length
        ? buildFinancialOneLiner({
            financials,
            annRoe: liveStockAnalysis?.annRoe,
            ncoToProfit: deepHealth?.ncoToProfit,
            deductRatio: deepHealth?.deductRatio,
            isFinancial: deepHealth?.isFinancial,
            dangerCount: deepHealth?.dangerCount,
            ttmDivYield: deepHealth?.ttmDivYield,
          })
        : null,
    [target.isEtf, financials, liveStockAnalysis?.annRoe, deepHealth],
  );
  const masterReport = useMemo(() => {
    if (!quote || !globalSnap) return null;
    if (target.isEtf && etfMetrics) {
      return evaluateEtfMasters({
        quote,
        etfMetrics,
        matchedIndex,
        techDiag,
        thermometerTemp: globalSnap?.thermometer.temperature,
        cn10y: globalSnap?.treasury?.cn10y,
        stylePref: masterStyle,
      });
    }
    if (!target.isEtf && liveStockAnalysis && deepHealth) {
      return evaluateStockMasters({
        quote,
        financials,
        deep: deepHealth,
        annRoe: liveStockAnalysis.annRoe,
        pe5yPct: liveStockAnalysis.pe5yPct,
        pb5yPct: liveStockAnalysis.pb5yPct,
        price5yPct: liveStockAnalysis.price5yPct,
        techDiag,
        thermometerTemp: globalSnap?.thermometer.temperature,
        stylePref: masterStyle,
      });
    }
    return null;
  }, [quote, target.isEtf, etfMetrics, matchedIndex, techDiag, globalSnap?.thermometer.temperature, globalSnap?.treasury?.cn10y, masterStyle, liveStockAnalysis, deepHealth, financials]);

  const dec = quote?.decimals ?? (target.isEtf ? 3 : 2);
  const costBasisNum = useMemo(() => {
    const draft = Number(costDraft);
    if (costDraft.trim() !== '' && Number.isFinite(draft) && draft > 0) return draft;
    const saved = costLines[target.secid];
    if (saved && saved > 0) return saved;
    return quote?.price && quote.price > 0 ? quote.price : null;
  }, [costDraft, costLines, target.secid, quote?.price]);
  const costEval = useMemo(() => {
    if (!quote || !costBasisNum || !deepHealth) return null;
    return evaluateCostBasis({
      costPrice: costBasisNum,
      currentPrice: quote.price,
      anchors: deepHealth.priceAnchors,
      sup60: techDiag.sup60,
      res60: techDiag.res60,
      decimals: dec,
    });
  }, [quote, costBasisNum, deepHealth, techDiag.sup60, techDiag.res60, dec]);

  const isDailyPlus = timeframe === '101' || timeframe === '102' || timeframe === '103';
  const barsSpanLabel = useMemo(() => {
    if (!isDailyPlus || !bars.length) return '';
    const first = String(bars[0].time).slice(0, 7);
    const last = String(bars[bars.length - 1].time).slice(0, 7);
    return `${first} ~ ${last} · ${bars.length}根`;
  }, [isDailyPlus, bars]);

  const reportSummary = useMemo(() => {
    let buy = 0;
    let overweight = 0;
    let neutral = 0;
    let reduce = 0;
    let downgradeCnt = 0;
    let upgradeCnt = 0;
    const epsThis: number[] = [];
    const peThis: number[] = [];
    const epsNext: number[] = [];
    const peNext: number[] = [];
    for (const r of reports) {
      const rating = r.emRatingName || r.sRatingName || '';
      if (/买入|强推|强烈推荐/.test(rating)) buy += 1;
      else if (/增持|推荐/.test(rating)) overweight += 1;
      else if (/减持|卖出|回避/.test(rating)) reduce += 1;
      else if (/中性|观望|持有/.test(rating)) neutral += 1;
      if (r.ratingChange === '调低') downgradeCnt += 1;
      if (r.ratingChange === '调高') upgradeCnt += 1;
      if (r.predictThisYearEps !== null && Number.isFinite(r.predictThisYearEps)) epsThis.push(r.predictThisYearEps);
      if (r.predictThisYearPe !== null && Number.isFinite(r.predictThisYearPe) && r.predictThisYearPe > 0 && r.predictThisYearPe < 500) {
        peThis.push(r.predictThisYearPe);
      }
      if (r.predictNextYearEps !== null && Number.isFinite(r.predictNextYearEps)) epsNext.push(r.predictNextYearEps);
      if (r.predictNextYearPe !== null && Number.isFinite(r.predictNextYearPe) && r.predictNextYearPe > 0 && r.predictNextYearPe < 500) {
        peNext.push(r.predictNextYearPe);
      }
    }
    const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
    let plainVerdict = '暂无近期券商研报样本，可结合官方公告与财报自行跟踪。';
    if (reports.length > 0) {
      if (downgradeCnt > 0 || reduce > 0) {
        plainVerdict = `近期出现 ${downgradeCnt + reduce} 份偏谨慎或下调评级报告，券商很少唱空，建议优先核查业绩预期是否转弱。`;
      } else if (upgradeCnt > 0) {
        plainVerdict = `券商报告以看多为主，且近期有 ${upgradeCnt} 份上调评级，重点验证盈利预测(EPS)是否持续抬升。`;
      } else if (buy + overweight >= reports.length * 0.6) {
        plainVerdict = '券商报告以看多为主，重在关注是否上调盈利预测，切忌只看“买入/增持”字眼。';
      } else {
        plainVerdict = '当前机构观点相对分化或偏中性，建议对照扣非利润增速与估值分位做独立判断。';
      }
    }
    return {
      total: reports.length,
      buy,
      overweight,
      neutral,
      reduce,
      avgEpsThis: avg(epsThis),
      avgPeThis: avg(peThis),
      avgEpsNext: avg(epsNext),
      avgPeNext: avg(peNext),
      plainVerdict,
    };
  }, [reports]);

  const noticeSummary = useMemo(() => {
    let good = 0;
    let warn = 0;
    let neutral = 0;
    for (const n of notices) {
      if (n.sentiment === 'good') good += 1;
      else if (n.sentiment === 'warn') warn += 1;
      else neutral += 1;
    }
    return { good, warn, neutral };
  }, [notices]);

  const isWatched = watchlist.some((w) => w.secid === target.secid);
  const displayName = quote?.name || target.name;
  const activeBar = hoverInfo
    ? hoverInfo
    : quote
    ? {
        label: '最新报价',
        open: quote.open,
        high: quote.high,
        low: quote.low,
        close: quote.price,
        pct: quote.changePct,
        vol: quote.volume,
      }
    : null;

  const selectCandidate = (item: WatchItem) => {
    setTarget(item);
    setQuery('');
    setHits([]);
    setDropOpen(false);
    window.location.hash = `chart/${item.code}`;
  };

  // Channel series priority: curated 5Y PE -> zzshare 5Y PE -> zzshare 5Y PB -> EastMoney 5Y price
  const curatedPePts = useMemo(
    () =>
      !target.isEtf && curatedMatch
        ? curatedMatch.val_series.filter((p) => p.pe !== null && p.pe > 0 && p.pe < 200)
        : [],
    [target.isEtf, curatedMatch],
  );
  const zzPePts = useMemo(
    () =>
      !target.isEtf
        ? valHistory.filter((p) => p.pe !== null && p.pe > 0 && p.pe < 300)
        : [],
    [target.isEtf, valHistory],
  );
  const zzPbPts = useMemo(
    () =>
      !target.isEtf
        ? valHistory.filter((p) => p.pb !== null && p.pb > 0 && p.pb < 100)
        : [],
    [target.isEtf, valHistory],
  );

  const channelMeta = useMemo<{
    mode: 'pe' | 'pb' | 'price';
    title: string;
    subtitle: string;
    pts: { d: string; val: number; px?: number }[];
    bands: { p20: number; p50: number; p80: number };
  }>(() => {
    if (!target.isEtf && curatedPePts.length >= 20 && curatedMatch) {
      return {
        mode: 'pe',
        title: '5 年 PE-TTM 估值通道',
        subtitle: '灰带为 20–80 分位区间（明镜精选档案）',
        pts: curatedPePts.map((p) => ({ d: p.d, val: p.pe as number, px: p.px })),
        bands: curatedMatch.pe_bands,
      };
    }
    if (!target.isEtf && zzPePts.length >= 20 && liveStockAnalysis) {
      return {
        mode: 'pe',
        title: '5 年 PE-TTM 估值通道（全市场实时 · zzshare）',
        subtitle: '灰带为 20–80 分位区间，越靠绿线越便宜',
        pts: zzPePts.map((p) => ({ d: p.d, val: p.pe as number })),
        bands: liveStockAnalysis.peBands,
      };
    }
    if (!target.isEtf && zzPbPts.length >= 20 && liveStockAnalysis) {
      return {
        mode: 'pb',
        title: '5 年 PB 市净率估值通道（亏损期改用 PB 锚定 · zzshare）',
        subtitle: '灰带为 20–80 分位区间，破净/低位需结合现金流与减值评估',
        pts: zzPbPts.map((p) => ({ d: p.d, val: p.pb as number })),
        bands: liveStockAnalysis.pbBands,
      };
    }
    return {
      mode: 'price',
      title: '5 年价格位置通道（前复权周线）',
      subtitle: '灰带为 20–80 分位区间，越靠下越便宜',
      pts: weeklyBars.map((b) => ({ d: String(b.time), val: b.close })),
      bands: target.isEtf && etfMetrics ? etfMetrics.bands : liveStockAnalysis?.priceBands || { p20: 0, p50: 0, p80: 0 },
    };
  }, [target.isEtf, curatedPePts, curatedMatch, zzPePts, zzPbPts, liveStockAnalysis, weeklyBars, etfMetrics]);

  return (
    <div className={`editorial-flow chart-terminal ${darkMode ? 'is-dark' : ''}`}>
      {/* Top Search & Live Quote Header */}
      <section className="chart-header-bar">
        <div className="chart-search-wrap" ref={searchBoxRef}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (hits.length > 0) selectCandidate(hits[0]);
            }}
          >
            <input
              type="search"
              className="input chart-search-input"
              placeholder="搜索任意 A 股或场内 ETF（如 600519 / 000002 / 510300 / 宁德时代）…"
              value={query}
              onFocus={() => { if (hits.length) setDropOpen(true); }}
              onChange={(e) => setQuery(e.target.value)}
            />
          </form>
          {dropOpen && (query.trim().length > 0) && (
            <div className="search-dropdown">
              {searching && <div className="search-empty muted-sm">正在搜索…</div>}
              {!searching && hits.length === 0 && <div className="search-empty muted-sm">未找到匹配的 A 股或场内 ETF</div>}
              {hits.map((h) => (
                <button
                  key={h.secid}
                  type="button"
                  className="search-option"
                  onClick={() => selectCandidate({ code: h.code, name: h.name, secid: h.secid, exch: h.exch, isEtf: h.isEtf })}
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
        </div>

        <div className="chart-quick-row">
          <span className="muted-sm">热门：</span>
          {QUICK_PRESETS.map((p) => (
            <button
              key={p.secid}
              type="button"
              className={`text-tab ${target.secid === p.secid ? 'active' : ''}`}
              onClick={() => selectCandidate(p)}
            >
              {p.name}
            </button>
          ))}
        </div>

        <div className="chart-symbol-banner">
          <div className="chart-sym-left">
            <div className="story-eyebrow-row">
              <span className="accent-ink">{target.isEtf ? '场内 ETF' : quote?.sector || 'A股个股'}</span>
              <span className="sep">/</span>
              <span className="mono">{target.exch}.{target.code}</span>
              {curatedMatch && (
                <>
                  <span className="sep">/</span>
                  <span>明镜 150 家精选档案</span>
                </>
              )}
            </div>
            <h1 className="chart-sym-title">{displayName}</h1>
          </div>

          <div className="chart-sym-price-row">
            {quote ? (
              <div className="chart-live-quote">
                <span className={`chart-big-px mono ${chgClass(quote.changePct)}`}>
                  {quote.price.toFixed(dec)}
                </span>
                <span className={`chart-big-chg mono ${chgClass(quote.changePct)}`}>
                  {quote.changeAmt >= 0 ? '+' : ''}{quote.changeAmt.toFixed(dec)} ({fmtPct(quote.changePct, 2, true)})
                </span>
              </div>
            ) : (
              <span className="muted-sm mono">{quoteFailed ? '报价暂缺' : '报价读取中…'}</span>
            )}
            {quote && <small className="muted-sm mono">{quoteStatus(quote,autoRefresh,quoteFailed)}</small>}
            <div className="chart-sym-actions">
              <button
                type="button"
                className={`btn-soft ${autoRefresh ? 'is-ok' : ''}`}
                onClick={toggleAuto}
              >
                {autoRefresh ? '自动刷新中' : '恢复自动刷新'}
              </button>
              <button
                type="button"
                className="btn-soft"
                onClick={() => {
                  setRefreshTick((v) => v + 1);
                }}
              >
                刷新
              </button>
              <button
                type="button"
                className={`btn-soft ${isWatched ? 'is-ok' : ''}`}
                onClick={() => {
                  onToggleWatch({ code: target.code, name: displayName, secid: target.secid, exch: target.exch, isEtf: target.isEtf });
                  onToast(isWatched ? `已移除自选 ${displayName}` : `已加入自选 ${displayName}`);
                }}
              >
                {isWatched ? '已自选' : '加自选'}
              </button>
              <button type="button" className="btn-soft" onClick={onToggleDark}>
                {darkMode ? '浅色报刊' : '深色看盘'}
              </button>
              {onOpenProChart && (
                <button
                  type="button"
                  className="btn-ink"
                  onClick={() => onOpenProChart({ code: target.code, name: displayName, secid: target.secid, exch: target.exch, isEtf: target.isEtf })}
                >
                  专业看盘 (画线+SMC) →
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Middle TradingView-Style Chart Workspace */}
      <section className="chart-workspace">
        <div className="chart-main-col">
          {/* Toolbar: Timeframe / Adjustment / Overlays / Sub-pane */}
          <div className="chart-toolbar">
            <div className="chart-tool-group">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf.key}
                  type="button"
                  className={`tf-btn ${timeframe === tf.key ? 'active' : ''}`}
                  onClick={() => setTimeframe(tf.key)}
                >
                  {tf.label}
                </button>
              ))}
            </div>

            {timeframe !== 'intraday' && (
              <div className="chart-tool-group">
                <select
                  className="chart-mini-select"
                  value={fqt}
                  onChange={(e) => setFqt(Number(e.target.value) as 0 | 1 | 2)}
                  aria-label="复权口径"
                >
                  <option value={1}>前复权</option>
                  <option value={0}>不复权</option>
                  <option value={2}>后复权</option>
                </select>
                {(['ma5', 'ma20', 'ma60', 'ma250'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={`ind-btn mono ${showMA[k] ? 'active' : ''}`}
                    onClick={() => setShowMA((prev) => ({ ...prev, [k]: !prev[k] }))}
                  >
                    {k.toUpperCase()}
                  </button>
                ))}
                <button type="button" className={`ind-btn mono ${showBoll ? 'active' : ''}`} onClick={() => setShowBoll((v) => !v)}>
                  BOLL
                </button>
                <button type="button" className={`ind-btn ${showVol ? 'active' : ''}`} onClick={() => setShowVol((v) => !v)}>
                  量
                </button>
                <span className="tool-sep" />
                {(['macd', 'rsi', 'none'] as const).map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    className={`ind-btn mono ${subPane === sp ? 'active' : ''}`}
                    onClick={() => setSubPane(sp)}
                  >
                    {sp === 'none' ? '关副图' : sp.toUpperCase()}
                  </button>
                ))}
                {isDailyPlus && (
                  <>
                    <span className="tool-sep" />
                    {!target.isEtf && <button className={'ind-btn '+(showEvents?'active':'')} aria-pressed={showEvents}
                      title="E 财报披露 · D 除权除息，非交易日对齐下一根 K 线" onClick={()=>setShowEvents(v=>!v)}>E/D 事件</button>}
                    <button
                      type="button"
                      className={`ind-btn full-history-btn ${fullHistory ? 'active' : ''}`}
                      onClick={() => setFullHistory((v) => !v)}
                      title="拉取该标的上市至今全部历史 K 线（早期前复权价可能为负值）"
                    >
                      {fullHistory ? '全历史已开' : '全部历史'}
                    </button>
                    {barsSpanLabel && (
                      <span className="kline-span-badge mono" title="当前图表实际加载的 K 线跨度与根数">
                        {barsSpanLabel}
                      </span>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* OHLCV Readout Strip */}
          {activeBar && (
            <div className="ohlcv-strip mono">
              <span>{activeBar.label}</span>
              {timeframe !== 'intraday' && <><span>开 <strong>{activeBar.open.toFixed(dec)}</strong></span>
              <span>高 <strong className="up">{activeBar.high.toFixed(dec)}</strong></span>
              <span>低 <strong className="down">{activeBar.low.toFixed(dec)}</strong></span></>}
              <span>{timeframe === 'intraday' ? '现价' : '收'} <strong className={chgClass(activeBar.pct)}>{activeBar.close.toFixed(dec)}</strong></span>
              <span className={chgClass(activeBar.pct)}>{fmtPct(activeBar.pct, 2, true)}</span>
              <span>量 <strong>{activeBar.vol >= 10000 ? `${(activeBar.vol / 10000).toFixed(1)}万手` : `${activeBar.vol.toFixed(0)}手`}</strong></span>
              {activeBar.avg !== undefined && <span>均价 <strong>{activeBar.avg.toFixed(dec)}</strong></span>}
            </div>
          )}

          {/* Chart Canvases */}
          <div className="chart-canvas-shell">
            {loadingChart && (
              <div className="chart-overlay muted-sm mono">
                {fullHistory ? '正在拉取上市至今全部历史 K 线…' : '正在加载实时 K 线…'}
              </div>
            )}
            {chartErr && !loadingChart && !ready && <div className="chart-overlay chart-err">{chartErr}</div>}
            <div className="market-chart-frame">
              <div ref={mainChartEl} className="chart-canvas-wrap" />
              {!quoteOnly && !target.isEtf && isDailyPlus && showEvents &&
                <ChartEvents key={target.secid} code={target.code} bars={bars} scale={eventChart} revision={chartRevision}/>}
            </div>
            {timeframe !== 'intraday' && subPane !== 'none' && (
              <div className="chart-sub-section">
                <span className="chart-sub-label mono">
                  {subPane === 'macd' ? 'MACD (12, 26, 9)' : 'RSI (6 / 12 / 24)'}
                </span>
                <div ref={subChartEl} className="chart-sub-wrap" />
              </div>
            )}
          </div>
          <div className="chart-foot-note muted-sm">
            {chartErr && ready && <strong>{quoteOnly ? '历史暂缺，仅显示报价对应交易日' : chartErr} · </strong>}
            数据源：{quote?.source === 'tencent' ? '腾讯财经' : quote?.source === 'eastmoney' ? '东方财富备源' : '腾讯财经主源 + 东方财富备源'}
            {quote?.updatedAt && ' · 本机读取于 '+quote.updatedAt}
            {intraday?.points.length ? ' · 分时末点 '+intraday.points[intraday.points.length-1].label : ''}
            （纯浏览器直连，支持滚轮缩放与拖拽平移；贵不贵分位随实时股价动态重算；仅供学习研究，不构成投资建议）。
          </div>
        </div>

        {/* Right Sidebar: Watchlist / Plain-Chinese Technical Diagnosis */}
        <aside className="chart-side-col">
          <div className="side-tab-bar">
            <button type="button" className={`side-tab ${sideTab === 'watch' ? 'active' : ''}`} onClick={() => setSideTab('watch')}>
              自选列表 ({watchlist.length})
            </button>
            <button type="button" className={`side-tab ${sideTab === 'tech' ? 'active' : ''}`} onClick={() => setSideTab('tech')}>
              技术体检
            </button>
          </div>

          {sideTab === 'watch' ? (
            <div className="watch-list">
              {watchlist.map((w) => {
                const isActive = w.secid === target.secid;
                return (
                  <button
                    key={w.secid}
                    type="button"
                    className={`watch-row ${isActive ? 'active' : ''}`}
                    onClick={() => selectCandidate(w)}
                  >
                    <span className="watch-row-name">
                      <strong>{w.name}</strong>
                      <small className="mono muted-sm">{w.code}</small>
                    </span>
                    <span className={`search-type ${w.isEtf ? 'is-etf' : ''}`}>{w.isEtf ? 'ETF' : w.exch}</span>
                  </button>
                );
              })}
              <p className="watch-tip muted-sm">
                在上方搜索任意 A 股或场内 ETF，点击「加自选」即可永久保存至此列表（仅存本地浏览器）。
              </p>
            </div>
          ) : (
            <div className="tech-diag-list">
              <div className="tech-headline">{techDiag.headline}</div>
              {techDiag.cards.map((c) => (
                <div key={c.label} className="tech-card">
                  <div className="diag-top">
                    <strong>{c.label}</strong>
                    <span className={`signal-tag tone-${c.tone}`}>{c.badge}</span>
                  </div>
                  <p>{c.text}</p>
                </div>
              ))}
              {techDiag.cards.length === 0 && <div className="muted-sm">正在计算技术面指标…</div>}
            </div>
          )}
        </aside>
      </section>

      <MarketDepth key={target.secid} target={target} quote={quote?.secid===target.secid?quote:null} tick={flowTick}/>

      {/* Bottom Full-Width Plain-Chinese Fundamental / ETF Dashboard */}
      <section className="editorial-section chart-analysis-panel">
        <div className="section-head">
          <div>
            <span className="eyebrow">{target.isEtf ? 'ETF ANALYSIS DASHBOARD' : 'FUNDAMENTAL RESEARCH SHEET'}</span>
            <h2 className="section-title">
              {displayName} · {target.isEtf ? 'ETF 专属大白话分析看板' : '全面大白话体检与财报看板'}
            </h2>
          </div>
          {!target.isEtf && curatedMatch && (
            <button type="button" className="link-arrow" onClick={() => onJump('stocks')}>
              查看公司档案 →
            </button>
          )}
        </div>

        <p className="muted-sm">{analysisStamp(quote,financials[0]?.report_date,dailyBars[dailyBars.length-1]?.label)}</p>
        {loadingAnalysis && !quote ? (
          <div className="empty-box">正在加载基本面与历史位置数据…</div>
        ) : target.isEtf && etfMetrics && quote ? (
          /* ================= ETF DEDICATED DASHBOARD ================= */
          <div className="sheet-flow">
            {/* KPI Ledger */}
            <div className="kpi-ledger-6">
              <div>
                <span>最新价</span>
                <strong className="mono">¥{quote.price.toFixed(dec)}</strong>
              </div>
              <div>
                <span>日成交额</span>
                <strong className="mono">{quote.amountYi >= 1 ? `${quote.amountYi.toFixed(2)}亿` : `${(quote.amountYi * 10000).toFixed(0)}万`}</strong>
              </div>
              <div>
                <span>规模参考</span>
                <strong className="mono">{quote.marketCapYi ? fmtYi(quote.marketCapYi) : '—'}</strong>
              </div>
              <div>
                <span>估算溢折率</span>
                <strong className={`mono ${etfMetrics.premiumRate !== null && etfMetrics.premiumRate > 0.01 ? 'up' : etfMetrics.premiumRate !== null && etfMetrics.premiumRate < -0.003 ? 'down' : ''}`}>
                  {etfMetrics.premiumRate !== null ? fmtPct(etfMetrics.premiumRate, 2, true) : '—'}
                </strong>
              </div>
              <div>
                <span>近1年最大回撤</span>
                <strong className="mono down">{etfMetrics.mdd1y !== null ? fmtPct(etfMetrics.mdd1y, 1) : '—'}</strong>
              </div>
              <div>
                <span>5年价格位置</span>
                <strong className="mono" style={{ color: tempColor(etfMetrics.price5yPct !== null ? etfMetrics.price5yPct * 100 : null) }}>
                  {etfMetrics.price5yPct !== null ? `${(etfMetrics.price5yPct * 100).toFixed(0)}%` : '—'}
                </strong>
              </div>
            </div>

            {/* Matched Index Valuation Banner */}
            {matchedIndex && (
              <div className="sheet-thesis">
                <p>
                  <strong>跟踪指数估值联动（{matchedIndex.name} · {matchedIndex.code}）：</strong>
                  当前 PE <span className="mono"><strong>{fmtNum(matchedIndex.pe, 1)}</strong></span>
                  （历史分位 <span className="mono" style={{ color: tempColor(matchedIndex.pe_pct !== null ? matchedIndex.pe_pct * 100 : null) }}><strong>{matchedIndex.pe_pct !== null ? `${(matchedIndex.pe_pct * 100).toFixed(1)}%` : '—'}</strong></span>），
                  PB <span className="mono"><strong>{fmtNum(matchedIndex.pb, 2)}</strong></span>
                  （分位 <span className="mono">{matchedIndex.pb_pct !== null ? `${(matchedIndex.pb_pct * 100).toFixed(1)}%` : '—'}</span>），
                  股息率 <span className="mono"><strong>{matchedIndex.dividend_yield ? `${(matchedIndex.dividend_yield > 1 ? matchedIndex.dividend_yield : matchedIndex.dividend_yield * 100).toFixed(2)}%` : '—'}</strong></span>。
                </p>
              </div>
            )}

            {/* ETF Penetrating Holdings & Holders Structure (Fuyao Snapshot / Live Proxy) */}
            {(etfProfileLoading || etfProfile) && (
              <div className="sheet-section etf-profile-section">
                <div className="sheet-sec-head">
                  <div>
                    <h3>ETF 穿透持仓与持有人结构</h3>
                    <span className="muted-sm">
                      {etfProfile?.report_date
                        ? `报告期 ${etfProfile.report_date} · 点击 A 股重仓成分股可直达看盘`
                        : '同花顺扶摇基金穿透数据（快照优先，实时代理补查）'}
                    </span>
                  </div>
                  {etfProfile?.main_industry && (
                    <span className="signal-tag tone-mid">主投：{etfProfile.main_industry}</span>
                  )}
                </div>
                {etfProfileLoading && !etfProfile ? (
                  <div className="intel-empty muted-sm mono">正在查询 ETF 穿透持仓与持有人结构…</div>
                ) : etfProfile ? (
                  <>
                    <div className="kpi-ledger-6">
                      <div>
                        <span>股票仓位</span>
                        <strong className="mono">
                          {etfProfile.stock_ratio_pct !== null
                            ? `${etfProfile.stock_ratio_pct.toFixed(1)}%`
                            : '—'}
                        </strong>
                      </div>
                      <div>
                        <span>债券仓位</span>
                        <strong className="mono">
                          {etfProfile.total_bond_ratio_pct !== null ? `${etfProfile.total_bond_ratio_pct.toFixed(1)}%` : '—'}
                        </strong>
                      </div>
                      <div>
                        <span>前十集中度</span>
                        <strong className="mono">
                          {etfProfile.concentration_ratio !== null
                            ? `${(etfProfilePctUnit !== 'pct' && etfProfile.concentration_ratio <= 1 ? etfProfile.concentration_ratio * 100 : etfProfile.concentration_ratio).toFixed(1)}%`
                            : '—'}
                        </strong>
                      </div>
                      <div>
                        <span>机构占比</span>
                        <strong className="mono">
                          {etfProfile.holders?.ins_position !== null && etfProfile.holders?.ins_position !== undefined
                            ? `${etfProfile.holders.ins_position.toFixed(1)}%`
                            : '—'}
                        </strong>
                      </div>
                      <div>
                        <span>个人占比</span>
                        <strong className="mono">
                          {etfProfile.holders?.psnl_rate !== null && etfProfile.holders?.psnl_rate !== undefined
                            ? `${etfProfile.holders.psnl_rate.toFixed(1)}%`
                            : '—'}
                        </strong>
                      </div>
                      <div>
                        <span>持有人户数</span>
                        <strong className="mono">
                          {etfProfile.holders?.holder_amount !== null && etfProfile.holders?.holder_amount !== undefined
                            ? etfProfile.holders.holder_amount.toLocaleString('zh-CN')
                            : '—'}
                        </strong>
                      </div>
                    </div>
                    {etfProfile.top_holdings.length > 0 && (
                      <div className="etf-holdings-grid">
                        {etfProfile.top_holdings.map((hd, idx) => {
                          const isBondOrCash = /债|bond|货币|回购/i.test(hd.asset_type || '') || /^(019|010|11|12)\d{4}$/.test(hd.ticker || '');
                          const canJump = !isBondOrCash && /^\d{6}$/.test(hd.ticker) && /\.(SH|SZ)$/i.test(hd.thscode);
                          const exchJump = (hd.thscode.split('.')[1]?.toUpperCase() === 'SH' ? 'SH' : 'SZ') as 'SH' | 'SZ';
                          const secidJump = `${exchJump === 'SH' ? '1' : '0'}.${hd.ticker}`;
                          const mvPct =
                            hd.market_value_rate_pct !== null && hd.market_value_rate_pct !== undefined
                              ? etfProfilePctUnit !== 'pct' && hd.market_value_rate_pct <= 1
                                ? hd.market_value_rate_pct * 100
                                : hd.market_value_rate_pct
                              : null;
                          const ratio = hd.hold_ratio ?? mvPct;
                          return (
                            <button
                              key={`${hd.thscode || hd.ticker}-${idx}`}
                              type="button"
                              className="etf-hold-row"
                              disabled={!canJump}
                              onClick={() => {
                                if (!canJump) return;
                                selectCandidate({
                                  code: hd.ticker,
                                  name: hd.stock_name,
                                  secid: secidJump,
                                  exch: exchJump,
                                  isEtf: inferIsEtf(hd.ticker, hd.stock_name),
                                });
                              }}
                            >
                              <span className="etf-hold-rank mono">{String(hd.rank ?? idx + 1).padStart(2, '0')}</span>
                              <span className="etf-hold-name">
                                <strong>{hd.stock_name}</strong>
                                <small className="mono muted-sm">{hd.ticker || hd.asset_type}</small>
                              </span>
                              <span className="etf-hold-ratio mono">
                                {ratio !== null && ratio !== undefined ? `${ratio.toFixed(2)}%` : '—'}
                              </span>
                              {hd.period_increase_rate_pct !== null && (
                                <span className={`etf-hold-chg mono ${chgClass(hd.period_increase_rate_pct)}`}>
                                  {hd.period_increase_rate_pct >= 0 ? '+' : ''}
                                  {hd.period_increase_rate_pct.toFixed(1)}%
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </>
                ) : null}
              </div>
            )}

            {/* ETF 3-Master Roundtable */}
            {masterReport && (
              <MastersRoundtableBlock
                report={masterReport}
                stylePref={masterStyle}
                onChangeStyle={onChangeMasterStyle}
              />
            )}

            {/* 4-Card ETF Diagnosis */}
            <div className="sheet-section">
              <div className="sheet-sec-head">
                <h3>四维大白话体检</h3>
                <span className="muted-sm">用常识看懂溢折价、流动性、波动与定投位置</span>
              </div>
              <div className="diag-ledger-4">
                {etfMetrics.diagnosis.map((d) => (
                  <div key={d.label} className="diag-ledger-cell">
                    <div className="diag-top">
                      <strong>{d.label}</strong>
                      <span className={`signal-tag tone-${d.tone}`}>{d.badge}</span>
                    </div>
                    <p>{d.text}</p>
                  </div>
                ))}
              </div>
              <p className="sheet-verdict">
                <strong>客观观察：</strong>{etfMetrics.actionHint}
              </p>
            </div>

            {/* Stage Returns & Risk Ledger */}
            <div className="kpi-ledger-4">
              <div>
                <span>近 1 年涨跌</span>
                <strong className={`mono ${chgClass(etfMetrics.ret1y)}`}>{etfMetrics.ret1y !== null ? fmtPct(etfMetrics.ret1y, 1, true) : '—'}</strong>
                <small>不含分红再投</small>
              </div>
              <div>
                <span>近 3 年涨跌</span>
                <strong className={`mono ${chgClass(etfMetrics.ret3y)}`}>{etfMetrics.ret3y !== null ? fmtPct(etfMetrics.ret3y, 1, true) : '—'}</strong>
                <small>最大回撤 {etfMetrics.mdd3y !== null ? fmtPct(etfMetrics.mdd3y, 1) : '—'}</small>
              </div>
              <div>
                <span>近 5 年涨跌</span>
                <strong className={`mono ${chgClass(etfMetrics.ret5y)}`}>{etfMetrics.ret5y !== null ? fmtPct(etfMetrics.ret5y, 1, true) : '—'}</strong>
                <small>区间样本 {weeklyBars.length} 周</small>
              </div>
              <div>
                <span>年化波动率</span>
                <strong className="mono">{etfMetrics.volAnn !== null ? fmtPct(etfMetrics.volAnn, 1) : '—'}</strong>
                <small>{navInfo?.estNav ? '腾讯参考净值 '+navInfo.estNav.toFixed(4) : '暂无盘中参考净值'}</small>
              </div>
            </div>

            {/* 5-Year Price Channel */}
            <div className="sheet-section">
              <div className="sheet-sec-head">
                <h3>5 年价格位置通道（前复权周线）</h3>
                <span className="muted-sm">灰带为 20–80 分位区间，越靠下越便宜</span>
              </div>
              <PriceOrPeSvg pts={channelMeta.pts} bands={channelMeta.bands} mode={channelMeta.mode} decimals={dec} />
            </div>
          </div>
        ) : quote && liveStockAnalysis ? (
          /* ================= STOCK FULL ANALYSIS DASHBOARD ================= */
          <div className="sheet-flow">
            {/* Curated One-Liner & Moat if in top 50 */}
            {(curatedMatch?.one_liner || curatedMatch?.moat) && (
              <div className="sheet-thesis">
                {curatedMatch.one_liner && <p><strong>一句话看懂：</strong>{curatedMatch.one_liner}</p>}
                {curatedMatch.moat && <p><strong>核心护城河：</strong>{curatedMatch.moat}</p>}
              </div>
            )}

            {/* Plain-Chinese One-Sentence Financial Report Summary */}
            {finOneLiner && (
              <div className={`fin-oneliner-box tone-${finOneLiner.tone}`}>
                <div className="fin-oneliner-head">
                  <div className="fin-oneliner-title">
                    <span className="fin-oneliner-badge">一句话看懂财报</span>
                    <span className="mono muted-sm">{finOneLiner.periodLabel}</span>
                  </div>
                  {finOneLiner.tags.length > 0 && (
                    <div className="fin-oneliner-tags">
                      {finOneLiner.tags.map((tg) => (
                        <span key={tg.text} className={`fin-tag tone-${tg.tone}`}>{tg.text}</span>
                      ))}
                    </div>
                  )}
                </div>
                <p className="fin-oneliner-text">{finOneLiner.sentence}</p>
              </div>
            )}

            {/* Tonghuashun Fuyao Live Anomaly Analysis Banner */}
            {fuyaoIntel?.anomaly?.analysis_content && (
              <div className="ths-anomaly-banner">
                <div className="ths-anomaly-head">
                  <span className="ths-anomaly-badge">同花顺异动解读</span>
                  {fuyaoIntel.anomaly.tag_name && (
                    <span className="ths-anom-tag">{fuyaoIntel.anomaly.tag_name}</span>
                  )}
                  <span className="mono muted-sm">实时扶摇代理</span>
                </div>
                <p className="ths-anomaly-text">{fuyaoIntel.anomaly.analysis_content}</p>
                {fuyaoIntel.anomaly.keyword_list && fuyaoIntel.anomaly.keyword_list.length > 0 && (
                  <div className="ths-kw-row">
                    {fuyaoIntel.anomaly.keyword_list.map((kw) => (
                      <span key={kw} className="ths-kw-chip">{kw}</span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 6-Master Live Roundtable & Action Rhythm */}
            {masterReport && (
              <MastersRoundtableBlock
                report={masterReport}
                stylePref={masterStyle}
                onChangeStyle={onChangeMasterStyle}
              />
            )}

            {/* Custom Buy-Price / Cost-Basis Margin of Safety & Reward/Risk */}
            {costEval && deepHealth && (
              <div className="sheet-section cost-calc-section">
                <div className="sheet-sec-head">
                  <div>
                    <h3>我的买入价 · 安全边际与盈亏比测算</h3>
                    <span className="muted-sm">与「专业看盘」持仓成本线共享本地存储；留空默认按实时价试算</span>
                  </div>
                  <div className="cost-input-bar">
                    <input
                      type="number"
                      step="0.01"
                      className="input mono cost-input"
                      placeholder={`现价 ${quote.price.toFixed(dec)}`}
                      value={costDraft}
                      onChange={(e) => setCostDraft(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn-ink"
                      onClick={() => {
                        const v = Number(costDraft);
                        if (Number.isFinite(v) && v > 0) {
                          onSetCostLine(target.secid, v);
                          onToast(`已同步成本线 ¥${v.toFixed(dec)}（专业看盘可见虚线）`);
                        } else {
                          onSetCostLine(target.secid, quote.price);
                          setCostDraft(quote.price.toFixed(dec));
                          onToast(`已按现价 ¥${quote.price.toFixed(dec)} 设为成本线`);
                        }
                      }}
                    >
                      保存至成本线
                    </button>
                    {costLines[target.secid] !== undefined && (
                      <button
                        type="button"
                        className="btn-soft"
                        onClick={() => {
                          onSetCostLine(target.secid, null);
                          setCostDraft('');
                          onToast('已清除成本线');
                        }}
                      >
                        清除
                      </button>
                    )}
                  </div>
                </div>
                <div className="kpi-ledger-4">
                  <div>
                    <span>测算买入价 / 浮盈亏</span>
                    <strong className={`mono ${chgClass(costEval.pnlPct)}`}>
                      ¥{costEval.costPrice.toFixed(dec)} ({fmtPct(costEval.pnlPct, 2, true)})
                    </strong>
                    <small>{costLines[target.secid] ? '已同步至专业看盘虚线' : '试算模式'}</small>
                  </div>
                  <div>
                    <span>相对合理中枢安全边际</span>
                    <strong className={`mono ${costEval.marginVsFairPct !== null && costEval.marginVsFairPct > 0 ? 'down' : costEval.marginVsFairPct !== null && costEval.marginVsFairPct < -0.1 ? 'up' : ''}`}>
                      {costEval.marginVsFairPct !== null ? `${costEval.marginVsFairPct >= 0 ? '便宜 ' : '溢价 '}${Math.abs(costEval.marginVsFairPct * 100).toFixed(1)}%` : '—'}
                    </strong>
                    <small>中枢价 ¥{deepHealth.priceAnchors.fairPx.toFixed(dec)}</small>
                  </div>
                  <div>
                    <span>参考盈亏比</span>
                    <strong className="mono accent-ink">
                      {costEval.rewardRiskRatio !== null ? `${costEval.rewardRiskRatio.toFixed(2)} : 1` : '—'}
                    </strong>
                    <small>
                      上沿 ¥{costEval.targetPrice?.toFixed(dec) ?? '—'} / 防守 ¥{costEval.riskPrice?.toFixed(dec) ?? '—'}
                    </small>
                  </div>
                  <div>
                    <span>纪律提示</span>
                    <small className="cost-note-text">{costEval.note}</small>
                  </div>
                </div>
              </div>
            )}

            {/* 4-Dimension Plain-Chinese Diagnosis + Price Anchor Scale */}
            <div className="sheet-section">
              <div className="sheet-sec-head">
                <h3>四维白话体检与估值安全边际价锚</h3>
                <span className="muted-sm">
                  {liveStockAnalysis.tags.length > 0 ? liveStockAnalysis.tags.join(' · ') : '把枯燥财报翻译成大白话（仅供参考）'}
                </span>
              </div>
              <div className="diag-ledger-4">
                {[
                  ['贵不贵？', liveStockAnalysis.diagnosis.valuation_badge, liveStockAnalysis.diagnosis.valuation_tone, liveStockAnalysis.diagnosis.valuation_text],
                  ['赚不赚钱？', liveStockAnalysis.diagnosis.profit_badge, liveStockAnalysis.diagnosis.profit_tone, liveStockAnalysis.diagnosis.profit_text],
                  ['增不增长？', liveStockAnalysis.diagnosis.growth_badge, liveStockAnalysis.diagnosis.growth_tone, liveStockAnalysis.diagnosis.growth_text],
                  ['稳不稳？', liveStockAnalysis.diagnosis.safety_badge, liveStockAnalysis.diagnosis.safety_tone, liveStockAnalysis.diagnosis.safety_text],
                ].map(([q, b, t, txt]) => (
                  <div key={q} className="diag-ledger-cell">
                    <div className="diag-top">
                      <strong>{q}</strong>
                      <span className={`signal-tag tone-${t}`}>{b}</span>
                    </div>
                    <p>{txt}</p>
                  </div>
                ))}
              </div>

              {deepHealth && (
                <div className="price-anchor-box">
                  <div className="anchor-meta-row">
                    <span><strong>参考价格锚：</strong>{deepHealth.priceAnchors.modeLabel}</span>
                    <span className="mono muted-sm">
                      {deepHealth.priceAnchors.grahamNumber !== null ? `格雷厄姆数 ¥${deepHealth.priceAnchors.grahamNumber.toFixed(dec)} · ` : ''}
                      10Y国债锚 {deepHealth.priceAnchors.cn10yPct == null ? '缺失' : deepHealth.priceAnchors.cn10yPct.toFixed(2)+'%'}
                    </span>
                  </div>
                  <div className="anchor-scale">
                    <div className="anchor-track">
                      <span className="anchor-zone cheap" />
                      <span className="anchor-zone fair" />
                      <span className="anchor-zone pricey" />
                      <span
                        className="anchor-marker"
                        style={{ left: `${deepHealth.priceAnchors.positionPct}%` }}
                        title={`当前价 ¥${quote.price.toFixed(dec)}`}
                      >
                        <em className="mono">现 ¥{quote.price.toFixed(dec)}</em>
                      </span>
                    </div>
                    <div className="anchor-ticks mono">
                      <span>便宜区 (20分位) <strong>¥{deepHealth.priceAnchors.cheapPx.toFixed(dec)}</strong></span>
                      <span>合理中枢 (50分位) <strong>¥{deepHealth.priceAnchors.fairPx.toFixed(dec)}</strong></span>
                      <span>偏贵警戒 (80分位) <strong>¥{deepHealth.priceAnchors.expensivePx.toFixed(dec)}</strong></span>
                    </div>
                  </div>
                  <p className="sheet-verdict">
                    <strong>客观观察：</strong>{liveStockAnalysis.diagnosis.action_hint} {deepHealth.priceAnchors.plainNote}
                  </p>
                </div>
              )}
            </div>

            {/* Deep Cashflow / Profit Quality & Red-Flag Risk Scanner */}
            {deepHealth && (
              <div className="sheet-section">
                <div className="sheet-sec-head">
                  <h3>利润含金量、现金流与自动排雷体检</h3>
                  <span className="muted-sm">
                    红牌 {deepHealth.dangerCount} · 提醒 {deepHealth.warnCount}（区分“真进账的现金”与“纸面利润”）
                  </span>
                </div>
                <div className="kpi-ledger-6">
                  <div>
                    <span>扣非净利 / 占比</span>
                    <strong className={`mono ${deepHealth.deductProfitYi !== null && deepHealth.deductProfitYi < 0 ? 'up' : ''}`}>
                      {deepHealth.deductProfitYi !== null ? `${deepHealth.deductProfitYi.toFixed(1)}亿` : '—'}
                      {deepHealth.deductRatio !== null && <small> ({(deepHealth.deductRatio * 100).toFixed(0)}%)</small>}
                    </strong>
                  </div>
                  <div>
                    <span>经营现金流 (OCF)</span>
                    <strong className={`mono ${deepHealth.latestOcfYi !== null && deepHealth.latestOcfYi < 0 ? 'up' : ''}`}>
                      {deepHealth.latestOcfYi !== null ? `${deepHealth.latestOcfYi.toFixed(1)}亿` : '—'}
                    </strong>
                  </div>
                  <div>
                    <span>自由现金流 / 收益率</span>
                    <strong className={`mono ${deepHealth.latestFcfYi !== null && deepHealth.latestFcfYi < 0 ? 'up' : ''}`}>
                      {deepHealth.latestFcfYi !== null ? `${deepHealth.latestFcfYi.toFixed(1)}亿` : '—'}
                      {deepHealth.fcfYield !== null && <small> ({(deepHealth.fcfYield * 100).toFixed(1)}%)</small>}
                    </strong>
                  </div>
                  <div>
                    <span>净现比 / 收现比</span>
                    <strong className="mono">
                      {deepHealth.ncoToProfit !== null ? deepHealth.ncoToProfit.toFixed(2) : '—'}
                      {deepHealth.ocfToRev !== null && <small> / {(deepHealth.ocfToRev * 100).toFixed(0)}%</small>}
                    </strong>
                  </div>
                  <div>
                    <span>年化 ROIC</span>
                    <strong className="mono">
                      {deepHealth.isFinancial ? '金融不适用' : deepHealth.annRoic !== null ? fmtPct(deepHealth.annRoic, 1) : '—'}
                    </strong>
                  </div>
                  <div>
                    <span>流动/速动 · 应收天数</span>
                    <strong className="mono">
                      {deepHealth.isFinancial
                        ? '金融不适用'
                        : `${deepHealth.currentRatio !== null ? deepHealth.currentRatio.toFixed(2) : '—'}/${deepHealth.quickRatio !== null ? deepHealth.quickRatio.toFixed(2) : '—'}`}
                      {!deepHealth.isFinancial && deepHealth.arDays !== null && <small> · {deepHealth.arDays.toFixed(0)}天</small>}
                    </strong>
                  </div>
                </div>
                <div className="redflag-list">
                  {deepHealth.redFlags.map((rf, i) => (
                    <div key={i} className={`redflag-item level-${rf.level}`}>
                      <span className="redflag-badge">
                        {rf.level === 'danger' ? '红牌' : rf.level === 'warn' ? '提醒' : '通过'}
                      </span>
                      <div>
                        <strong>{rf.title}</strong>
                        <p>{rf.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* DuPont 3-Factor Breakdown + Real Dividend Yield & History */}
            {deepHealth && (
              <div className="dual-ledger-grid">
                <div className="sheet-section">
                  <div className="sheet-sec-head">
                    <h3>杜邦三因子拆解（ROE 从哪来？）</h3>
                    <span className="signal-tag tone-mid">{deepHealth.dupont.archetype}</span>
                  </div>
                  <div className="dupont-eq-box mono">
                    <div className="dupont-cell">
                      <span>年化 ROE</span>
                      <strong className="accent-ink">
                        {liveStockAnalysis.annRoe !== null
                          ? fmtPct(liveStockAnalysis.annRoe, 1)
                          : deepHealth.dupont.impliedRoe !== null
                          ? fmtPct(deepHealth.dupont.impliedRoe, 1)
                          : '—'}
                      </strong>
                    </div>
                    <span className="dupont-op">=</span>
                    <div className="dupont-cell">
                      <span>销售净利率</span>
                      <strong>{deepHealth.dupont.netMargin !== null ? fmtPct(deepHealth.dupont.netMargin, 1) : '—'}</strong>
                      <small>靠产品多赚钱</small>
                    </div>
                    <span className="dupont-op">×</span>
                    <div className="dupont-cell">
                      <span>总资产周转率</span>
                      <strong>{deepHealth.dupont.assetTurnover !== null ? `${deepHealth.dupont.assetTurnover.toFixed(2)}次` : '—'}</strong>
                      <small>靠效率快周转</small>
                    </div>
                    <span className="dupont-op">×</span>
                    <div className="dupont-cell">
                      <span>权益乘数</span>
                      <strong>{deepHealth.dupont.equityMultiplier !== null ? `${deepHealth.dupont.equityMultiplier.toFixed(2)}倍` : '—'}</strong>
                      <small>靠杠杆放大</small>
                    </div>
                  </div>
                  <p className="sheet-verdict">{deepHealth.dupont.plainNote}</p>
                </div>

                <div className="sheet-section">
                  <div className="sheet-sec-head">
                    <h3>真金白银分红与股息率对比</h3>
                    <span className="muted-sm mono">
                      对比中国 10Y 国债 {deepHealth.priceAnchors.cn10yPct == null ? '缺失' : deepHealth.priceAnchors.cn10yPct.toFixed(2)+'%'}
                    </span>
                  </div>
                  <div className="div-compare-box">
                    <div className="div-kpi-row">
                      <div>
                        <span>近12个月 TTM 股息率</span>
                        <strong className="mono accent-ink">{(deepHealth.ttmDivYield * 100).toFixed(2)}%</strong>
                        <small className="mono">
                          {deepHealth.ttmDivPerShare > 0 ? `每股派 ¥${deepHealth.ttmDivPerShare.toFixed(2)}` : deepHealth.lastDivYear ? `最后分红 ${deepHealth.lastDivYear}年` : '暂无分红'}
                        </small>
                      </div>
                      <div>
                        <span>相对 10 年国债倍数</span>
                        <strong className="mono">
                          {deepHealth.divVsBondMultiple !== null ? `${deepHealth.divVsBondMultiple.toFixed(2)} 倍` : '—'}
                        </strong>
                        <small>
                          {deepHealth.divPayoutRatio !== null ? `估算分红率 ${(Math.min(1.5, deepHealth.divPayoutRatio) * 100).toFixed(0)}%` : '分红率待年报确认'}
                        </small>
                      </div>
                    </div>
                    {deepHealth.recentDividends.length > 0 ? (
                      <div className="table-scroll">
                        <table className="data-table compact">
                          <thead>
                            <tr>
                              <th>报告期</th>
                              <th>除权日</th>
                              <th>方案</th>
                              <th>进度</th>
                            </tr>
                          </thead>
                          <tbody>
                            {deepHealth.recentDividends.map((dv, idx) => (
                              <tr key={`${dv.report_date}-${idx}`}>
                                <td className="mono">{dv.report_date.slice(0, 7)}</td>
                                <td className="mono">{dv.ex_date || '待定'}</td>
                                <td className="mono">{dv.plan.replace(/\(.*\)/, '')}</td>
                                <td className="muted-sm">{dv.progress || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="muted-sm" style={{ padding: '10px 0' }}>暂未查到近期现金分红记录。</div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* 6 KPI Ledger */}
            <div className="kpi-ledger-6">
              <div>
                <span>总市值</span>
                <strong className="mono">{quote.marketCapYi ? fmtYi(quote.marketCapYi) : '—'}</strong>
              </div>
              <div>
                <span>{liveStockAnalysis.pe5yPct !== null ? 'PE-TTM (5Y分位)' : 'PE-TTM'}</span>
                <strong className="mono">
                  {fmtNum(quote.peTtm, 1)}
                  {liveStockAnalysis.pe5yPct !== null && (
                    <small style={{ color: tempColor(liveStockAnalysis.pe5yPct * 100) }}> ({(liveStockAnalysis.pe5yPct * 100).toFixed(0)}%)</small>
                  )}
                </strong>
              </div>
              <div>
                <span>5年股价位置</span>
                <strong className="mono" style={{ color: tempColor(liveStockAnalysis.price5yPct !== null ? liveStockAnalysis.price5yPct * 100 : null) }}>
                  {liveStockAnalysis.price5yPct !== null ? `${(liveStockAnalysis.price5yPct * 100).toFixed(0)}%` : '—'}
                </strong>
              </div>
              <div>
                <span>{liveStockAnalysis.pb5yPct !== null ? 'PB-MRQ (5Y分位)' : 'PB-MRQ'}</span>
                <strong className="mono">
                  {fmtNum(quote.pbMrq, 2)}
                  {liveStockAnalysis.pb5yPct !== null && (
                    <small style={{ color: tempColor(liveStockAnalysis.pb5yPct * 100) }}> ({(liveStockAnalysis.pb5yPct * 100).toFixed(0)}%)</small>
                  )}
                </strong>
              </div>
              <div>
                <span>年化 ROE</span>
                <strong className="mono">{fmtPct(liveStockAnalysis.annRoe, 1)}</strong>
              </div>
              <div>
                <span>参考综合分</span>
                <strong className="mono accent-ink">{liveStockAnalysis.refScore.toFixed(1)}</strong>
              </div>
            </div>

            {/* 5Y Valuation or Price Channel */}
            <div className="sheet-section">
              <div className="sheet-sec-head">
                <h3>{channelMeta.title}</h3>
                <span className="muted-sm">{channelMeta.subtitle}</span>
              </div>
              <PriceOrPeSvg pts={channelMeta.pts} bands={channelMeta.bands} mode={channelMeta.mode} decimals={dec} />
            </div>

            {/* 6-Period Revenue & Profit Bar Chart */}
            <div className="sheet-section">
              <div className="sheet-sec-head">
                <h3>近 6 期营业收入与归母净利润</h3>
                <span className="muted-sm">黑柱为营收 · 朱红柱为净利</span>
              </div>
              <RevProfitChart financials={financials} />
            </div>

            {/* 8-Period F10 Financial Table */}
            <div className="sheet-section">
              <div className="sheet-sec-head">
                <h3>近 8 期核心财报明细</h3>
                <span className="muted-sm">东方财富 F10 实时直取</span>
              </div>
              <div className="fin-glossary-line">
                {FIN_GLOSSARY.map((it) => (
                  <span key={it.k}><strong>{it.k}：</strong>{it.v}</span>
                ))}
              </div>
              <div className="table-scroll">
                <table className="data-table compact">
                  <thead>
                    <tr>
                      <th>报告期</th>
                      <th className="num">营收(亿)</th>
                      <th className="num">营收YoY</th>
                      <th className="num">净利(亿)</th>
                      <th className="num">扣非(亿)</th>
                      <th className="num">净利YoY</th>
                      <th className="num">ROE</th>
                      <th className="num">ROIC</th>
                      <th className="num">净现比</th>
                      <th className="num">毛利率</th>
                      <th className="num">净利率</th>
                      <th className="num">负债率</th>
                      <th className="num">EPS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {financials.map((f) => (
                      <tr key={f.report_date}>
                        <td className="mono"><strong>{f.period}</strong></td>
                        <td className="num mono">{fmtNum(f.revenue_yi, 1)}</td>
                        <td className={`num mono ${chgClass(f.revenue_yoy)}`}>{fmtPct(f.revenue_yoy, 1, true)}</td>
                        <td className="num mono">{fmtNum(f.profit_yi, 1)}</td>
                        <td className="num mono">{fmtNum(f.deduct_profit_yi ?? null, 1)}</td>
                        <td className={`num mono ${chgClass(f.profit_yoy)}`}>{fmtPct(f.profit_yoy, 1, true)}</td>
                        <td className="num mono">{fmtPct(f.roe, 1)}</td>
                        <td className="num mono">{fmtPct(f.roic ?? null, 1)}</td>
                        <td className={`num mono ${f.ocf_to_profit !== null && f.ocf_to_profit !== undefined && f.ocf_to_profit < 0.7 ? 'up' : ''}`}>
                          {f.ocf_to_profit !== null && f.ocf_to_profit !== undefined ? f.ocf_to_profit.toFixed(2) : '—'}
                        </td>
                        <td className="num mono">{fmtPct(f.gross_margin, 1)}</td>
                        <td className="num mono">{fmtPct(f.net_margin, 1)}</td>
                        <td className="num mono">{fmtPct(f.debt_ratio, 1)}</td>
                        <td className="num mono">{fmtNum(f.eps, 2)}</td>
                      </tr>
                    ))}
                    {financials.length === 0 && (
                      <tr>
                        <td colSpan={13} className="muted-sm" style={{ textAlign: 'center', padding: 20 }}>
                          暂未获取到该标的 F10 财报数据
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Tonghuashun-Style Realtime Reports / Notices / News Center */}
            <div className="sheet-section intel-center-section">
              <div className="sheet-sec-head intel-head-row">
                <div>
                  <h3>同花顺实时资讯与研报中心</h3>
                  <span className="muted-sm">
                    机构研报一致预期 · 官方公告白话排雷 · 实时资讯（随刷新同步更新，点击卡片新窗口查看原文）
                  </span>
                </div>
                <div className="intel-tab-group" role="tablist" aria-label="资讯与研报分页">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={intelTab === 'reports'}
                    className={`intel-tab-btn ${intelTab === 'reports' ? 'active' : ''}`}
                    onClick={() => setIntelTab('reports')}
                  >
                    券商研报与一致预期 <span className="intel-tab-count mono">{reports.length}</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={intelTab === 'notices'}
                    className={`intel-tab-btn ${intelTab === 'notices' ? 'active' : ''}`}
                    onClick={() => setIntelTab('notices')}
                  >
                    官方公告（白话排雷） <span className="intel-tab-count mono">{notices.length}</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={intelTab === 'news'}
                    className={`intel-tab-btn ${intelTab === 'news' ? 'active' : ''}`}
                    onClick={() => setIntelTab('news')}
                  >
                    个股实时资讯 <span className="intel-tab-count mono">{stockNews.length}</span>
                  </button>
                </div>
              </div>

              {loadingIntel ? (
                <div className="intel-empty muted-sm mono">正在同步券商研报、官方公告与实时资讯…</div>
              ) : intelTab === 'reports' ? (
                <>
                  <div className="intel-consensus-box">
                    <div className="intel-rating-dist">
                      <span className="intel-rating-chip is-buy mono">买入 <strong>{reportSummary.buy}</strong></span>
                      <span className="intel-rating-chip is-over mono">增持 <strong>{reportSummary.overweight}</strong></span>
                      <span className="intel-rating-chip is-neu mono">中性 <strong>{reportSummary.neutral}</strong></span>
                      <span className="intel-rating-chip is-red mono">减持 <strong>{reportSummary.reduce}</strong></span>
                    </div>
                    <div className="intel-eps-grid mono">
                      <div className="intel-eps-cell">
                        <span>一致预期今年 EPS / PE</span>
                        <strong>
                          {reportSummary.avgEpsThis !== null ? `¥${reportSummary.avgEpsThis.toFixed(2)}` : '—'}
                          {' / '}
                          {reportSummary.avgPeThis !== null ? `${reportSummary.avgPeThis.toFixed(1)}x` : '—'}
                        </strong>
                      </div>
                      <div className="intel-eps-cell">
                        <span>一致预期明年 EPS / PE</span>
                        <strong>
                          {reportSummary.avgEpsNext !== null ? `¥${reportSummary.avgEpsNext.toFixed(2)}` : '—'}
                          {' / '}
                          {reportSummary.avgPeNext !== null ? `${reportSummary.avgPeNext.toFixed(1)}x` : '—'}
                        </strong>
                      </div>
                    </div>
                    <p className="intel-plain-note">
                      <strong>大白话提醒：</strong>{reportSummary.plainVerdict}
                    </p>
                  </div>

                  {reports.length === 0 ? (
                    <div className="intel-empty muted-sm">近 1 年暂未查到公开券商研报记录。</div>
                  ) : (
                    <div className="intel-list">
                      {reports.map((r, idx) => {
                        const ratingLabel = r.emRatingName || r.sRatingName || '未评级';
                        const rTone = /买入|强推|强烈推荐/.test(ratingLabel)
                          ? 'tone-buy'
                          : /增持|推荐/.test(ratingLabel)
                          ? 'tone-over'
                          : /减持|卖出|回避/.test(ratingLabel)
                          ? 'tone-red'
                          : 'tone-neu';
                        const cTone =
                          r.ratingChange === '调高'
                            ? 'tone-up'
                            : r.ratingChange === '调低'
                            ? 'tone-down'
                            : r.ratingChange === '首次'
                            ? 'tone-new'
                            : 'tone-keep';
                        return (
                          <a
                            key={`${r.infoCode || r.title}-${idx}`}
                            className="intel-report-card"
                            href={r.url || undefined}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <div className="intel-report-top">
                              <strong className="intel-report-title">{r.title}</strong>
                              <div className="intel-report-badges">
                                <span className={`intel-rating-tag ${rTone}`}>{ratingLabel}</span>
                                {r.ratingChange && (
                                  <span className={`intel-chg-tag ${cTone}`}>{r.ratingChange}</span>
                                )}
                              </div>
                            </div>
                            <div className="intel-report-meta mono">
                              <span>{r.orgSName || '研究机构'}</span>
                              {r.researcher && <span>研究员：{r.researcher}</span>}
                              <span>{r.publishDate}</span>
                            </div>
                            {(r.predictThisYearEps !== null || r.predictNextYearEps !== null || r.predictThisYearPe !== null || r.predictNextYearPe !== null) && (
                              <div className="intel-report-preds mono">
                                <span>
                                  今年预测 EPS {r.predictThisYearEps !== null ? r.predictThisYearEps.toFixed(2) : '—'}
                                  {' · '}PE {r.predictThisYearPe !== null && r.predictThisYearPe > 0 ? r.predictThisYearPe.toFixed(1) : '—'}
                                </span>
                                <span>
                                  明年预测 EPS {r.predictNextYearEps !== null ? r.predictNextYearEps.toFixed(2) : '—'}
                                  {' · '}PE {r.predictNextYearPe !== null && r.predictNextYearPe > 0 ? r.predictNextYearPe.toFixed(1) : '—'}
                                </span>
                              </div>
                            )}
                            <p className="intel-report-hint">{r.plainHint}</p>
                          </a>
                        );
                      })}
                    </div>
                  )}
                </>
              ) : intelTab === 'notices' ? (
                <>
                  {notices.length > 0 && (
                    <div className="intel-notice-summary mono">
                      <span className="intel-sent-tag tone-good">偏利好 {noticeSummary.good}</span>
                      <span className="intel-sent-tag tone-neutral">中性 {noticeSummary.neutral}</span>
                      <span className="intel-sent-tag tone-warn">留意排雷 {noticeSummary.warn}</span>
                    </div>
                  )}
                  {notices.length === 0 ? (
                    <div className="intel-empty muted-sm">暂未获取到近期官方公告。</div>
                  ) : (
                    <div className="intel-list">
                      {notices.map((n) => {
                        const sLabel =
                          n.sentiment === 'good' ? '偏利好' : n.sentiment === 'warn' ? '留意排雷' : '中性';
                        return (
                          <a
                            key={n.artCode}
                            className={`intel-notice-card tone-${n.sentiment}`}
                            href={n.url}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <div className="intel-notice-top">
                              <div className="intel-notice-badges">
                                <span className={`intel-sent-tag tone-${n.sentiment}`}>{sLabel}</span>
                                <span className="intel-notice-col">{n.plainTag}</span>
                              </div>
                              <span className="intel-notice-meta mono">
                                {n.columnName ? `${n.columnName} · ` : ''}{n.noticeDate}
                              </span>
                            </div>
                            <strong className="intel-notice-title">{n.title}</strong>
                            <p className="intel-notice-explain">{n.plainExplain}</p>
                          </a>
                        );
                      })}
                    </div>
                  )}
                  {fuyaoIntel?.notices && fuyaoIntel.notices.length > 0 && (
                    <div className="ths-notice-detail-block">
                      <div className="ths-notice-detail-head">
                        <strong>同花顺官方公告 · 在线解读（按需加载）</strong>
                        <span className="mono muted-sm">点击展开摘要与正文</span>
                      </div>
                      <div className="intel-list">
                        {fuyaoIntel.notices.map((fn) => {
                          const isOpen = expandedNoticeSeq === fn.seq;
                          const detail = noticeDetails[fn.seq];
                          const isLoading = loadingNoticeSeq === fn.seq;
                          return (
                            <div key={fn.seq || fn.title} className="intel-notice-card ths-fuyao-notice">
                              <div className="intel-notice-top">
                                <span className="intel-notice-meta mono">
                                  {fn.type ? `${fn.type} · ` : ''}{fn.date || ''}
                                </span>
                                <div className="ths-notice-actions">
                                  {fn.seq && (
                                    <button
                                      type="button"
                                      className="ths-jump-btn"
                                      onClick={() => toggleNoticeDetail(fn.seq)}
                                    >
                                      {isOpen ? '收起' : '展开解读'}
                                    </button>
                                  )}
                                  {fn.pc_url && (
                                    <a href={fn.pc_url} target="_blank" rel="noopener noreferrer" className="ths-jump-btn">
                                      原文 ↗
                                    </a>
                                  )}
                                </div>
                              </div>
                              <strong className="intel-notice-title">{fn.title}</strong>
                              {isOpen && (
                                <div className="ths-notice-body">
                                  {isLoading && <p className="muted-sm mono">正在拉取公告详情与解读…</p>}
                                  {!isLoading && detail && (
                                    <>
                                      {detail.ai_summary && (
                                        <p className="ths-ai-summary">
                                          <strong>解读摘要：</strong>{detail.ai_summary}
                                        </p>
                                      )}
                                      {!detail.ai_summary && detail.summary && (
                                        <p className="ths-ai-summary">
                                          <strong>公告摘要：</strong>{detail.summary}
                                        </p>
                                      )}
                                      {detail.content && (
                                        <p className="ths-notice-content">{detail.content.slice(0, 1200)}</p>
                                      )}
                                      {!detail.ai_summary && !detail.summary && !detail.content && (
                                        <p className="muted-sm">上游未返回可展示的正文，请点击右上角「原文 ↗」查看。</p>
                                      )}
                                    </>
                                  )}
                                  {!isLoading && !detail && (
                                    <p className="muted-sm">暂未获取到详情，请点击右上角「原文 ↗」查看。</p>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              ) : stockNews.length === 0 ? (
                <div className="intel-empty muted-sm">暂未获取到个股实时资讯。</div>
              ) : (
                <div className="intel-list">
                  {stockNews.map((item, idx) => (
                    <a
                      key={`${item.url}-${idx}`}
                      className="intel-news-card"
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <div className="intel-news-top">
                        <strong className="intel-news-title">{item.title}</strong>
                        <span className="intel-ext-link">原文 ↗</span>
                      </div>
                      <div className="intel-news-meta mono">
                        <span>{item.mediaName}</span>
                        <span>{item.date}</span>
                      </div>
                      {item.summary && <p className="intel-news-summary">{item.summary}</p>}
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
