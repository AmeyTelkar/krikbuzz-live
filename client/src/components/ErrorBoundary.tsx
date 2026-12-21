import { Component, type ReactNode } from 'react';

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto max-w-lg p-6 text-center">
          <div className="panel-surface p-6 space-y-3">
            <h1 className="font-display text-xl font-bold">Something went wrong</h1>
            <p className="text-sm text-[var(--muted)]">
              Reload to reconnect to the live scorecard cleanly from the server.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="cta-lime min-h-[44px] px-5 text-sm"
            >
              Reload match centre
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
