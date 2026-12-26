import React, { useMemo, useState } from 'react';

export type SankeyTone = 'ink' | 'muted' | 'profit' | 'loss' | 'accent';

export interface SankeyNodeData {
  id: string;
  label: string;
  value: number; // 亿元 (magnitude >= 0)
  column: 0 | 1 | 2 | 3;
  tone: SankeyTone;
  subLabel?: string;
}

export interface SankeyLinkData {
  source: string;
  target: string;
  value: number; // 亿元 (> 0)
  tone: SankeyTone;
}

export interface WaterfallStepData {
  label: string;
  value: number; // 亿元 (signed delta, or absolute value when isTotal = true)
  isTotal?: boolean;
  note?: string;
}

export interface IncomeSankeySvgProps {
  periodLabel: string;
  useWaterfallFallback: boolean;
  revenue: number | null;
  grossProfit?: number | null;
  netProfit?: number | null;
  nodes?: SankeyNodeData[];
  links?: SankeyLinkData[];
  waterfall?: WaterfallStepData[];
  fallbackReason?: string;
  emptyText?: string;
}

const NODE_COLORS: Record<SankeyTone, string> = {
  ink: '#141413',
  muted: '#767168',
  profit: '#8C2D19',
  loss: '#1B6B4F',
  accent: '#5A554C',
};

const LINK_COLORS: Record<SankeyTone, string> = {
  ink: 'rgba(20, 20, 19, 0.24)',
  muted: 'rgba(118, 113, 104, 0.22)',
  profit: 'rgba(140, 45, 25, 0.28)',
  loss: 'rgba(27, 107, 79, 0.26)',
  accent: 'rgba(90, 85, 76, 0.22)',
};

const LINK_COLORS_ACTIVE: Record<SankeyTone, string> = {
  ink: 'rgba(20, 20, 19, 0.48)',
  muted: 'rgba(118, 113, 104, 0.46)',
  profit: 'rgba(140, 45, 25, 0.56)',
  loss: 'rgba(27, 107, 79, 0.52)',
  accent: 'rgba(90, 85, 76, 0.46)',
};

function fmtYiShort(v: number): string {
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (abs >= 10000) return `${sign}${(abs / 10000).toFixed(2)}万亿`;
  if (abs >= 100) return `${sign}${abs.toFixed(0)}亿`;
  if (abs >= 10) return `${sign}${abs.toFixed(1)}亿`;
  return `${sign}${abs.toFixed(2)}亿`;
}

function fmtShare(v: number, rev: number | null): string {
  if (!rev || rev <= 0 || !Number.isFinite(v)) return '';
  return `${((v / rev) * 100).toFixed(1)}%`;
}

function WaterfallView({
  periodLabel,
  steps,
  revenue,
  fallbackReason,
}: {
  periodLabel: string;
  steps: WaterfallStepData[];
  revenue: number | null;
  fallbackReason?: string;
}) {
  const computed = useMemo(() => {
    let running = 0;
    const rows = steps.map((step) => {
      if (step.isTotal) {
        running = step.value;
        return {
          ...step,
          start: Math.min(0, step.value),
          end: Math.max(0, step.value),
          running,
        };
      }
      const next = running + step.value;
      const start = Math.min(running, next);
      const end = Math.max(running, next);
      running = next;
      return { ...step, start, end, running };
    });
    const minVal = Math.min(0, ...rows.map((r) => Math.min(r.start, r.end, r.value)));
    const maxVal = Math.max(1, ...rows.map((r) => Math.max(r.start, r.end, r.value)));
    const span = Math.max(1, maxVal - minVal);
    return { rows, minVal, maxVal, span };
  }, [steps]);

  const zeroPct = ((0 - computed.minVal) / computed.span) * 100;

  return (
    <div className="fin-waterfall" role="img" aria-label={`${periodLabel} 利润瀑布图`}>
      <div className="fin-wf-head">
        <div>
          <span className="eyebrow">PROFIT WATERFALL · {periodLabel}</span>
          <p className="fin-wf-note">
            {fallbackReason || '本期存在负毛利或亏损项，自动切换为水平瀑布图，避免负宽 Sankey 破图。'}
          </p>
        </div>
        <div className="fin-wf-legend mono">
          <span><i style={{ background: '#141413' }} />总额/营收</span>
          <span><i style={{ background: '#8C2D19' }} />正项/净利</span>
          <span><i style={{ background: '#1B6B4F' }} />扣减/亏损</span>
        </div>
      </div>

      <div className="fin-wf-rows">
        {computed.rows.map((row, idx) => {
          const leftPct = ((row.start - computed.minVal) / computed.span) * 100;
          const widthPct = Math.max(0.8, ((row.end - row.start) / computed.span) * 100);
          const isNeg = row.value < 0;
          const barColor = row.isTotal
            ? isNeg
              ? '#1B6B4F'
              : idx === 0
                ? '#141413'
                : '#8C2D19'
            : isNeg
              ? '#1B6B4F'
              : '#8C2D19';
          const share = fmtShare(row.value, revenue);

          return (
            <div key={`${row.label}-${idx}`} className={`fin-wf-row ${row.isTotal ? 'is-total' : ''}`}>
              <div className="fin-wf-label">
                <span>{row.label}</span>
                {row.note && <small>{row.note}</small>}
              </div>
              <div className="fin-wf-track">
                <span className="fin-wf-zero" style={{ left: `${zeroPct}%` }} aria-hidden="true" />
                <span
                  className="fin-wf-bar"
                  style={{
                    left: `${leftPct}%`,
                    width: `${widthPct}%`,
                    background: barColor,
                  }}
                />
              </div>
              <div className={`fin-wf-val mono ${isNeg ? 'is-loss' : row.isTotal && idx > 0 ? 'is-profit' : ''}`}>
                <strong>{row.isTotal ? fmtYiShort(row.value) : `${row.value >= 0 ? '+' : ''}${fmtYiShort(row.value)}`}</strong>
                {share && <small>{share}</small>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function IncomeSankeySvg({
  periodLabel,
  useWaterfallFallback,
  revenue,
  nodes = [],
  links = [],
  waterfall = [],
  fallbackReason,
  emptyText = '本期利润表数据暂不完整，无法绘制利润去向图。',
}: IncomeSankeySvgProps) {
  const [hoverNodeId, setHoverNodeId] = useState<string | null>(null);

  const validLinks = useMemo(
    () => links.filter((l) => Number.isFinite(l.value) && l.value > 0),
    [links],
  );
  const validNodes = useMemo(
    () => nodes.filter((n) => Number.isFinite(n.value) && n.value > 0),
    [nodes],
  );

  const layout = useMemo(() => {
    if (useWaterfallFallback || validNodes.length < 2 || validLinks.length < 1) return null;

    const W = 780;
    const H = 336;
    const padL = 128;
    const padR = 148;
    const padT = 26;
    const padB = 26;
    const nodeW = 14;
    const gap = 14;
    const innerH = H - padT - padB;

    const cols = Array.from(new Set(validNodes.map((n) => n.column))).sort((a, b) => a - b);
    if (cols.length < 2) return null;

    const colSpanW = W - padL - padR - nodeW;
    const colX = new Map<number, number>();
    cols.forEach((c, idx) => {
      const ratio = cols.length === 1 ? 0 : idx / (cols.length - 1);
      colX.set(c, padL + ratio * colSpanW);
    });

    // Global scale anchored to the largest column total (including vertical gaps)
    const colTotals = cols.map((c) => {
      const list = validNodes.filter((n) => n.column === c);
      return {
        sum: list.reduce((s, n) => s + n.value, 0),
        gaps: Math.max(0, list.length - 1) * gap,
      };
    });
    const maxSum = Math.max(
      1,
      ...colTotals.map((t) => t.sum),
    );
    const maxGaps = Math.max(...colTotals.map((t) => t.gaps));
    const usableH = Math.max(96, innerH - maxGaps);
    const scale = usableH / maxSum;

    interface PlacedNode extends SankeyNodeData {
      x: number;
      y: number;
      h: number;
      inOffset: number;
      outOffset: number;
    }

    const placedMap = new Map<string, PlacedNode>();
    const placedList: PlacedNode[] = [];

    for (const c of cols) {
      const list = validNodes.filter((n) => n.column === c);
      const rawHeights = list.map((n) => Math.max(6, n.value * scale));
      const totalRawH = rawHeights.reduce((a, b) => a + b, 0) + Math.max(0, list.length - 1) * gap;
      // If minimum clamping pushed total height past innerH, gently shrink proportionally
      const shrink = totalRawH > innerH ? (innerH - Math.max(0, list.length - 1) * gap) / Math.max(1, rawHeights.reduce((a, b) => a + b, 0)) : 1;
      const finalHeights = rawHeights.map((h) => Math.max(4, h * shrink));
      const blockH = finalHeights.reduce((a, b) => a + b, 0) + Math.max(0, list.length - 1) * gap;
      let y = padT + (innerH - blockH) / 2;
      const x = colX.get(c) ?? padL;

      list.forEach((n, idx) => {
        const h = finalHeights[idx];
        const pn: PlacedNode = { ...n, x, y, h, inOffset: 0, outOffset: 0 };
        placedMap.set(n.id, pn);
        placedList.push(pn);
        y += h + gap;
      });
    }

    // Outgoing & incoming sums for safe clamping inside node height
    const outSum = new Map<string, number>();
    const inSum = new Map<string, number>();
    for (const l of validLinks) {
      if (!placedMap.has(l.source) || !placedMap.has(l.target)) continue;
      outSum.set(l.source, (outSum.get(l.source) ?? 0) + l.value);
      inSum.set(l.target, (inSum.get(l.target) ?? 0) + l.value);
    }

    const ribbons = validLinks
      .filter((l) => placedMap.has(l.source) && placedMap.has(l.target))
      .map((l, idx) => {
        const s = placedMap.get(l.source)!;
        const t = placedMap.get(l.target)!;
        const sH = (l.value / Math.max(l.value, outSum.get(s.id) ?? l.value)) * s.h;
        const tH = (l.value / Math.max(l.value, inSum.get(t.id) ?? l.value)) * t.h;

        const sy0 = s.y + s.outOffset;
        const sy1 = sy0 + sH;
        s.outOffset += sH;

        const ty0 = t.y + t.inOffset;
        const ty1 = ty0 + tH;
        t.inOffset += tH;

        const sx = s.x + nodeW;
        const tx = t.x;
        const mid = (sx + tx) / 2;
        const path = [
          `M ${sx.toFixed(1)} ${sy0.toFixed(1)}`,
          `C ${mid.toFixed(1)} ${sy0.toFixed(1)}, ${mid.toFixed(1)} ${ty0.toFixed(1)}, ${tx.toFixed(1)} ${ty0.toFixed(1)}`,
          `L ${tx.toFixed(1)} ${ty1.toFixed(1)}`,
          `C ${mid.toFixed(1)} ${ty1.toFixed(1)}, ${mid.toFixed(1)} ${sy1.toFixed(1)}, ${sx.toFixed(1)} ${sy1.toFixed(1)}`,
          'Z',
        ].join(' ');

        return {
          key: `${l.source}-${l.target}-${idx}`,
          source: l.source,
          target: l.target,
          value: l.value,
          tone: l.tone,
          path,
        };
      });

    return { W, H, nodeW, cols, placedList, ribbons };
  }, [useWaterfallFallback, validNodes, validLinks]);

  if (useWaterfallFallback) {
    if (waterfall.length > 0) {
      return (
        <WaterfallView
          periodLabel={periodLabel}
          steps={waterfall}
          revenue={revenue}
          fallbackReason={fallbackReason}
        />
      );
    }
    return <div className="fin-wf-empty muted-sm">{emptyText}</div>;
  }

  if (!layout) {
    if (waterfall.length > 0) {
      return (
        <WaterfallView
          periodLabel={periodLabel}
          steps={waterfall}
          revenue={revenue}
          fallbackReason={fallbackReason}
        />
      );
    }
    return <div className="fin-wf-empty muted-sm">{emptyText}</div>;
  }

  const maxCol = layout.cols[layout.cols.length - 1];
  const minCol = layout.cols[0];

  return (
    <div className="fin-sankey-wrap">
      <div className="fin-sankey-head">
        <div>
          <span className="eyebrow">INCOME FLOW SANKEY · {periodLabel}</span>
          <p className="fin-sankey-sub">
            从左至右拆解每一百元营收的去向；悬停节点可高亮相关资金流。
          </p>
        </div>
        <div className="fin-wf-legend mono">
          <span><i style={{ background: '#141413' }} />营收/毛利</span>
          <span><i style={{ background: '#767168' }} />成本/费用/税金</span>
          <span><i style={{ background: '#8C2D19' }} />归母净利</span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${layout.W} ${layout.H}`}
        className="fin-sankey-svg"
        role="img"
        aria-label={`${periodLabel} 利润去向桑基图`}
        onMouseLeave={() => setHoverNodeId(null)}
      >
        {/* Flow ribbons */}
        {layout.ribbons.map((rb) => {
          const active =
            hoverNodeId !== null && (rb.source === hoverNodeId || rb.target === hoverNodeId);
          const dimmed = hoverNodeId !== null && !active;
          return (
            <path
              key={rb.key}
              d={rb.path}
              fill={active ? LINK_COLORS_ACTIVE[rb.tone] : LINK_COLORS[rb.tone]}
              opacity={dimmed ? 0.3 : 1}
              className="fin-sankey-link"
            >
              <title>{`${rb.value.toFixed(2)} 亿元 (${fmtShare(rb.value, revenue)})`}</title>
            </path>
          );
        })}

        {/* Nodes & Labels */}
        {layout.placedList.map((n) => {
          const isLeft = n.column === minCol;
          const isRight = n.column === maxCol;
          const labelX = isLeft ? n.x - 10 : n.x + layout.nodeW + 10;
          const anchor = isLeft ? 'end' : 'start';
          const midY = n.y + n.h / 2;
          const active = hoverNodeId === n.id;
          const share = fmtShare(n.value, revenue);

          // For middle columns with tall neighbor overlap risk, keep labels clean right-aligned unless right edge
          const labelTextX = !isLeft && !isRight ? n.x + layout.nodeW + 8 : labelX;
          const labelAnchor = !isLeft && !isRight ? 'start' : anchor;

          return (
            <g
              key={n.id}
              className="fin-sankey-node"
              onMouseEnter={() => setHoverNodeId(n.id)}
              onClick={() => setHoverNodeId((prev) => (prev === n.id ? null : n.id))}
              style={{ cursor: 'pointer' }}
            >
              <rect
                x={n.x}
                y={n.y}
                width={layout.nodeW}
                height={n.h}
                rx="1"
                fill={NODE_COLORS[n.tone]}
                stroke={active ? '#141413' : 'none'}
                strokeWidth={active ? 1.5 : 0}
              />
              <text
                x={labelTextX}
                y={midY - 3}
                textAnchor={labelAnchor}
                fontSize="11.5"
                fontWeight={n.tone === 'profit' || isLeft ? '700' : '600'}
                fill="#141413"
              >
                {n.label}
              </text>
              <text
                x={labelTextX}
                y={midY + 11}
                textAnchor={labelAnchor}
                fontSize="10.2"
                fill={n.tone === 'profit' ? '#8C2D19' : n.tone === 'loss' ? '#1B6B4F' : '#767168'}
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {fmtYiShort(n.value)}
                {share ? ` · ${share}` : ''}
              </text>
            </g>
          );
        })}
      </svg>

      {/* Mobile-friendly crisp ledger fallback summary (shown on narrow screens via CSS or complement) */}
      <div className="fin-sankey-mobile-list">
        {layout.placedList.map((n) => (
          <div key={`m-${n.id}`} className="fin-sankey-mobile-row">
            <span className="fin-sankey-m-dot" style={{ background: NODE_COLORS[n.tone] }} />
            <span className="fin-sankey-m-label">{n.label}</span>
            <strong className="mono">{fmtYiShort(n.value)}</strong>
            <span className="mono muted-sm">{fmtShare(n.value, revenue) || '—'}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
