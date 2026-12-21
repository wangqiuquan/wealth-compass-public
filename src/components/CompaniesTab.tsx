import React, { useMemo, useRef, useState } from 'react';
import type { GlobalSnapshot, StockItem, StockStyle } from '../types';
import { chgClass, fmtNum, fmtPct, fmtYi, tempColor, toneColor } from '../format';

interface Props {
  globalSnap: GlobalSnapshot;
  favStocks: Set<string>;
  onToggleFavStock: (code: string) => void;
}

type StyleFilter = 'all' | StockStyle;
type SortKey = 'ref_score' | 'val_pct' | 'ann_roe' | 'market_cap_yi' | 'change_1d';

const TAG_FILTERS = ['5年低估', '高ROE', '营收利润双增', '低负债稳健', '硬科技先锋', '港股独角兽', '我的收藏'] as const;

const STYLE_LABELS: Record<StockStyle, { short: string; full: string; color: string; bg: string }> = {
  blue_chip: { short: '蓝筹', full: '稳健蓝筹', color: '#0f514a', bg: '#e6f2ef' },
  white_horse: { short: '白马', full: '核心白马', color: '#926f2b', bg: '#f7f0df' },
  hard_tech: { short: '硬科技', full: 'A股硬科技', color: '#1d4ed8', bg: '#eff6ff' },
  hk_unicorn: { short: '独角兽', full: '港股独角兽', color: '#7f1d1d', bg: '#fef2f2' },
};

const FIN_GLOSSARY = [
  { k: '营收', v: '卖货总共收进来多少钱' },
  { k: 'YoY', v: '比去年同期涨跌（红涨绿跌）' },
  { k: 'ROE', v: '每投100元一年赚多少，>15%很强' },
  { k: '毛利率', v: '产品壁垒高不高（>50%较深）' },
  { k: '净利率', v: '扣完所有费用后真正落袋比例' },
  { k: '负债率', v: '实体股<45%很稳（金融除外）' },
  { k: 'EPS', v: '每股摊到的净利润' },
];

const VALUE_PILLARS = [
  {
    num: '01',
    title: '买股票就是买公司的一小份股权',
    desc: '不是猜明天谁来接盘，而是把自己当成这家公司的小股东——如果停牌三年不交易，你愿不愿意靠它的利润和分红拿回报？',
  },
  {
    num: '02',
    title: '护城河：别人抢不走它的生意吗？',
    desc: '真正的好公司都有深护城河：品牌定价权（如茅台）、网络效应（如腾讯/美团）、稀缺特许（如长江电力）、技术与成本壁垒（如宁德时代/北方华创）。',
  },
  {
    num: '03',
    title: '安全边际：再好的东西也别买太贵',
    desc: '好公司买在天价照样亏大钱！格雷厄姆说：用 5 毛钱去买值 1 块钱的东西，那 5 毛的折扣就是保护你不犯大错的安全垫。',
  },
  {
    num: '04',
    title: '市场先生：情绪波动是你的朋友',
    desc: '市场每天都会情绪化地报价——冷清时乱甩卖，狂热时乱哄抢。配合温度计：在「偏冷/极寒」慢慢攒筹码，在「过热」克制贪婪。',
  },
];

const UNLISTED_UNICORNS = [
  {
    name: 'DeepSeek（深度求索）',
    area: '开源大模型 / AGI',
    why: '未上市私营企业，普通人无法直接买其股票。',
    proxy: '可观察算力底座与 AI 应用龙头：中际旭创、海光信息、金山办公、腾讯控股',
  },
  {
    name: '宇树科技（Unitree）',
    area: '人形与四足机器人',
    why: '未上市，但代表中国具身智能出海最高热度。',
    proxy: '可观察工控伺服与精密制造龙头：汇川技术、美的集团、立讯精密、比亚迪',
  },
  {
    name: '字节跳动（ByteDance）',
    area: '全球内容社交与 AI',
    why: '全球估值最高未上市科技独角兽之一，无直接二级买入通道。',
    proxy: '可观察港股互联网生态对照：腾讯控股、快手、阿里巴巴、美团',
  },
  {
    name: '大疆创新（DJI）',
    area: '全球无人机与影像',
    why: '未上市，全球消费级无人机绝对领先者。',
    proxy: '可观察全球化智能硬件出海龙头：石头科技、福耀玻璃、小米集团、海康威视',
  },
  {
    name: '华为（Huawei）',
    area: '通信、芯片、智能汽车',
    why: '全员持股未上市，中国硬科技综合实力标杆。',
    proxy: '可观察半导体国产替代与光通信核心：中芯国际、北方华创、中微公司、海光信息',
  },
  {
    name: '智谱 AI / 月之暗面',
    area: '国内头部大模型厂商',
    why: '一级市场估值高且未在主板上市，商业化与波动不确定性较大。',
    proxy: '稳健分享 AI 红利，优先观察已有稳定现金流的云与办公龙头（腾讯、金山办公、阿里）',
  },
];

function pxSymbol(st: StockItem): string {
  return st.currency === 'HKD' ? 'HK$' : '¥';
}

function mcapText(st: StockItem): string {
  return `${fmtYi(st.market_cap_yi)}${st.currency === 'HKD' ? '港元' : ''}`;
}

function valuationPctOf(st: StockItem): number | null {
  if (st.pe_5y_pct !== null && st.pe_5y_pct !== undefined) return st.pe_5y_pct;
  if (st.price_5y_pct !== null && st.price_5y_pct !== undefined) return st.price_5y_pct;
  return null;
}

function PeOrPriceChannelChart({ stock }: { stock: StockItem }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const pePts = stock.val_series.filter((p) => p.pe !== null && p.pe > 0 && p.pe < 200);
  const usePe = pePts.length >= 2;
  const pts = usePe ? pePts : stock.val_series.filter((p) => p.px > 0);
  const bands = usePe ? stock.pe_bands : (stock.price_bands || { p20: 0, p50: 0, p80: 0 });
  const sym = pxSymbol(stock);

  const chart = useMemo(() => {
    if (pts.length < 2) return null;
    const W = 640;
    const H = 208;
    const padL = 48;
    const padR = 16;
    const padT = 16;
    const padB = 28;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const seriesVals = pts.map((p) => (usePe ? (p.pe as number) : p.px));
    const bandVals = [bands.p20, bands.p50, bands.p80].filter((x) => x > 0);
    const minV = Math.max(0, Math.min(...seriesVals, ...bandVals) * 0.9);
    const maxV = Math.max(...seriesVals, ...bandVals) * 1.08;
    const span = Math.max(1, maxV - minV);
    const xOf = (i: number) => padL + (i / (pts.length - 1)) * innerW;
    const yOf = (v: number) => padT + ((maxV - v) / span) * innerH;
    const lineD = seriesVals.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`).join(' ');
    const yTicks = [0, 0.33, 0.66, 1].map((t) => minV + t * span);
    const xTicks = [0, Math.floor(pts.length * 0.5), pts.length - 1];
    return { W, H, padL, padR, padT, innerW, innerH, xOf, yOf, lineD, yTicks, xTicks, seriesVals };
  }, [pts, bands.p20, bands.p50, bands.p80, usePe]);

  if (!chart) return <div className="muted-sm">暂无足够 5 年估值/股价数据</div>;
  const active = hoverIdx !== null ? pts[hoverIdx] : pts[pts.length - 1];
  const activeVal = hoverIdx !== null ? chart.seriesVals[hoverIdx] : chart.seriesVals[chart.seriesVals.length - 1];

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8, fontSize: 12 }}>
        <div className="chart-tooltip" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, background: '#f2efe8', padding: '5px 10px', borderRadius: 8 }}>
          <span className="mono" style={{ fontWeight: 700 }}>{active.d}</span>
          {usePe ? (
            <>
              <span>PE <strong className="mono" style={{ color: '#0f514a' }}>{fmtNum(active.pe, 2)}</strong></span>
              <span>股价 <strong className="mono">{sym}{fmtNum(active.px, 2)}</strong></span>
              <span>PB <strong className="mono">{fmtNum(active.pb, 2)}</strong></span>
            </>
          ) : (
            <>
              <span>股价 <strong className="mono" style={{ color: '#0f514a' }}>{sym}{fmtNum(active.px, 2)}</strong></span>
              {stock.pe_ttm !== null && <span>当前PE <strong className="mono">{fmtNum(stock.pe_ttm, 1)}</strong></span>}
            </>
          )}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 11.5, color: '#66706d' }}>
          <span>便宜线({usePe ? bands.p20 : `${sym}${bands.p20}`})</span>
          <span>中位({usePe ? bands.p50 : `${sym}${bands.p50}`})</span>
          <span>偏贵线({usePe ? bands.p80 : `${sym}${bands.p80}`})</span>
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
          const idx = Math.max(0, Math.min(pts.length - 1, Math.round(t * (pts.length - 1))));
          setHoverIdx(idx);
        }}
      >
        {bands.p80 > bands.p20 && (
          <rect
            x={chart.padL}
            y={chart.yOf(bands.p80)}
            width={chart.innerW}
            height={Math.max(0, chart.yOf(bands.p20) - chart.yOf(bands.p80))}
            fill="#f2efe8"
          />
        )}
        {chart.yTicks.map((v, i) => (
          <g key={i}>
            <line x1={chart.padL} y1={chart.yOf(v)} x2={chart.W - chart.padR} y2={chart.yOf(v)} stroke="#e7e2d8" strokeWidth="1" />
            <text x={chart.padL - 7} y={chart.yOf(v) + 3.5} textAnchor="end" fontSize="10" fill="#66706d" fontFamily="ui-monospace, monospace">
              {v.toFixed(0)}
            </text>
          </g>
        ))}
        {bands.p80 > 0 && <line x1={chart.padL} y1={chart.yOf(bands.p80)} x2={chart.W - chart.padR} y2={chart.yOf(bands.p80)} stroke="#d97706" strokeDasharray="4 4" strokeWidth="1.2" />}
        {bands.p50 > 0 && <line x1={chart.padL} y1={chart.yOf(bands.p50)} x2={chart.W - chart.padR} y2={chart.yOf(bands.p50)} stroke="#94a3b8" strokeDasharray="3 3" strokeWidth="1.1" />}
        {bands.p20 > 0 && <line x1={chart.padL} y1={chart.yOf(bands.p20)} x2={chart.W - chart.padR} y2={chart.yOf(bands.p20)} stroke="#0f766e" strokeDasharray="4 4" strokeWidth="1.2" />}
        <path d={chart.lineD} fill="none" stroke="#141b1a" strokeWidth="2.1" strokeLinejoin="round" />

        {chart.xTicks.map((idx) => (
          <text
            key={idx}
            x={chart.xOf(idx)}
            y={chart.H - 7}
            textAnchor={idx === 0 ? 'start' : idx === pts.length - 1 ? 'end' : 'middle'}
            fontSize="10"
            fill="#66706d"
            fontFamily="ui-monospace, monospace"
          >
            {pts[idx].d.slice(0, 7)}
          </text>
        ))}

        {hoverIdx !== null && (
          <g>
            <line
              x1={chart.xOf(hoverIdx)}
              y1={chart.padT}
              x2={chart.xOf(hoverIdx)}
              y2={chart.padT + chart.innerH}
              stroke="#0f514a"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
            <circle cx={chart.xOf(hoverIdx)} cy={chart.yOf(activeVal)} r="4.5" fill="#b69148" stroke="#fff" strokeWidth="1.8" />
          </g>
        )}
      </svg>
    </div>
  );
}

function RevenueProfitBarChart({ stock }: { stock: StockItem }) {
  const periods = [...stock.financials].slice(0, 6).reverse();
  if (!periods.length) return <div className="muted-sm">暂无财报数据</div>;

  const W = 640;
  const H = 196;
  const padL = 50;
  const padR = 16;
  const padT = 20;
  const padB = 34;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const maxVal = Math.max(1, ...periods.map((p) => Math.max(p.revenue_yi || 0, Math.abs(p.profit_yi || 0)))) * 1.15;
  const slotW = innerW / periods.length;
  const barW = Math.min(28, slotW * 0.34);

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8, fontSize: 12 }}>
        <span className="muted-sm">单位：亿（报告期累计营业收入与归母净利润）</span>
        <div style={{ display: 'flex', gap: 12, fontSize: 11.5, color: '#35403e' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <i style={{ width: 10, height: 10, borderRadius: 3, background: '#0f514a', display: 'inline-block' }} />营业收入
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <i style={{ width: 10, height: 10, borderRadius: 3, background: '#b69148', display: 'inline-block' }} />归母净利润
          </span>
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="svg-chart" style={{ width: '100%', height: 'auto', display: 'block' }}>
        {[0, 0.5, 1].map((t) => {
          const y = padT + (1 - t) * innerH;
          const val = maxVal * t;
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#e7e2d8" strokeWidth="1" />
              <text x={padL - 7} y={y + 3.5} textAnchor="end" fontSize="10" fill="#66706d" fontFamily="ui-monospace, monospace">
                {val >= 10000 ? `${(val / 10000).toFixed(1)}万` : val.toFixed(0)}
              </text>
            </g>
          );
        })}

        {periods.map((p, i) => {
          const cx = padL + i * slotW + slotW / 2;
          const revH = Math.max(2, ((p.revenue_yi || 0) / maxVal) * innerH);
          const profH = Math.max(2, (Math.max(0, p.profit_yi || 0) / maxVal) * innerH);
          return (
            <g key={p.report_date}>
              <rect x={cx - barW - 2} y={padT + innerH - revH} width={barW} height={revH} rx="3" fill="#0f514a" />
              <rect x={cx + 2} y={padT + innerH - profH} width={barW} height={profH} rx="3" fill="#b69148" />
              <text x={cx} y={H - 14} textAnchor="middle" fontSize="10" fill="#35403e" fontFamily="ui-monospace, monospace">
                {p.period.replace('20', "'")}
              </text>
              {p.profit_yoy !== null && (
                <text x={cx} y={H - 2} textAnchor="middle" fontSize="9.5" fontWeight="700" fill={p.profit_yoy >= 0 ? '#b91c1c' : '#0f766e'} fontFamily="ui-monospace, monospace">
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

export function CompaniesTab({ globalSnap, favStocks, onToggleFavStock }: Props) {
  const stocks = globalSnap.stocks;
  const th = globalSnap.thermometer;
  const [styleFilter, setStyleFilter] = useState<StyleFilter>('all');
  const [sector, setSector] = useState<string>('全部行业');
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('ref_score');
  const [selectedCode, setSelectedCode] = useState<string | null>(() => stocks[0]?.code ?? null);
  const [guideOpen, setGuideOpen] = useState(true);
  const detailRef = useRef<HTMLDivElement | null>(null);

  const counts = useMemo(() => {
    const c: Record<StyleFilter, number> = { all: stocks.length, blue_chip: 0, white_horse: 0, hard_tech: 0, hk_unicorn: 0 };
    stocks.forEach((s) => {
      c[s.style] = (c[s.style] || 0) + 1;
    });
    return c;
  }, [stocks]);

  const sectors = useMemo(() => {
    const s = new Set<string>();
    stocks.forEach((st) => s.add(st.sector));
    return ['全部行业', ...Array.from(s)];
  }, [stocks]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = stocks.filter((st) => {
      if (styleFilter !== 'all' && st.style !== styleFilter) return false;
      if (sector !== '全部行业' && st.sector !== sector) return false;
      if (tagFilter === '我的收藏' && !favStocks.has(st.code)) return false;
      if (tagFilter && tagFilter !== '我的收藏' && !st.tags.includes(tagFilter)) return false;
      if (q && !`${st.name} ${st.code} ${st.sector} ${st.one_liner || ''} ${st.moat || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const asc = sortKey === 'val_pct';
    const val = (st: StockItem) => {
      if (sortKey === 'val_pct') {
        const x = valuationPctOf(st);
        return x === null ? 9999 : x;
      }
      const x = st[sortKey];
      if (x === null || x === undefined || !Number.isFinite(x)) return -9999;
      return x;
    };
    list.sort((a, b) => (asc ? val(a) - val(b) : val(b) - val(a)));
    return list;
  }, [stocks, styleFilter, sector, tagFilter, query, sortKey, favStocks]);

  const selected = useMemo(
    () => stocks.find((s) => s.code === selectedCode) ?? filtered[0] ?? null,
    [stocks, selectedCode, filtered],
  );

  const onSelect = (code: string) => {
    setSelectedCode(code);
    if (window.innerWidth <= 900 && detailRef.current) {
      setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
    }
  };

  const hasPeHistory = selected ? selected.val_series.filter((p) => p.pe !== null && p.pe > 0 && p.pe < 200).length >= 2 : false;
  const diag = selected?.plain_diagnosis;
  const thAccent = toneColor(th.tone);

  return (
    <div className="stack">
      {/* Editorial Typographic Cover */}
      <section
        className="editorial-cover"
        style={{
          position: 'relative',
          borderRadius: 18,
          overflow: 'hidden',
          padding: '26px 30px',
          background: 'linear-gradient(125deg, #0a3833 0%, #0f514a 60%, #1d5d56 100%)',
          color: '#fcfbf7',
          boxShadow: '0 10px 28px rgba(10, 56, 51, 0.14)',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16 }}>
          <div style={{ maxWidth: 660 }}>
            <div className="editorial-kicker" style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.16em', color: '#e6c98a', textTransform: 'uppercase', marginBottom: 8 }}>
              EQUITY RESEARCH · {stocks.length} 家核心企业档案
            </div>
            <h1 style={{ margin: 0, fontFamily: 'var(--font-serif, Georgia, "Songti SC", serif)', fontSize: 'clamp(25px, 3.8vw, 35px)', fontWeight: 700, lineHeight: 1.2 }}>
              公司与价值
            </h1>
            <p style={{ margin: '10px 0 0', fontSize: 13.8, color: 'rgba(252,251,247,0.88)', lineHeight: 1.6 }}>
              覆盖稳健蓝筹 {counts.blue_chip} / 核心白马 {counts.white_horse} / A股硬科技 {counts.hard_tech} / 港股独角兽 {counts.hk_unicorn}。
              每家公司附「一句话看懂 + 护城河 + 四维大白话体检 + 5年估值/股价通道 + 8期财报」。
            </p>
          </div>
          <button
            type="button"
            className="btn-gold"
            style={{ background: '#b69148', color: '#141b1a', border: 0, padding: '8px 14px', borderRadius: 9, fontWeight: 700, fontSize: 12.5, cursor: 'pointer' }}
            onClick={() => {
              setGuideOpen(true);
              document.getElementById('sec-value-guide')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          >
            价值投资原则 &amp; 未上市独角兽 ↓
          </button>
        </div>
      </section>

      {/* Filter Panel */}
      <section className="card">
        <div className="toolbar-line" style={{ marginBottom: 10 }}>
          <div className="chip-row wrap">
            <button type="button" className={`chip-btn ${styleFilter === 'all' ? 'active' : ''}`} onClick={() => setStyleFilter('all')}>
              全部 ({counts.all})
            </button>
            <button type="button" className={`chip-btn ${styleFilter === 'blue_chip' ? 'active' : ''}`} onClick={() => setStyleFilter('blue_chip')}>
              稳健蓝筹 ({counts.blue_chip})
            </button>
            <button type="button" className={`chip-btn ${styleFilter === 'white_horse' ? 'active' : ''}`} onClick={() => setStyleFilter('white_horse')}>
              核心白马 ({counts.white_horse})
            </button>
            <button type="button" className={`chip-btn ${styleFilter === 'hard_tech' ? 'active' : ''}`} onClick={() => setStyleFilter('hard_tech')}>
              A股硬科技 ({counts.hard_tech})
            </button>
            <button type="button" className={`chip-btn ${styleFilter === 'hk_unicorn' ? 'active' : ''}`} onClick={() => setStyleFilter('hk_unicorn')}>
              港股独角兽 ({counts.hk_unicorn})
            </button>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <input
              type="search"
              className="input search-sm"
              placeholder="搜索公司/代码/业务…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select className="input" style={{ width: 'auto', minWidth: 118 }} value={sector} onChange={(e) => setSector(e.target.value)} aria-label="行业筛选">
              {sectors.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <select className="input" style={{ width: 'auto', minWidth: 162 }} value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)} aria-label="排序方式">
              <option value="ref_score">参考分 高→低</option>
              <option value="val_pct">5年位置 低→高（越便宜越前）</option>
              <option value="ann_roe">赚钱效率 ROE 高→低</option>
              <option value="market_cap_yi">公司体量 高→低</option>
              <option value="change_1d">日涨跌 高→低</option>
            </select>
          </div>
        </div>

        <div className="chip-row wrap">
          <span className="muted-sm">快捷标签：</span>
          {TAG_FILTERS.map((t) => (
            <button
              key={t}
              type="button"
              className={`chip-btn ${tagFilter === t ? 'active' : ''}`}
              style={{ fontSize: 11.5, padding: '4px 10px' }}
              onClick={() => setTagFilter(tagFilter === t ? null : t)}
            >
              {t === '我的收藏' ? `★ ${t} (${favStocks.size})` : t}
            </button>
          ))}
        </div>
      </section>

      {/* Master-Detail Split */}
      <div className="stocks-split">
        {/* Left List */}
        <div className="card stock-list-box" style={{ padding: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '2px 6px 10px', borderBottom: '1px solid #ece8df', marginBottom: 8, fontSize: 12 }}>
            <strong style={{ color: '#141b1a' }}>共 {filtered.length} 家公司</strong>
            <span className="muted-sm">点击看体检报告</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 740, overflowY: 'auto' }}>
            {filtered.map((st) => {
              const latestFin = st.financials[0];
              const isSel = selected?.code === st.code;
              const isFav = favStocks.has(st.code);
              const valP = valuationPctOf(st);
              const pDisp = valP !== null ? valP * 100 : null;
              const stMeta = STYLE_LABELS[st.style];
              return (
                <button
                  key={`${st.exch}.${st.code}`}
                  type="button"
                  className={`s-row ${isSel ? 'active' : ''}`}
                  onClick={() => onSelect(st.code)}
                  style={{
                    textAlign: 'left',
                    borderColor: isSel ? '#0f514a' : undefined,
                    background: isSel ? '#e6f2ef' : undefined,
                  }}
                >
                  <div className="s-row-top">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 13.5 }}>{st.name}</strong>
                      <small className="muted-sm mono">{st.code}</small>
                      {isFav && <span style={{ color: '#b69148', fontSize: 12 }}>★</span>}
                    </div>
                    <span className="mono" style={{ fontSize: 13, fontWeight: 700, flexShrink: 0 }}>
                      {pxSymbol(st)}{st.price.toFixed(2)}
                    </span>
                  </div>
                  <div className="s-row-sub" style={{ flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                    <span
                      style={{
                        fontSize: 10.5,
                        fontWeight: 700,
                        padding: '1px 6px',
                        borderRadius: 999,
                        background: stMeta.bg,
                        color: stMeta.color,
                      }}
                    >
                      {stMeta.short}
                    </span>
                    <span className={`mono ${chgClass(st.change_1d)}`} style={{ fontSize: 11.5, fontWeight: 700 }}>
                      {fmtPct(st.change_1d, 2, true)}
                    </span>
                    <span className="mono muted-sm" style={{ color: tempColor(pDisp) }}>
                      {st.pe_5y_pct !== null ? 'PE位' : '价位'}{pDisp !== null ? `${pDisp.toFixed(0)}%` : '—'}
                    </span>
                    <span className="mono muted-sm">ROE {fmtPct(st.ann_roe, 0)}</span>
                    <span className={`mono muted-sm ${chgClass(latestFin?.profit_yoy)}`}>
                      利{fmtPct(latestFin?.profit_yoy, 0, true)}
                    </span>
                    <span className="mono" style={{ marginLeft: 'auto', fontSize: 11, fontWeight: 700, color: '#0f514a' }}>
                      {st.ref_score.toFixed(0)}分
                    </span>
                  </div>
                </button>
              );
            })}
            {filtered.length === 0 && (
              <div className="muted-sm" style={{ textAlign: 'center', padding: 28 }}>没有符合筛选条件的公司</div>
            )}
          </div>
        </div>

        {/* Right Detail Panel */}
        <div ref={detailRef} style={{ minWidth: 0 }}>
          {selected ? (
            <div className="stack">
              <section className="card">
                <div className="card-head" style={{ flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                      <h2 style={{ fontFamily: 'var(--font-serif, Georgia, "Songti SC", serif)', fontSize: 22, margin: 0 }}>{selected.name}</h2>
                      <span className="muted-sm mono">{selected.exch}.{selected.code}</span>
                      <span
                        className="pill"
                        style={{
                          background: STYLE_LABELS[selected.style].bg,
                          color: STYLE_LABELS[selected.style].color,
                          borderColor: 'transparent',
                          fontWeight: 700,
                        }}
                      >
                        {STYLE_LABELS[selected.style].full}
                      </span>
                      <span className="pill">{selected.sector}</span>
                    </div>
                    <div className="chip-row wrap" style={{ marginTop: 8 }}>
                      {selected.tags.map((tg) => (
                        <span key={tg} className="pill" style={{ background: '#f7f5f0', fontSize: 11 }}>{tg}</span>
                      ))}
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                    <div className="mono" style={{ fontSize: 24, fontWeight: 800, color: '#141b1a', lineHeight: 1.1 }}>
                      {pxSymbol(selected)}{selected.price.toFixed(2)}
                    </div>
                    <div className={`mono ${chgClass(selected.change_1d)}`} style={{ fontSize: 12.5, fontWeight: 700 }}>
                      {fmtPct(selected.change_1d, 2, true)} · {selected.date}
                    </div>
                    <button
                      type="button"
                      className={`btn-soft ${favStocks.has(selected.code) ? 'is-gold' : ''}`}
                      onClick={() => onToggleFavStock(selected.code)}
                    >
                      {favStocks.has(selected.code) ? '★ 已收藏' : '☆ 加入收藏'}
                    </button>
                  </div>
                </div>

                {/* One-liner & Moat */}
                {(selected.one_liner || selected.moat) && (
                  <div className="intro-strip" style={{ background: '#fcfbf7', borderLeft: '4px solid #b69148', borderRadius: 10, padding: '12px 14px', marginBottom: 14 }}>
                    {selected.one_liner && (
                      <p style={{ margin: '0 0 6px', fontSize: 13.5, lineHeight: 1.6 }}>
                        <strong style={{ color: '#0f514a' }}>一句话看懂：</strong>{selected.one_liner}
                      </p>
                    )}
                    {selected.moat && (
                      <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.6 }}>
                        <strong style={{ color: '#926f2b' }}>核心护城河：</strong>{selected.moat}
                      </p>
                    )}
                  </div>
                )}

                {/* 4-Dimension Plain-Chinese Diagnosis */}
                {diag && (
                  <div style={{ marginBottom: 14 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <strong style={{ fontSize: 14.5, color: '#141b1a' }}>大白话体检报告</strong>
                      <span className="muted-sm">把枯燥财报翻译成人话（仅供参考）</span>
                    </div>
                    <div className="diag-4">
                      {[
                        ['贵不贵？', diag.valuation_badge, diag.valuation_tone, diag.valuation_text],
                        ['赚不赚钱？', diag.profit_badge, diag.profit_tone, diag.profit_text],
                        ['增不增长？', diag.growth_badge, diag.growth_tone, diag.growth_text],
                        ['财务稳不稳？', diag.safety_badge, diag.safety_tone, diag.safety_text],
                      ].map(([q, b, t, txt]) => (
                        <div key={q} className="diag-cell">
                          <div className="diag-top">
                            <strong>{q}</strong>
                            <span className={`diag-badge tone-${t}`}>{b}</span>
                          </div>
                          <p>{txt}</p>
                        </div>
                      ))}
                    </div>
                    <div className="hint-strip" style={{ marginTop: 10 }}>
                      <strong>客观观察结论：</strong>{diag.action_hint}
                    </div>
                  </div>
                )}

                {/* 6 KPI Tiles */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(112px, 1fr))', gap: 9 }}>
                  <div style={{ background: '#f7f5f0', borderRadius: 10, padding: '10px 11px', border: '1px solid #e7e2d8' }}>
                    <div className="muted-sm">总市值</div>
                    <strong className="mono" style={{ fontSize: 14 }}>{mcapText(selected)}</strong>
                  </div>
                  <div style={{ background: '#f7f5f0', borderRadius: 10, padding: '10px 11px', border: '1px solid #e7e2d8' }}>
                    <div className="muted-sm">{selected.pe_5y_pct !== null ? 'PE (5Y分位)' : '当前 PE'}</div>
                    <strong className="mono" style={{ fontSize: 14 }}>
                      {fmtNum(selected.pe_ttm, 1)}{' '}
                      {selected.pe_5y_pct !== null && (
                        <small style={{ color: tempColor(selected.pe_5y_pct * 100) }}>
                          ({(selected.pe_5y_pct * 100).toFixed(0)}%)
                        </small>
                      )}
                    </strong>
                  </div>
                  <div style={{ background: '#f7f5f0', borderRadius: 10, padding: '10px 11px', border: '1px solid #e7e2d8' }}>
                    <div className="muted-sm">{selected.pb_5y_pct !== null ? 'PB (5Y分位)' : '5年股价位置'}</div>
                    <strong className="mono" style={{ fontSize: 14 }}>
                      {selected.pb_5y_pct !== null ? (
                        <>
                          {fmtNum(selected.pb_mrq, 2)}{' '}
                          <small style={{ color: tempColor(selected.pb_5y_pct * 100) }}>
                            ({(selected.pb_5y_pct * 100).toFixed(0)}%)
                          </small>
                        </>
                      ) : selected.price_5y_pct !== null && selected.price_5y_pct !== undefined ? (
                        <span style={{ color: tempColor(selected.price_5y_pct * 100) }}>
                          {(selected.price_5y_pct * 100).toFixed(0)}%
                        </span>
                      ) : (
                        '—'
                      )}
                    </strong>
                  </div>
                  <div style={{ background: '#f7f5f0', borderRadius: 10, padding: '10px 11px', border: '1px solid #e7e2d8' }}>
                    <div className="muted-sm">PB-MRQ</div>
                    <strong className="mono" style={{ fontSize: 14 }}>{fmtNum(selected.pb_mrq, 2)}</strong>
                  </div>
                  <div style={{ background: '#f7f5f0', borderRadius: 10, padding: '10px 11px', border: '1px solid #e7e2d8' }}>
                    <div className="muted-sm">年化 ROE</div>
                    <strong className="mono" style={{ fontSize: 14 }}>{fmtPct(selected.ann_roe, 1)}</strong>
                  </div>
                  <div style={{ background: '#e6f2ef', borderRadius: 10, padding: '10px 11px', border: '1px solid #9cc8be' }}>
                    <div className="muted-sm" style={{ color: '#0f514a' }}>参考综合分</div>
                    <strong className="mono" style={{ fontSize: 16, color: '#0f514a' }}>{selected.ref_score.toFixed(1)}</strong>
                  </div>
                </div>
              </section>

              {/* 5Y PE or HK 5Y Price Channel */}
              <section className="card">
                <div className="card-head compact">
                  <h3>{hasPeHistory ? '5 年 PE-TTM 估值通道（看现在贵不贵）' : `5 年股价位置通道（${pxSymbol(selected)} · 港股 / 无正PE标的）`}</h3>
                  <span className="muted-sm">阴影为常见区间，越靠近绿线越便宜</span>
                </div>
                <PeOrPriceChannelChart stock={selected} />
              </section>

              {/* 6-Period Revenue & Net Profit Bar Chart */}
              <section className="card">
                <div className="card-head compact">
                  <h3>近 6 期营业收入与净利润（看生意做大了没）</h3>
                  <span className="muted-sm">绿柱=收了多少钱 · 金柱=净赚多少钱</span>
                </div>
                <RevenueProfitBarChart stock={selected} />
              </section>

              {/* 8-Period Financial Table + Glossary Strip */}
              <section className="card">
                <div className="card-head compact">
                  <h3>近 8 期核心财报明细</h3>
                  <span className="muted-sm">东方财富 F10（{selected.exch === 'HK' ? '港股口径' : 'A股口径'}）</span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '6px 14px',
                    background: '#fcfbf7',
                    border: '1px solid #e7e2d8',
                    borderRadius: 10,
                    padding: '9px 12px',
                    marginBottom: 12,
                    fontSize: 11.5,
                    color: '#35403e',
                  }}
                >
                  {FIN_GLOSSARY.map((it) => (
                    <span key={it.k}><strong style={{ color: '#0f514a' }}>{it.k}：</strong>{it.v}</span>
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
                        <th className="num">净利YoY</th>
                        <th className="num">ROE</th>
                        <th className="num">毛利率</th>
                        <th className="num">净利率</th>
                        <th className="num">负债率</th>
                        <th className="num">EPS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selected.financials.map((f) => (
                        <tr key={f.report_date}>
                          <td className="mono"><strong>{f.period}</strong></td>
                          <td className="num mono">{fmtNum(f.revenue_yi, 1)}</td>
                          <td className={`num mono ${chgClass(f.revenue_yoy)}`}>{fmtPct(f.revenue_yoy, 1, true)}</td>
                          <td className="num mono">{fmtNum(f.profit_yi, 1)}</td>
                          <td className={`num mono ${chgClass(f.profit_yoy)}`}>{fmtPct(f.profit_yoy, 1, true)}</td>
                          <td className="num mono">{fmtPct(f.roe, 1)}</td>
                          <td className="num mono">{fmtPct(f.gross_margin, 1)}</td>
                          <td className="num mono">{fmtPct(f.net_margin, 1)}</td>
                          <td className="num mono">{fmtPct(f.debt_ratio, 1)}</td>
                          <td className="num mono">{fmtNum(f.eps, 2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          ) : (
            <div className="card muted-sm" style={{ padding: 32, textAlign: 'center' }}>
              请从左侧选择一家公司查看大白话体检与财报
            </div>
          )}
        </div>
      </div>

      {/* Collapsible Section: Value Investing 4 Principles + 2 Traps + Unlisted Unicorns */}
      <section id="sec-value-guide" className="card">
        <div className="card-head compact">
          <div>
            <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.12em', color: '#b69148', textTransform: 'uppercase' }}>
              VALUE INVESTING GUIDE
            </span>
            <h2 style={{ fontFamily: 'var(--font-serif, Georgia, "Songti SC", serif)', fontSize: 20, marginTop: 2 }}>
              什么是价值投资？4大原则 · 两大误区 · 未上市顶级独角兽观察清单
            </h2>
          </div>
          <button type="button" className="btn-soft" onClick={() => setGuideOpen((v) => !v)}>
            {guideOpen ? '收起 ▲' : '展开 ▼'}
          </button>
        </div>

        {guideOpen && (
          <div className="stack" style={{ marginTop: 10 }}>
            <p style={{ margin: 0, fontSize: 14, color: '#35403e', lineHeight: 1.7 }}>
              价值投资不是「只买银行茅台不动」，也不是「跌得多就闭眼抄底」。它最核心的一句话只有 12 个字：
              <strong style={{ color: '#0f514a' }}> 用合理或便宜的价格，买真正持续赚钱的好公司。</strong>
              <span className="muted-sm" style={{ marginLeft: 8 }}>
                （当前 A股温度 <strong className="mono" style={{ color: thAccent }}>{th.temperature.toFixed(1)}° {th.regime}</strong>）
              </span>
            </p>

            {/* 4 Principles */}
            <div className="principle-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
              {VALUE_PILLARS.map((p) => (
                <div
                  key={p.num}
                  className="principle-card"
                  style={{ background: '#fcfbf7', border: '1px solid #e7e2d8', borderTop: '3px solid #0f514a', borderRadius: 12, padding: '14px 16px' }}
                >
                  <span className="mono" style={{ fontSize: 20, fontWeight: 800, color: '#b69148' }}>{p.num}</span>
                  <h3 style={{ margin: '6px 0 6px', fontSize: 14.5, color: '#141b1a' }}>{p.title}</h3>
                  <p style={{ margin: 0, fontSize: 12.8, color: '#35403e', lineHeight: 1.6 }}>{p.desc}</p>
                </div>
              ))}
            </div>

            {/* 2 Classic Traps */}
            <div
              style={{
                background: '#fef2f2',
                border: '1px solid #fecaca',
                borderRadius: 12,
                padding: '13px 16px',
                fontSize: 13,
                color: '#7f1d1d',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                lineHeight: 1.6,
              }}
            >
              <strong>一定要避开的两大常见误区：</strong>
              <span>① <strong>「价值陷阱」</strong>：只看 PE 低就买，结果公司生意一年比一年萎缩（越买越便宜、利润越来越少，长期套牢）。</span>
              <span>② <strong>「成长幻觉」</strong>：故事听起来很美（AI / 机器人 / 风口），但价格涨上天、完全没有安全边际，一旦业绩不及预期就会腰斩。</span>
            </div>

            {/* Unlisted Top Unicorns Watchlist */}
            <div>
              <div style={{ marginBottom: 10 }}>
                <h3 style={{ margin: 0, fontSize: 15.5, color: '#141b1a' }}>未上市顶级独角兽观察清单（附已上市产业链映射）</h3>
                <p className="card-sub">DeepSeek、宇树科技、字节跳动等顶级企业尚未在公开市场上市，普通人无法直接买入，可关注以下已上市代表企业：</p>
              </div>
              <div className="unicorn-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
                {UNLISTED_UNICORNS.map((u) => (
                  <div
                    key={u.name}
                    className="unicorn-card"
                    style={{ background: '#fcfbf7', border: '1px solid #e7e2d8', borderRadius: 12, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 6 }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <strong style={{ fontSize: 14, color: '#141b1a' }}>{u.name}</strong>
                      <span className="pill" style={{ background: '#f7f0df', borderColor: '#e6cfa0', color: '#926f2b', fontSize: 10.5 }}>{u.area}</span>
                    </div>
                    <p className="muted-sm" style={{ margin: 0, lineHeight: 1.55 }}>{u.why}</p>
                    <p style={{ margin: 0, fontSize: 12.5, color: '#0f514a', fontWeight: 600, lineHeight: 1.55 }}>
                      {u.proxy}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
