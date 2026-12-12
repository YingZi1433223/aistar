import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

// 一个视图崩掉不该把整页带成黑屏：安卓 WebView 里没有任何错误提示，用户只会看到一块黑。
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="h-[100dvh] w-full flex flex-col items-center justify-center gap-3 px-8 text-center bg-[var(--bg)] text-[var(--text-primary)]">
          <div className="text-sm font-medium">这个页面出了点问题</div>
          <div className="text-xs text-[var(--text-muted)] break-all max-w-lg">
            {String(this.state.error.message || this.state.error)}
          </div>
          <button
            type="button"
            onClick={() => {
              this.setState({ error: null });
              window.location.reload();
            }}
            className="mt-1 h-9 px-4 rounded-lg text-xs font-medium text-white bg-[var(--accent)]"
          >
            重新打开
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
