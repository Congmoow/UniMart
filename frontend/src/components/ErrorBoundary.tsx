import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';
import cat from '../assets/campus/listings.webp';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || '页面渲染出现意外错误',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ErrorBoundary] uncaught UI error', error, info.componentStack);
  }

  handleReload = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render(): ReactNode {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }
      return (
        <main className="recovery">
          <img src={cat} alt="" />
          <div>
            <h1 className="um-title">页面加载遇到了问题</h1>
            <p>请重新加载，或先返回首页继续浏览。</p>
            <details>
              <summary>查看错误信息</summary>
              <p className="break-all">{this.state.errorMessage}</p>
            </details>
            <div className="flex gap-3 mt-6">
              <button className="action primary" onClick={this.handleReload}>
                <RotateCcw size={16} />
                重新加载页面
              </button>
              <a className="action" href="/">
                返回首页
              </a>
            </div>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

export default ErrorBoundary;
