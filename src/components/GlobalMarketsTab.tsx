import React, { useMemo, useState } from 'react';
import type { GlobalAsset, GlobalSnapshot, IndexGroup, IndexItem, MarginSummary, Tone } from '../types';
import type { TabKey } from '../App';
import { chgClass, fmtNum, fmtPct, fmtPrice, fmtYi, tempColor, toneColor } from '../format';

interface Props {
  globalSnap: GlobalSnapshot;
  onJump: (tab: TabKey) => void;
}

type AssetGroupFilter = 'all' | GlobalAsset['group'];
type IndexGroupFilter = 'all' | IndexGroup;
type IndexSortKey = 'pe_pct' | 'pb_pct' | 'dividend_yield' | 'roe' | 'change_1d' | 'change_ytd';

const GLOSSARY_ITEMS = [
  {
    term: '温度计（0°–100°）',
    plain: '把整个 A 股市场想象成商场打折：0–20° 是「全场清仓甩卖」（极寒，最便宜），20–40° 是「换季打七折」（偏冷，适合慢慢挑），40–60° 是「正常原价」（均衡），60–80° 是「排队涨价」（偏热），80° 以上是「人人疯抢」（过热，小心接盘）。',
  },
  {
    term: 'PE（市盈率）和分位',
    plain: 'PE 就是「按现在赚的钱，几年能回本」。PE=13 代表约 13 年回本。比 PE 本身更重要的是「历史分位」：比如分位 30%，意思是在过去很多年里，有 70% 的时间都比今天贵，今天算便宜！',
  },
  {
    term: 'PB（市净率）与破净',
    plain: 'PB = 股价 ÷ 公司净资产（家底）。PB 小于 1 叫「破净」，意思就是卖公司股价还不如把公司拆了卖净资产值钱。破净股越多，说明市场越悲观、越冷。',
  },
  {
    term: '股债性价比（ERP）',
    plain: '回答一个超简单的问题：「钱放股票里划算，还是买国债躺平划算？」数字越大，说明股票比国债划算很多（通常大于 5% 算比较有吸引力）。',
  },
  {
    term: '两市融资融券余额',
    plain: '可以理解为「借钱炒股的钱」有多少。大家越亢奋、越敢借钱买股票，这个数字越高（市场容易偏热）；数字在低位说明没人敢借钱，市场偏冷静。',
  },
  {
    term: '均线趋势（20/60/250）',
    plain: '就是近 1 个月 / 1 个季度 / 1 年大家的平均买入价。价格在均线上方（红）说明短期趋势偏强；在下方（绿）说明多数人浮亏，情绪偏弱，但对定投反而是买在便宜区间。',
  },
];

const ASSET_GROUP_LABELS: { key: AssetGroupFilter; label: string }[] = [
  { key: 'all', label: '全部资产' },
  { key: 'cn_hk', label: '中国 / 港股' },
  { key: 'us', label: '美股核心' },
  { key: 'intl', label: '亚欧市场' },
  { key: 'macro', label: '宏观锚与商品' },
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
  return { text: '合理可拿着', tone: 'mid' };
}

function plainVerdict(temp: number, erpPct: number, cn10y: number | null | undefined) {
  const cnText = cn10y ? cn10y.toFixed(2) : '—';
  if (temp < 20) {
    return {
      headline: '全场打大折：别人恐慌时，反而适合慢慢买',
      positionRef: '参考股票仓位 75%–85%（分批建仓，留足现金心态稳）',
      erpSentence: `买沪深300的潜在盈利收益率比 10 年期国债（${cnText}%）高出 ${erpPct.toFixed(2)}%，股票性价比极高。`,
    };
  }
  if (temp < 40) {
    return {
      headline: '市场在「打折区间」：不用慌，适合按计划分批攒好资产',
      positionRef: '参考股票仓位 60%–75%（稳健者优先红利/宽基，切忌一次性梭哈）',
      erpSentence: `买沪深300每年潜在盈利回报比存 10 年期国债（${cnText}%）多出约 ${erpPct.toFixed(2)}%，放 3–5 年看股票明显更划算。`,
    };
  }
  if (temp < 60) {
    return {
      headline: '市场处于「正常原价」：不贵不便宜，安心拿着好资产即可',
      positionRef: '参考股票仓位 50%–65%（正常定投，做好股债平衡）',
      erpSentence: `股票相对国债（${cnText}%）仍有 ${erpPct.toFixed(2)}% 的风险补偿，处于历史中枢。`,
    };
  }
  if (temp < 80) {
    return {
      headline: '市场开始「排队涨价」：已经赚钱的别太贪，新手别盲目追高',
      positionRef: '参考股票仓位 35%–50%（可逐步兑现高估热门方向）',
      erpSentence: `股债差缩小到 ${erpPct.toFixed(2)}%，股票安全垫变薄，需要多一分谨慎。`,
    };
  }
  return {
    headline: '人人都在讨论股市：极度拥挤过热，安全第一',
    positionRef: '参考股票仓位 20%–35%（分批止盈锁定利润）',
    erpSentence: `股债性价比仅 ${erpPct.toFixed(2)}%，股票相对国债已偏贵。`,
  };
}

/** 0–100° semicircle gauge with score strictly BELOW pivot so needle never overlaps */
function AShareGaugeSvg({ temp, tone, regime }: { temp: number; tone: Tone; regime: string }) {
  const clamped = Math.max(0, Math.min(100, temp));
  const rad = ((180 - (clamped / 100) * 180) * Math.PI) / 180;
  const cx = 150;
  const cy = 128;
  const r = 98;
  const nx = cx + Math.cos(rad) * (r - 16);
  const ny = cy - Math.sin(rad) * (r - 16);
  const accent = toneColor(tone);

  const arcSegment = (startPct: number, endPct: number, color: string) => {
    const a1 = ((180 - startPct * 1.8) * Math.PI) / 180;
    const a2 = ((180 - endPct * 1.8) * Math.PI) / 180;
    const x1 = cx + Math.cos(a1) * r;
    const y1 = cy - Math.sin(a1) * r;
    const x2 = cx + Math.cos(a2) * r;
    const y2 = cy - Math.sin(a2) * r;
    return (
      <path
        key={`${startPct}-${endPct}`}
        d={`M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`}
        fill="none"
        stroke={color}
        strokeWidth="18"
        strokeLinecap="butt"
      />
    );
  };

  return (
    <div className="gauge-center">
      <svg
        viewBox="0 0 300 212"
        className="svg-chart"
        style={{ maxWidth: 320, margin: '0 auto', display: 'block' }}
        role="img"
        aria-label={`A股市场温度 ${clamped.toFixed(1)} 度 ${regime}`}
      >
        {arcSegment(0, 20, '#0284c7')}
        {arcSegment(20, 40, '#0f766e')}
        {arcSegment(40, 60, '#16a34a')}
        {arcSegment(60, 80, '#d97706')}
        {arcSegment(80, 100, '#b91c1c')}

        {[0, 20, 40, 60, 80, 100].map((tick) => {
          const a = ((180 - tick * 1.8) * Math.PI) / 180;
          const x1 = cx + Math.cos(a) * (r + 12);
          const y1 = cy - Math.sin(a) * (r + 12);
          const x2 = cx + Math.cos(a) * (r + 17);
          const y2 = cy - Math.sin(a) * (r + 17);
          const lx = cx + Math.cos(a) * (r + 28);
          const ly = cy - Math.sin(a) * (r + 28) + 4;
          return (
            <g key={tick}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#94a3b8" strokeWidth="1.5" />
              <text x={lx} y={ly} textAnchor="middle" fontSize="10.5" fill="#66706d" fontFamily="ui-monospace, monospace">
                {tick}
              </text>
            </g>
          );
        })}

        {/* Needle & pivot */}
        <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="#141b1a" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx={cx} cy={cy} r="8" fill="#141b1a" />
        <circle cx={cx} cy={cy} r="3.2" fill="#fcfbf7" />

        {/* Score cleanly BELOW pivot (zero overlap!) */}
        <text
          x={cx}
          y={cy + 46}
          textAnchor="middle"
          fill={accent}
          fontSize="36"
          fontWeight="800"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          {clamped.toFixed(1)}°
        </text>
        <text x={cx} y={cy + 68} textAnchor="middle" fontSize="11.5" fill="#66706d" letterSpacing="0.04em">
          极寒 · 偏冷 · 均衡 · 偏热 · 过热
        </text>
      </svg>
    </div>
  );
}

function ErpInteractiveChart({ erp }: { erp: GlobalSnapshot['erp'] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const series = erp.series || [];

  const chart = useMemo(() => {
    if (!series.length) return null;
    const W = 680;
    const H = 228;
    const padL = 48;
    const padR = 16;
    const padT = 18;
    const padB = 30;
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
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 8,
          marginBottom: 8,
          fontSize: 12,
        }}
      >
        <div className="chart-tooltip" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', background: '#f2efe8', padding: '5px 10px', borderRadius: 8 }}>
          <span className="mono" style={{ color: '#35403e', fontWeight: 700 }}>{activePt.d}</span>
          <span>性价比 <strong className="mono" style={{ color: '#0f514a' }}>{(activePt.erp * 100).toFixed(2)}%</strong></span>
          <span>沪深300 PE <strong className="mono">{activePt.pe.toFixed(2)}</strong></span>
          <span>10Y国债 <strong className="mono">{activePt.cn10y.toFixed(2)}%</strong></span>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 11.5, color: '#66706d' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <i style={{ width: 10, height: 2.5, background: '#0f514a', display: 'inline-block' }} />历史曲线
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <i style={{ width: 12, borderTop: '2px dashed #0f766e', display: 'inline-block' }} />+1σ 很划算
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <i style={{ width: 12, borderTop: '2px dashed #94a3b8', display: 'inline-block' }} />均值
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <i style={{ width: 12, borderTop: '2px dashed #d97706', display: 'inline-block' }} />-1σ 偏贵
          </span>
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
      >
        <defs>
          <linearGradient id="wcErpFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0f514a" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#0f514a" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {chart.ticks.map((v, i) => {
          const y = chart.yOf(v);
          return (
            <g key={i}>
              <line x1={chart.padL} y1={y} x2={chart.W - chart.padR} y2={y} stroke="#e7e2d8" strokeWidth="1" />
              <text x={chart.padL - 8} y={y + 3.5} textAnchor="end" fontSize="10" fill="#66706d" fontFamily="ui-monospace, monospace">
                {(v * 100).toFixed(1)}%
              </text>
            </g>
          );
        })}

        <line x1={chart.padL} y1={chart.yOf(erp.plus1)} x2={chart.W - chart.padR} y2={chart.yOf(erp.plus1)} stroke="#0f766e" strokeWidth="1.25" strokeDasharray="4 4" />
        <line x1={chart.padL} y1={chart.yOf(erp.mean)} x2={chart.W - chart.padR} y2={chart.yOf(erp.mean)} stroke="#94a3b8" strokeWidth="1.1" strokeDasharray="3 3" />
        <line x1={chart.padL} y1={chart.yOf(erp.minus1)} x2={chart.W - chart.padR} y2={chart.yOf(erp.minus1)} stroke="#d97706" strokeWidth="1.25" strokeDasharray="4 4" />

        <path d={chart.areaD} fill="url(#wcErpFill)" />
        <path d={chart.pathD} fill="none" stroke="#0f514a" strokeWidth="2.2" strokeLinejoin="round" />

        {chart.xTicks.map((idx) => (
          <text
            key={idx}
            x={chart.xOf(idx)}
            y={chart.H - 8}
            textAnchor={idx === 0 ? 'start' : idx === series.length - 1 ? 'end' : 'middle'}
            fontSize="10"
            fill="#66706d"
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
              stroke="#141b1a"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
            <circle cx={chart.xOf(hoverIdx)} cy={chart.yOf(series[hoverIdx].erp)} r="4.5" fill="#b69148" stroke="#fff" strokeWidth="1.8" />
          </g>
        )}
      </svg>
    </div>
  );
}

function MarginSparkline({ series }: { series: MarginSummary['series'] }) {
  if (!series || series.length < 2) return null;
  const W = 200;
  const H = 56;
  const vals = series.map((p) => p.bal_yi);
  const minV = Math.min(...vals);
  const maxV = Math.max(...vals);
  const span = Math.max(1, maxV - minV);
  const pts = series
    .map((p, i) => {
      const x = (i / (series.length - 1)) * W;
      const y = 6 + ((maxV - p.bal_yi) / span) * (H - 12);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const area = `0,${H} ${pts} ${W},${H}`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', maxWidth: 200, height: 52, flexShrink: 0 }} aria-label="两市融资融券余额近60日走势">
      <polygon points={area} fill="rgba(182, 145, 72, 0.14)" />
      <polyline points={pts} fill="none" stroke="#b69148" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

function UsFearGreedChart({ sentiment }: { sentiment: GlobalSnapshot['us_sentiment'] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const series = sentiment.series || [];

  const chart = useMemo(() => {
    if (series.length < 2) return null;
    const W = 720;
    const H = 210;
    const padL = 38;
    const padR = 16;
    const padT = 16;
    const padB = 28;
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
  const scoreColor = toneColor(sentiment.tone);

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8, fontSize: 12 }}>
        <div className="chart-tooltip" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', background: '#f2efe8', padding: '5px 10px', borderRadius: 8 }}>
          <span className="mono" style={{ fontWeight: 700, color: '#35403e' }}>{active.d}</span>
          <span>指数 <strong className="mono" style={{ color: tempColor(active.v) }}>{active.v.toFixed(1)}</strong></span>
          <span className="muted-sm">
            {active.v < 25 ? '极度恐慌' : active.v < 45 ? '恐慌' : active.v < 55 ? '中性' : active.v < 75 ? '贪婪' : '极度贪婪'}
          </span>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 11.5, color: '#66706d' }}>
          <span>25 极度恐慌线</span>
          <span>50 中性线</span>
          <span>75 极度贪婪线</span>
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
      >
        <defs>
          <linearGradient id="wcUsFgFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={scoreColor} stopOpacity="0.2" />
            <stop offset="100%" stopColor={scoreColor} stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Zone shading */}
        <rect x={chart.padL} y={chart.yOf(100)} width={chart.innerW} height={chart.yOf(75) - chart.yOf(100)} fill="rgba(185, 28, 28, 0.045)" />
        <rect x={chart.padL} y={chart.yOf(25)} width={chart.innerW} height={chart.yOf(0) - chart.yOf(25)} fill="rgba(2, 132, 199, 0.055)" />

        {[0, 25, 50, 75, 100].map((v) => {
          const y = chart.yOf(v);
          const stroke = v === 25 ? '#0284c7' : v === 75 ? '#b91c1c' : '#d6d1c6';
          return (
            <g key={v}>
              <line
                x1={chart.padL}
                y1={y}
                x2={chart.W - chart.padR}
                y2={y}
                stroke={stroke}
                strokeOpacity={v === 25 || v === 75 ? 0.55 : 0.85}
                strokeWidth="1"
                strokeDasharray={v === 25 || v === 75 || v === 50 ? '4 4' : undefined}
              />
              <text x={chart.padL - 8} y={y + 3.5} textAnchor="end" fontSize="10" fill="#66706d" fontFamily="ui-monospace, monospace">
                {v}
              </text>
            </g>
          );
        })}

        <path d={chart.areaD} fill="url(#wcUsFgFill)" />
        <path d={chart.pathD} fill="none" stroke={scoreColor} strokeWidth="2.2" strokeLinejoin="round" />

        {chart.xTicks.map((idx) => (
          <text
            key={idx}
            x={chart.xOf(idx)}
            y={chart.H - 8}
            textAnchor={idx === 0 ? 'start' : idx === series.length - 1 ? 'end' : 'middle'}
            fontSize="10"
            fill="#66706d"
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
              stroke="#141b1a"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
            <circle cx={chart.xOf(hoverIdx)} cy={chart.yOf(series[hoverIdx].v)} r="4.5" fill={scoreColor} stroke="#fff" strokeWidth="1.8" />
          </g>
        )}
      </svg>
    </div>
  );
}

function MiniSparkline({ data, up }: { data: number[]; up: boolean }) {
  if (!data || data.length < 2) return <span className="muted-sm">—</span>;
  const W = 72;
  const H = 22;
  const minV = Math.min(...data);
  const maxV = Math.max(...data);
  const span = Math.max(1e-6, maxV - minV);
  const pts = data
    .map((v, i) => `${((i / (data.length - 1)) * W).toFixed(1)},${(2 + ((maxV - v) / span) * (H - 4)).toFixed(1)}`)
    .join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: 72, height: 22, display: 'block' }} aria-hidden="true">
      <polyline points={pts} fill="none" stroke={up ? '#b91c1c' : '#0f766e'} strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

function PctTempBar({ pct }: { pct: number | null }) {
  if (pct === null || !Number.isFinite(pct)) return <span className="muted-sm">—</span>;
  const p = Math.max(0, Math.min(100, pct * 100));
  const c = tempColor(p);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 96 }}>
      <div className="temp-bar-track" style={{ flex: 1, height: 6, background: '#ece8df', borderRadius: 999, overflow: 'hidden' }}>
        <div className="temp-bar-fill" style={{ width: `${Math.max(4, p)}%`, height: '100%', background: c, borderRadius: 999 }} />
      </div>
      <span className="mono" style={{ color: c, fontSize: 12, fontWeight: 700, minWidth: 40, textAlign: 'right' }}>
        {p.toFixed(1)}%
      </span>
    </div>
  );
}

function TrendDots({ item }: { item: IndexItem }) {
  const dot = (label: string, val: boolean | null | undefined) => {
    const isOn = val === true;
    const isOff = val === false;
    const bg = isOn ? '#fef2f2' : isOff ? '#ecfdf5' : '#f2efe8';
    const border = isOn ? '#fca5a5' : isOff ? '#99f6e4' : '#d6d1c6';
    const color = isOn ? '#b91c1c' : isOff ? '#0f766e' : '#94a3b8';
    return (
      <span
        key={label}
        className={`ma-dot ${isOn ? 'on' : isOff ? 'off' : ''}`}
        title={`${label}日均线: ${isOn ? '站在均线上方（偏强）' : isOff ? '处于均线下方（偏弱）' : '无数据'}`}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 10,
          fontWeight: 700,
          padding: '2px 5px',
          borderRadius: 6,
          background: bg,
          border: `1px solid ${border}`,
          color,
          fontFamily: 'ui-monospace, monospace',
        }}
      >
        {label}
      </span>
    );
  };
  return (
    <div style={{ display: 'inline-flex', gap: 4 }}>
      {dot('20', item.above_ma20)}
      {dot('60', item.above_ma60)}
      {dot('250', item.above_ma250)}
    </div>
  );
}

export function GlobalMarketsTab({ globalSnap, onJump }: Props) {
  const { thermometer, erp, treasury, breadth, margin, us_sentiment: usSent, global_assets: globalAssets, indices } = globalSnap;

  const [glossaryOpen, setGlossaryOpen] = useState(false);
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
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="stack">
      {/* Editorial Cover Header */}
      <section
        className="editorial-cover"
        style={{
          position: 'relative',
          borderRadius: 18,
          overflow: 'hidden',
          minHeight: 210,
          display: 'flex',
          alignItems: 'flex-end',
          background: '#0a3833',
          color: '#fcfbf7',
          boxShadow: '0 10px 30px rgba(10, 56, 51, 0.16)',
        }}
      >
        <img
          src="./images/markets-cover.png"
          alt="全球行情与估值封面"
          className="editorial-cover-bg"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center' }}
        />
        <div
          className="editorial-cover-scrim"
          style={{
            position: 'absolute',
            inset: 0,
            background: 'linear-gradient(105deg, rgba(10,56,51,0.92) 0%, rgba(15,81,74,0.72) 55%, rgba(10,28,27,0.48) 100%)',
          }}
        />
        <div
          className="editorial-cover-inner"
          style={{ position: 'relative', zIndex: 1, padding: '28px 30px', width: '100%', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16 }}
        >
          <div style={{ maxWidth: 660 }}>
            <div className="editorial-kicker" style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.16em', color: '#e6c98a', textTransform: 'uppercase', marginBottom: 8 }}>
              MARKET INTELLIGENCE · 全球温度与估值全景
            </div>
            <h1 style={{ margin: 0, fontFamily: 'var(--font-serif, Georgia, "Songti SC", serif)', fontSize: 'clamp(26px, 4vw, 38px)', fontWeight: 700, letterSpacing: '-0.01em', lineHeight: 1.18 }}>
              温度与行情
            </h1>
            <p style={{ margin: '10px 0 0', fontSize: 14, color: 'rgba(252,251,247,0.88)', lineHeight: 1.6 }}>
              把复杂的估值、股债性价比、市场情绪与全球宏观指标，翻译成普通人一眼能看懂的「冷暖坐标」。
              交易日基准：<span className="mono">{globalSnap.meta.ashare_trade_date || globalSnap.meta.latest_date}</span>
            </p>
          </div>
          <div className="editorial-cover-actions" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <span className="pill mono" style={{ background: 'rgba(255,255,255,0.12)', borderColor: 'rgba(230,201,138,0.45)', color: '#fcfbf7', padding: '6px 12px', fontSize: 12.5 }}>
              A股 {thermometer.temperature.toFixed(1)}° · {thermometer.regime}
            </span>
            <span className="pill mono" style={{ background: 'rgba(255,255,255,0.12)', borderColor: 'rgba(255,255,255,0.28)', color: '#fcfbf7', padding: '6px 12px', fontSize: 12.5 }}>
              美股恐慌贪婪 {usSent.score.toFixed(1)}
            </span>
          </div>
        </div>
      </section>

      {/* Quick Anchor Bar */}
      <section className="card" style={{ padding: '12px 16px' }}>
        <div className="chip-row wrap" style={{ justifyContent: 'space-between', gap: 10 }}>
          <div className="chip-row wrap">
            <button type="button" className="chip-btn active" onClick={() => scrollTo('sec-ashare-thermo')}>🌡 A股温度计</button>
            <button type="button" className="chip-btn" onClick={() => scrollTo('sec-erp')}>⚖ 股债性价比与国债</button>
            <button type="button" className="chip-btn" onClick={() => scrollTo('sec-us-sentiment')}>🇺🇸 美股恐慌贪婪</button>
            <button type="button" className="chip-btn" onClick={() => scrollTo('sec-global-assets')}>🌍 {globalAssets.length} 项全球资产</button>
            <button type="button" className="chip-btn" onClick={() => scrollTo('sec-indices')}>📊 {indices.length} 只指数估值</button>
          </div>
          <div className="chip-row">
            <button type="button" className="link-btn" onClick={() => onJump('stocks')}>公司与价值 →</button>
          </div>
        </div>
      </section>

      {/* 10-Second Plain-Chinese Verdict Banner */}
      <section
        id="sec-ashare-thermo"
        className="card verdict-banner"
        style={{
          borderLeft: `5px solid ${accent}`,
          background: 'linear-gradient(135deg, #fcfbf7 0%, #ffffff 100%)',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 }}>
          <div style={{ flex: '1 1 320px', minWidth: 0 }}>
            <span style={{ display: 'inline-block', fontSize: 11.5, fontWeight: 700, letterSpacing: '0.1em', color: accent, marginBottom: 6 }}>
              10 秒看懂今天 A 股
            </span>
            <h2 style={{ margin: 0, fontFamily: 'var(--font-serif, Georgia, "Songti SC", serif)', fontSize: 'clamp(19px, 2.5vw, 24px)', lineHeight: 1.32, color: '#141b1a' }}>
              {verdict.headline}
            </h2>
            <p style={{ margin: '8px 0 12px', fontSize: 13.5, color: '#35403e', lineHeight: 1.65 }}>
              当前温度 <strong className="mono" style={{ color: accent }}>{thermometer.temperature.toFixed(1)}°（{thermometer.regime}）</strong>。{verdict.erpSentence}
            </p>
            <div className="chip-row wrap">
              <span className="pill" style={{ background: '#e6f2ef', borderColor: '#b5d6ce', color: '#0f514a', padding: '4px 10px', fontSize: 12 }}>
                {verdict.positionRef}
              </span>
              <span className="pill" style={{ background: '#f2efe8', borderColor: '#e2dcd0', color: '#35403e', padding: '4px 10px', fontSize: 12 }}>
                今天 {breadth.up_count} 只上涨 / {breadth.down_count} 只下跌（{upPct >= 50 ? '情绪偏暖' : '多数股在跌，情绪偏冷'}）
              </span>
            </div>
          </div>
          <button type="button" className="btn-soft" onClick={() => onJump('stocks')}>
            看价值投资原则与 50 家公司 →
          </button>
        </div>
      </section>

      {/* A-Share Gauge + 5-Factor Breakdown */}
      <section className="grid-2">
        <div className="card dual-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div className="card-head">
            <div>
              <h2>A股综合温度计</h2>
              <p className="card-sub">就像看「打折力度」：温度越低越便宜，越高越疯狂</p>
            </div>
            <span
              className="regime-pill"
              style={{
                padding: '4px 11px',
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 700,
                background: `${accent}18`,
                color: accent,
                border: `1px solid ${accent}45`,
                whiteSpace: 'nowrap',
              }}
            >
              {thermometer.regime}
            </span>
          </div>
          <AShareGaugeSvg temp={thermometer.temperature} tone={thermometer.tone} regime={thermometer.regime} />
          <div style={{ marginTop: 10, padding: '11px 14px', background: '#f7f5f0', borderRadius: 10, fontSize: 13, color: '#35403e', lineHeight: 1.6 }}>
            {thermometer.guidance}
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <div>
              <h2>为什么是 {thermometer.temperature.toFixed(1)}°？（5 项透明拆解）</h2>
              <p className="card-sub">每一项越低表示越便宜 / 越冷，越高表示越贵 / 越热</p>
            </div>
          </div>
          <div className="factor-list" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {thermometer.factors.map((f) => {
              const c = tempColor(f.score);
              return (
                <div key={f.id} className="factor-row">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong style={{ fontSize: 13.5, color: '#141b1a' }}>{f.label}</strong>
                      <span className="pill" style={{ fontSize: 10.5, padding: '1px 6px' }}>占 {Math.round(f.weight * 100)}%</span>
                    </div>
                    <span className="mono" style={{ color: c, fontWeight: 800, fontSize: 13.5 }}>
                      {f.score.toFixed(1)}°
                    </span>
                  </div>
                  <div className="factor-track" style={{ height: 8, background: '#ece8df', borderRadius: 999, overflow: 'hidden' }}>
                    <div className="factor-fill" style={{ width: `${Math.max(3, Math.min(100, f.score))}%`, height: '100%', background: c, borderRadius: 999 }} />
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 6, marginTop: 4, fontSize: 12 }}>
                    <span className="mono" style={{ color: '#35403e' }}>{f.raw_text}</span>
                    <span className="muted-sm">{f.desc}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 5Y ERP Curve + China/US Treasury Yield Cards */}
      <section id="sec-erp" className="grid-2">
        <div className="card">
          <div className="card-head">
            <div>
              <h2>5年股债性价比（ERP）：买股比买国债划算吗？</h2>
              <p className="card-sub">线越靠上（接近绿虚线），说明股票比国债划算很多，历史胜率越高</p>
            </div>
            <div style={{ textAlign: 'right', flexShrink: 0 }}>
              <div className="mono" style={{ fontSize: 22, fontWeight: 800, color: '#0f514a', lineHeight: 1.1 }}>
                {(erp.current * 100).toFixed(2)}%
              </div>
              <div className="muted-sm">比过去 {Math.round(erp.percentile * 100)}% 时间划算</div>
            </div>
          </div>
          <ErpInteractiveChart erp={erp} />
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div>
            <div className="card-head">
              <div>
                <h2>无风险利率（中美核心国债基准尺子）</h2>
                <p className="card-sub">和股票比收益的「地心引力」（{treasury.date || globalSnap.meta.latest_date}）</p>
              </div>
            </div>
            <div className="yield-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
              {[
                { label: '中国 2年国债', val: fmtPctPoint(treasury.cn2y), hl: false },
                { label: '中国 5年国债', val: fmtPctPoint(treasury.cn5y), hl: false },
                { label: '中国 10年国债（锚）', val: fmtPctPoint(treasury.cn10y), hl: true },
                { label: '中国 30年国债', val: fmtPctPoint(treasury.cn30y), hl: false },
                { label: '美国 10年国债', val: fmtPctPoint(treasury.us10y), hl: false },
                { label: '沪深300盈利回报', val: fmtPct(erp.earnings_yield), hl: false },
              ].map((k) => (
                <div
                  key={k.label}
                  className="yield-card"
                  style={{
                    padding: '12px 12px',
                    borderRadius: 11,
                    background: k.hl ? '#e6f2ef' : '#f7f5f0',
                    border: `1px solid ${k.hl ? '#8fc1b5' : '#e7e2d8'}`,
                  }}
                >
                  <div className="muted-sm" style={{ marginBottom: 4 }}>{k.label}</div>
                  <strong className="mono" style={{ fontSize: 18, color: k.hl ? '#0f514a' : '#141b1a' }}>{k.val}</strong>
                </div>
              ))}
            </div>
          </div>
          <div
            style={{
              marginTop: 14,
              padding: '12px 14px',
              borderRadius: 11,
              background: '#fcfbf7',
              border: '1px solid #e7e2d8',
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: 10,
              textAlign: 'center',
            }}
          >
            <div>
              <div className="muted-sm">5年均值</div>
              <strong className="mono" style={{ fontSize: 15 }}>{(erp.mean * 100).toFixed(2)}%</strong>
            </div>
            <div>
              <div className="muted-sm">很划算线 (+1σ)</div>
              <strong className="mono up" style={{ fontSize: 15 }}>{(erp.plus1 * 100).toFixed(2)}%</strong>
            </div>
            <div>
              <div className="muted-sm">偏贵线 (−1σ)</div>
              <strong className="mono down" style={{ fontSize: 15 }}>{(erp.minus1 * 100).toFixed(2)}%</strong>
            </div>
          </div>
        </div>
      </section>

      {/* Breadth / Turnover & Broken-Net / Optional Margin Sparkline */}
      <section className={hasMargin ? 'grid-3' : 'grid-2'}>
        <div className="card">
          <div className="card-head compact">
            <h3>今天全市场涨跌（赚钱效应）</h3>
            <span className="muted-sm">共 {breadth.total_stocks} 只</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5, fontWeight: 700, marginBottom: 8 }}>
            <span className="up mono">涨 {breadth.up_count}</span>
            <span className="flat mono">平 {breadth.flat_count}</span>
            <span className="down mono">跌 {breadth.down_count}</span>
          </div>
          <div
            className="breadth-bar"
            role="img"
            aria-label={`涨 ${breadth.up_count} 平 ${breadth.flat_count} 跌 ${breadth.down_count}`}
            style={{ display: 'flex', height: 12, borderRadius: 999, overflow: 'hidden', background: '#ece8df', gap: 1 }}
          >
            <div className="breadth-seg" style={{ width: `${upPct}%`, background: '#b91c1c' }} />
            <div className="breadth-seg" style={{ width: `${flatPct}%`, background: '#cbd5e1' }} />
            <div className="breadth-seg" style={{ width: `${downPct}%`, background: '#0f766e' }} />
          </div>
          <p className="muted-sm" style={{ margin: '10px 0 12px', lineHeight: 1.55 }}>
            {upPct >= 50 ? '超过一半股票上涨，短线气氛偏暖。' : '多数股票今天在下跌，情绪偏谨慎，但也更易出现错杀机会。'}
          </p>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, borderTop: '1px solid #ece8df', paddingTop: 10 }}>
            <span>上涨占比 <strong className="mono">{upPct.toFixed(1)}%</strong></span>
            <span>涨停 <strong className="up mono">{breadth.limit_up}</strong> / 跌停 <strong className="down mono">{breadth.limit_down}</strong></span>
          </div>
        </div>

        <div className="card">
          <div className="card-head compact">
            <h3>市场热闹程度与破净</h3>
          </div>
          <div className="mono" style={{ fontSize: 28, fontWeight: 800, color: '#0f514a', lineHeight: 1.15 }}>
            {fmtYi(breadth.turnover_yi)}
          </div>
          <p className="muted-sm" style={{ margin: '6px 0 14px' }}>全 A 股今日成交金额（通常 1 万亿以上算活跃，低于 6000 亿算冷清）</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, borderTop: '1px solid #ece8df', paddingTop: 10 }}>
            <div>
              <div className="muted-sm">中位数 PE（回本年）</div>
              <strong className="mono" style={{ fontSize: 14.5 }}>{fmtNum(breadth.median_pe_ttm, 1)} 年</strong>
            </div>
            <div>
              <div className="muted-sm">股价低于净资产(破净)</div>
              <strong className="mono" style={{ fontSize: 14.5 }}>
                {breadth.broken_net_count} 只 ({(breadth.broken_net_ratio * 100).toFixed(1)}%)
              </strong>
            </div>
          </div>
        </div>

        {hasMargin && margin && (
          <div className="card">
            <div className="card-head compact">
              <h3>借钱炒股热度（两融余额）</h3>
              <span className="muted-sm mono">{margin.date || '—'}</span>
            </div>
            <div className="margin-kpi-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <div className="mono" style={{ fontSize: 26, fontWeight: 800, color: '#141b1a', lineHeight: 1.15 }}>
                  {fmtYi(margin.balance_yi)}
                </div>
                <p className="muted-sm" style={{ margin: '5px 0 0' }}>
                  占流通市值 <strong className="mono">{margin.ratio_pct_raw.toFixed(2)}%</strong> · 1年分位{' '}
                  <strong className="mono">{Math.round(margin.ratio_pct * 100)}%</strong>
                </p>
              </div>
              <MarginSparkline series={margin.series} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, borderTop: '1px solid #ece8df', paddingTop: 10, marginTop: 12 }}>
              <span>近 5 日杠杆资金净流入</span>
              <strong className={`mono ${margin.chg_5d_yi >= 0 ? 'up' : 'down'}`}>
                {fmtYiSigned(margin.chg_5d_yi)}
              </strong>
            </div>
          </div>
        )}
      </section>

      {/* Collapsible Plain-Chinese Glossary */}
      <section className="card glossary-collapse" style={{ padding: '14px 18px' }}>
        <button
          type="button"
          onClick={() => setGlossaryOpen((v) => !v)}
          aria-expanded={glossaryOpen}
          style={{
            appearance: 'none',
            border: 0,
            background: 'transparent',
            width: '100%',
            padding: 0,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          <div>
            <strong style={{ fontSize: 14.5, color: '#141b1a' }}>看不懂专业词？点开「指标小白词典」</strong>
            <span className="muted-sm" style={{ marginLeft: 8 }}>用买菜、打折、存钱的大白话，1 分钟看懂温度计、PE、PB、ERP、两融</span>
          </div>
          <span className="pill" style={{ background: '#f2efe8', flexShrink: 0 }}>
            {glossaryOpen ? '收起 ▲' : '展开 ▼'}
          </span>
        </button>
        {glossaryOpen && (
          <div className="glossary-grid" style={{ marginTop: 14, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
            {GLOSSARY_ITEMS.map((g) => (
              <div key={g.term} className="gloss-card" style={{ background: '#fcfbf7', border: '1px solid #e7e2d8', borderRadius: 11, padding: '12px 14px' }}>
                <strong style={{ display: 'block', fontSize: 13.5, color: '#0f514a', marginBottom: 4 }}>{g.term}</strong>
                <p style={{ margin: 0, fontSize: 12.5, color: '#35403e', lineHeight: 1.6 }}>{g.plain}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* US CNN Fear & Greed 60-Day Trend */}
      <section id="sec-us-sentiment" className="card">
        <div className="card-head">
          <div>
            <h2>美股 CNN 恐慌贪婪指数 · 近 60 日趋势</h2>
            <p className="card-sub">{usSent.plain_summary}</p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <span
              className="pill mono"
              style={{
                background: `${toneColor(usSent.tone)}16`,
                color: toneColor(usSent.tone),
                borderColor: `${toneColor(usSent.tone)}44`,
                fontSize: 13,
                fontWeight: 800,
                padding: '5px 12px',
              }}
            >
              当前 {usSent.score.toFixed(1)} · {usSent.regime}
            </span>
          </div>
        </div>

        {/* Comparison Pills */}
        <div className="chip-row wrap" style={{ marginBottom: 14 }}>
          {[
            { label: '昨日', val: usSent.prev_close },
            { label: '上周', val: usSent.prev_1w },
            { label: '上月', val: usSent.prev_1m },
          ].map((c) => {
            const delta = usSent.score - c.val;
            return (
              <div
                key={c.label}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  background: '#f7f5f0',
                  border: '1px solid #e7e2d8',
                  borderRadius: 999,
                  padding: '5px 13px',
                  fontSize: 12.5,
                }}
              >
                <span className="muted-sm">{c.label}</span>
                <strong className="mono">{c.val.toFixed(1)}</strong>
                <span className={`mono ${delta >= 0 ? 'up' : 'down'}`} style={{ fontSize: 11.5, fontWeight: 700 }}>
                  ({delta >= 0 ? '+' : ''}{delta.toFixed(1)})
                </span>
              </div>
            );
          })}
          <span className="muted-sm" style={{ marginLeft: 'auto' }}>更新日期：{usSent.date} · {usSent.rating_en}</span>
        </div>

        <UsFearGreedChart sentiment={usSent} />
      </section>

      {/* 15 Global Assets Table */}
      <section id="sec-global-assets" className="card">
        <div className="card-head compact">
          <div>
            <h2>{globalAssets.length} 项全球核心股市与宏观资产</h2>
            <p className="card-sub">覆盖中美港日欧股市、国际黄金、美债收益率、恐慌指数与汇率，右侧附大白话含义与 5 日走势。</p>
          </div>
        </div>
        <div className="chip-row wrap" style={{ marginBottom: 12 }}>
          {ASSET_GROUP_LABELS.map((g) => (
            <button
              key={g.key}
              type="button"
              className={`chip-btn ${assetGroup === g.key ? 'active' : ''}`}
              onClick={() => setAssetGroup(g.key)}
            >
              {g.label} ({g.key === 'all' ? globalAssets.length : globalAssets.filter((a) => a.group === g.key).length})
            </button>
          ))}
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
                <th>大白话含义</th>
              </tr>
            </thead>
            <tbody>
              {filteredAssets.map((a) => (
                <tr key={a.id}>
                  <td><strong>{a.name}</strong></td>
                  <td><span className="pill">{ASSET_GROUP_MAP[a.group]}</span></td>
                  <td className="num mono">{fmtPrice(a.price)} <span className="muted-sm">{a.unit}</span></td>
                  <td className={`num mono ${chgClass(a.change_1d)}`} style={{ fontWeight: 700 }}>
                    {fmtPct(a.change_1d, 2, true)}
                  </td>
                  <td><MiniSparkline data={a.sparkline} up={a.change_1d >= 0} /></td>
                  <td className="wrap-cell muted-sm">{a.plain_note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Complete 24-Index Valuation Table */}
      <section id="sec-indices" className="card">
        <div className="card-head">
          <div>
            <h2>{indices.length} 只重点指数估值与大白话信号</h2>
            <p className="card-sub">
              买指数（对应的 ETF）比挑个股省心得多。优先关注「便宜可定投」（历史 PE 分位 ≤ 30%），少追「偏贵别追高」（≥ 70%）。
            </p>
          </div>
        </div>

        {/* 4 Summary Tiles */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 14 }}>
          <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: 11, padding: '10px 14px' }}>
            <div className="muted-sm">便宜指数（机会多）</div>
            <strong className="mono" style={{ fontSize: 22, color: '#0f766e' }}>{idxSummary.low}</strong>
            <div className="muted-sm">分位 ≤ 30% 或低估</div>
          </div>
          <div style={{ background: '#f7f5f0', border: '1px solid #e7e2d8', borderRadius: 11, padding: '10px 14px' }}>
            <div className="muted-sm">合理指数（常态）</div>
            <strong className="mono" style={{ fontSize: 22, color: '#35403e' }}>{idxSummary.mid}</strong>
            <div className="muted-sm">正常拿着按计划定投</div>
          </div>
          <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 11, padding: '10px 14px' }}>
            <div className="muted-sm">偏贵指数（少追高）</div>
            <strong className="mono" style={{ fontSize: 22, color: '#b91c1c' }}>{idxSummary.high}</strong>
            <div className="muted-sm">分位 ≥ 70% 或高估</div>
          </div>
          <div style={{ background: '#f7f0df', border: '1px solid #e6cfa0', borderRadius: 11, padding: '10px 14px' }}>
            <div className="muted-sm">分红最高指数</div>
            <strong className="mono" style={{ fontSize: 22, color: '#926f2b' }}>
              {idxSummary.bestDiv ? formatDjRatio(idxSummary.bestDiv.dividend_yield) : '—'}
            </strong>
            <div className="muted-sm">{idxSummary.bestDiv?.name || '—'}</div>
          </div>
        </div>

        <div className="toolbar-line" style={{ marginBottom: 12 }}>
          <div className="chip-row wrap">
            {INDEX_GROUP_LABELS.map((g) => (
              <button
                key={g.key}
                type="button"
                className={`chip-btn ${idxGroup === g.key ? 'active' : ''}`}
                onClick={() => setIdxGroup(g.key)}
              >
                {g.label}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <input
              type="search"
              className="input search-sm"
              placeholder="搜索指数名称或代码…"
              value={idxQuery}
              onChange={(e) => setIdxQuery(e.target.value)}
            />
            <select
              className="input"
              style={{ width: 'auto', minWidth: 165 }}
              value={`${idxSortKey}:${idxSortAsc ? 'asc' : 'desc'}`}
              onChange={(e) => {
                const [k, dir] = e.target.value.split(':') as [IndexSortKey, 'asc' | 'desc'];
                setIdxSortKey(k);
                setIdxSortAsc(dir === 'asc');
              }}
              aria-label="排序方式"
            >
              <option value="pe_pct:asc">便宜程度：PE分位 低→高</option>
              <option value="pe_pct:desc">贵贱程度：PE分位 高→低</option>
              <option value="pb_pct:asc">资产便宜：PB分位 低→高</option>
              <option value="dividend_yield:desc">分红率：股息 高→低</option>
              <option value="roe:desc">赚钱效率：ROE 高→低</option>
              <option value="change_1d:desc">当日涨幅 高→低</option>
              <option value="change_ytd:desc">今年涨跌 高→低</option>
            </select>
          </div>
        </div>

        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>指数</th>
                <th>大白话信号</th>
                <th className="num">PE</th>
                <th className="sortable" onClick={() => onIdxSort('pe_pct')} style={{ cursor: 'pointer' }}>
                  PE温度条 {idxSortKey === 'pe_pct' ? (idxSortAsc ? '↑' : '↓') : ''}
                </th>
                <th className="num">PB</th>
                <th className="sortable" onClick={() => onIdxSort('pb_pct')} style={{ cursor: 'pointer' }}>
                  PB温度条 {idxSortKey === 'pb_pct' ? (idxSortAsc ? '↑' : '↓') : ''}
                </th>
                <th className="num sortable" onClick={() => onIdxSort('dividend_yield')} style={{ cursor: 'pointer' }}>
                  股息 {idxSortKey === 'dividend_yield' ? (idxSortAsc ? '↑' : '↓') : ''}
                </th>
                <th className="num sortable" onClick={() => onIdxSort('roe')} style={{ cursor: 'pointer' }}>
                  ROE {idxSortKey === 'roe' ? (idxSortAsc ? '↑' : '↓') : ''}
                </th>
                <th className="num sortable" onClick={() => onIdxSort('change_1d')} style={{ cursor: 'pointer' }}>
                  日涨跌 {idxSortKey === 'change_1d' ? (idxSortAsc ? '↑' : '↓') : ''}
                </th>
                <th className="num sortable" onClick={() => onIdxSort('change_ytd')} style={{ cursor: 'pointer' }}>
                  今年 {idxSortKey === 'change_ytd' ? (idxSortAsc ? '↑' : '↓') : ''}
                </th>
                <th>均线趋势</th>
              </tr>
            </thead>
            <tbody>
              {filteredIndices.map((item) => {
                const sig = plainSignal(item.eva_type, item.pe_pct);
                return (
                  <tr key={item.dj}>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                        <strong>{item.name}</strong>
                        <span className="muted-sm mono">{item.code} · {INDEX_GROUP_MAP[item.group]}</span>
                      </div>
                    </td>
                    <td>
                      <span className={`diag-badge tone-${sig.tone}`} style={{ whiteSpace: 'nowrap' }}>{sig.text}</span>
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
                  <td colSpan={11} className="muted-sm" style={{ textAlign: 'center', padding: 24 }}>
                    没有匹配的指数
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="muted-sm" style={{ marginTop: 10, marginBottom: 0 }}>
          注：均线圆点 <code>20 / 60 / 250</code>（红=站在均线上方偏强，绿=在均线下方偏弱）；红利低波等少数专属指数若上游行情限流则保留估值与股息率。
        </p>
      </section>
    </div>
  );
}
