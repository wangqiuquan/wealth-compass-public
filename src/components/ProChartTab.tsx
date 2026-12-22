import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  init,
  dispose,
  registerIndicator,
  type Chart,
  type KLineData,
  type Period,
  type DeepPartial,
  type Styles,
} from 'klinecharts';
import type { GlobalSnapshot, MasterStylePref, SavedDrawing, SmcPrefs, StockCashflowRow, StockDividendRow, StockFinancial, WatchItem } from '../types';
import { chgClass, fmtPct } from '../format';
import {
  fetchEtfNavEstimate,
  fetchKline,
  fetchLiveQuote,
  fetchStockCashflow,
  fetchStockDividends,
  fetchStockFinancials,
  fetchZzshareValuationHistory,
  searchAShareAndEtf,
  type EtfNavInfo,
  type KlineBar,
  type LiveQuote,
  type SearchCandidate,
  type ValuationPoint,
} from '../services/eastmoney';
import {
  buildEtfMetrics,
  buildLiveStockAnalysis,
  buildTechnicalDiagnosis,
  matchIndexForEtf,
} from '../services/analysis';
import {
  MASTER_STYLES,
  buildDeepHealth,
  evaluateCostBasis,
  evaluateEtfMasters,
  evaluateStockMasters,
  type DeepHealthReport,
} from '../services/masters';
import { computeSmc, type SmcBar, type SmcOutput } from '../services/smc';

interface Props {
  globalSnap: GlobalSnapshot;
  initialTarget: WatchItem | null;
  watchlist: WatchItem[];
  darkMode: boolean;
  drawingsBySecid: Record<string, SavedDrawing[]>;
  costLines: Record<string, number>;
  smcConfig: SmcPrefs;
  masterStyle: MasterStylePref;
  onToggleDark: () => void;
  onToggleWatch: (item: WatchItem) => void;
  onSaveDrawings: (secid: string, drawings: SavedDrawing[]) => void;
  onSetCostLine: (secid: string, price: number | null) => void;
  onUpdateSmcConfig: (next: SmcPrefs) => void;
  onChangeMasterStyle: (pref: MasterStylePref) => void;
  onOpenSimpleChart: (item: WatchItem) => void;
  onToast: (msg: string) => void;
}

type LayoutMode = 1 | 2 | 4;
type ProTf = '5' | '15' | '60' | '101' | '102' | '103';

interface PaneState {
  id: string;
  target: WatchItem;
  tf: ProTf;
  fqt: 0 | 1 | 2;
  mainInds: string[];
  subInds: string[];
}

const PRO_TFS: { key: ProTf; label: string; period: Period; limit: number }[] = [
  { key: '5', label: '5分', period: { type: 'minute', span: 5 }, limit: 240 },
  { key: '15', label: '15分', period: { type: 'minute', span: 15 }, limit: 240 },
  { key: '60', label: '60分', period: { type: 'minute', span: 60 }, limit: 240 },
  { key: '101', label: '日K', period: { type: 'day', span: 1 }, limit: 420 },
  { key: '102', label: '周K', period: { type: 'week', span: 1 }, limit: 260 },
  { key: '103', label: '月K', period: { type: 'month', span: 1 }, limit: 180 },
];

const MAIN_INDICATORS = ['MA', 'EMA', 'BOLL', 'SAR', 'BBI'];
const SUB_INDICATORS = ['VOL', 'MACD', 'RSI', 'KDJ', 'WR', 'OBV', 'CCI', 'DMI', 'MTM'];

const DRAW_TOOLS: { key: string; label: string; title: string }[] = [
  { key: 'cursor', label: '指针', title: '浏览/十字光标' },
  { key: 'horizontalStraightLine', label: '横线', title: '水平支撑/压力线' },
  { key: 'horizontalRayLine', label: '横射', title: '水平射线' },
  { key: 'straightLine', label: '直线', title: '趋势直线' },
  { key: 'segment', label: '线段', title: '趋势线段' },
  { key: 'rayLine', label: '射线', title: '趋势射线' },
  { key: 'parallelStraightLine', label: '通道', title: '平行通道' },
  { key: 'priceChannelLine', label: '价格带', title: '价格通道' },
  { key: 'fibonacciLine', label: '斐波', title: '斐波那契回撤' },
  { key: 'priceLine', label: '价签', title: '价格标注线' },
  { key: 'rect', label: '矩形', title: '矩形区间标记' },
];

const DEFAULT_PANES_POOL: WatchItem[] = [
  { code: '600519', name: '贵州茅台', secid: '1.600519', exch: 'SH', isEtf: false },
  { code: '510300', name: '沪深300ETF华泰柏瑞', secid: '1.510300', exch: 'SH', isEtf: true },
  { code: '300750', name: '宁德时代', secid: '0.300750', exch: 'SZ', isEtf: false },
  { code: '510880', name: '红利ETF', secid: '1.510880', exch: 'SH', isEtf: true },
];

function klineBarToTimestamp(b: KlineBar): number {
  if (typeof b.time === 'number') {
    return b.time * 1000;
  }
  const m = String(b.time).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return Date.now();
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0);
}

function getThemeStyles(dark: boolean): DeepPartial<Styles> {
  const up = dark ? '#E05248' : '#B83227';
  const down = dark ? '#2E9D76' : '#1B6B4F';
  const grid = dark ? '#1E232B' : '#EAE5DC';
  const text = dark ? '#A9B0BC' : '#4A4640';
  const axisLine = dark ? '#2A303A' : '#DCD5C8';
  const cross = dark ? '#6B7280' : '#8C2D19';
  return {
    grid: {
      show: true,
      horizontal: { show: true, size: 1, color: grid },
      vertical: { show: true, size: 1, color: grid },
    },
    candle: {
      bar: {
        upColor: up,
        downColor: down,
        noChangeColor: text,
        upBorderColor: up,
        downBorderColor: down,
        noChangeBorderColor: text,
        upWickColor: up,
        downWickColor: down,
        noChangeWickColor: text,
      },
      priceMark: {
        high: { show: true, color: text, textSize: 10 },
        low: { show: true, color: text, textSize: 10 },
        last: {
          show: true,
          upColor: up,
          downColor: down,
          noChangeColor: text,
          text: { show: true, size: 11, color: '#FFFFFF' },
        },
      },
      tooltip: {
        title: { color: text, size: 11 },
        legend: { color: text, size: 11 },
      },
    },
    indicator: {
      tooltip: {
        title: { color: text, size: 11 },
        legend: { color: text, size: 11 },
      },
    },
    xAxis: {
      axisLine: { color: axisLine },
      tickLine: { color: axisLine },
      tickText: { color: text, size: 11 },
    },
    yAxis: {
      axisLine: { color: axisLine },
      tickLine: { color: axisLine },
      tickText: { color: text, size: 11 },
    },
    separator: { color: axisLine, size: 1 },
    crosshair: {
      horizontal: {
        line: { color: cross, size: 1 },
        text: { backgroundColor: dark ? '#2C323D' : '#141413', color: '#FAF8F4', size: 11 },
      },
      vertical: {
        line: { color: cross, size: 1 },
        text: { backgroundColor: dark ? '#2C323D' : '#141413', color: '#FAF8F4', size: 11 },
      },
    },
  };
}

/* Global registry guard for our custom LuxAlgo SMC indicator + personal cost line */
interface SmcExtendData {
  smc: SmcOutput | null;
  cfg: SmcPrefs;
  dark: boolean;
  costPrice: number | null;
  decimals: number;
}

let smcRegistered = false;
function ensureSmcIndicatorRegistered() {
  if (smcRegistered) return;
  smcRegistered = true;
  registerIndicator<unknown, number, SmcExtendData>({
    name: 'SMC',
    shortName: 'SMC',
    figures: [],
    calc: (dataList) => dataList.map(() => ({})),
    draw: ({ ctx, chart, indicator, bounding, xAxis, yAxis }) => {
      const ext = indicator.extendData;
      if (!ext) return false;
      const { smc, cfg, dark, costPrice, decimals } = ext;
      const dataList = chart.getDataList();
      if (!dataList.length) return false;

      ctx.save();
      ctx.beginPath();
      ctx.rect(bounding.left, bounding.top, bounding.width, bounding.height);
      ctx.clip();

      const rightEdge = bounding.left + bounding.width;

      // 1. Personal cost-basis reference line
      if (costPrice !== null && Number.isFinite(costPrice) && costPrice > 0) {
        const yCost = yAxis.convertToPixel(costPrice);
        if (yCost >= bounding.top - 12 && yCost <= bounding.top + bounding.height + 12) {
          const lastPx = dataList[dataList.length - 1]?.close ?? costPrice;
          const pnlPct = (lastPx / costPrice - 1) * 100;
          const lineColor = dark ? '#E6C98A' : '#8C2D19';
          ctx.strokeStyle = lineColor;
          ctx.lineWidth = 1.2;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(bounding.left, yCost);
          ctx.lineTo(rightEdge, yCost);
          ctx.stroke();
          ctx.setLineDash([]);

          const lbl = `成本 ${costPrice.toFixed(decimals)} (${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(1)}%)`;
          ctx.font = 'bold 11px ui-monospace, monospace';
          const tw = ctx.measureText(lbl).width + 10;
          const bx = bounding.left + 8;
          const by = Math.max(bounding.top + 4, yCost - 18);
          ctx.fillStyle = dark ? 'rgba(230,201,138,0.92)' : 'rgba(140,45,25,0.92)';
          ctx.fillRect(bx, by, tw, 16);
          ctx.fillStyle = dark ? '#141619' : '#FAF8F4';
          ctx.fillText(lbl, bx + 5, by + 12);
        }
      }

      if (!smc || !cfg.enabled) {
        ctx.restore();
        return false;
      }

      const bullColor = dark ? '#26A69A' : '#1B6B4F';
      const bearColor = dark ? '#EF5350' : '#B83227';
      const bullFill = dark ? 'rgba(38, 166, 154, 0.16)' : 'rgba(27, 107, 79, 0.12)';
      const bearFill = dark ? 'rgba(239, 83, 80, 0.16)' : 'rgba(184, 50, 39, 0.12)';
      const bullObFill = dark ? 'rgba(49, 121, 245, 0.18)' : 'rgba(29, 78, 104, 0.13)';
      const bearObFill = dark ? 'rgba(247, 124, 128, 0.18)' : 'rgba(140, 45, 25, 0.13)';

      // 2. Premium / Equilibrium / Discount Zones
      if (cfg.showZones && smc.zones) {
        const drawBand = (topP: number, botP: number, fill: string, text: string, tColor: string) => {
          const y1 = yAxis.convertToPixel(topP);
          const y2 = yAxis.convertToPixel(botP);
          const yTop = Math.min(y1, y2);
          const h = Math.max(4, Math.abs(y2 - y1));
          ctx.fillStyle = fill;
          ctx.fillRect(bounding.left, yTop, bounding.width, h);
          ctx.font = '10px sans-serif';
          ctx.fillStyle = tColor;
          ctx.fillText(text, rightEdge - 48, yTop + 11);
        };
        drawBand(smc.zones.premiumTop, smc.zones.premiumBottom, 'rgba(224,82,72,0.12)', '溢价区', bearColor);
        drawBand(smc.zones.eqTop, smc.zones.eqBottom, 'rgba(148,163,184,0.10)', '均衡区', dark ? '#9CA3AF' : '#767168');
        drawBand(smc.zones.discountTop, smc.zones.discountBottom, 'rgba(46,157,118,0.12)', '折价区', bullColor);
      }

      // 3. Fair Value Gaps (FVG)
      if (cfg.showFVG) {
        for (const f of smc.fvgs) {
          const x1 = xAxis.convertToPixel(f.barIdx);
          const yTop = yAxis.convertToPixel(f.top);
          const yBot = yAxis.convertToPixel(f.bottom);
          const y = Math.min(yTop, yBot);
          const h = Math.max(2, Math.abs(yBot - yTop));
          if (x1 > rightEdge) continue;
          ctx.fillStyle = f.bias === 1 ? bullFill : bearFill;
          ctx.fillRect(Math.max(bounding.left, x1), y, rightEdge - Math.max(bounding.left, x1), h);
          if (h >= 10) {
            ctx.font = '9px ui-monospace, monospace';
            ctx.fillStyle = f.bias === 1 ? bullColor : bearColor;
            ctx.fillText(f.bias === 1 ? 'FVG+' : 'FVG-', rightEdge - 30, y + h / 2 + 3);
          }
        }
      }

      // 4. Order Blocks (OB)
      for (const ob of smc.orderBlocks) {
        if (ob.isInternal && !cfg.showInternalOB) continue;
        if (!ob.isInternal && !cfg.showSwingOB) continue;
        const x1 = xAxis.convertToPixel(ob.barIdx);
        if (x1 > rightEdge) continue;
        const yTop = yAxis.convertToPixel(ob.top);
        const yBot = yAxis.convertToPixel(ob.bottom);
        const y = Math.min(yTop, yBot);
        const h = Math.max(3, Math.abs(yBot - yTop));
        const xStart = Math.max(bounding.left, x1);
        ctx.fillStyle = ob.bias === 1 ? bullObFill : bearObFill;
        ctx.fillRect(xStart, y, rightEdge - xStart, h);
        ctx.strokeStyle = ob.bias === 1 ? (dark ? 'rgba(97,175,239,0.55)' : 'rgba(29,78,104,0.45)') : (dark ? 'rgba(247,124,128,0.55)' : 'rgba(140,45,25,0.45)');
        ctx.lineWidth = ob.isInternal ? 0.8 : 1.1;
        ctx.strokeRect(xStart, y, rightEdge - xStart, h);
        ctx.font = '9.5px sans-serif';
        ctx.fillStyle = ob.bias === 1 ? (dark ? '#79B8FF' : '#1D4E68') : bearColor;
        const lbl = ob.isInternal ? (ob.bias === 1 ? '内多OB' : '内空OB') : (ob.bias === 1 ? '看涨OB' : '看跌OB');
        ctx.fillText(lbl, xStart + 4, y + Math.min(h - 2, 11));
      }

      // 5. BOS / CHoCH Structure Lines
      for (const s of smc.structures) {
        if (s.isInternal && !cfg.showInternalStructure) continue;
        if (!s.isInternal && !cfg.showSwingStructure) continue;
        const x1 = xAxis.convertToPixel(s.fromIdx);
        const x2 = xAxis.convertToPixel(s.toIdx);
        const y = yAxis.convertToPixel(s.price);
        if (x2 < bounding.left || x1 > rightEdge) continue;
        const col = s.bias === 1 ? bullColor : bearColor;
        ctx.strokeStyle = col;
        ctx.lineWidth = s.isInternal ? 1 : 1.3;
        ctx.setLineDash(s.isInternal ? [3, 3] : []);
        ctx.beginPath();
        ctx.moveTo(x1, y);
        ctx.lineTo(x2, y);
        ctx.stroke();
        ctx.setLineDash([]);

        const midX = (Math.max(bounding.left, x1) + Math.min(rightEdge, x2)) / 2;
        const label = s.tag === 'BOS' ? (s.isInternal ? '内BOS' : 'BOS') : (s.isInternal ? '内CHoCH' : 'CHoCH');
        ctx.font = `bold ${s.isInternal ? 9 : 10}px ui-monospace, monospace`;
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = col;
        ctx.fillText(label, midX - tw / 2, s.bias === 1 ? y - 4 : y + 11);
      }

      // 6. EQH / EQL
      if (cfg.showEQHL) {
        for (const eq of smc.eqhls) {
          const x1 = xAxis.convertToPixel(eq.fromIdx);
          const x2 = xAxis.convertToPixel(eq.toIdx);
          const y = yAxis.convertToPixel(eq.price);
          if (x2 < bounding.left || x1 > rightEdge) continue;
          const col = eq.isHigh ? bearColor : bullColor;
          ctx.strokeStyle = col;
          ctx.lineWidth = 1;
          ctx.setLineDash([2, 2]);
          ctx.beginPath();
          ctx.moveTo(x1, y);
          ctx.lineTo(x2, y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.font = '9px sans-serif';
          ctx.fillStyle = col;
          ctx.fillText(eq.isHigh ? '等高点' : '等低点', (x1 + x2) / 2 - 12, eq.isHigh ? y - 3 : y + 10);
        }
      }

      ctx.restore();
      return false;
    },
  });
}

/* ==========================================================================
   Individual Pro Chart Pane Component
   ========================================================================== */

interface PaneProps {
  pane: PaneState;
  isActive: boolean;
  dark: boolean;
  smcConfig: SmcPrefs;
  activeDrawTool: string;
  drawResetSignal: number;
  refreshTick: number;
  savedDrawings: SavedDrawing[];
  costPrice: number | null;
  onFocus: () => void;
  onChangeTf: (tf: ProTf) => void;
  onQuoteUpdate: (paneId: string, q: LiveQuote | null) => void;
  onSmcUpdate: (paneId: string, smc: SmcOutput | null) => void;
  onDrawToolUsed: () => void;
  onPersistDrawings: (secid: string, list: SavedDrawing[]) => void;
}

function ProChartPane({
  pane,
  isActive,
  dark,
  smcConfig,
  activeDrawTool,
  drawResetSignal,
  refreshTick,
  savedDrawings,
  costPrice,
  onFocus,
  onChangeTf,
  onQuoteUpdate,
  onSmcUpdate,
  onDrawToolUsed,
  onPersistDrawings,
}: PaneProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<Chart | null>(null);
  const smcRef = useRef<SmcOutput | null>(null);
  const smcCfgRef = useRef(smcConfig);
  const darkRef = useRef(dark);
  const costRef = useRef(costPrice);
  const decRef = useRef(pane.target.isEtf ? 3 : 2);
  const [quote, setQuote] = useState<LiveQuote | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  smcCfgRef.current = smcConfig;
  darkRef.current = dark;
  costRef.current = costPrice;

  const pushSmcOverlay = useCallback((chart: Chart) => {
    const ext: SmcExtendData = {
      smc: smcRef.current,
      cfg: smcCfgRef.current,
      dark: darkRef.current,
      costPrice: costRef.current,
      decimals: decRef.current,
    };
    const existing = chart.getIndicators({ name: 'SMC' });
    if (existing.length > 0) {
      chart.overrideIndicator({ name: 'SMC', paneId: 'candle_pane', extendData: ext });
    } else {
      chart.createIndicator({ name: 'SMC', paneId: 'candle_pane', extendData: ext }, true);
    }
  }, []);

  // Init KLineChart instance once per pane
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    ensureSmcIndicatorRegistered();

    const chart = init(el, {
      locale: 'zh-CN',
      timezone: 'Asia/Shanghai',
      styles: getThemeStyles(darkRef.current),
    });
    if (!chart) return;
    chartRef.current = chart;

    const ro = new ResizeObserver(() => {
      chart.resize();
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      dispose(el);
      chartRef.current = null;
    };
  }, []);

  // Update theme dynamically
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.setStyles(getThemeStyles(dark));
    pushSmcOverlay(chart);
  }, [dark, pushSmcOverlay]);

  // Load symbol / timeframe / fqt data into chart
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    let alive = true;
    const tfSpec = PRO_TFS.find((t) => t.key === pane.tf) || PRO_TFS[3];

    setLoading(true);
    setErr(null);

    Promise.all([
      fetchLiveQuote(pane.target.secid, pane.target.isEtf),
      fetchKline(pane.target.secid, Number(tfSpec.key), pane.fqt, tfSpec.limit),
    ])
      .then(([q, bars]) => {
        if (!alive || !chartRef.current) return;
        setQuote(q);
        decRef.current = q.decimals;
        onQuoteUpdate(pane.id, q);

        const kdata: KLineData[] = bars.map((b) => ({
          timestamp: klineBarToTimestamp(b),
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
          volume: b.volume,
          turnover: b.amount,
        }));

        const smcBars: SmcBar[] = kdata.map((d) => ({
          timestamp: d.timestamp,
          open: d.open,
          high: d.high,
          low: d.low,
          close: d.close,
          volume: d.volume,
        }));
        const smcOut = computeSmc(smcBars, smcCfgRef.current);
        smcRef.current = smcOut;
        onSmcUpdate(pane.id, smcOut);

        chart.setDataLoader({
          getBars: ({ type, callback }) => {
            if (type === 'init') callback(kdata, false);
            else callback([], false);
          },
        });
        chart.setSymbol({
          ticker: pane.target.code,
          pricePrecision: q.decimals,
          volumePrecision: 0,
        });
        chart.setPeriod(tfSpec.period);

        // Restore saved drawings for this symbol cleanly
        chart.removeOverlay();
        for (const dr of savedDrawings) {
          if (dr.name && Array.isArray(dr.points) && dr.points.length > 0) {
            chart.createOverlay({
              name: dr.name,
              points: dr.points,
              onDrawEnd: () => {
                persistCurrentDrawings();
              },
              onPressedMoveEnd: () => {
                persistCurrentDrawings();
              },
            });
          }
        }

        // Re-apply indicators
        syncIndicators(chart, pane.mainInds, pane.subInds);
        pushSmcOverlay(chart);
        setLoading(false);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setErr(e instanceof Error ? e.message : '数据加载失败');
        setLoading(false);
      });

    const persistCurrentDrawings = () => {
      if (!chartRef.current) return;
      const ovs = chartRef.current.getOverlays();
      const serial: SavedDrawing[] = ovs
        .map((ov) => ({
          name: ov.name,
          points: ov.points.map((pt) => ({
            timestamp: pt.timestamp,
            value: pt.value,
            dataIndex: pt.dataIndex,
          })),
        }))
        .filter((d) => d.points.length > 0);
      onPersistDrawings(pane.target.secid, serial);
    };

    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pane.target.secid, pane.tf, pane.fqt, refreshTick]);

  // Sync main & sub indicators
  const syncIndicators = (chart: Chart, mainInds: string[], subInds: string[]) => {
    const cur = chart.getIndicators();
    const wantMain = new Set([...mainInds, 'SMC']);
    const wantSub = new Set(subInds);
    for (const ind of cur) {
      if (ind.paneId === 'candle_pane' && !wantMain.has(ind.name)) {
        chart.removeIndicator({ paneId: 'candle_pane', name: ind.name });
      }
      if (ind.paneId !== 'candle_pane' && !wantSub.has(ind.name)) {
        chart.removeIndicator({ paneId: ind.paneId, name: ind.name });
      }
    }
    for (const name of mainInds) {
      if (!chart.getIndicators({ paneId: 'candle_pane', name }).length) {
        chart.createIndicator({ name, paneId: 'candle_pane' }, true);
      }
    }
    for (const name of subInds) {
      if (!chart.getIndicators({ name }).length) {
        chart.createIndicator(name, false);
      }
    }
  };

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    syncIndicators(chart, pane.mainInds, pane.subInds);
    pushSmcOverlay(chart);
  }, [pane.mainInds, pane.subInds, pushSmcOverlay]);

  // Recompute SMC when config changes
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const data = chart.getDataList();
    if (data.length >= 15) {
      const smcOut = computeSmc(data, smcConfig);
      smcRef.current = smcOut;
      onSmcUpdate(pane.id, smcOut);
    }
    pushSmcOverlay(chart);
  }, [smcConfig, costPrice, pane.id, onSmcUpdate, pushSmcOverlay]);

  // Activate drawing overlay on the focused pane
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !isActive || !activeDrawTool || activeDrawTool === 'cursor') return;
    const persist = () => {
      if (!chartRef.current) return;
      const serial: SavedDrawing[] = chartRef.current.getOverlays().map((ov) => ({
        name: ov.name,
        points: ov.points.map((pt) => ({ timestamp: pt.timestamp, value: pt.value, dataIndex: pt.dataIndex })),
      }));
      onPersistDrawings(pane.target.secid, serial);
    };
    chart.createOverlay({
      name: activeDrawTool,
      onDrawEnd: () => {
        persist();
        onDrawToolUsed();
      },
      onPressedMoveEnd: () => {
        persist();
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDrawTool, isActive]);

  // Clear drawings trigger
  useEffect(() => {
    if (drawResetSignal === 0 || !isActive || !chartRef.current) return;
    chartRef.current.removeOverlay();
    onPersistDrawings(pane.target.secid, []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawResetSignal]);

  const dec = quote?.decimals ?? (pane.target.isEtf ? 3 : 2);
  const name = quote?.name || pane.target.name;

  return (
    <div className={`pro-pane ${isActive ? 'is-active' : ''}`} onMouseDown={onFocus}>
      <div className="pro-pane-head">
        <div className="pro-pane-title">
          <strong>{name}</strong>
          <span className="mono muted-sm">{pane.target.code}</span>
          {quote && (
            <span className={`mono pro-pane-px ${chgClass(quote.changePct)}`}>
              {quote.price.toFixed(dec)} ({fmtPct(quote.changePct, 2, true)})
            </span>
          )}
          {quote?.source === 'tencent' && <span className="pro-src-tag mono">实时</span>}
        </div>
        <div className="pro-pane-tfs">
          {PRO_TFS.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`pro-mini-tf ${pane.tf === t.key ? 'active' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                onFocus();
                onChangeTf(t.key);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="pro-canvas-box">
        {loading && <div className="pro-canvas-mask mono">加载 K 线中…</div>}
        {err && !loading && <div className="pro-canvas-mask err">{err}</div>}
        <div ref={hostRef} className="pro-canvas-host" />
      </div>
    </div>
  );
}

/* ==========================================================================
   Main Pro Terminal Tab (8th Entry)
   ========================================================================== */

export default function ProChartTab({
  globalSnap,
  initialTarget,
  watchlist,
  darkMode,
  drawingsBySecid,
  costLines,
  smcConfig,
  masterStyle,
  onToggleDark,
  onToggleWatch,
  onSaveDrawings,
  onSetCostLine,
  onUpdateSmcConfig,
  onChangeMasterStyle,
  onOpenSimpleChart,
  onToast,
}: Props) {
  const [layout, setLayout] = useState<LayoutMode>(1);
  const [panes, setPanes] = useState<PaneState[]>(() => {
    const first = initialTarget || watchlist[0] || DEFAULT_PANES_POOL[0];
    return [first, DEFAULT_PANES_POOL[1], DEFAULT_PANES_POOL[2], DEFAULT_PANES_POOL[3]].map((t, i) => ({
      id: `p${i}`,
      target: i === 0 ? first : (watchlist[i] || t),
      tf: '101',
      fqt: 1,
      mainInds: ['MA'],
      subInds: ['VOL', 'MACD'],
    }));
  });
  const [activeId, setActiveId] = useState('p0');
  const [activeDrawTool, setActiveDrawTool] = useState('cursor');
  const [drawResetSignal, setDrawResetSignal] = useState(0);
  const [refreshTick, setRefreshTick] = useState(0);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [sideOpen, setSideOpen] = useState(true);
  const [sideTab, setSideTab] = useState<'smc' | 'masters' | 'watch'>('smc');
  const [smcMenuOpen, setSmcMenuOpen] = useState(false);
  const [indMenuOpen, setIndMenuOpen] = useState(false);
  const [costMenuOpen, setCostMenuOpen] = useState(false);
  const [costInput, setCostInput] = useState('');

  const [quotesMap, setQuotesMap] = useState<Record<string, LiveQuote | null>>({});
  const [smcMap, setSmcMap] = useState<Record<string, SmcOutput | null>>({});

  // Cached fundamental/master bundle per secid for right-rail "大师会诊" tab
  interface MasterBundle {
    dailyBars: KlineBar[];
    weeklyBars: KlineBar[];
    financials: StockFinancial[];
    cashflow: StockCashflowRow[];
    dividends: StockDividendRow[];
    valHistory: ValuationPoint[];
    navInfo: EtfNavInfo | null;
  }
  const masterCacheRef = useRef<Map<string, MasterBundle>>(new Map());
  const [activeBundle, setActiveBundle] = useState<MasterBundle | null>(null);
  const [loadingMaster, setLoadingMaster] = useState(false);

  // Search box
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchCandidate[]>([]);
  const [dropOpen, setDropOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement | null>(null);

  const activePane = panes.find((p) => p.id === activeId) || panes[0];
  const activeQuote = quotesMap[activePane.id] || null;
  const activeSmc = smcMap[activePane.id] || null;
  const activeCost = costLines[activePane.target.secid] ?? null;

  // Lazy-fetch fundamental bundle only when "大师会诊" tab is opened
  useEffect(() => {
    if (!sideOpen || sideTab !== 'masters') return;
    const t = activePane.target;
    const cached = masterCacheRef.current.get(t.secid);
    if (cached) {
      setActiveBundle(cached);
      setLoadingMaster(false);
      return;
    }
    let alive = true;
    setLoadingMaster(true);
    setActiveBundle(null);
    const hasCuratedVal =
      !t.isEtf &&
      globalSnap.stocks.some(
        (s) => s.code === t.code && s.val_series.filter((p) => p.pe !== null && p.pe > 0 && p.pe < 200).length >= 20,
      );

    Promise.all([
      fetchKline(t.secid, 101, 1, 260).catch(() => []),
      fetchKline(t.secid, 102, 1, 260).catch(() => []),
      t.isEtf ? Promise.resolve([]) : fetchStockFinancials(t.code, t.exch).catch(() => []),
      t.isEtf ? Promise.resolve([]) : fetchStockCashflow(t.code, t.exch),
      t.isEtf ? Promise.resolve([]) : fetchStockDividends(t.code, t.exch),
      !t.isEtf && !hasCuratedVal ? fetchZzshareValuationHistory(t.code, t.exch) : Promise.resolve([]),
      t.isEtf ? fetchEtfNavEstimate(t.code) : Promise.resolve(null),
    ]).then(([dBars, wBars, fin, cf, dv, vh, nav]) => {
      if (!alive) return;
      const bundle: MasterBundle = {
        dailyBars: dBars as KlineBar[],
        weeklyBars: wBars as KlineBar[],
        financials: fin as StockFinancial[],
        cashflow: cf as StockCashflowRow[],
        dividends: dv as StockDividendRow[],
        valHistory: vh as ValuationPoint[],
        navInfo: nav as EtfNavInfo | null,
      };
      masterCacheRef.current.set(t.secid, bundle);
      setActiveBundle(bundle);
      setLoadingMaster(false);
    });
    return () => {
      alive = false;
    };
  }, [sideOpen, sideTab, activePane.target, globalSnap.stocks]);

  const activeMasterBundle = useMemo(() => {
    if (!activeQuote || !activeBundle) return null;
    const t = activePane.target;
    const tech = buildTechnicalDiagnosis(activeBundle.dailyBars, activeQuote);
    if (t.isEtf) {
      const idx = matchIndexForEtf(t.code, activeQuote.name || t.name, globalSnap.indices);
      const em = buildEtfMetrics(activeQuote, activeBundle.weeklyBars, activeBundle.dailyBars, activeBundle.navInfo, idx);
      const report = evaluateEtfMasters({
        quote: activeQuote,
        etfMetrics: em,
        matchedIndex: idx,
        techDiag: tech,
        thermometerTemp: globalSnap.thermometer.temperature,
        cn10y: globalSnap.treasury?.cn10y,
        stylePref: masterStyle,
      });
      return { report, deep: null as DeepHealthReport | null, costEval: null };
    }
    const curatedMatch = globalSnap.stocks.find((s) => s.code === t.code) ?? null;
    const live = buildLiveStockAnalysis(activeQuote, activeBundle.financials, activeBundle.weeklyBars, curatedMatch, activeBundle.valHistory);
    const deep = buildDeepHealth({
      quote: activeQuote,
      financials: activeBundle.financials,
      cashflow: activeBundle.cashflow,
      dividends: activeBundle.dividends,
      peBands: live.peBands,
      pbBands: live.pbBands,
      priceBands: live.priceBands,
      pe5yPct: live.pe5yPct,
      pb5yPct: live.pb5yPct,
      cn10y: globalSnap.treasury?.cn10y,
      sectorHint: curatedMatch?.sector || activeQuote.sector,
    });
    const report = evaluateStockMasters({
      quote: activeQuote,
      financials: activeBundle.financials,
      deep,
      annRoe: live.annRoe,
      pe5yPct: live.pe5yPct,
      pb5yPct: live.pb5yPct,
      price5yPct: live.price5yPct,
      techDiag: tech,
      thermometerTemp: globalSnap.thermometer.temperature,
      stylePref: masterStyle,
    });
    const costEval =
      activeCost && activeCost > 0
        ? evaluateCostBasis({
            costPrice: activeCost,
            currentPrice: activeQuote.price,
            anchors: deep.priceAnchors,
            sup60: tech.sup60,
            res60: tech.res60,
            decimals: activeQuote.decimals,
          })
        : null;
    return { report, deep, costEval };
  }, [activeQuote, activeBundle, activePane.target, globalSnap, masterStyle, activeCost]);

  // Sync external initial target
  useEffect(() => {
    if (!initialTarget) return;
    setPanes((prev) =>
      prev.map((p) => (p.id === activeId ? { ...p, target: initialTarget } : p)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTarget?.secid]);

  // Auto-refresh timer (15s optional)
  useEffect(() => {
    if (!autoRefresh) return;
    const t = window.setInterval(() => setRefreshTick((v) => v + 1), 15000);
    return () => window.clearInterval(t);
  }, [autoRefresh]);

  // Esc exits fullscreen / closes popovers
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFullscreen(false);
        setSmcMenuOpen(false);
        setIndMenuOpen(false);
        setCostMenuOpen(false);
        setDropOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Outside click closes search dropdown
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setDropOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  // Debounced search
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setHits([]);
      return;
    }
    let alive = true;
    const t = window.setTimeout(() => {
      searchAShareAndEtf(q).then((res) => {
        if (!alive) return;
        setHits(res);
        setDropOpen(true);
      });
    }, 220);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [query]);

  const updateActivePane = (patch: Partial<PaneState>) => {
    setPanes((prev) => prev.map((p) => (p.id === activeId ? { ...p, ...patch } : p)));
  };

  const toggleMainInd = (name: string) => {
    const has = activePane.mainInds.includes(name);
    updateActivePane({
      mainInds: has ? activePane.mainInds.filter((x) => x !== name) : [...activePane.mainInds, name],
    });
  };

  const toggleSubInd = (name: string) => {
    const has = activePane.subInds.includes(name);
    updateActivePane({
      subInds: has ? activePane.subInds.filter((x) => x !== name) : [...activePane.subInds, name].slice(-3),
    });
  };

  const selectSymbolForActivePane = (item: WatchItem) => {
    updateActivePane({ target: item });
    setQuery('');
    setHits([]);
    setDropOpen(false);
    window.location.hash = `pro/${item.code}`;
  };

  const visiblePanes = panes.slice(0, layout);
  const handleQuoteUpdate = useCallback((paneId: string, q: LiveQuote | null) => {
    setQuotesMap((prev) => ({ ...prev, [paneId]: q }));
  }, []);
  const handleSmcUpdate = useCallback((paneId: string, smc: SmcOutput | null) => {
    setSmcMap((prev) => ({ ...prev, [paneId]: smc }));
  }, []);

  const isWatched = watchlist.some((w) => w.secid === activePane.target.secid);

  return (
    <div className={`pro-terminal ${darkMode ? 'is-dark' : 'is-light'} ${fullscreen ? 'is-fullscreen' : ''}`}>
      {/* Top Workspace Control Bar */}
      <header className="pro-topbar">
        <div className="pro-top-left">
          <div className="pro-search-wrap" ref={searchRef}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (hits[0]) selectSymbolForActivePane(hits[0]);
              }}
            >
              <input
                type="search"
                className="pro-search-input"
                placeholder="搜 A 股 / ETF…"
                value={query}
                onFocus={() => { if (hits.length) setDropOpen(true); }}
                onChange={(e) => setQuery(e.target.value)}
              />
            </form>
            {dropOpen && query.trim() && (
              <div className="search-dropdown">
                {hits.length === 0 && <div className="search-empty muted-sm">未找到匹配标的</div>}
                {hits.map((h) => (
                  <button
                    key={h.secid}
                    type="button"
                    className="search-option"
                    onClick={() => selectSymbolForActivePane({ code: h.code, name: h.name, secid: h.secid, exch: h.exch, isEtf: h.isEtf })}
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

          <select
            className="pro-btn mono"
            value={activePane.fqt}
            onChange={(e) => updateActivePane({ fqt: Number(e.target.value) as 0 | 1 | 2 })}
            aria-label="复权"
          >
            <option value={1}>前复权</option>
            <option value={0}>不复权</option>
            <option value={2}>后复权</option>
          </select>

          {/* Indicator Picker Popover */}
          <div className="pro-pop-wrap">
            <button
              type="button"
              className={`pro-btn ${indMenuOpen ? 'active' : ''}`}
              onClick={() => { setIndMenuOpen((v) => !v); setSmcMenuOpen(false); setCostMenuOpen(false); }}
            >
              指标 ({activePane.mainInds.length + activePane.subInds.length})
            </button>
            {indMenuOpen && (
              <div className="pro-popover">
                <div className="pro-pop-title">主图叠加</div>
                <div className="pro-pop-grid">
                  {MAIN_INDICATORS.map((ind) => (
                    <button
                      key={ind}
                      type="button"
                      className={`pro-chip mono ${activePane.mainInds.includes(ind) ? 'active' : ''}`}
                      onClick={() => toggleMainInd(ind)}
                    >
                      {ind}
                    </button>
                  ))}
                </div>
                <div className="pro-pop-title" style={{ marginTop: 10 }}>副图指标（最多 3 个）</div>
                <div className="pro-pop-grid">
                  {SUB_INDICATORS.map((ind) => (
                    <button
                      key={ind}
                      type="button"
                      className={`pro-chip mono ${activePane.subInds.includes(ind) ? 'active' : ''}`}
                      onClick={() => toggleSubInd(ind)}
                    >
                      {ind}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* SMC Smart Money Concepts Toggle & Config */}
          <div className="pro-pop-wrap">
            <button
              type="button"
              className={`pro-btn ${smcConfig.enabled ? 'is-gold' : ''}`}
              onClick={() => { setSmcMenuOpen((v) => !v); setIndMenuOpen(false); setCostMenuOpen(false); }}
            >
              SMC 聪明钱 {smcConfig.enabled ? '●' : '○'}
            </button>
            {smcMenuOpen && (
              <div className="pro-popover wide">
                <label className="pro-check-row strong">
                  <input
                    type="checkbox"
                    checked={smcConfig.enabled}
                    onChange={(e) => onUpdateSmcConfig({ ...smcConfig, enabled: e.target.checked })}
                  />
                  <span>启用 SMC 聪明钱指标（LuxAlgo 中文版）</span>
                </label>
                <div className="pro-pop-checks">
                  {([
                    ['showSwingStructure', '摆动结构 (BOS / CHoCH)'],
                    ['showSwingOB', '摆动订单块 (OB)'],
                    ['showFVG', '公允价值缺口 (FVG)'],
                    ['showInternalStructure', '内部结构 (BOS / CHoCH)'],
                    ['showInternalOB', '内部订单块'],
                    ['showEQHL', '等高/等低点 (EQH/EQL)'],
                    ['showZones', '溢价 / 均衡 / 折价区'],
                  ] as const).map(([k, lbl]) => (
                    <label key={k} className="pro-check-row">
                      <input
                        type="checkbox"
                        checked={Boolean(smcConfig[k])}
                        disabled={!smcConfig.enabled}
                        onChange={(e) => onUpdateSmcConfig({ ...smcConfig, [k]: e.target.checked })}
                      />
                      <span>{lbl}</span>
                    </label>
                  ))}
                </div>
                <div className="pro-pop-row">
                  <span>摆动周期</span>
                  <div className="pro-pop-grid">
                    {[20, 35, 50].map((len) => (
                      <button
                        key={len}
                        type="button"
                        className={`pro-chip mono ${smcConfig.swingLength === len ? 'active' : ''}`}
                        onClick={() => onUpdateSmcConfig({ ...smcConfig, swingLength: len })}
                      >
                        {len}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="pro-pop-credit">
                  移植自 LuxAlgo Smart Money Concepts（CC BY-NC-SA 4.0）
                </p>
              </div>
            )}
          </div>

          {/* Personal Cost Line Popover */}
          <div className="pro-pop-wrap">
            <button
              type="button"
              className={`pro-btn ${activeCost !== null ? 'active' : ''}`}
              onClick={() => {
                setCostInput(activeCost !== null ? String(activeCost) : '');
                setCostMenuOpen((v) => !v);
                setSmcMenuOpen(false);
                setIndMenuOpen(false);
              }}
            >
              成本线{activeCost !== null ? ` ¥${activeCost}` : ''}
            </button>
            {costMenuOpen && (
              <div className="pro-popover">
                <div className="pro-pop-title">{activePane.target.name} · 个人持仓成本线</div>
                <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                  <input
                    type="number"
                    step="0.001"
                    className="pro-search-input"
                    style={{ width: 120 }}
                    placeholder="输入成本价"
                    value={costInput}
                    onChange={(e) => setCostInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="pro-btn is-gold"
                    onClick={() => {
                      const val = Number(costInput);
                      if (Number.isFinite(val) && val > 0) {
                        onSetCostLine(activePane.target.secid, val);
                        onToast(`已标注成本线 ¥${val}`);
                      }
                      setCostMenuOpen(false);
                    }}
                  >
                    保存
                  </button>
                </div>
                {activeCost !== null && (
                  <button
                    type="button"
                    className="pro-chip"
                    style={{ marginTop: 8, width: '100%' }}
                    onClick={() => {
                      onSetCostLine(activePane.target.secid, null);
                      setCostMenuOpen(false);
                      onToast('已清除成本线');
                    }}
                  >
                    清除成本线
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="pro-top-right">
          {/* Layout 1 / 2 / 4 */}
          <div className="pro-seg">
            {([1, 2, 4] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={`pro-seg-btn mono ${layout === m ? 'active' : ''}`}
                onClick={() => setLayout(m)}
                title={`${m} 图分屏`}
              >
                {m === 1 ? '单图' : m === 2 ? '双图' : '四图'}
              </button>
            ))}
          </div>

          <button
            type="button"
            className={`pro-btn ${autoRefresh ? 'is-gold' : ''}`}
            onClick={() => setAutoRefresh((v) => !v)}
            title="盘中每 15 秒自动刷新"
          >
            {autoRefresh ? '15s刷新开' : '自动刷新'}
          </button>
          <button type="button" className="pro-btn" onClick={() => setRefreshTick((v) => v + 1)}>
            刷新
          </button>
          <button
            type="button"
            className="pro-btn"
            onClick={() => onToggleWatch(activePane.target)}
          >
            {isWatched ? '已自选' : '加自选'}
          </button>
          <button type="button" className="pro-btn" onClick={onToggleDark}>
            {darkMode ? '浅色' : '深色'}
          </button>
          <button type="button" className="pro-btn" onClick={() => setSideOpen((v) => !v)}>
            {sideOpen ? '隐侧栏' : '显侧栏'}
          </button>
          <button type="button" className="pro-btn" onClick={() => setFullscreen((v) => !v)}>
            {fullscreen ? '退出全屏' : '全屏'}
          </button>
        </div>
      </header>

      {/* Main Pro Body: Left Drawing Rail + Center Chart Grid + Right SMC/Watchlist Panel */}
      <div className={`pro-body ${sideOpen ? 'with-side' : ''}`}>
        {/* Left Drawing Toolbar */}
        <aside className="pro-draw-rail" aria-label="画线工具栏">
          {DRAW_TOOLS.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`draw-btn ${activeDrawTool === t.key ? 'active' : ''}`}
              title={t.title}
              onClick={() => setActiveDrawTool(t.key)}
            >
              {t.label}
            </button>
          ))}
          <button
            type="button"
            className="draw-btn is-danger"
            title="清除当前标的画线"
            onClick={() => {
              setDrawResetSignal((v) => v + 1);
              onToast('已清除当前标的画线');
            }}
          >
            清空
          </button>
        </aside>

        {/* Center Multi-Chart Grid */}
        <div className={`pro-grid layout-${layout}`}>
          {visiblePanes.map((p) => (
            <ProChartPane
              key={p.id}
              pane={p}
              isActive={p.id === activeId}
              dark={darkMode}
              smcConfig={smcConfig}
              activeDrawTool={activeDrawTool}
              drawResetSignal={drawResetSignal}
              refreshTick={refreshTick}
              savedDrawings={drawingsBySecid[p.target.secid] || []}
              costPrice={costLines[p.target.secid] ?? null}
              onFocus={() => setActiveId(p.id)}
              onChangeTf={(tf) => setPanes((prev) => prev.map((x) => (x.id === p.id ? { ...x, tf } : x)))}
              onQuoteUpdate={handleQuoteUpdate}
              onSmcUpdate={handleSmcUpdate}
              onDrawToolUsed={() => setActiveDrawTool('cursor')}
              onPersistDrawings={onSaveDrawings}
            />
          ))}
        </div>

        {/* Right Panel: SMC Plain Interpretation + Watchlist */}
        {sideOpen && (
          <aside className="pro-side-panel">
            <div className="pro-side-tabs">
              <button type="button" className={sideTab === 'smc' ? 'active' : ''} onClick={() => setSideTab('smc')}>
                SMC 解读
              </button>
              <button type="button" className={sideTab === 'masters' ? 'active' : ''} onClick={() => setSideTab('masters')}>
                大师会诊
              </button>
              <button type="button" className={sideTab === 'watch' ? 'active' : ''} onClick={() => setSideTab('watch')}>
                自选 ({watchlist.length})
              </button>
            </div>

            {sideTab === 'masters' ? (
              <div className="pro-smc-panel pro-masters-panel">
                <div className="pro-smc-head">
                  <strong>{activeQuote?.name || activePane.target.name}</strong>
                  <span className="mono muted-sm">{activePane.target.code}</span>
                </div>

                <div className="pro-style-row">
                  {MASTER_STYLES.map((st) => (
                    <button
                      key={st.key}
                      type="button"
                      className={`pro-chip ${masterStyle === st.key ? 'active' : ''}`}
                      onClick={() => onChangeMasterStyle(st.key)}
                    >
                      {st.short}
                    </button>
                  ))}
                </div>

                {loadingMaster && <div className="muted-sm">正在抓取 F10 财报、现金流与分红…</div>}
                {!loadingMaster && activeMasterBundle ? (
                  <>
                    <div className={`pro-smc-bias tone-${activeMasterBundle.report.verdictTone}`}>
                      <span>综合 {activeMasterBundle.report.compositeScore} 分</span>
                      <strong>{activeMasterBundle.report.verdictLabel}</strong>
                    </div>

                    {activeMasterBundle.report.dcaMultiple && (
                      <div className="pro-smc-kv">
                        <span>定投节奏</span>
                        <strong className="mono">{activeMasterBundle.report.dcaMultiple}</strong>
                      </div>
                    )}

                    {activeMasterBundle.deep && (activeMasterBundle.deep.dangerCount > 0 || activeMasterBundle.deep.warnCount > 0) && (
                      <div className={`pro-flag-strip ${activeMasterBundle.deep.dangerCount > 0 ? 'is-danger' : 'is-warn'}`}>
                        财务排雷：红牌 {activeMasterBundle.deep.dangerCount} · 提醒 {activeMasterBundle.deep.warnCount}
                      </div>
                    )}

                    {activeMasterBundle.costEval && (
                      <div className="pro-cost-mini mono">
                        成本 ¥{activeMasterBundle.costEval.costPrice.toFixed(activeQuote?.decimals ?? 2)} · 盈亏{' '}
                        <span className={chgClass(activeMasterBundle.costEval.pnlPct)}>
                          {fmtPct(activeMasterBundle.costEval.pnlPct, 1, true)}
                        </span>
                        {activeMasterBundle.costEval.marginVsFairPct !== null && (
                          <> · 距中枢 {activeMasterBundle.costEval.marginVsFairPct >= 0 ? '折价' : '溢价'}{Math.abs(activeMasterBundle.costEval.marginVsFairPct * 100).toFixed(0)}%</>
                        )}
                      </div>
                    )}

                    <p className="pro-master-plan">{activeMasterBundle.report.actionPlan}</p>

                    <div className="pro-master-list">
                      {activeMasterBundle.report.verdicts.map((v) => (
                        <div key={v.id} className="pro-master-row">
                          <div className="pro-master-row-top">
                            <strong>{v.name}</strong>
                            <span className={`verdict-pill mini tone-${v.tone}`}>
                              {v.badge} {v.score}
                            </span>
                          </div>
                          <p>{v.comment}</p>
                        </div>
                      ))}
                    </div>

                    <button
                      type="button"
                      className="pro-jump-btn"
                      onClick={() => onOpenSimpleChart(activePane.target)}
                    >
                      去「看盘」看完整杜邦/分红/财报 →
                    </button>
                  </>
                ) : !loadingMaster ? (
                  <div className="muted-sm">等待报价加载完成后生成实时会诊。</div>
                ) : null}
              </div>
            ) : sideTab === 'smc' ? (
              <div className="pro-smc-panel">
                <div className="pro-smc-head">
                  <strong>{activeQuote?.name || activePane.target.name}</strong>
                  <span className="mono muted-sm">{activePane.target.code}</span>
                </div>

                {activeSmc ? (
                  <>
                    <div className={`pro-smc-bias tone-${activeSmc.plainSummary.swingBiasTone}`}>
                      <span>大级别结构</span>
                      <strong>{activeSmc.plainSummary.swingBias}</strong>
                    </div>

                    <div className="pro-smc-kv">
                      <span>最新事件</span>
                      <strong>{activeSmc.plainSummary.latestEvent}</strong>
                    </div>
                    <div className="pro-smc-kv">
                      <span>当前区间</span>
                      <strong>{activeSmc.plainSummary.zoneLabel}</strong>
                    </div>
                    <div className="pro-smc-kv">
                      <span>下方看涨 OB</span>
                      <strong className="mono">{activeSmc.plainSummary.nearestBullOB || '暂无未失效'}</strong>
                    </div>
                    <div className="pro-smc-kv">
                      <span>上方看跌 OB</span>
                      <strong className="mono">{activeSmc.plainSummary.nearestBearOB || '暂无未失效'}</strong>
                    </div>
                    <div className="pro-smc-kv">
                      <span>未回补 FVG</span>
                      <strong className="mono">
                        {activeSmc.plainSummary.activeFvgCount} 个
                        {activeSmc.plainSummary.nearestFvg ? ` · ${activeSmc.plainSummary.nearestFvg}` : ''}
                      </strong>
                    </div>

                    <ul className="pro-smc-notes">
                      {activeSmc.plainSummary.plainNotes.map((n, i) => (
                        <li key={i}>{n}</li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <div className="muted-sm">正在分析 SMC 聪明钱结构…</div>
                )}

                <div className="pro-smc-gloss">
                  <strong>SMC 速懂词典</strong>
                  <p><b>BOS</b>：顺势突破前高/前低，延续原趋势。</p>
                  <p><b>CHoCH</b>：反向跌破/突破关键位，警惕趋势反转。</p>
                  <p><b>OB 订单块</b>：机构大资金启动前的最后一根反向 K 线区。</p>
                  <p><b>FVG 缺口</b>：急涨急跌留下的价格真空区，常被回测。</p>
                </div>

                <button
                  type="button"
                  className="pro-jump-btn"
                  onClick={() => onOpenSimpleChart(activePane.target)}
                >
                  去「看盘」看完整财报与体检 →
                </button>
              </div>
            ) : (
              <div className="pro-watch-list">
                {watchlist.map((w) => (
                  <button
                    key={w.secid}
                    type="button"
                    className={`watch-row ${activePane.target.secid === w.secid ? 'active' : ''}`}
                    onClick={() => selectSymbolForActivePane(w)}
                  >
                    <span className="watch-row-name">
                      <strong>{w.name}</strong>
                      <small className="mono muted-sm">{w.code}</small>
                    </span>
                    <span className={`search-type ${w.isEtf ? 'is-etf' : ''}`}>{w.isEtf ? 'ETF' : w.exch}</span>
                  </button>
                ))}
              </div>
            )}
          </aside>
        )}
      </div>

      <footer className="pro-footer mono">
        <span>引擎：KLineChart v10（Apache 2.0）+ SMC 聪明钱（移植自 LuxAlgo，CC BY-NC-SA 4.0）</span>
        <span>数据源：腾讯财经实时主源 + 东方财富备源（纯浏览器直连 · 仅供学习参考，不构成投资建议）</span>
      </footer>
    </div>
  );
}
