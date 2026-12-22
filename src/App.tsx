import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import type { BookStatus, GlobalSnapshot, MasterStylePref, NewsItem, NewsSnapshot, SavedDrawing, SmcPrefs, UserState, WatchItem } from './types';
import { chgClass, fmtPct, fmtPrice, formatTimeShort, toneColor } from './format';
import { loadUserState, markStreakToday, saveUserState } from './storage';
import { fetchLiveGlobalIndices, inferIsEtf, inferSecid } from './services/eastmoney';
import { MASTERS_LIBRARY, libraryArticleToReaderData } from './data/mastersLibrary';
import { OverviewTab } from './components/OverviewTab';
import { ChartTerminalTab } from './components/ChartTerminalTab';
import { NewsHubTab } from './components/NewsHubTab';
import { GlobalMarketsTab } from './components/GlobalMarketsTab';
import { CompaniesTab } from './components/CompaniesTab';
import { BooksTab } from './components/BooksTab';
import { ToolsAcademyTab } from './components/ToolsAcademyTab';
import { ReaderDrawer } from './components/ReaderDrawer';

const ProChartTab = lazy(() => import('./components/ProChartTab'));

export type TabKey = 'overview' | 'chart' | 'pro' | 'news' | 'markets' | 'stocks' | 'books' | 'tools';

function parseHash(): { tab: TabKey; code?: string } {
  const raw = window.location.hash.replace('#', '');
  const [head, param] = raw.split('/');
  const h = head.toLowerCase();
  if (h === 'chart') return { tab: 'chart', code: param && /^\d{6}$/.test(param) ? param : undefined };
  if (h === 'pro') return { tab: 'pro', code: param && /^\d{6}$/.test(param) ? param : undefined };
  if (h === 'news' || h === 'markets' || h === 'stocks' || h === 'books' || h === 'tools') return { tab: h };
  if (h === 'academy') return { tab: 'tools' };
  return { tab: 'overview' };
}

const NAV_ITEMS: { key: TabKey; label: string; short: string }[] = [
  { key: 'overview', label: '头版', short: '头版' },
  { key: 'chart', label: '看盘', short: '看盘' },
  { key: 'pro', label: '专业看盘', short: '专业' },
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
  { id: 'gold', label: '黄金' },
  { id: 'us10y', label: '10Y美债', isRate: true },
  { id: 'vix', label: 'VIX' },
  { id: 'usdcny', label: 'USD/CNY' },
];

export default function App() {
  const [tab, setTab] = useState<TabKey>(() => parseHash().tab);
  const [chartTarget, setChartTarget] = useState<WatchItem | null>(() => {
    const code = parseHash().code;
    if (!code) return null;
    const { exch, secid } = inferSecid(code);
    return { code, name: code, secid, exch, isEtf: inferIsEtf(code) };
  });
  const [globalSnap, setGlobalSnap] = useState<GlobalSnapshot | null>(null);
  const [newsSnap, setNewsSnap] = useState<NewsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [state, setState] = useState<UserState>(() => loadUserState());
  const [activeNews, setActiveNews] = useState<NewsItem | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const onHash = () => {
      const parsed = parseHash();
      setTab(parsed.tab);
      if ((parsed.tab === 'chart' || parsed.tab === 'pro') && parsed.code) {
        const { exch, secid } = inferSecid(parsed.code);
        setChartTarget({ code: parsed.code, name: parsed.code, secid, exch, isEtf: inferIsEtf(parsed.code) });
      }
    };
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
        // Overlay live/official closing quotes from Tencent so ticker tape & global grid stay exact
        fetchLiveGlobalIndices().then((patches) => {
          if (!alive || !Object.keys(patches).length) return;
          setGlobalSnap((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              global_assets: prev.global_assets.map((a) => {
                const patch = patches[a.id];
                if (!patch) return a;
                const spark = a.sparkline?.length ? [...a.sparkline.slice(0, -1), patch.price] : [patch.price];
                return {
                  ...a,
                  price: patch.price,
                  change_1d: patch.change_1d,
                  date: patch.date || a.date,
                  sparkline: spark,
                };
              }),
            };
          });
        });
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
    showToast(`已保存剪藏（${item.source_name.replace('我的剪藏 · ', '')}）· 本地永久可读`);
  };

  const deleteCustomClip = (id: string) => {
    setState((s) => ({
      ...s,
      customClips: s.customClips.filter((x) => x.id !== id),
      favNewsIds: s.favNewsIds.filter((x) => x !== id),
      readNewsIds: s.readNewsIds.filter((x) => x !== id),
    }));
    setActiveNews(null);
    showToast('已移除剪藏');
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

  const toggleWatch = (item: WatchItem) =>
    setState((s) => {
      const exists = s.chartWatchlist.some((w) => w.secid === item.secid);
      return {
        ...s,
        chartWatchlist: exists
          ? s.chartWatchlist.filter((w) => w.secid !== item.secid)
          : [item, ...s.chartWatchlist],
      };
    });

  const toggleChartDark = () =>
    setState((s) => ({ ...s, chartDark: !s.chartDark }));

  const openInChart = (item: WatchItem) => {
    setChartTarget(item);
    setTab('chart');
    window.location.hash = `chart/${item.code}`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openInProChart = (item: WatchItem) => {
    setChartTarget(item);
    setTab('pro');
    window.location.hash = `pro/${item.code}`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggleProDark = () => setState((s) => ({ ...s, proDark: !s.proDark }));

  const saveDrawings = (secid: string, drawings: SavedDrawing[]) =>
    setState((s) => ({
      ...s,
      proDrawings: { ...s.proDrawings, [secid]: drawings },
    }));

  const setCostLine = (secid: string, price: number | null) =>
    setState((s) => {
      const next = { ...s.proCostLines };
      if (price === null) delete next[secid];
      else next[secid] = price;
      return { ...s, proCostLines: next };
    });

  const updateSmcConfig = (next: SmcPrefs) =>
    setState((s) => ({ ...s, proSmcConfig: next }));

  const setMasterStyle = (pref: MasterStylePref) =>
    setState((s) => ({ ...s, masterStylePref: pref }));

  const activePreloadedFull = useMemo(() => {
    if (!activeNews || !activeNews.id.startsWith('lib-')) return null;
    const rawId = activeNews.id.slice(4);
    const matched = MASTERS_LIBRARY.find((a) => a.id === rawId);
    return matched ? libraryArticleToReaderData(matched).full : null;
  }, [activeNews]);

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

  return (
    <div className="app-shell">
      {/* Warm Stone Editorial Market Tape */}
      {tickerItems.length > 0 && (
        <div className="ticker-tape" aria-label="全球核心行情条">
          <div className="ticker-inner">
            <span className="ticker-label mono">行情速递</span>
            <div className="ticker-track">
              {tickerItems.map((tk) => (
                <button
                  key={tk.id}
                  type="button"
                  className="ticker-item"
                  onClick={() => switchTab('markets')}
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

      {/* Broadsheet Editorial Masthead */}
      <header className="masthead">
        <div className="masthead-top">
          <div className="masthead-meta-left mono">
            {globalSnap ? globalSnap.meta.latest_date.replace(/-/g, '.') : 'DAILY EDITION'}
            <span className="masthead-dot">/</span>
            每日三次更新
          </div>

          <button type="button" className="masthead-title-btn" onClick={() => switchTab('overview')}>
            <span className="masthead-title">明 镜</span>
            <span className="masthead-sub">全球市场与个人理财日报</span>
          </button>

          <div className="masthead-meta-right">
            {globalSnap && (
              <button
                type="button"
                className="masthead-thermo-link mono"
                onClick={() => switchTab('markets')}
              >
                <span style={{ color: toneColor(globalSnap.thermometer.tone) }}>
                  A股 {globalSnap.thermometer.temperature.toFixed(1)}°
                </span>
                <span className="masthead-dot">/</span>
                <span style={{ color: toneColor(globalSnap.us_sentiment.tone) }}>
                  美股 {globalSnap.us_sentiment.score.toFixed(0)}
                </span>
              </button>
            )}
          </div>
        </div>

        <nav className="masthead-nav" aria-label="主导航">
          <div className="masthead-nav-inner">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`nav-link ${tab === item.key ? 'active' : ''}`}
                onClick={() => switchTab(item.key)}
              >
                <span className="nav-full">{item.label}</span>
                <span className="nav-short">{item.short}</span>
              </button>
            ))}
          </div>
        </nav>
      </header>

      <main className={`main-wrap ${tab === 'pro' ? 'is-wide' : ''}`}>
        {loading && (
          <div className="state-box">
            <p className="muted">正在读取最新市场与精选数据…</p>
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
                onOpenChart={openInChart}
                onOpenProChart={openInProChart}
                onToast={showToast}
              />
            )}
            {tab === 'chart' && (
              <ChartTerminalTab
                globalSnap={globalSnap}
                initialTarget={chartTarget}
                watchlist={state.chartWatchlist}
                darkMode={state.chartDark}
                costLines={state.proCostLines}
                masterStyle={state.masterStylePref}
                onToggleDark={toggleChartDark}
                onToggleWatch={toggleWatch}
                onSetCostLine={setCostLine}
                onChangeMasterStyle={setMasterStyle}
                onJump={switchTab}
                onOpenProChart={openInProChart}
                onToast={showToast}
              />
            )}
            {tab === 'pro' && (
              <Suspense fallback={<div className="state-box">正在加载专业看盘终端（KLineChart + SMC）…</div>}>
                <ProChartTab
                  globalSnap={globalSnap}
                  initialTarget={chartTarget}
                  watchlist={state.chartWatchlist}
                  darkMode={state.proDark}
                  drawingsBySecid={state.proDrawings}
                  costLines={state.proCostLines}
                  smcConfig={state.proSmcConfig}
                  masterStyle={state.masterStylePref}
                  onToggleDark={toggleProDark}
                  onToggleWatch={toggleWatch}
                  onSaveDrawings={saveDrawings}
                  onSetCostLine={setCostLine}
                  onUpdateSmcConfig={updateSmcConfig}
                  onChangeMasterStyle={setMasterStyle}
                  onOpenSimpleChart={openInChart}
                  onToast={showToast}
                />
              </Suspense>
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
                masterStyle={state.masterStylePref}
                onChangeMasterStyle={setMasterStyle}
                onToggleFavStock={toggleFavStock}
                onOpenChart={openInChart}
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
            <span className="footer-mark">明 镜</span>
            <span className="footer-tagline">独立 · 客观 · 零广告 · 每日自动更新</span>
          </div>
          <div className="footer-line">
            数据来源：Yahoo Finance · CNN Fear &amp; Greed · 蛋卷基金 · 东方财富(A股/港股/两融) · 新浪财经 · 腾讯行情 · Damodaran · HumbleDollar · Monevator · Behavioural Investment · YouTube · 雪球深度 · X · 华尔街见闻
          </div>
          {globalSnap && newsSnap && (
            <div className="footer-line muted mono">
              市场快照 {formatTimeShort(globalSnap.meta.generated_at)} · 资讯快照 {formatTimeShort(newsSnap.meta.generated_at)}（共 {newsSnap.stats.total_items} 条）
            </div>
          )}
          <div className="footer-disclaimer">
            免责声明：本站仅整理公开财经信息与提供财商工具，不构成投资建议、不喊单荐股、不托管资金。个人收藏、笔记、剪藏与书单进度仅存于当前浏览器本地。
          </div>
        </div>
      </footer>

      <ReaderDrawer
        item={activeNews}
        topics={newsSnap?.topics || []}
        isRead={activeNews ? state.readNewsIds.includes(activeNews.id) : false}
        isFav={activeNews ? state.favNewsIds.includes(activeNews.id) : false}
        note={activeNews ? state.notesById[activeNews.id] || '' : ''}
        preloadedFull={activePreloadedFull}
        onClose={() => setActiveNews(null)}
        onToggleRead={toggleReadNews}
        onToggleFav={toggleFavNews}
        onChangeNote={updateNote}
        onDeleteClip={deleteCustomClip}
      />

      {toast && (
        <div className="toast-banner" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
