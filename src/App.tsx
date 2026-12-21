import React, { useEffect, useMemo, useState } from 'react';
import type { BookStatus, GlobalSnapshot, NewsItem, NewsSnapshot, UserState } from './types';
import { chgClass, fmtPct, fmtPrice, formatTimeShort, toneColor } from './format';
import { loadUserState, markStreakToday, saveUserState } from './storage';
import { OverviewTab } from './components/OverviewTab';
import { NewsHubTab } from './components/NewsHubTab';
import { GlobalMarketsTab } from './components/GlobalMarketsTab';
import { CompaniesTab } from './components/CompaniesTab';
import { BooksTab } from './components/BooksTab';
import { ToolsAcademyTab } from './components/ToolsAcademyTab';
import { ReaderDrawer } from './components/ReaderDrawer';

export type TabKey = 'overview' | 'news' | 'markets' | 'stocks' | 'books' | 'tools';

function parseHash(): TabKey {
  const h = window.location.hash.replace('#', '').toLowerCase();
  if (h === 'news' || h === 'markets' || h === 'stocks' || h === 'books' || h === 'tools') return h;
  if (h === 'academy') return 'tools';
  return 'overview';
}

const NAV_ITEMS: { key: TabKey; label: string; short: string }[] = [
  { key: 'overview', label: '首页', short: '首页' },
  { key: 'news', label: '全网精选', short: '精选' },
  { key: 'markets', label: '温度与行情', short: '行情' },
  { key: 'stocks', label: '公司与价值', short: '公司' },
  { key: 'books', label: '书单与课程', short: '书单' },
  { key: 'tools', label: '工具与学院', short: '工具' },
];

const TICKER_SPEC: { id: string; label: string; isRate?: boolean }[] = [
  { id: 'sh_comp', label: '上证' },
  { id: 'csi300', label: '沪深300' },
  { id: 'sp500', label: '标普500' },
  { id: 'nasdaq', label: '纳斯达克' },
  { id: 'hstech', label: '恒生科技' },
  { id: 'gold', label: '国际黄金' },
  { id: 'us10y', label: '10Y美债', isRate: true },
  { id: 'vix', label: 'VIX' },
  { id: 'usdcny', label: '美元人民币' },
];

export default function App() {
  const [tab, setTab] = useState<TabKey>(parseHash);
  const [globalSnap, setGlobalSnap] = useState<GlobalSnapshot | null>(null);
  const [newsSnap, setNewsSnap] = useState<NewsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [state, setState] = useState<UserState>(() => loadUserState());
  const [activeNews, setActiveNews] = useState<NewsItem | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const onHash = () => setTab(parseHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    saveUserState(state);
  }, [state]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    let alive = true;
    Promise.all([
      fetch('./data/global-snapshot.json', { cache: 'no-cache' }).then((r) => {
        if (!r.ok) throw new Error(`全球数据加载失败 HTTP ${r.status}`);
        return r.json() as Promise<GlobalSnapshot>;
      }),
      fetch('./data/news-snapshot.json', { cache: 'no-cache' }).then((r) => {
        if (!r.ok) throw new Error(`资讯数据加载失败 HTTP ${r.status}`);
        return r.json() as Promise<NewsSnapshot>;
      }),
    ])
      .then(([g, n]) => {
        if (!alive) return;
        setGlobalSnap(g);
        setNewsSnap(n);
        setLoading(false);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setErr(e instanceof Error ? e.message : '数据读取失败');
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const switchTab = (next: TabKey) => {
    setTab(next);
    window.location.hash = next;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const showToast = (msg: string) => setToast(msg);

  const openNews = (item: NewsItem) => {
    setActiveNews(item);
    setState((s) => ({
      ...s,
      streakDates: markStreakToday(s.streakDates),
    }));
  };

  const toggleReadNews = (id: string) =>
    setState((s) => {
      const exists = s.readNewsIds.includes(id);
      return {
        ...s,
        readNewsIds: exists ? s.readNewsIds.filter((x) => x !== id) : [...s.readNewsIds, id],
        streakDates: exists ? s.streakDates : markStreakToday(s.streakDates),
      };
    });

  const toggleFavNews = (id: string) =>
    setState((s) => ({
      ...s,
      favNewsIds: s.favNewsIds.includes(id) ? s.favNewsIds.filter((x) => x !== id) : [...s.favNewsIds, id],
    }));

  const updateNote = (id: string, text: string) =>
    setState((s) => ({ ...s, notesById: { ...s.notesById, [id]: text } }));

  const saveCustomClip = (item: NewsItem) => {
    setState((s) => ({
      ...s,
      customClips: [item, ...s.customClips],
      favNewsIds: s.favNewsIds.includes(item.id) ? s.favNewsIds : [...s.favNewsIds, item.id],
      streakDates: markStreakToday(s.streakDates),
    }));
    showToast('已保存 X 推文剪藏到本地库');
  };

  const deleteCustomClip = (id: string) => {
    setState((s) => ({
      ...s,
      customClips: s.customClips.filter((x) => x.id !== id),
      favNewsIds: s.favNewsIds.filter((x) => x !== id),
      readNewsIds: s.readNewsIds.filter((x) => x !== id),
    }));
    setActiveNews(null);
    showToast('已移除该条个人剪藏');
  };

  const setBookStatus = (bookId: string, status: BookStatus) =>
    setState((s) => ({
      ...s,
      bookStatus: { ...s.bookStatus, [bookId]: status },
      streakDates: status === 'none' ? s.streakDates : markStreakToday(s.streakDates),
    }));

  const toggleStep = (stepId: string) =>
    setState((s) => {
      const exists = s.doneSteps.includes(stepId);
      return {
        ...s,
        doneSteps: exists ? s.doneSteps.filter((x) => x !== stepId) : [...s.doneSteps, stepId],
        streakDates: exists ? s.streakDates : markStreakToday(s.streakDates),
      };
    });

  const toggleFavStock = (code: string) =>
    setState((s) => ({
      ...s,
      favStocks: s.favStocks.includes(code) ? s.favStocks.filter((x) => x !== code) : [...s.favStocks, code],
    }));

  const tickerItems = useMemo(() => {
    if (!globalSnap) return [];
    const byId = new Map(globalSnap.global_assets.map((a) => [a.id, a]));
    return TICKER_SPEC.map((spec) => {
      const a = byId.get(spec.id);
      if (!a) return null;
      return {
        ...spec,
        price: spec.isRate ? `${a.price.toFixed(2)}%` : fmtPrice(a.price),
        chg: a.change_1d,
      };
    }).filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [globalSnap]);

  const ashareColor = globalSnap ? toneColor(globalSnap.thermometer.tone) : '#0f514a';

  return (
    <div className="app-shell">
      {/* Sleek Dark-Slate Market Ticker Tape */}
      {tickerItems.length > 0 && (
        <div className="ticker-tape" aria-label="全球核心行情条">
          <div className="ticker-inner">
            <span className="ticker-live-tag">
              <i className="ticker-dot" aria-hidden="true" />
              GLOBAL PULSE
            </span>
            <div className="ticker-track">
              {tickerItems.map((tk) => (
                <button
                  key={tk.id}
                  type="button"
                  className="ticker-item"
                  onClick={() => switchTab('markets')}
                  title="查看全球温度与行情"
                >
                  <span className="ticker-name">{tk.label}</span>
                  <span className="ticker-price mono">{tk.price}</span>
                  <span className={`ticker-chg mono ${chgClass(tk.chg)}`}>
                    {fmtPct(tk.chg, 2, true)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <header className="topbar">
        <div className="topbar-inner">
          <button type="button" className="brand-btn" onClick={() => switchTab('overview')}>
            <span className="brand-logo" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9">
                <circle cx="12" cy="12" r="9.2" strokeOpacity="0.88" />
                <polygon points="12,4.6 15.2,12 12,19.4 8.8,12" fill="currentColor" stroke="none" />
                <circle cx="12" cy="12" r="1.4" fill="#0f514a" stroke="none" />
              </svg>
            </span>
            <span className="brand-copy">
              <strong>明镜理财</strong>
              <small>MINGJING WEALTH REVIEW · 私人研究级财经降噪站</small>
            </span>
          </button>

          <nav className="nav-bar" aria-label="主导航">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`nav-btn ${tab === item.key ? 'active' : ''}`}
                onClick={() => switchTab(item.key)}
              >
                <span className="nav-full">{item.label}</span>
                <span className="nav-short">{item.short}</span>
              </button>
            ))}
          </nav>

          {globalSnap && (
            <button
              type="button"
              className="status-chip"
              onClick={() => switchTab('markets')}
              title="查看双市场冷暖温度计详情"
            >
              <span className="mono" style={{ color: ashareColor, fontWeight: 700 }}>
                A股 {globalSnap.thermometer.temperature.toFixed(0)}°
              </span>
              <span className="sep">·</span>
              <span className="mono" style={{ color: toneColor(globalSnap.us_sentiment.tone), fontWeight: 700 }}>
                美股 {globalSnap.us_sentiment.score.toFixed(0)}
              </span>
            </button>
          )}
        </div>
      </header>

      <main className="main-wrap">
        {loading && (
          <div className="state-box">
            <div className="spinner" />
            <p>正在加载全球市场快照与全网降噪精选…</p>
          </div>
        )}
        {err && !loading && (
          <div className="state-box error">
            <h2>数据暂时无法加载</h2>
            <p>{err}</p>
          </div>
        )}
        {!loading && !err && globalSnap && newsSnap && (
          <>
            {tab === 'overview' && (
              <OverviewTab
                globalSnap={globalSnap}
                newsSnap={newsSnap}
                onOpenNews={openNews}
                onJump={switchTab}
                onToast={showToast}
              />
            )}
            {tab === 'news' && (
              <NewsHubTab
                newsSnap={newsSnap}
                state={state}
                onOpenNews={openNews}
                onToggleRead={toggleReadNews}
                onToggleFav={toggleFavNews}
                onSaveClip={saveCustomClip}
                onToast={showToast}
              />
            )}
            {tab === 'markets' && (
              <GlobalMarketsTab
                globalSnap={globalSnap}
                onJump={switchTab}
              />
            )}
            {tab === 'stocks' && (
              <CompaniesTab
                globalSnap={globalSnap}
                favStocks={new Set(state.favStocks)}
                onToggleFavStock={toggleFavStock}
              />
            )}
            {tab === 'books' && (
              <BooksTab bookStatus={state.bookStatus} onSetStatus={setBookStatus} />
            )}
            {tab === 'tools' && (
              <ToolsAcademyTab
                globalSnap={globalSnap}
                doneSteps={new Set(state.doneSteps)}
                onToggleStep={toggleStep}
                onJump={switchTab}
              />
            )}
          </>
        )}
      </main>

      <footer className="site-footer">
        <div className="footer-inner">
          <div className="footer-brand-row">
            <span className="footer-mark">明镜理财 · MINGJING WEALTH REVIEW</span>
            <span className="footer-rule" aria-hidden="true" />
            <span className="muted-sm">免费 · 开源 · 零广告 · 本地隐私优先</span>
          </div>
          <div className="footer-line">
            <strong>数据来源：</strong>Yahoo Finance · CNN Fear &amp; Greed · 蛋卷基金 · 东方财富(A股/港股/两融) · 新浪财经 · 腾讯行情 · YouTube 官方 RSS · 雪球热帖(RSSHub) · X 精选观点 · Hacker News · 大师长文 RSS · 华尔街见闻
          </div>
          {globalSnap && newsSnap && (
            <div className="footer-line muted mono">
              全球快照：{formatTimeShort(globalSnap.meta.generated_at)}（{globalSnap.meta.global_asset_count} 资产 / {globalSnap.meta.index_count} 指数 / {globalSnap.meta.stock_count} 企业） · 资讯快照：{formatTimeShort(newsSnap.meta.generated_at)}（{newsSnap.stats.total_items} 条降噪精选，北京时间每日自动更新）
            </div>
          )}
          <div className="footer-disclaimer">
            免责与隐私声明：本站仅整理公开财经信息与提供财商科普工具，绝不荐股喊单、不承诺收益、不托管任何资金。所有书单进度、收藏、个人剪藏、笔记与计算器数据仅保存在当前浏览器本地，不会上传服务器。
          </div>
        </div>
      </footer>

      <ReaderDrawer
        item={activeNews}
        topics={newsSnap?.topics || []}
        isRead={activeNews ? state.readNewsIds.includes(activeNews.id) : false}
        isFav={activeNews ? state.favNewsIds.includes(activeNews.id) : false}
        note={activeNews ? state.notesById[activeNews.id] || '' : ''}
        onClose={() => setActiveNews(null)}
        onToggleRead={toggleReadNews}
        onToggleFav={toggleFavNews}
        onChangeNote={updateNote}
        onDeleteClip={deleteCustomClip}
      />

      {toast && (
        <div className="toast-banner" role="status" aria-live="polite">
          <span className="toast-dot" aria-hidden="true" />
          {toast}
        </div>
      )}
    </div>
  );
}
