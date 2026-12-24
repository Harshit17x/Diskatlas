import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from './Button';

interface State {
  error: Error | null;
}

/** Keeps the rest of the app usable when one screen fails. */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="flex flex-col items-center py-24 text-center" role="alert">
        <AlertTriangle className="h-6 w-6 text-secondary" />
        <h1 className="mt-4 text-lg font-semibold tracking-tight">This screen could not be shown</h1>
        <p className="mt-1 text-xs text-secondary">Your files and scans are not affected.</p>
        <Button className="mt-5" variant="primary" size="sm" onClick={() => this.setState({ error: null })}>
          Try again
        </Button>
        <details className="mt-6 max-w-lg text-2xs text-muted">
          <summary className="cursor-pointer">Details to include in a bug report</summary>
          <p className="mt-2 select-text break-words">{error.message}</p>
        </details>
      </div>
    );
  }
}
