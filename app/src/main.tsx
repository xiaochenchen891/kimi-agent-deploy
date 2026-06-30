import { StrictMode, Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import './index.css'
import { TRPCProvider } from "@/providers/trpc"
import { Toaster } from "@/components/ui/sonner"
import App from './App.tsx'

function sendErrorToServer(type: string, payload: unknown) {
  try {
    fetch("/api/log-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type, payload, url: window.location.href, ua: navigator.userAgent }),
    }).catch(() => {});
  } catch { /* ignore */ }
}

window.onerror = (message, source, lineno, colno, error) => {
  sendErrorToServer("window.onerror", { message, source, lineno, colno, stack: error?.stack });
};
window.onunhandledrejection = (event) => {
  sendErrorToServer("unhandledrejection", { reason: String(event.reason), stack: event.reason?.stack });
};

class TopLevelErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; error?: Error }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    sendErrorToServer("react-error-boundary", { message: error.message, stack: error.stack, componentStack: info.componentStack });
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 20 }}>
          <h1>页面渲染出错</h1>
          <pre style={{ whiteSpace: "pre-wrap" }}>
            {this.state.error?.message}
            {"\n"}
            {this.state.error?.stack}
          </pre>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!, {
  onRecoverableError: (error) => {
    sendErrorToServer("react-recoverable", { message: String(error), stack: (error as Error)?.stack });
  },
}).render(
  <StrictMode>
    <HashRouter>
      <TRPCProvider>
        <TopLevelErrorBoundary>
          <App />
          <Toaster position="top-center" />
        </TopLevelErrorBoundary>
      </TRPCProvider>
    </HashRouter>
  </StrictMode>,
)
