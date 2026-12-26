import React from 'react';

interface Props {
  children: React.ReactNode;
  scope?: 'app' | 'tab' | 'drawer';
  title?: string;
  resetKey?: string;
}

interface State {
  error: Error | null;
  isChunkError: boolean;
}

const CHUNK_ERR_RE = /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i;

function detectChunkError(error: Error | null): boolean {
  if (!error) return false;
  return CHUNK_ERR_RE.test(`${error.name || ''} ${error.message || ''}`);
}

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null, isChunkError: false };

  static getDerivedStateFromError(error: Error): State {
    return { error, isChunkError: detectChunkError(error) };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error(`[ErrorBoundary:${this.props.scope || 'tab'}]`, error, info.componentStack);
  }

  componentDidUpdate(prevProps: Props): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null, isChunkError: false });
    }
  }

  private handleRetry = (): void => {
    if (this.state.isChunkError) {
      window.location.reload();
      return;
    }
    this.setState({ error: null, isChunkError: false });
  };

  private handleClearCacheReload = async (): Promise<void> => {
    try {
      if ('caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((k) => window.caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
    } catch {
      // ignore storage/cache clearing errors
    }
    const url = new URL(window.location.href);
    url.searchParams.set('_r', String(Date.now()));
    window.location.replace(url.toString());
  };

  render(): React.ReactNode {
    const { error, isChunkError } = this.state;
    if (!error) return this.props.children;

    const scope = this.props.scope || 'tab';
    const heading = this.props.title
      || (isChunkError
        ? '页面资源已更新或加载失败'
        : scope === 'app'
          ? '明镜遇到运行异常'
          : '当前模块渲染异常');
    const desc = isChunkError
      ? '可能是站点刚发布新版本导致旧缓存脚本失效，或网络波动中断了模块下载。请点击重试或清理缓存后刷新。'
      : '已拦截该错误，避免整站白屏。你的收藏、笔记与自选记录仍保存在浏览器本地。';

    return (
      <div className={`error-boundary-box is-${scope}`} role="alert">
        <span className="eyebrow accent-ink">
          {isChunkError ? 'CHUNK LOAD ERROR' : 'RUNTIME ERROR GUARD'}
        </span>
        <h2 className="error-boundary-title">{heading}</h2>
        <p className="error-boundary-desc">{desc}</p>
        <p className="error-boundary-detail mono">{error.message || '未知错误'}</p>
        <div className="error-boundary-actions">
          <button type="button" className="btn-ink" onClick={this.handleRetry}>
            重试加载
          </button>
          <button type="button" className="btn-soft" onClick={this.handleClearCacheReload}>
            清理缓存刷新
          </button>
        </div>
      </div>
    );
  }
}
