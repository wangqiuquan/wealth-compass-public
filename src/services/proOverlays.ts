import {
  registerOverlay,
  type KLineData,
  type Coordinate,
  type OverlayFigure,
  type OverlayTemplate,
  type Point,
} from 'klinecharts';

export function heikinAshi(rows: KLineData[], previous?: KLineData) {
  return rows.map((bar) => {
    const close = (bar.open + bar.high + bar.low + bar.close) / 4;
    const open: number = previous ? (previous.open + previous.close) / 2 : (bar.open + bar.close) / 2;
    previous = { ...bar, open, close, high: Math.max(open, close, bar.high), low: Math.min(open, close, bar.low) };
    return previous;
  });
}

export function positionSize(capital: number, risk: number, entry: number, stop: number) {
  const gap = Math.abs(entry - stop);
  if (!(capital > 0 && risk > 0 && risk <= 100 && entry > 0 && stop > 0 && gap > 0)) return null;
  const lots = Math.floor(Math.min(capital / entry, (capital * risk) / 100 / gap) / 100);
  return { shares: lots * 100, percent: ((lots * 100 * entry) / capital) * 100 };
}

const line = (...coordinates: Coordinate[]): OverlayFigure => ({ type: 'line', attrs: { coordinates } });
function box(a: Coordinate, b: Coordinate, color: string): OverlayFigure {
  return {
    type: 'rect',
    attrs: {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      width: Math.abs(a.x - b.x),
      height: Math.abs(a.y - b.y),
    },
    styles: { style: 'fill', color },
  };
}
function label(x: number, y: number, text: string, backgroundColor = '#37485d'): OverlayFigure {
  return {
    type: 'text',
    attrs: { x, y, text, baseline: 'middle' },
    styles: {
      color: '#fff',
      size: 12,
      backgroundColor,
      borderRadius: 0,
      paddingLeft: 5,
      paddingRight: 5,
      paddingTop: 3,
      paddingBottom: 3,
    },
  };
}
const pct = (n: number, base: number) =>
  Math.abs(base) < 1e-8 ? '—' : ((n / Math.abs(base)) * 100).toFixed(2) + '%';
const timeOf = ({ timestamp, dataIndex }: Partial<Point>) => ({ timestamp, dataIndex });

function position(direction: number): OverlayTemplate {
  return {
    name: direction === 1 ? 'longPosition' : 'shortPosition',
    totalStep: 2,
    needDefaultPointFigure: true,
    performEventMoveForDrawing({ points, performPoint: p }) {
      if (p.value == null || !Number.isFinite(p.value) || p.dataIndex == null) return;
      const price = p.value;
      const delta = Math.max(Math.abs(price) * 0.012, 0.001) * direction;
      points[1] = { ...p, value: price + delta * 2 };
      points[2] = { ...p, value: price - delta };
      points[3] = { dataIndex: p.dataIndex + 26, value: price };
    },
    performEventPressedMove({ points, performPointIndex: i }) {
      const [entry, target, stop, end] = points;
      if (!entry || !target || !stop || !end) return;
      if (entry.value == null || target.value == null || stop.value == null) return;
      // v10 has already moved the dragged point. Keep the opposite handles independent.
      if (i === 0) Object.assign(entry, timeOf(target));
      if (i === 3 && entry.dataIndex != null && end.dataIndex != null && end.dataIndex <= entry.dataIndex)
        Object.assign(end, { dataIndex: entry.dataIndex + 1, timestamp: undefined });
      Object.assign(target, timeOf(entry));
      Object.assign(stop, timeOf(entry));
      const eps = 1e-6;
      if (i === 0)
        entry.value =
          direction *
          Math.max(
            stop.value * direction + eps,
            Math.min(target.value * direction - eps, entry.value * direction),
          );
      target.value = direction * Math.max(entry.value * direction + eps, target.value * direction);
      stop.value = direction * Math.min(entry.value * direction - eps, stop.value * direction);
      end.value = entry.value;
    },
    createPointFigures({ chart, coordinates, overlay, bounding }) {
      const [a, b, c, d] = coordinates;
      if (!a || !b || !c || !d) return [];
      const [price, tp, sl] = overlay.points.map((p) => p?.value);
      if (price == null || tp == null || sl == null || !Number.isFinite(price) || !Number.isFinite(tp) || !Number.isFinite(sl)) {
        return [];
      }
      const gain = Math.abs(tp - price),
        loss = Math.abs(sl - price);
      const dec = chart.getSymbol()?.pricePrecision ?? 2;
      const x = Math.max(1, Math.min(a.x + 8, bounding.width - 185));
      const level = (p: Coordinate) => line(p, { x: d.x, y: p.y });
      return [
        box(b, d, 'rgba(20,160,116,.25)'),
        box(c, d, 'rgba(209,67,58,.24)'),
        level(b),
        level(c),
        level(a),
        label(
          x,
          Math.min(bounding.height - 11, Math.max(11, b.y - direction * 11)),
          '目标 ' + tp.toFixed(dec) + '   +' + pct(gain, price),
          '#12644d',
        ),
        label(
          x,
          Math.min(bounding.height - 11, Math.max(11, c.y + direction * 11)),
          '止损 ' + sl.toFixed(dec) + '   −' + pct(loss, price),
          '#992f24',
        ),
        label(
          x,
          a.y,
          (direction === 1 ? '多 ' : '空 ') +
            price.toFixed(dec) +
            '   R:R ' +
            (loss ? (gain / loss).toFixed(2) : '—'),
        ),
      ];
    },
  };
}

let ready = false;
export function registerProOverlays() {
  if (ready) return;
  ready = true;
  registerOverlay(position(1));
  registerOverlay(position(-1));
  for (const name of ['measure', 'rect', 'noteArrow', 'noteText', 'priceAlert']) {
    registerOverlay<{ text?: string; direction?: string }>({
      name,
      totalStep: ['noteText', 'priceAlert'].includes(name) ? 2 : 3,
      needDefaultPointFigure: true,
      createPointFigures({ coordinates: [a, b], overlay, chart, bounding, xAxis }) {
        if (!a) return [];
        const [p, q] = overlay.points;
        const dec = chart.getSymbol()?.pricePrecision ?? 2;
        const text = overlay.extendData?.text || '双击编辑';
        const color = overlay.styles?.line?.color ?? '#405977';
        if (name === 'priceAlert') {
          if (p?.value == null || !Number.isFinite(p.value)) return [];
          return [
            line({ x: 0, y: a.y }, { x: bounding.width, y: a.y }),
            label(
              4,
              a.y,
              (overlay.extendData?.direction === 'down' ? '下穿 ' : '上穿 ') + p.value.toFixed(dec),
              color,
            ),
          ];
        }
        if (name === 'noteText') return [label(a.x, a.y, text, color)];
        if (!b) return [];
        if (name === 'noteArrow') {
          const angle = Math.atan2(b.y - a.y, b.x - a.x);
          const wing = (t: number) => ({ x: b.x - 12 * Math.cos(angle + t), y: b.y - 12 * Math.sin(angle + t) });
          return [line(a, b), line(wing(0.5), b, wing(-0.5)), label(a.x, a.y, text, color)];
        }
        const figs = [box(a, b, 'rgba(96,140,202,.14)'), line(a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a)];
        if (name === 'rect') return figs;
        if (p?.value == null || q?.value == null || !Number.isFinite(p.value) || !Number.isFinite(q.value) || !xAxis) {
          return figs;
        }
        const diff = q.value - p.value;
        const bars = Math.abs(xAxis.convertFromPixel(b.x) - xAxis.convertFromPixel(a.x)) + 1;
        const day = (t: number) => Math.floor((t + 28800000) / 86400000);
        const days = p.timestamp && q.timestamp ? Math.abs(day(q.timestamp) - day(p.timestamp)) + '天' : '日期未知';
        return [
          ...figs,
          line(a, b),
          label(
            Math.max(1, Math.min(a.x, b.x, bounding.width - 235)),
            Math.max(12, Math.min(a.y, b.y) - 12),
            diff.toFixed(dec) + '  ' + pct(diff, p.value) + '  ·  ' + bars + '根 / ' + days,
          ),
        ];
      },
    });
  }
}
