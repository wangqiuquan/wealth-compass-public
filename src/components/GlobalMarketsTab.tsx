import React, { useMemo, useState } from 'react';
import type { GlobalAsset, GlobalSnapshot, IndexGroup, IndexItem, MarginSummary, ThsPulseSnapshot, Tone, WatchItem } from '../types';
import type { TabKey } from '../App';
import { chgClass, fmtNum, fmtPct, fmtPrice, fmtYi, tempColor, toneColor } from '../format';
import { ThsPulseSection } from './ThsPulseSection';

interface Props {
  globalSnap: GlobalSnapshot;
  thsPulse?: ThsPulseSnapshot | null;
  onJump: (tab: TabKey) => void;
  onOpenChart?: (item: WatchItem) => void;
  onOpenProChart?: (item: WatchItem) => void;
}

type AssetGroupFilter = 'all' | GlobalAsset['group'];
type IndexGroupFilter = 'all' | IndexGroup;
type IndexSortKey = 'pe_pct' | 'pb_pct' | 'dividend_yield' | 'roe' | 'change_1d' | 'change_ytd';

const GLOSSARY_ITEMS = [
  {
    term: '温度计（0°–100°）',
    plain: '把整个 A 股市场想象成商场打折：0–20° 是全场清仓甩卖（极寒），20–40° 是换季打折（偏冷，适合慢慢挑），40–60° 是正常原价（均衡），60–80° 是排队涨价（偏热），80° 以上是人人疯抢（过热）。',
  },
  {
    term: 'PE（市盈率）和分位',
    plain: 'PE 就是按现在赚的钱，几年能回本。比 PE 本身更重要的是历史分位：例如分位 30%，意味着过去多年里有 70% 的时间都比今天贵，今天算便宜。',
  },
  {
    term: 'PB（市净率）与破净',
    plain: 'PB = 股价 ÷ 公司净资产（家底）。PB 小于 1 叫破净，意即股价还不如公司账面净资产值钱。破净股越多，说明市场越悲观冷静。',
  },
  {
    term: '股债性价比（ERP）',
    plain: '回答一个核心问题：钱放股票里划算，还是买国债躺平划算？数值越大，说明股票相对国债越有吸引力（通常超过 5% 算比较划算）。',
  },
  {
    term: '两市融资融券余额',
    plain: '可以理解为借钱买股的杠杆资金总量。市场亢奋时余额往往走高；回落至低位说明杠杆谨慎，情绪偏冷。',
  },
  {
    term: '均线趋势（20 / 60 / 250）',
    plain: '分别代表近 1 个月、1 个季度与 1 年的平均买入成本。价格站在均线上方表示趋势偏强；位于下方说明情绪偏弱，定投者反而能买在更便宜的位置。',
  },
];

const ASSET_GROUP_LABELS: { key: AssetGroupFilter; label: string }[] = [
  { key: 'all', label: '全部资产' },
  { key: 'cn_hk', label: '中港市场' },
  { key: 'us', label: '美股核心' },
  { key: 'intl', label: '亚欧市场' },
  { key: 'macro', label: '宏观与商品' },
];

const ASSET_GROUP_MAP: Record<GlobalAsset['group'], string> = {
  cn_hk: '中港',
  us: '美股',
  intl: '亚欧',
  macro: '宏观',
};

const INDEX_GROUP_LABELS: { key: IndexGroupFilter; label: string }[] = [
  { key: 'all', label: '全部指数' },
  { key: 'broad', label: '宽基核心' },
  { key: 'dividend_style', label: '红利与风格' },
  { key: 'sector', label: '重点行业' },
  { key: 'hk', label: '港股对照' },
];

const INDEX_GROUP_MAP: Record<IndexGroup, string> = {
  broad: '宽基',
  dividend_style: '红利/风格',
  sector: '行业',
  hk: '港股',
};

function fmtPctPoint(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v.toFixed(digits)}%`;
}

function fmtYiSigned(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const sign = v > 0 ? '+' : '';
  if (Math.abs(v) >= 10000) return `${sign}${(v / 10000).toFixed(2)}万亿`;
  return `${sign}${v.toFixed(1)}亿`;
}

function formatDjRatio(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v) || v === 0) return '—';
  const pct = Math.abs(v) < 1 ? v * 100 : v;
  if (!Number.isFinite(pct) || Math.abs(pct) > 1000) return '—';
  return `${pct.toFixed(2)}%`;
}

function plainSignal(evaType: string | undefined, pct: number | null | undefined): {
  text: string;
  tone: 'low' | 'mid' | 'high';
} {
  if (evaType === 'low' || (pct !== null && pct !== undefined && pct <= 0.3)) {
    return { text: '便宜可定投', tone: 'low' };
  }
  if (evaType === 'high' || (pct !== null && pct !== undefined && pct >= 0.7)) {
    return { text: '偏贵别追高', tone: 'high' };
  }
  return { text: '合理可持有', tone: 'mid' };
}

function plainVerdict(temp: number, erpPct: number, cn10y: number | null | undefined) {
  const cnText = cn10y ? cn10y.toFixed(2) : '—';
  if (temp < 20) {
    return {
      headline: '全场打大折：别人恐慌时，反而适合慢慢买',
      positionRef: '参考股票仓位 75%–85%（分批建仓，留足现金垫）',
      erpSentence: `买沪深300的潜在盈利收益率比 10 年期国债（${cnText}%）高出 ${erpPct.toFixed(2)}%，股票性价比极高。`,
    };
  }
  if (temp < 40) {
    return {
      headline: '市场处于打折区间：不必慌张，按计划分批攒好资产',
      positionRef: '参考股票仓位 60%–75%（优先红利与宽基，忌一次性梭哈）',
      erpSentence: `买沪深300每年潜在盈利回报比存 10 年期国债（${cnText}%）多出约 ${erpPct.toFixed(2)}%，拉长 3–5 年看股票明显更划算。`,
    };
  }
  if (temp < 60) {
    return {
      headline: '市场处于正常原价：不贵不便宜，安心持有核心资产',
      positionRef: '参考股票仓位 50%–65%（正常定投，做好股债平衡）',
      erpSentence: `股票相对国债（${cnText}%）仍有 ${erpPct.toFixed(2)}% 的风险补偿，处于历史中枢。`,
    };
  }
  if (temp < 80) {
    return {
      headline: '市场开始排队涨价：既有利润克制贪心，新钱忌追高',
      positionRef: '参考股票仓位 35%–50%（可逐步兑现高估方向）',
      erpSentence: `股债差缩小到 ${erpPct.toFixed(2)}%，安全垫变薄，需要多一分谨慎。`,
    };
  }
  return {
    headline: '人人都在谈股市：极度拥挤过热，安全第一',
    positionRef: '参考股票仓位 20%–35%（分批止盈锁定利润）',
    erpSentence: `股债性价比仅 ${erpPct.toFixed(2)}%，股票相对国债已偏贵。`,
  };
}

/** Crisp horizontal architectural scale (replaces rainbow semicircle gauge) */
function EditorialScale({
  temp,
  tone,
  regime,
  guidance,
  kpis,
}: {
  temp: number;
  tone: Tone;
  regime: string;
  guidance: string;
  kpis: { label: string; value: string; sub: string }[];
}) {
  const clamped = Math.max(0, Math.min(100, temp));
  const color = toneColor(tone);
  return (
    <div className="markets-thermo-panel">
      <div className="thermo-ledger-head">
        <span className="eyebrow">A-SHARE COMPOSITE SCALE</span>
        <span className="thermo-status" style={{ color, borderColor: color }}>{regime}</span>
      </div>
      <div className="thermo-reading-row">
        <span className="thermo-num-lg" style={{ color }}>
          {clamped.toFixed(1)}<span className="thermo-unit">°</span>
        </span>
        <span className="thermo-caption">温度越低越便宜，越高越拥挤。</span>
      </div>
      <div className="scale-wrap" role="img" aria-label={`A股市场温度 ${clamped.toFixed(1)} 度 ${regime}`}>
        <div className="scale-track scale-track-tall">
          <div className="scale-seg" style={{ background: '#1D4E68' }} />
          <div className="scale-seg" style={{ background: '#1B6B4F' }} />
          <div className="scale-seg" style={{ background: '#B8B0A2' }} />
          <div className="scale-seg" style={{ background: '#9A5B13' }} />
          <div className="scale-seg" style={{ background: '#8C2D19' }} />
          <div className="scale-marker" style={{ left: `${clamped}%` }} />
        </div>
        <div className="scale-ticks mono">
          <span>0 极寒</span>
          <span>20 偏冷</span>
          <span>40 均衡</span>
          <span>60 偏热</span>
          <span>80 过热</span>
          <span>100</span>
        </div>
      </div>
      <p className="editorial-note">{guidance}</p>
      <div className="markets-thermo-kpis">
        {kpis.map((k) => (
          <div key={k.label} className="markets-thermo-kpi">
            <span>{k.label}</span>
            <strong className="mono">{k.value}</strong>
            <small>{k.sub}</small>
          </div>
        ))}
      </div>
      <p className="markets-thermo-foot">
        右侧五项指标按权重加权合成综合温度（0°–100°）；用于评估长期赔率与仓位节奏，不预测短期涨跌。
      </p>
    </div>
  );
}

function ErpInteractiveChart({ erp }: { erp: GlobalSnapshot['erp'] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const series = erp.series || [];

  const chart = useMemo(() => {
    if (!series.length) return null;
    const W = 680;
    const H = 232;
    const padL = 48;
    const padR = 14;
    const padT = 16;
    const padB = 28;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const vals = [...series.map((p) => p.erp), erp.plus1, erp.minus1, erp.mean];
    const minV = Math.min(...vals) - 0.004;
    const maxV = Math.max(...vals) + 0.004;
    const span = Math.max(0.01, maxV - minV);
    const xOf = (i: number) => padL + (series.length === 1 ? innerW / 2 : (i / (series.length - 1)) * innerW);
    const yOf = (v: number) => padT + ((maxV - v) / span) * innerH;
    const pathD = series.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(p.erp).toFixed(1)}`).join(' ');
    const areaD = `${pathD} L ${xOf(series.length - 1).toFixed(1)} ${(padT + innerH).toFixed(1)} L ${padL} ${(padT + innerH).toFixed(1)} Z`;
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => minV + span * t);
    const xTicks = [0, Math.floor((series.length - 1) * 0.33), Math.floor((series.length - 1) * 0.66), series.length - 1]
      .filter((v, idx, arr) => v >= 0 && arr.indexOf(v) === idx);
    return { W, H, padL, padR, padT, padB, innerW, innerH, xOf, yOf, pathD, areaD, ticks, xTicks };
  }, [series, erp.mean, erp.plus1, erp.minus1]);

  if (!chart) return <div className="muted-sm">暂无 ERP 历史序列</div>;
  const activePt = hoverIdx !== null ? series[hoverIdx] : series[series.length - 1];

  return (
    <div>
      <div className="chart-bar-meta">
        <div className="chart-readout mono">
          <span><strong>{activePt.d}</strong></span>
          <span>ERP <strong className="accent-ink">{(activePt.erp * 100).toFixed(2)}%</strong></span>
          <span>沪深300 PE <strong>{activePt.pe.toFixed(2)}</strong></span>
          <span>10Y国债 <strong>{activePt.cn10y.toFixed(2)}%</strong></span>
        </div>
        <div className="chart-legend">
          <span><i className="leg-line" style={{ background: '#141413' }} />历史曲线</span>
          <span><i className="leg-dash" style={{ borderColor: '#1B6B4F' }} />+1σ 划算</span>
          <span><i className="leg-dash" style={{ borderColor: '#9A9389' }} />均值</span>
          <span><i className="leg-dash" style={{ borderColor: '#8C2D19' }} />-1σ 偏贵</span>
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
          const t = (relX - chart.padL) / chart.innerW;
          const idx = Math.max(0, Math.min(series.length - 1, Math.round(t * (series.length - 1))));
          setHoverIdx(idx);
        }}
        onTouchMove={(e) => {
          const touch = e.touches[0];
          if (!touch) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((touch.clientX - rect.left) / rect.width) * chart.W;
          const t = (relX - chart.padL) / chart.innerW;
          const idx = Math.max(0, Math.min(series.length - 1, Math.round(t * (series.length - 1))));
          setHoverIdx(idx);
        }}
      >
        {chart.ticks.map((v, i) => {
          const y = chart.yOf(v);
          return (
            <g key={i}>
              <line x1={chart.padL} y1={y} x2={chart.W - chart.padR} y2={y} stroke="#EAE5DC" strokeWidth="1" />
              <text x={chart.padL - 8} y={y + 3.5} textAnchor="end" fontSize="10" fill="#767168" fontFamily="ui-monospace, monospace">
                {(v * 100).toFixed(1)}%
              </text>
            </g>
          );
        })}

        <line x1={chart.padL} y1={chart.yOf(erp.plus1)} x2={chart.W - chart.padR} y2={chart.yOf(erp.plus1)} stroke="#1B6B4F" strokeWidth="1" strokeDasharray="4 4" />
        <line x1={chart.padL} y1={chart.yOf(erp.mean)} x2={chart.W - chart.padR} y2={chart.yOf(erp.mean)} stroke="#9A9389" strokeWidth="1" strokeDasharray="3 3" />
        <line x1={chart.padL} y1={chart.yOf(erp.minus1)} x2={chart.W - chart.padR} y2={chart.yOf(erp.minus1)} stroke="#8C2D19" strokeWidth="1" strokeDasharray="4 4" />

        <path d={chart.areaD} fill="rgba(20, 20, 19, 0.045)" />
        <path d={chart.pathD} fill="none" stroke="#141413" strokeWidth="1.6" strokeLinejoin="round" />

        {chart.xTicks.map((idx) => (
          <text
            key={idx}
            x={chart.xOf(idx)}
            y={chart.H - 8}
            textAnchor={idx === 0 ? 'start' : idx === series.length - 1 ? 'end' : 'middle'}
            fontSize="10"
            fill="#767168"
            fontFamily="ui-monospace, monospace"
          >
            {series[idx].d.slice(0, 7)}
          </text>
        ))}

        {hoverIdx !== null && (
          <g>
            <line
              x1={chart.xOf(hoverIdx)}
              y1={chart.padT}
              x2={chart.xOf(hoverIdx)}
              y2={chart.padT + chart.innerH}
              stroke="#8C2D19"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
            <circle cx={chart.xOf(hoverIdx)} cy={chart.yOf(series[hoverIdx].erp)} r="3.8" fill="#8C2D19" stroke="#FAF8F4" strokeWidth="1.5" />
          </g>
        )}
      </svg>
    </div>
  );
}

function MarginSparkline({ series }: { series: MarginSummary['series'] }) {
  if (!series || series.length < 2) return null;
  const W = 176;
  const H = 48;
  const vals = series.map((p) => p.bal_yi);
  const minV = Math.min(...vals);
  const maxV = Math.max(...vals);
  const span = Math.max(1, maxV - minV);
  const pts = series
    .map((p, i) => {
      const x = (i / (series.length - 1)) * W;
      const y = 5 + ((maxV - p.bal_yi) / span) * (H - 10);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const area = `0,${H} ${pts} ${W},${H}`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="margin-spark" aria-label="两市融资融券余额近60日走势">
      <polygon points={area} fill="rgba(140, 45, 25, 0.08)" />
      <polyline points={pts} fill="none" stroke="#8C2D19" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

function UsFearGreedChart({ sentiment }: { sentiment: GlobalSnapshot['us_sentiment'] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const series = sentiment.series || [];

  const chart = useMemo(() => {
    if (series.length < 2) return null;
    const W = 720;
    const H = 204;
    const padL = 38;
    const padR = 14;
    const padT = 14;
    const padB = 26;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const xOf = (i: number) => padL + (i / (series.length - 1)) * innerW;
    const yOf = (v: number) => padT + ((100 - Math.max(0, Math.min(100, v))) / 100) * innerH;
    const pathD = series.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(p.v).toFixed(1)}`).join(' ');
    const areaD = `${pathD} L ${xOf(series.length - 1).toFixed(1)} ${(padT + innerH).toFixed(1)} L ${padL} ${(padT + innerH).toFixed(1)} Z`;
    const xTicks = [0, Math.floor((series.length - 1) * 0.33), Math.floor((series.length - 1) * 0.66), series.length - 1]
      .filter((v, idx, arr) => v >= 0 && arr.indexOf(v) === idx);
    return { W, H, padL, padR, padT, padB, innerW, innerH, xOf, yOf, pathD, areaD, xTicks };
  }, [series]);

  if (!chart) return <div className="muted-sm">暂无美股情绪历史序列</div>;
  const active = hoverIdx !== null ? series[hoverIdx] : series[series.length - 1];

  return (
    <div>
      <div className="chart-bar-meta">
        <div className="chart-readout mono">
          <span><strong>{active.d}</strong></span>
          <span>指数 <strong style={{ color: tempColor(active.v) }}>{active.v.toFixed(1)}</strong></span>
          <span className="muted-sm">
            {active.v < 25 ? '极度恐慌' : active.v < 45 ? '恐慌' : active.v < 55 ? '中性' : active.v < 75 ? '贪婪' : '极度贪婪'}
          </span>
        </div>
        <div className="chart-legend">
          <span>25 极度恐慌</span>
          <span>50 中性</span>
          <span>75 极度贪婪</span>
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
          const t = (relX - chart.padL) / chart.innerW;
          const idx = Math.max(0, Math.min(series.length - 1, Math.round(t * (series.length - 1))));
          setHoverIdx(idx);
        }}
        onTouchMove={(e) => {
          const touch = e.touches[0];
          if (!touch) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((touch.clientX - rect.left) / rect.width) * chart.W;
          const t = (relX - chart.padL) / chart.innerW;
          const idx = Math.max(0, Math.min(series.length - 1, Math.round(t * (series.length - 1))));
          setHoverIdx(idx);
        }}
      >
        <rect x={chart.padL} y={chart.yOf(100)} width={chart.innerW} height={chart.yOf(75) - chart.yOf(100)} fill="rgba(140, 45, 25, 0.04)" />
        <rect x={chart.padL} y={chart.yOf(25)} width={chart.innerW} height={chart.yOf(0) - chart.yOf(25)} fill="rgba(29, 78, 104, 0.045)" />

        {[0, 25, 50, 75, 100].map((v) => {
          const y = chart.yOf(v);
          const stroke = v === 25 ? '#1D4E68' : v === 75 ? '#8C2D19' : '#EAE5DC';
          return (
            <g key={v}>
              <line
                x1={chart.padL}
                y1={y}
                x2={chart.W - chart.padR}
                y2={y}
                stroke={stroke}
                strokeOpacity={v === 25 || v === 75 ? 0.45 : 1}
                strokeWidth="1"
                strokeDasharray={v === 25 || v === 75 || v === 50 ? '4 4' : undefined}
              />
              <text x={chart.padL - 8} y={y + 3.5} textAnchor="end" fontSize="10" fill="#767168" fontFamily="ui-monospace, monospace">
                {v}
              </text>
            </g>
          );
        })}

        <path d={chart.areaD} fill="rgba(20, 20, 19, 0.045)" />
        <path d={chart.pathD} fill="none" stroke="#141413" strokeWidth="1.6" strokeLinejoin="round" />

        {chart.xTicks.map((idx) => (
          <text
            key={idx}
            x={chart.xOf(idx)}
            y={chart.H - 7}
            textAnchor={idx === 0 ? 'start' : idx === series.length - 1 ? 'end' : 'middle'}
            fontSize="10"
            fill="#767168"
            fontFamily="ui-monospace, monospace"
          >
            {series[idx].d.slice(5)}
          </text>
        ))}

        {hoverIdx !== null && (
          <g>
            <line
              x1={chart.xOf(hoverIdx)}
              y1={chart.padT}
              x2={chart.xOf(hoverIdx)}
              y2={chart.padT + chart.innerH}
              stroke="#8C2D19"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
            <circle cx={chart.xOf(hoverIdx)} cy={chart.yOf(series[hoverIdx].v)} r="3.8" fill="#8C2D19" stroke="#FAF8F4" strokeWidth="1.5" />
          </g>
        )}
      </svg>
    </div>
  );
}

function MiniSparkline({ data, up }: { data: number[]; up: boolean }) {
  if (!data || data.length < 2) return <span className="muted-sm">—</span>;
  const W = 68;
  const H = 20;
  const minV = Math.min(...data);
  const maxV = Math.max(...data);
  const span = Math.max(1e-6, maxV - minV);
  const pts = data
    .map((v, i) => `${((i / (data.length - 1)) * W).toFixed(1)},${(2 + ((maxV - v) / span) * (H - 4)).toFixed(1)}`)
    .join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="table-spark" aria-hidden="true">
      <polyline points={pts} fill="none" stroke={up ? '#B83227' : '#1B6B4F'} strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

function PctTempBar({ pct }: { pct: number | null }) {
  if (pct === null || !Number.isFinite(pct)) return <span className="muted-sm">—</span>;
  const p = Math.max(0, Math.min(100, pct * 100));
  const c = tempColor(p);
  return (
    <div className="pct-bar-wrap">
      <div className="pct-bar-track">
        <div className="pct-bar-fill" style={{ width: `${Math.max(4, p)}%`, background: c }} />
      </div>
      <span className="mono pct-bar-num" style={{ color: c }}>
        {p.toFixed(1)}%
      </span>
    </div>
  );
}

function TrendDots({ item }: { item: IndexItem }) {
  const dot = (label: string, val: boolean | null | undefined) => {
    const isOn = val === true;
    const isOff = val === false;
    return (
      <span
        key={label}
        className={`ma-signal ${isOn ? 'is-on' : isOff ? 'is-off' : ''}`}
        title={`${label}日均线: ${isOn ? '站在均线上方（偏强）' : isOff ? '处于均线下方（偏弱）' : '无数据'}`}
      >
        <i className="ma-dot-pip" />
        {label}
      </span>
    );
  };
  return (
    <div className="ma-signal-row mono">
      {dot('20', item.above_ma20)}
      {dot('60', item.above_ma60)}
      {dot('250', item.above_ma250)}
    </div>
  );
}

export function GlobalMarketsTab({ globalSnap, thsPulse = null, onJump, onOpenChart, onOpenProChart }: Props) {
  const { thermometer, erp, treasury, breadth, margin, us_sentiment: usSent, global_assets: globalAssets, indices } = globalSnap;

  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const [activeAnchor, setActiveAnchor] = useState('sec-ashare-thermo');
  const [assetGroup, setAssetGroup] = useState<AssetGroupFilter>('all');
  const [idxGroup, setIdxGroup] = useState<IndexGroupFilter>('all');
  const [idxQuery, setIdxQuery] = useState('');
  const [idxSortKey, setIdxSortKey] = useState<IndexSortKey>('pe_pct');
  const [idxSortAsc, setIdxSortAsc] = useState(true);

  const accent = toneColor(thermometer.tone);
  const verdict = plainVerdict(thermometer.temperature, erp.current * 100, treasury.cn10y);

  const totalBreadth = Math.max(1, breadth.up_count + breadth.down_count + breadth.flat_count);
  const upPct = (breadth.up_count / totalBreadth) * 100;
  const flatPct = (breadth.flat_count / totalBreadth) * 100;
  const downPct = (breadth.down_count / totalBreadth) * 100;
  const hasMargin = Boolean(margin && margin.series && margin.series.length > 0);

  const filteredAssets = useMemo(
    () => (assetGroup === 'all' ? globalAssets : globalAssets.filter((a) => a.group === assetGroup)),
    [globalAssets, assetGroup],
  );

  const idxSummary = useMemo(() => {
    const low = indices.filter((i) => i.eva_type === 'low' || (i.pe_pct !== null && i.pe_pct <= 0.3)).length;
    const high = indices.filter((i) => i.eva_type === 'high' || (i.pe_pct !== null && i.pe_pct >= 0.7)).length;
    const mid = indices.length - low - high;
    const bestDiv = [...indices].sort((a, b) => (b.dividend_yield || 0) - (a.dividend_yield || 0))[0];
    return { low, mid, high, bestDiv };
  }, [indices]);

  const filteredIndices = useMemo(() => {
    const q = idxQuery.trim().toLowerCase();
    const list = indices.filter((item) => {
      if (idxGroup !== 'all' && item.group !== idxGroup) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.code.toLowerCase().includes(q)) return false;
      return true;
    });
    const getVal = (i: IndexItem): number => {
      const raw = i[idxSortKey];
      if (raw === null || raw === undefined || !Number.isFinite(raw)) {
        return idxSortAsc ? 999999 : -999999;
      }
      return raw;
    };
    list.sort((a, b) => (idxSortAsc ? getVal(a) - getVal(b) : getVal(b) - getVal(a)));
    return list;
  }, [indices, idxGroup, idxQuery, idxSortKey, idxSortAsc]);

  const onIdxSort = (key: IndexSortKey) => {
    if (idxSortKey === key) setIdxSortAsc(!idxSortAsc);
    else {
      setIdxSortKey(key);
      setIdxSortAsc(key === 'pe_pct' || key === 'pb_pct');
    }
  };

  const scrollTo = (id: string) => {
    setActiveAnchor(id);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="editorial-flow">
      {/* Split Broadsheet Cover */}
      <section className="split-cover">
        <div className="split-cover-text">
          <span className="eyebrow accent-ink">MARKET INTELLIGENCE · {globalSnap.meta.ashare_trade_date || globalSnap.meta.latest_date}</span>
          <h1 className="page-title">温度与行情</h1>
          <p className="page-deck">
            把复杂的估值、股债性价比、市场情绪与全球宏观锚点，整理成普通人一眼能读懂的冷暖坐标。
          </p>
          <div className="cover-meta-strip mono">
            <div>
              <span>A股综合温度</span>
              <strong style={{ color: accent }}>{thermometer.temperature.toFixed(1)}° · {thermometer.regime}</strong>
            </div>
            <div>
              <span>美股恐慌贪婪</span>
              <strong style={{ color: toneColor(usSent.tone) }}>{usSent.score.toFixed(1)} · {usSent.regime}</strong>
            </div>
          </div>
        </div>
        <div className="editorial-panel-art">
          <div className="panel-art-head mono">
            <span>中美利率与股债双锚</span>
            <span>{globalSnap.treasury?.date || globalSnap.meta.latest_date}</span>
          </div>
          <div className="anchor-bars-mini">
            <div>
              <span>中国 10Y 国债</span>
              <div className="thin-progress-track">
                <div className="thin-progress-fill" style={{ width: `${Math.min(100, ((globalSnap.treasury?.cn10y ?? 1.8) / 5.5) * 100)}%`, background: '#1B6B4F' }} />
              </div>
              <strong className="mono">{globalSnap.treasury?.cn10y ? `${globalSnap.treasury.cn10y.toFixed(2)}%` : '—'}</strong>
            </div>
            <div>
              <span>美国 10Y 国债</span>
              <div className="thin-progress-track">
                <div className="thin-progress-fill" style={{ width: `${Math.min(100, ((globalSnap.treasury?.us10y ?? 4.2) / 5.5) * 100)}%`, background: '#8C2D19' }} />
              </div>
              <strong className="mono">{globalSnap.treasury?.us10y ? `${globalSnap.treasury.us10y.toFixed(2)}%` : '—'}</strong>
            </div>
          </div>
          <div className="panel-art-kpis mono">
            <div>
              <span>沪深300 ERP</span>
              <strong>{(globalSnap.erp.current * 100).toFixed(2)}%</strong>
            </div>
            <div>
              <span>两市成交</span>
              <strong>{fmtYi(globalSnap.breadth.turnover_yi, 0)}</strong>
            </div>
            <div>
              <span>两融余额</span>
              <strong>{globalSnap.margin ? fmtYi(globalSnap.margin.balance_yi, 0) : '—'}</strong>
            </div>
          </div>
        </div>
      </section>

      {/* Section Jump Bar */}
      <nav className="anchor-strip" aria-label="页面跳转">
        <div className="text-tabs">
          {([
            ['sec-ashare-thermo', 'A股温度计'],
            ['sec-ths-pulse', '情绪与龙虎榜'],
            ['sec-erp', '股债性价比与国债'],
            ['sec-us-sentiment', '美股情绪'],
            ['sec-global-assets', `${globalAssets.length} 项全球资产`],
            ['sec-indices', `${indices.length} 只指数估值`],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`text-tab ${activeAnchor === id ? 'active' : ''}`}
              aria-current={activeAnchor === id ? 'location' : undefined}
              onClick={() => scrollTo(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <button type="button" className="link-arrow" onClick={() => onJump('stocks')}>公司与价值 →</button>
      </nav>

      {/* Plain-Chinese Verdict Strip */}
      <section id="sec-ashare-thermo" className="verdict-ledger" style={{ borderLeftColor: accent }}>
        <div className="verdict-copy">
          <span className="eyebrow" style={{ color: accent }}>10 秒看懂今天 A 股</span>
          <h2 className="verdict-headline">{verdict.headline}</h2>
          <p className="verdict-text">
            当前温度 <strong className="mono" style={{ color: accent }}>{thermometer.temperature.toFixed(1)}°（{thermometer.regime}）</strong>。
            {verdict.erpSentence} {verdict.positionRef}。
          </p>
          <div className="verdict-meta mono">
            上涨 {breadth.up_count} 只 / 下跌 {breadth.down_count} 只 · {upPct >= 50 ? '情绪偏暖' : '多数股下跌，情绪偏冷'}
          </div>
        </div>
        <button type="button" className="btn-soft" onClick={() => onJump('stocks')}>
          查看 {globalSnap.stocks.length} 家公司档案 →
        </button>
      </section>

      {/* A-Share Linear Scale + 5-Factor Breakdown */}
      <section className="editorial-section">
        <div className="dual-ledger-grid">
          <EditorialScale
            temp={thermometer.temperature}
            tone={thermometer.tone}
            regime={thermometer.regime}
            guidance={thermometer.guidance}
            kpis={[
              {
                label: '股债性价比 ERP',
                value: `${(erp.current * 100).toFixed(2)}%`,
                sub: `优于过去 ${Math.round(erp.percentile * 100)}% 时间`,
              },
              {
                label: '两市成交额',
                value: fmtYi(breadth.turnover_yi, 0),
                sub: `上涨 ${breadth.up_count} / 下跌 ${breadth.down_count}`,
              },
              {
                label: '两融余额',
                value: margin ? fmtYi(margin.balance_yi, 0) : '—',
                sub: '杠杆资金情绪参考',
              },
              {
                label: '参考仓位纪律',
                value: verdict.positionRef.match(/\d+%–\d+%/)?.[0] || '均衡配置',
                sub: verdict.positionRef.replace(/^参考股票仓位\s*\d+%–\d+%/, '').replace(/[（）]/g, '') || '分批定投留足现金',
              },
            ]}
          />

          <div className="factor-ledger">
            <div className="thermo-ledger-head">
              <span className="eyebrow">FIVE-FACTOR BREAKDOWN</span>
              <span className="mono muted-sm">加权 {thermometer.temperature.toFixed(1)}°</span>
            </div>
            <h3 className="ledger-subhead">五项透明拆解</h3>
            <div className="factor-list">
              {thermometer.factors.map((f) => {
                const c = tempColor(f.score);
                return (
                  <div key={f.id} className="factor-item">
                    <div className="factor-top">
                      <span>
                        <strong>{f.label}</strong>
                        <small className="mono muted-sm"> · 占 {Math.round(f.weight * 100)}%</small>
                      </span>
                      <span className="mono" style={{ color: c, fontWeight: 700 }}>{f.score.toFixed(1)}°</span>
                    </div>
                    <div className="pct-bar-track">
                      <div className="pct-bar-fill" style={{ width: `${Math.max(3, Math.min(100, f.score))}%`, background: c }} />
                    </div>
                    <div className="factor-meta">
                      <span className="mono">{f.raw_text}</span>
                      <span className="muted-sm">{f.desc}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* THS Fuyao Short-Term Mood Pulse & Dragon-Tiger */}
      <ThsPulseSection
        pulse={thsPulse}
        onOpenChart={onOpenChart}
        onOpenProChart={onOpenProChart}
      />

      {/* ERP Curve + Treasury Yields */}
      <section id="sec-erp" className="editorial-section">
        <div className="section-head">
          <div>
            <span className="eyebrow">EQUITY RISK PREMIUM</span>
            <h2 className="section-title">5 年股债性价比与中美基准利率</h2>
          </div>
          <div className="erp-callout mono">
            <strong>{(erp.current * 100).toFixed(2)}%</strong>
            <span>优于过去 {Math.round(erp.percentile * 100)}% 时间</span>
          </div>
        </div>

        <div className="dual-ledger-grid">
          <div className="chart-panel">
            <ErpInteractiveChart erp={erp} />
          </div>

          <div className="yields-panel">
            <div className="yield-ledger">
              {[
                { label: '中国 2年国债', val: fmtPctPoint(treasury.cn2y), hl: false },
                { label: '中国 5年国债', val: fmtPctPoint(treasury.cn5y), hl: false },
                { label: '中国 10年国债（锚）', val: fmtPctPoint(treasury.cn10y), hl: true },
                { label: '中国 30年国债', val: fmtPctPoint(treasury.cn30y), hl: false },
                { label: '美国 10年国债', val: fmtPctPoint(treasury.us10y), hl: false },
                { label: '沪深300盈利回报', val: fmtPct(erp.earnings_yield), hl: false },
              ].map((k) => (
                <div key={k.label} className={`yield-cell ${k.hl ? 'is-anchor' : ''}`}>
                  <span>{k.label}</span>
                  <strong className="mono">{k.val}</strong>
                </div>
              ))}
            </div>

            <div className="erp-band-row">
              <div>
                <span>5年均值</span>
                <strong className="mono">{(erp.mean * 100).toFixed(2)}%</strong>
              </div>
              <div>
                <span>划算线 (+1σ)</span>
                <strong className="mono down">{(erp.plus1 * 100).toFixed(2)}%</strong>
              </div>
              <div>
                <span>偏贵线 (−1σ)</span>
                <strong className="mono up">{(erp.minus1 * 100).toFixed(2)}%</strong>
              </div>
            </div>
            <p className="editorial-note">
              利率更新基准：<span className="mono">{treasury.date || globalSnap.meta.latest_date}</span>。当 ERP 接近 +1σ 虚线时，历史股票长期胜率明显抬升。
            </p>
          </div>
        </div>
      </section>

      {/* Market Breadth / Turnover / Margin */}
      <section className="editorial-section">
        <div className={hasMargin ? 'ledger-strip-3' : 'ledger-strip-2'}>
          <div className="ledger-block">
            <div className="ledger-block-head">
              <h3>全市场涨跌分布</h3>
              <span className="mono muted-sm">{breadth.total_stocks} 只</span>
            </div>
            <div className="breadth-nums mono">
              <span className="up">涨 {breadth.up_count}</span>
              <span className="muted-sm">平 {breadth.flat_count}</span>
              <span className="down">跌 {breadth.down_count}</span>
            </div>
            <div className="breadth-bar-flat" role="img" aria-label={`涨 ${breadth.up_count} 平 ${breadth.flat_count} 跌 ${breadth.down_count}`}>
              <div style={{ width: `${upPct}%`, background: '#B83227' }} />
              <div style={{ width: `${flatPct}%`, background: '#CBC4B6' }} />
              <div style={{ width: `${downPct}%`, background: '#1B6B4F' }} />
            </div>
            <div className="ledger-kv mono">
              <span>上涨占比 <strong>{upPct.toFixed(1)}%</strong></span>
              <span>涨停 <strong className="up">{breadth.limit_up}</strong> / 跌停 <strong className="down">{breadth.limit_down}</strong></span>
            </div>
          </div>

          <div className="ledger-block">
            <div className="ledger-block-head">
              <h3>成交额与破净观察</h3>
            </div>
            <div className="ledger-big-num mono">{fmtYi(breadth.turnover_yi)}</div>
            <p className="editorial-note">通常 1 万亿以上为活跃，低于 6000 亿偏冷清。</p>
            <div className="ledger-kv mono">
              <span>中位数 PE <strong>{fmtNum(breadth.median_pe_ttm, 1)}</strong></span>
              <span>破净 <strong>{breadth.broken_net_count} 只 ({(breadth.broken_net_ratio * 100).toFixed(1)}%)</strong></span>
            </div>
          </div>

          {hasMargin && margin && (
            <div className="ledger-block">
              <div className="ledger-block-head">
                <h3>两市融资融券余额</h3>
                <span className="mono muted-sm">{margin.date || '—'}</span>
              </div>
              <div className="margin-row">
                <div>
                  <div className="ledger-big-num mono">{fmtYi(margin.balance_yi)}</div>
                  <p className="editorial-note">
                    占流通市值 <strong className="mono">{margin.ratio_pct_raw.toFixed(2)}%</strong> · 1年分位 <strong className="mono">{Math.round(margin.ratio_pct * 100)}%</strong>
                  </p>
                </div>
                <MarginSparkline series={margin.series} />
              </div>
              <div className="ledger-kv mono">
                <span>近 5 日净流入</span>
                <strong className={margin.chg_5d_yi >= 0 ? 'up' : 'down'}>{fmtYiSigned(margin.chg_5d_yi)}</strong>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Collapsible Plain-Chinese Glossary */}
      <section className="collapse-ledger">
        <button
          type="button"
          className="collapse-trigger"
          onClick={() => setGlossaryOpen((v) => !v)}
          aria-expanded={glossaryOpen}
        >
          <span>
            <strong>指标白话词典</strong>
            <span className="muted-sm"> — 用打折、存钱的常识看懂温度计、PE、PB、ERP 与两融</span>
          </span>
          <span className="mono">{glossaryOpen ? '收起 −' : '展开 +'}</span>
        </button>
        {glossaryOpen && (
          <div className="glossary-ledger-grid">
            {GLOSSARY_ITEMS.map((g) => (
              <div key={g.term} className="gloss-item">
                <strong>{g.term}</strong>
                <p>{g.plain}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* US CNN Fear & Greed */}
      <section id="sec-us-sentiment" className="editorial-section">
        <div className="section-head">
          <div>
            <span className="eyebrow">US MARKET SENTIMENT</span>
            <h2 className="section-title">美股 CNN 恐慌贪婪指数 · 近 60 日</h2>
            <p className="section-sub">{usSent.plain_summary}</p>
          </div>
          <div className="erp-callout mono">
            <strong style={{ color: toneColor(usSent.tone) }}>{usSent.score.toFixed(1)}</strong>
            <span>{usSent.regime} · {usSent.date}</span>
          </div>
        </div>

        <div className="compare-strip mono">
          {[
            { label: '昨日收盘', val: usSent.prev_close },
            { label: '一周前', val: usSent.prev_1w },
            { label: '一月前', val: usSent.prev_1m },
          ].map((c) => {
            const delta = usSent.score - c.val;
            return (
              <span key={c.label} className="compare-item">
                <span className="muted-sm">{c.label}</span>
                <strong>{c.val.toFixed(1)}</strong>
                <span className={delta >= 0 ? 'up' : 'down'}>
                  ({delta >= 0 ? '+' : ''}{delta.toFixed(1)})
                </span>
              </span>
            );
          })}
        </div>
        <UsFearGreedChart sentiment={usSent} />
      </section>

      {/* 15 Global Assets Table */}
      <section id="sec-global-assets" className="editorial-section">
        <div className="section-head">
          <div>
            <span className="eyebrow">GLOBAL BENCHMARKS</span>
            <h2 className="section-title">{globalAssets.length} 项全球核心资产</h2>
          </div>
          <div className="text-tabs">
            {ASSET_GROUP_LABELS.map((g) => (
              <button
                key={g.key}
                type="button"
                className={`text-tab ${assetGroup === g.key ? 'active' : ''}`}
                onClick={() => setAssetGroup(g.key)}
              >
                {g.label}
              </button>
            ))}
          </div>
        </div>

        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>资产</th>
                <th>类别</th>
                <th className="num">最新报价</th>
                <th className="num">日涨跌</th>
                <th>近期走势</th>
                <th>白话含义</th>
              </tr>
            </thead>
            <tbody>
              {filteredAssets.map((a) => (
                <tr key={a.id}>
                  <td><strong>{a.name}</strong></td>
                  <td className="muted-sm">{ASSET_GROUP_MAP[a.group]}</td>
                  <td className="num mono">{fmtPrice(a.price)} <span className="muted-sm">{a.unit}</span></td>
                  <td className={`num mono ${chgClass(a.change_1d)}`}>
                    <strong>{fmtPct(a.change_1d, 2, true)}</strong>
                  </td>
                  <td><MiniSparkline data={a.sparkline} up={a.change_1d >= 0} /></td>
                  <td className="wrap-cell muted-sm">{a.plain_note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 24 Indices Valuation Ledger */}
      <section id="sec-indices" className="editorial-section">
        <div className="section-head">
          <div>
            <span className="eyebrow">INDEX VALUATION LEDGER</span>
            <h2 className="section-title">{indices.length} 只重点指数估值与信号</h2>
            <p className="section-sub">优先关注历史 PE 分位 ≤ 30% 的便宜宽基，谨慎对待 ≥ 70% 的偏贵方向。</p>
          </div>
        </div>

        <div className="kpi-ledger-4">
          <div>
            <span>便宜指数</span>
            <strong className="mono down">{idxSummary.low}</strong>
            <small>分位 ≤ 30%</small>
          </div>
          <div>
            <span>合理指数</span>
            <strong className="mono">{idxSummary.mid}</strong>
            <small>正常定投区间</small>
          </div>
          <div>
            <span>偏贵指数</span>
            <strong className="mono up">{idxSummary.high}</strong>
            <small>分位 ≥ 70%</small>
          </div>
          <div>
            <span>最高股息率</span>
            <strong className="mono accent-ink">
              {idxSummary.bestDiv ? formatDjRatio(idxSummary.bestDiv.dividend_yield) : '—'}
            </strong>
            <small>{idxSummary.bestDiv?.name || '—'}</small>
          </div>
        </div>

        <div className="filter-bar-clean">
          <div className="text-tabs">
            {INDEX_GROUP_LABELS.map((g) => (
              <button
                key={g.key}
                type="button"
                className={`text-tab ${idxGroup === g.key ? 'active' : ''}`}
                onClick={() => setIdxGroup(g.key)}
              >
                {g.label}
              </button>
            ))}
          </div>
          <div className="filter-controls-inline">
            <input
              type="search"
              className="input search-sm"
              placeholder="搜索指数名称或代码…"
              value={idxQuery}
              onChange={(e) => setIdxQuery(e.target.value)}
            />
            <select
              className="input"
              value={`${idxSortKey}:${idxSortAsc ? 'asc' : 'desc'}`}
              onChange={(e) => {
                const [k, dir] = e.target.value.split(':') as [IndexSortKey, 'asc' | 'desc'];
                setIdxSortKey(k);
                setIdxSortAsc(dir === 'asc');
              }}
              aria-label="排序方式"
            >
              <option value="pe_pct:asc">PE 分位 低 → 高</option>
              <option value="pe_pct:desc">PE 分位 高 → 低</option>
              <option value="pb_pct:asc">PB 分位 低 → 高</option>
              <option value="dividend_yield:desc">股息率 高 → 低</option>
              <option value="roe:desc">ROE 高 → 低</option>
              <option value="change_1d:desc">日涨幅 高 → 低</option>
              <option value="change_ytd:desc">今年涨幅 高 → 低</option>
            </select>
          </div>
        </div>

        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>指数</th>
                <th>信号</th>
                <th className="num">PE</th>
                <th
                  className="sortable"
                  aria-sort={idxSortKey === 'pe_pct' ? (idxSortAsc ? 'ascending' : 'descending') : 'none'}
                >
                  <button type="button" className="th-sort-btn" onClick={() => onIdxSort('pe_pct')}>
                    PE 分位 {idxSortKey === 'pe_pct' ? (idxSortAsc ? '↑' : '↓') : ''}
                  </button>
                </th>
                <th className="num">PB</th>
                <th
                  className="sortable"
                  aria-sort={idxSortKey === 'pb_pct' ? (idxSortAsc ? 'ascending' : 'descending') : 'none'}
                >
                  <button type="button" className="th-sort-btn" onClick={() => onIdxSort('pb_pct')}>
                    PB 分位 {idxSortKey === 'pb_pct' ? (idxSortAsc ? '↑' : '↓') : ''}
                  </button>
                </th>
                <th
                  className="num sortable"
                  aria-sort={idxSortKey === 'dividend_yield' ? (idxSortAsc ? 'ascending' : 'descending') : 'none'}
                >
                  <button type="button" className="th-sort-btn" onClick={() => onIdxSort('dividend_yield')}>
                    股息 {idxSortKey === 'dividend_yield' ? (idxSortAsc ? '↑' : '↓') : ''}
                  </button>
                </th>
                <th
                  className="num sortable"
                  aria-sort={idxSortKey === 'roe' ? (idxSortAsc ? 'ascending' : 'descending') : 'none'}
                >
                  <button type="button" className="th-sort-btn" onClick={() => onIdxSort('roe')}>
                    ROE {idxSortKey === 'roe' ? (idxSortAsc ? '↑' : '↓') : ''}
                  </button>
                </th>
                <th
                  className="num sortable"
                  aria-sort={idxSortKey === 'change_1d' ? (idxSortAsc ? 'ascending' : 'descending') : 'none'}
                >
                  <button type="button" className="th-sort-btn" onClick={() => onIdxSort('change_1d')}>
                    日涨跌 {idxSortKey === 'change_1d' ? (idxSortAsc ? '↑' : '↓') : ''}
                  </button>
                </th>
                <th
                  className="num sortable"
                  aria-sort={idxSortKey === 'change_ytd' ? (idxSortAsc ? 'ascending' : 'descending') : 'none'}
                >
                  <button type="button" className="th-sort-btn" onClick={() => onIdxSort('change_ytd')}>
                    今年 {idxSortKey === 'change_ytd' ? (idxSortAsc ? '↑' : '↓') : ''}
                  </button>
                </th>
                <th>均线位置</th>
              </tr>
            </thead>
            <tbody>
              {filteredIndices.map((item) => {
                const sig = plainSignal(item.eva_type, item.pe_pct);
                return (
                  <tr key={item.dj}>
                    <td>
                      <div className="idx-name-cell">
                        <strong>{item.name}</strong>
                        <span className="muted-sm mono">{item.code} · {INDEX_GROUP_MAP[item.group]}</span>
                      </div>
                    </td>
                    <td>
                      <span className={`signal-tag tone-${sig.tone}`}>{sig.text}</span>
                    </td>
                    <td className="num mono">{fmtNum(item.pe, 1)}</td>
                    <td><PctTempBar pct={item.pe_pct} /></td>
                    <td className="num mono">{fmtNum(item.pb, 2)}</td>
                    <td><PctTempBar pct={item.pb_pct} /></td>
                    <td className="num mono">{formatDjRatio(item.dividend_yield)}</td>
                    <td className="num mono">{formatDjRatio(item.roe)}</td>
                    <td className={`num mono ${chgClass(item.change_1d)}`}>{fmtPct(item.change_1d, 2, true)}</td>
                    <td className={`num mono ${chgClass(item.change_ytd)}`}>{fmtPct(item.change_ytd, 1, true)}</td>
                    <td><TrendDots item={item} /></td>
                  </tr>
                );
              })}
              {filteredIndices.length === 0 && (
                <tr>
                  <td colSpan={11} className="muted-sm" style={{ textAlign: 'center', padding: 28 }}>
                    没有匹配的指数
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="editorial-footnote">
          注：均线圆点 <code>20 / 60 / 250</code>（朱红圆点代表位于均线上方偏强，青绿代表位于下方偏弱）；红利低波等少数指数若上游行情限流则保留估值与股息率口径。
        </p>
      </section>
    </div>
  );
}
