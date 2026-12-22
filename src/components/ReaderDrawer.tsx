import React, { useEffect, useState } from 'react';
import type { FullArticlePayload, NewsItem, TopicMeta } from '../types';
import { fmtCompact, kindLabel, platformLabel, todayDateKey } from '../format';

interface Props {
  item: NewsItem | null;
  topics: TopicMeta[];
  isRead: boolean;
  isFav: boolean;
  note: string;
  onClose: () => void;
  onToggleRead: (id: string) => void;
  onToggleFav: (id: string) => void;
  onChangeNote: (id: string, text: string) => void;
  onDeleteClip?: (id: string) => void;
}

/** Session-only lightweight cache: only stores articles the user actually opens */
const articleCache = new Map<string, FullArticlePayload | null>();

type ReadMode = 'zh' | 'bilingual' | 'en';
type FontScale = 'sm' | 'md' | 'lg';

function isWithinSevenDays(item: NewsItem): boolean {
  if (item.kind === 'video' || !item.has_full_article) return false;
  if (!item.full_expires_at) return true;
  return item.full_expires_at >= todayDateKey();
}

export function ReaderDrawer({
  item,
  topics,
  isRead,
  isFav,
  note,
  onClose,
  onToggleRead,
  onToggleFav,
  onChangeNote,
  onDeleteClip,
}: Props) {
  const [showOrig, setShowOrig] = useState(false);
  const [readMode, setReadMode] = useState<ReadMode>('zh');
  const [fontSize, setFontSize] = useState<FontScale>('md');
  const [wideMode, setWideMode] = useState(false);
  const [showTakeaways, setShowTakeaways] = useState(true);
  const [fullArticle, setFullArticle] = useState<FullArticlePayload | null>(null);
  const [loadingFull, setLoadingFull] = useState(false);
  const [fullExpiredOrMissing, setFullExpiredOrMissing] = useState(false);

  useEffect(() => {
    setShowOrig(false);
    setReadMode('zh');
    setShowTakeaways(true);
  }, [item?.id]);

  // On-demand fetch of full-text article JSON (only within 7-day rolling window)
  useEffect(() => {
    if (!item) {
      setFullArticle(null);
      setLoadingFull(false);
      setFullExpiredOrMissing(false);
      return;
    }
    if (item.kind === 'video') {
      setFullArticle(null);
      setLoadingFull(false);
      setFullExpiredOrMissing(false);
      return;
    }
    if (!isWithinSevenDays(item)) {
      setFullArticle(null);
      setLoadingFull(false);
      setFullExpiredOrMissing(true);
      return;
    }

    if (articleCache.has(item.id)) {
      const cached = articleCache.get(item.id) ?? null;
      setFullArticle(cached);
      setLoadingFull(false);
      setFullExpiredOrMissing(!cached);
      return;
    }

    let alive = true;
    setLoadingFull(true);
    setFullArticle(null);
    setFullExpiredOrMissing(false);

    fetch(`./data/articles/${encodeURIComponent(item.id)}.json`, { cache: 'no-cache' })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<FullArticlePayload>;
      })
      .then((payload) => {
        if (!alive) return;
        const ok = Array.isArray(payload?.paragraphs) && payload.paragraphs.length > 0;
        articleCache.set(item.id, ok ? payload : null);
        setFullArticle(ok ? payload : null);
        setFullExpiredOrMissing(!ok);
        setLoadingFull(false);
      })
      .catch(() => {
        if (!alive) return;
        articleCache.set(item.id, null);
        setFullArticle(null);
        setFullExpiredOrMissing(true);
        setLoadingFull(false);
      });

    return () => {
      alive = false;
    };
  }, [item]);

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, onClose]);

  if (!item) return null;
  const topic = topics.find((t) => t.id === item.topic);
  const tks = item.takeaways_zh && item.takeaways_zh.length > 0 ? item.takeaways_zh : item.takeaways;
  const body = item.body_excerpt_zh || item.summary_zh || item.body_excerpt || item.summary;
  const hasEn = Boolean(item.lang === 'en' && (item.title_zh || item.summary_zh));
  const hasFullEnBilingual = Boolean(
    fullArticle &&
      fullArticle.lang === 'en' &&
      fullArticle.paragraphs_zh &&
      fullArticle.paragraphs_zh.length === fullArticle.paragraphs.length,
  );
  const isClip = item.id.startsWith('clip-');
  const eng = item.engagement;

  return (
    <div className="drawer-mask" onClick={onClose} role="dialog" aria-modal="true" aria-label="精读抽屉">
      <div className={`drawer-box ${wideMode ? 'is-wide' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="drawer-top">
          <div className="story-eyebrow-row">
            <span className="accent-ink">{isClip ? '个人剪藏' : platformLabel(item.platform)}</span>
            {topic && (
              <>
                <span className="sep">/</span>
                <span>{topic.label}</span>
              </>
            )}
            <span className="sep">/</span>
            <span>{kindLabel(item.kind)}</span>
            {fullArticle && (
              <>
                <span className="sep">/</span>
                <span className="full-tag">站内全文</span>
              </>
            )}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">×</button>
        </div>

        {item.thumbnail && (
          <div className="drawer-thumb-wrap">
            <img src={item.thumbnail} alt={item.title_zh || item.title} className="drawer-thumb" />
          </div>
        )}

        <h2 className="drawer-title">{item.title_zh || item.title}</h2>
        {(readMode !== 'zh' || showOrig) && hasEn && <p className="orig-sub">{item.title}</p>}
        <div className="drawer-meta mono">
          <span>{item.author}</span>
          <span>·</span>
          <span>{item.published_date}</span>
          <span>·</span>
          <span>质量 {item.quality_score}</span>
          {item.read_minutes ? <span>· 约 {item.read_minutes} 分钟</span> : null}
          {eng?.points ? <span>· {fmtCompact(eng.points)} 分</span> : null}
          {eng?.likes ? <span>· {fmtCompact(eng.likes)} 赞</span> : null}
        </div>

        {/* Primary Action Bar */}
        <div className="drawer-btns">
          <a className="btn-ink" href={item.url} target="_blank" rel="noopener noreferrer">
            {item.kind === 'video' ? '前往 YouTube 观看 →' : '阅读原文 →'}
          </a>
          <button type="button" className={`btn-soft ${isRead ? 'is-ok' : ''}`} onClick={() => onToggleRead(item.id)}>
            {isRead ? '已读' : '标为已读'}
          </button>
          <button type="button" className={`btn-soft ${isFav ? 'is-ok' : ''}`} onClick={() => onToggleFav(item.id)}>
            {isFav ? '已收藏' : '收藏'}
          </button>
          {!fullArticle && hasEn && (
            <button type="button" className={`btn-soft ${showOrig ? 'is-ok' : ''}`} onClick={() => setShowOrig((v) => !v)}>
              {showOrig ? '收起原文' : '英文对照'}
            </button>
          )}
          {isClip && onDeleteClip && (
            <button type="button" className="btn-soft btn-danger-soft" onClick={() => onDeleteClip(item.id)}>
              删除剪藏
            </button>
          )}
        </div>

        {/* Reader Controls Bar (shown when full text is active) */}
        {fullArticle && (
          <div className="reader-toolbar-sub">
            {hasFullEnBilingual && (
              <div className="reader-seg" role="group" aria-label="阅读模式">
                {([
                  ['zh', '中文精读'],
                  ['bilingual', '逐段双语'],
                  ['en', '英文原文'],
                ] as const).map(([mode, lbl]) => (
                  <button
                    key={mode}
                    type="button"
                    className={readMode === mode ? 'active' : ''}
                    onClick={() => setReadMode(mode)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            )}
            <div className="reader-ctrl-right">
              <div className="reader-seg mono" role="group" aria-label="字号">
                {([
                  ['sm', 'A-'],
                  ['md', 'A'],
                  ['lg', 'A+'],
                ] as const).map(([fs, lbl]) => (
                  <button
                    key={fs}
                    type="button"
                    className={fontSize === fs ? 'active' : ''}
                    onClick={() => setFontSize(fs)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className={`btn-soft reader-wide-btn ${wideMode ? 'is-ok' : ''}`}
                onClick={() => setWideMode((v) => !v)}
              >
                {wideMode ? '标准宽' : '宽屏'}
              </button>
            </div>
          </div>
        )}

        {/* TTL Notice or Expired Banner */}
        {fullArticle && (
          <div className="reader-ttl-bar mono">
            站内全文精读 · 缓存有效至 <strong>{fullArticle.expires_date}</strong>（发布满 7 天自动清理以节省空间，届时可点击上方跳转源站）
          </div>
        )}
        {!loadingFull && fullExpiredOrMissing && item.kind !== 'video' && (
          <div className="reader-expired-box">
            <div>
              <strong>站内全文已过 7 天保存期（或暂未收录全文）</strong>
              <p>为控制站点体积与内存，明镜仅在站内保留最近 7 天的全文及逐段译文；下方仍保留核心要点与摘录，如需阅读完整原文请跳转源站。</p>
            </div>
            <a className="btn-ink" href={item.url} target="_blank" rel="noopener noreferrer">
              前往原文阅读 →
            </a>
          </div>
        )}

        {/* Core Takeaways (collapsible when full article is loaded) */}
        {tks.length > 0 && (
          <div className="drawer-section accent-rule">
            <div className="reader-sec-toggle">
              <strong>核心要点{item.takeaways_zh?.length ? '（中文译文）' : ''}</strong>
              {fullArticle && (
                <button
                  type="button"
                  className="text-action-btn"
                  onClick={() => setShowTakeaways((v) => !v)}
                >
                  {showTakeaways ? '收起' : '展开'}
                </button>
              )}
            </div>
            {showTakeaways && (
              <ul>
                {tks.map((t, i) => <li key={i}>{t}</li>)}
              </ul>
            )}
          </div>
        )}

        {/* Full Article Body (within 7 days) OR Fallback Excerpt */}
        {loadingFull ? (
          <div className="drawer-section">
            <p className="muted-sm mono">正在加载站内全文与逐段译文…</p>
          </div>
        ) : fullArticle ? (
          <article className={`drawer-section reader-article-body fs-${fontSize}`}>
            <div className="reader-body-head">
              <strong>
                {readMode === 'en' ? '英文全文' : readMode === 'bilingual' ? '逐段中英双语全文' : fullArticle.lang === 'en' ? '全文中文译文' : '正文全文'}
              </strong>
              <span className="mono muted-sm">{fullArticle.paragraphs.length} 段</span>
            </div>

            {fullArticle.paragraphs.map((enPara, idx) => {
              const zhPara = fullArticle.paragraphs_zh?.[idx];
              if (readMode === 'en' || !zhPara) {
                return (
                  <p key={idx} className={fullArticle.lang === 'en' && readMode === 'en' ? 'reader-para reader-para-en-only' : 'reader-para'}>
                    {enPara}
                  </p>
                );
              }
              if (readMode === 'bilingual') {
                return (
                  <div key={idx} className="reader-bilingual-pair">
                    <p className="reader-para">{zhPara}</p>
                    <p className="reader-para-en">{enPara}</p>
                  </div>
                );
              }
              return (
                <p key={idx} className="reader-para">
                  {zhPara}
                </p>
              );
            })}

            {fullArticle.is_truncated && (
              <div className="reader-trunc-note">
                本文篇幅较长，站内已收录前段核心全文。
                <a href={item.url} target="_blank" rel="noopener noreferrer">前往原文站点阅读完整版及配图 →</a>
              </div>
            )}
          </article>
        ) : (
          <>
            <div className="drawer-section">
              <strong>内容摘录{item.body_excerpt_zh || item.summary_zh ? '（中文译文）' : ''}</strong>
              <p>{body}</p>
            </div>
            {showOrig && hasEn && (
              <div className="drawer-section tinted">
                <strong>英文原文对照</strong>
                <p style={{ fontWeight: 600, marginBottom: 4 }}>{item.title}</p>
                <p>{item.body_excerpt || item.summary}</p>
              </div>
            )}
          </>
        )}

        <div className="drawer-section">
          <label htmlFor="wc-note"><strong>阅读笔记</strong>（仅存于当前浏览器本地）</label>
          <textarea
            id="wc-note"
            rows={4}
            placeholder="记下启发、待核实问题或提醒自己的原则…"
            value={note}
            onChange={(e) => onChangeNote(item.id, e.target.value)}
          />
        </div>
      </div>
    </div>
  );
}
