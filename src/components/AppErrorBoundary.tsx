'use client';

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ISSUE_REPORT_URL } from '../utils/appLinks';
import { getBrowserStorage } from '../utils/browserStorage';
import { readEmergencyArmiesExport } from '../utils/emergencyBackup';
import ActionButton from './ActionButton';
import SurfaceCard from './SurfaceCard';

export interface AppErrorBoundaryProps {
  children: ReactNode;
}

export interface AppErrorBoundaryState {
  hasError: boolean;
  exportMessage: string | null;
}

const triggerJsonDownload = (filename: string, text: string): void => {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
};

/** Top-level error boundary that protects saved armies and offers reload, export, and reporting. */
export default class AppErrorBoundary extends Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  public state: AppErrorBoundaryState = {
    hasError: false,
    exportMessage: null,
  };

  public static getDerivedStateFromError(_error: Error): Partial<AppErrorBoundaryState> {
    void _error;
    return { hasError: true };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('AppErrorBoundary caught an error:', error, info);
  }

  private handleReload = (): void => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  private handleExport = (): void => {
    const storage = getBrowserStorage(typeof window !== 'undefined' ? window : undefined);
    const result = readEmergencyArmiesExport(storage);
    if (!result.hasData) {
      this.setState({ exportMessage: 'No saved armies found in this browser.' });
      return;
    }
    try {
      triggerJsonDownload(result.filename, result.text);
      this.setState({ exportMessage: 'Saved armies exported.' });
    } catch {
      this.setState({ exportMessage: 'Could not export saved armies. Try again.' });
    }
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <main
        role="alert"
        className="flex min-h-screen items-center justify-center bg-of-canvas p-4 text-of-ink dark:bg-of-canvas-dark dark:text-of-ink-dark"
      >
        <div className="w-full max-w-[390px]">
          <SurfaceCard className="space-y-4 text-center">
            <h1 className="text-xl font-bold text-of-ink dark:text-of-ink-dark">
              Something went wrong
            </h1>
            <p className="text-sm leading-relaxed text-of-muted dark:text-of-muted-dark">
              Your saved armies are stored in your browser and were not deleted.
            </p>
            <div className="flex flex-col gap-2">
              <ActionButton variant="primary" fullWidth onClick={this.handleReload}>
                Reload App
              </ActionButton>
              <ActionButton variant="secondary" fullWidth onClick={this.handleExport}>
                Export Saved Armies
              </ActionButton>
            </div>
            {this.state.exportMessage !== null && (
              <p role="status" className="text-xs text-of-muted dark:text-of-muted-dark">
                {this.state.exportMessage}
              </p>
            )}
            <p className="pt-1 text-sm">
              <a
                href={ISSUE_REPORT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-of-primary underline hover:opacity-80 dark:text-of-primary-dark"
              >
                Report a Problem
              </a>
            </p>
          </SurfaceCard>
        </div>
      </main>
    );
  }
}
