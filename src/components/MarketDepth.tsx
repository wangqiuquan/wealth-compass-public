import { useEffect, useState } from 'react';
import { supplementBook, type OrderBook, type LiveQuote } from '../services/eastmoney';
import { fetchFlows, fetchOwnership, fetchSegments } from '../services/marketDepth';
import type { WatchItem } from '../types';

type Nullable = number | null | undefined;
const pct = (v: Nullable) => (v == null ? '—' : v.toFixed(2) + '%');
const num = (v: Nullable) => (v == null ? '—' : v.toLocaleString('zh-CN'));
const tone = (v: Nullable) => (v == null || v === 0 ? '' : v > 0 ? 'up' : 'down');
function money(n: Nullable) {
  if (n == null) return '—';
  const unit = Math.abs(n) >= 1e8 ? 1e8 : Math.abs(n) >= 1e4 ? 1e4 : 1;
  return (n / unit).toFixed(unit === 1 ? 0 : 2) + (unit === 1 ? '元' : unit === 1e8 ? '亿' : '万');
}

function Book({ quote }: { quote: LiveQuote | null }) {
  const [backup, setBackup] = useState<OrderBook>();
  useEffect(() => {
    let live = true;
    setBackup(undefined);
    if (quote)
      void supplementBook(quote).then((b) => {
        if (live) setBackup(b);
      });
    return () => {
      live = false;
    };
  }, [quote]);
  const book = backup ?? quote?.book;
  if (!book) return <p>等待盘口数据</p>;
  const total = (levels: OrderBook['bids']) => levels.reduce((sum, l) => sum + (l.lots ?? 0), 0);
  const bids = total(book.bids),
    asks = total(book.asks);
  const levels = [...book.bids, ...book.asks];
  const complete = levels.every((l) => l.lots != null && l.price != null);
  const gap = complete ? bids - asks : null;
  const ratio = gap != null && asks + bids ? (gap / (bids + asks)) * 100 : null;
  const max = Math.max(1, ...levels.map((l) => l.lots ?? 0));
  return (
    <>
      <div className="depth-totals">
        <span>
          委比 <b className={tone(ratio)}>{pct(ratio)}</b>
        </span>
        <span>
          委差 <b className={tone(gap)}>{num(gap)} 手</b>
        </span>
      </div>
      <div className="depth-book">
        {(['bids', 'asks'] as const).map((side) => (
          <div key={side}>
            <div className="depth-level">
              <span>{side === 'bids' ? '买盘' : '卖盘'}</span>
              <span>价格</span>
              <span>手数</span>
            </div>
            {book[side].map(({ price, lots }, i) => (
              <div className="depth-level" key={i}>
                <i className={side === 'bids' ? 'up' : 'down'} style={{ width: ((lots ?? 0) / max) * 100 + '%' }} />
                <span>
                  {side === 'bids' ? '买' : '卖'}
                  {'一二三四五'[i]}
                </span>
                <b className={price != null && quote ? tone(price - quote.preClose) : ''}>
                  {price?.toFixed(quote?.decimals) ?? '—'}
                </b>
                <span>{num(lots)}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="depth-totals">
        <span>外盘 {num(book.outside)} 手</span>
        <span>内盘 {num(book.inside)} 手</span>
      </div>
      <p>
        {gap === null
          ? '部分档位缺失，暂不计算委比和委差。'
          : gap === 0
            ? '五档买卖挂单量相同。'
            : (gap > 0 ? '买盘托单' : '卖盘压单') +
              '多出 ' +
              num(Math.abs(gap)) +
              ' 手。挂单可以撤回，实际成交还要看内外盘。'}
      </p>
    </>
  );
}
const FLOW_LRU_KEY = 'mingjing.flow.lru.v1';
const FLOW_LRU_MAX = 20;

type FlowSnapshot = { rows: Awaited<ReturnType<typeof fetchFlows>>; at: number };
type FlowLruStore = { order: string[]; items: Record<string, FlowSnapshot> };

function readFlowLru(): FlowLruStore {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(FLOW_LRU_KEY) ?? 'null');
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      Array.isArray(parsed.order) &&
      parsed.items &&
      typeof parsed.items === 'object' &&
      !Array.isArray(parsed.items)
    ) {
      return { order: parsed.order.filter((x: unknown): x is string => typeof x === 'string'), items: parsed.items };
    }
  } catch { /* Storage may be disabled or corrupt. */ }
  return { order: [], items: {} };
}

function writeFlowLru(secid: string, snap: FlowSnapshot) {
  try {
    const store = readFlowLru();
    const order = [...store.order.filter((k) => k !== secid), secid];
    const items: Record<string, FlowSnapshot> = { ...store.items, [secid]: snap };
    while (order.length > FLOW_LRU_MAX) {
      const oldest = order.shift();
      if (oldest) delete items[oldest];
    }
    sessionStorage.setItem(FLOW_LRU_KEY, JSON.stringify({ order, items }));
  } catch { /* Storage may be disabled. */ }
}

function Flows({ secid, tick, quote }: { secid: string; tick: number; quote: LiveQuote | null }) {
  const [snapshot, setSnapshot] = useState<FlowSnapshot>();
  const [cached, setCached] = useState(false);
  useEffect(() => {
    let live = true;
    if (tick < 0) return;
    void fetchFlows(secid).then((rows) => {
      if (!live) return;
      const fresh = { rows, at: Date.now() };
      setCached(false);
      setSnapshot(fresh);
      if (rows.length) {
        writeFlowLru(secid, fresh);
      } else {
        const prior = readFlowLru().items[secid];
        if (
          prior &&
          Array.isArray(prior.rows) &&
          fresh.at >= prior.at &&
          fresh.at - prior.at < 15 * 60000 &&
          new Date(fresh.at + 28800000).getUTCDate() === new Date(prior.at + 28800000).getUTCDate()
        ) {
          setSnapshot(prior);
          setCached(true);
        }
      }
    });
    return () => {
      live = false;
    };
  }, [secid, tick]);
  const rows = snapshot?.rows;
  if (!rows?.length) return <p>{rows ? '资金流暂缺' : '读取资金流…'}</p>;
  const last = rows[rows.length - 1];
  const max = Math.max(1, ...last.amounts.map((n) => Math.abs(n ?? 0)));
  const peak = Math.max(1, ...rows.map((r) => Math.abs(r.amounts[0]!)));
  const sum = (days: number) =>
    rows.length < days ? null : rows.slice(-days).reduce((s, r) => s + r.amounts[0]!, 0);
  const sign = Math.sign(last.amounts[0]!);
  let run = 0;
  for (let i = rows.length - 1; i >= 0 && Math.sign(rows[i].amounts[0]!) === sign; i--) run++;
  return (
    <>
      <div className="depth-totals">
        <span>{last.stamp}{!cached && !last.stamp.includes(':') && ' · 日频数据'}{cached && snapshot && ' · 更新失败，缓存于 ' + new Date(snapshot.at).toLocaleString('zh-CN')}</span>
        <span>净额 / 成交额占比</span>
      </div>
      {['主力', '超大单', '大单', '中单', '小单'].map((label, i) => {
        const n = last.amounts[i];
        const ratio =
          last.ratios[i] ??
          (!cached && quote && quote.tradeDate === last.date.replace(/-/g, '') && quote.amountYi > 0 && n != null
            ? n / 1e6 / quote.amountYi
            : null);
        const length = (Math.abs(n ?? 0) / max) * 50;
        return (
          <div className="depth-flow" key={label}>
            <span>{label}</span>
            <div>
              <i
                className={tone(n)}
                style={{ left: ((n ?? 0) < 0 ? 50 - length : 50) + '%', width: length + '%' }}
              />
            </div>
            <b className={tone(n)}>{money(n)}</b>
            <span>{pct(ratio)}</span>
          </div>
        );
      })}
      <div className="depth-spark" aria-label="近十日主力净额">
        {rows.map((r) => {
          const n = r.amounts[0]!;
          const height = (Math.abs(n) / peak) * 48;
          return (
            <span key={r.date} title={r.date + ' 主力 ' + money(n)}>
              <i className={tone(n)} style={{ height: height + '%', top: (n < 0 ? 50 : 50 - height) + '%' }} />
            </span>
          );
        })}
      </div>
      <div className="depth-totals">
        {[5, 10].map((n) => (
          <span key={n}>
            近 {n} 日 <b className={tone(sum(n))}>{money(sum(n))}</b>
          </span>
        ))}
      </div>
      <p>
        主力按超大单与大单合计。
        {sign === 0
          ? '本日净额持平。'
          : (run > 1 ? '最近连续 ' + run + ' 个交易日' : '最新交易日') +
            (sign > 0 ? '净流入' : '净流出') +
            '，单量无法确认交易者身份。'}
      </p>
    </>
  );
}

function Ownership({ code }: { code: string }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof fetchOwnership>>>();
  useEffect(() => {
    let live = true;
    void fetchOwnership(code).then((r) => {
      if (live) setData(r);
    });
    return () => {
      live = false;
    };
  }, [code]);
  if (!data) return <p>读取股东披露…</p>;
  const { holders, trend, period } = data;
  const [a, b, c] = trend.map((r) => r.count);
  const combined = a && b && c && (a - b) * (b - c) > 0 ? (a / c - 1) * 100 : null;
  const change = combined ?? trend[0]?.change;
  return (
    <>
      {trend.length > 0 ? (
        <>
          <div className="depth-trend">
            <span>报告日</span>
            <span>股东户数</span>
            <span>较上期</span>
            <span>户均市值</span>
          </div>
          {trend.map((r) => (
            <div key={r.date} className="depth-trend">
              <span>{r.date}</span>
              <b>{num(r.count)}</b>
              <span>{pct(r.change)}</span>
              <span>{money(r.average)}</span>
            </div>
          ))}
          {change != null && (
            <p>
              {combined !== null ? '最近两期股东户数连续' : '本期股东户数'}
              {change === 0
                ? '持平'
                : (change < 0 ? '下降' : '上升') +
                  (combined !== null ? '，累计' : '') +
                  pct(Math.abs(change)) +
                  (change < 0 ? '，持股趋向集中' : '，持股趋向分散')}
              。
            </p>
          )}
        </>
      ) : (
        <p>股东户数暂无披露</p>
      )}
      <h4>
        十大流通股东 <small>{period}</small>
      </h4>
      {holders.length ? (
        <>
          <div className="depth-holder">
            <span>持有人</span>
            <span>流通占比</span>
            <span>变动（股）</span>
          </div>
          {holders.map((r, i) => {
            const delta = /^[+-]?\d+(\.\d+)?$/.test(r.change) ? Number(r.change) : null;
            return (
              <div className="depth-holder" key={i}>
                <span>
                  {r.rank}　{r.name}
                </span>
                <b>{pct(r.ratio)}</b>
                <span className={tone(delta)}>
                  {delta === null ? r.change : (delta > 0 ? '+' : '') + num(delta)}
                </span>
              </div>
            );
          })}
        </>
      ) : (
        <p>暂无流通股东明细</p>
      )}
    </>
  );
}

function Segments({ code }: { code: string }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof fetchSegments>>>();
  useEffect(() => {
    let live = true;
    void fetchSegments(code).then((r) => {
      if (live) setData(r);
    });
    return () => {
      live = false;
    };
  }, [code]);
  if (!data) return <p>读取主营构成…</p>;
  const { products, regions, tags, summary, period } = data;
  const best = products.filter((p) => p.margin !== null).sort((a, b) => b.margin! - a.margin!)[0];
  return (
    <>
      {summary && <p>{summary}</p>}
      <div className="depth-tags">
        {tags.slice(0, 10).map((t, i) => (
          <span key={i}>{t}</span>
        ))}
      </div>
      {[products, regions].map((rows, i) => (
        <div key={i}>
          <h4>
            {i ? '按地区' : '按产品'} <small>{period}</small>
          </h4>
          {rows.length ? (
            <>
              <div className="depth-mix">
                <span>项目</span>
                <span>营收占比</span>
                <span>毛利率</span>
              </div>
              {rows.map((r, j) => (
                <div key={j} className="depth-mix">
                  <span>{r.name}</span>
                  <span>
                    <i style={{ width: Math.min(100, Math.max(0, (r.share ?? 0) * 100)) + '%' }} />
                    {r.share === null ? '—' : pct(r.share * 100)}
                  </span>
                  <span>{r.margin === null ? '—' : pct(r.margin * 100)}</span>
                </div>
              ))}
            </>
          ) : (
            <p>本期暂无该项拆分</p>
          )}
        </div>
      ))}
      {products[0]?.share != null && (
        <p>
          {products[0].name}贡献了 {pct(products[0].share * 100)} 的营收。
          {best
            ? '已披露项目中，' + best.name + '的毛利率最高，达到 ' + pct(best.margin! * 100) + '。'
            : '本期未披露分产品毛利率。'}
        </p>
      )}
    </>
  );
}

export default function MarketDepth({
  target,
  quote,
  tick,
}: {
  target: WatchItem;
  quote: LiveQuote | null;
  tick: number;
}) {
  return (
    <section className="market-depth">
      <header>
        <h2>盘口与资金</h2>
        <small>
          {quote?.source === 'tencent' && '腾讯行情 · '}东方财富
          {quote?.tradeDate && '　行情日 ' + quote.tradeDate.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')}
          {quote?.updatedAt && '　读取于 ' + quote.updatedAt}
        </small>
      </header>
      <div className="depth-columns">
        <article>
          <h3>五档买卖</h3>
          <Book quote={quote} />
        </article>
        <article>
          <h3>主力资金流向</h3>
          <Flows secid={target.secid} tick={tick} quote={quote} />
        </article>
      </div>
      {target.isEtf ? (
        <p>ETF 份额与上市公司股本口径不同，暂不展示公司股东、主营及财报除权标记。</p>
      ) : (
        <div className="depth-columns">
          <article>
            <h3>股东与筹码集中度</h3>
            <Ownership code={target.code} />
          </article>
          <article>
            <h3>主营构成与概念</h3>
            <Segments code={target.code} />
          </article>
        </div>
      )}
    </section>
  );
}
