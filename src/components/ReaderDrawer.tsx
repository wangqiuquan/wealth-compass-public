import React, { useEffect, useState } from 'react';
import type { NewsItem, TopicMeta } from '../types';
import { editorialPlateStyle, fmtCompact, kindLabel, platformLabel } from '../format';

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

  useEffect(() => {
    setShowOrig(false);
  }, [item?.id]);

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
  const isClip = item.id.startsWith('clip-');
  const plate = editorialPlateStyle(item.platform, item.kind);
  const eng = item.engagement;

  return (
    <div className="drawer-mask" onClick={onClose} role="dialog" aria-modal="true" aria-label="精读抽屉">
      <div className="drawer-box" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-top">
          <div className="chip-row wrap">
            {topic && (
              <span className="pill" style={{ color: topic.color, background: `${topic.color}14`, borderColor: `${topic.color}36` }}>
                {topic.label}
              </span>
            )}
            <span className="pill dark">{platformLabel(item.platform)}</span>
            <span className="pill">{kindLabel(item.kind)}</span>
            {isClip && <span className="pill gold-pill">个人剪藏</span>}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">×</button>
        </div>

        {item.thumbnail ? (
          <div className="drawer-thumb-wrap">
            <img src={item.thumbnail} alt={item.title_zh || item.title} className="drawer-thumb" />
          </div>
        ) : (
          <div className="editorial-plate drawer-plate" style={{ background: plate.bg }}>
            <span className="plate-eyebrow" style={{ color: plate.accent }}>
              {isClip ? 'PERSONAL CLIP · 我的剪藏' : plate.eyebrow}
            </span>
            <span className="plate-monogram" style={{ color: plate.accent }} aria-hidden="true">
              {plate.monogram}
            </span>
            <div className="plate-foot">
              <span>{item.source_name}</span>
              {item.read_minutes ? <span className="mono">约 {item.read_minutes} 分钟阅读</span> : null}
            </div>
          </div>
        )}

        <h2 className="drawer-title">{item.title_zh || item.title}</h2>
        {showOrig && hasEn && <p className="orig-sub">{item.title}</p>}
        <div className="drawer-meta mono">
          <span>{item.author}</span>
          <span>·</span>
          <span>{item.published_date}</span>
          <span>·</span>
          <span>质量 {item.quality_score}</span>
          {eng?.points ? <span>· ▲ {fmtCompact(eng.points)}</span> : null}
          {eng?.likes ? <span>· ♥ {fmtCompact(eng.likes)}</span> : null}
          {eng?.retweets ? <span>· ↻ {fmtCompact(eng.retweets)}</span> : null}
        </div>

        <div className="drawer-btns">
          <a className="btn-primary" href={item.url} target="_blank" rel="noopener noreferrer">
            {item.kind === 'video' ? '前往 YouTube 观看 ↗' : '前往原平台阅读 ↗'}
          </a>
          <button type="button" className={`btn-soft ${isRead ? 'is-ok' : ''}`} onClick={() => onToggleRead(item.id)}>
            {isRead ? '✓ 已读' : '标为已读'}
          </button>
          <button type="button" className={`btn-soft ${isFav ? 'is-gold' : ''}`} onClick={() => onToggleFav(item.id)}>
            {isFav ? '★ 已收藏' : '☆ 收藏'}
          </button>
          {hasEn && (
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

        {tks.length > 0 && (
          <div className="drawer-section accent-bg">
            <strong>核心要点{item.takeaways_zh?.length ? '（中文译文）' : ''}</strong>
            <ul>
              {tks.map((t, i) => <li key={i}>{t}</li>)}
            </ul>
          </div>
        )}

        <div className="drawer-section">
          <strong>内容摘录{item.body_excerpt_zh || item.summary_zh ? '（中文译文）' : ''}</strong>
          <p>{body}</p>
        </div>

        {showOrig && hasEn && (
          <div className="drawer-section dashed">
            <strong>英文原文对照</strong>
            <p style={{ fontWeight: 600, marginBottom: 4 }}>{item.title}</p>
            <p>{item.body_excerpt || item.summary}</p>
          </div>
        )}

        <div className="drawer-section">
          <label htmlFor="wc-note"><strong>我的学习笔记</strong>（自动保存在浏览器本地，不上传）</label>
          <textarea
            id="wc-note"
            rows={4}
            placeholder="记下启发、待查问题或提醒自己的投资纪律…"
            value={note}
            onChange={(e) => onChangeNote(item.id, e.target.value)}
          />
        </div>
      </div>
    </div>
  );
}
