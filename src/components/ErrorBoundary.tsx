import { Component, ReactNode, ErrorInfo } from 'react';
import { IconRefresh } from './Icons';

interface ErrorBoundaryProps {
  children: ReactNode;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[ErrorBoundary]', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="bento-card" style={{ textAlign: 'center', padding: '3rem 2rem', borderColor: 'rgba(244, 63, 94, 0.4)' }}>
          <div style={{ fontSize: '3rem', marginBottom: '1rem' }}>⚠️</div>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '0.5rem' }}>Runtime Telemetry Fault</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: '1.5rem', fontSize: '0.85rem' }}>
            A component in the dashboard threw an error. The agent swarm has been notified.
          </p>
          <details style={{ textAlign: 'left', maxWidth: '600px', margin: '0 auto 1.5rem', fontSize: '0.7rem', color: 'var(--text-dim)' }}>
            <summary style={{ cursor: 'pointer', marginBottom: '0.5rem' }}>Error Details</summary>
            <pre style={{ overflow: 'auto', background: 'rgba(0,0,0,0.3)', padding: '0.75rem', borderRadius: 6 }}>
              {this.state.error?.message}
              {this.state.error?.stack}
            </pre>
          </details>
          {this.props.onReset && (
            <button
              onClick={this.props.onReset}
              className="btn-linear btn-linear-primary"
              style={{ gap: '0.4rem', padding: '0.6rem 1.2rem' }}
            >
              <IconRefresh size={14} /> Recalibrate Systems
            </button>
          )}
        </div>
      );
    }
    return this.props.children;
  }
}