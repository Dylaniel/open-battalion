import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ISSUE_REPORT_URL } from '../utils/appLinks';
import AppErrorBoundary, {
  type AppErrorBoundaryProps,
  type AppErrorBoundaryState,
} from './AppErrorBoundary';

class ForcedErrorBoundary extends AppErrorBoundary {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: true,
      exportMessage: null,
    } satisfies AppErrorBoundaryState;
  }
}

describe('AppErrorBoundary', () => {
  it('switches to error state via getDerivedStateFromError', () => {
    expect(AppErrorBoundary.getDerivedStateFromError(new Error('boom'))).toEqual({
      hasError: true,
    });
  });

  it('renders children normally when there is no error', () => {
    const html = renderToStaticMarkup(
      createElement(AppErrorBoundary, null, createElement('p', null, 'App ok'))
    );
    expect(html).toBe('<p>App ok</p>');
  });

  it('renders the recovery screen with reload, export, and report link on error', () => {
    const html = renderToStaticMarkup(createElement(ForcedErrorBoundary, null, 'hidden'));
    expect(html).toContain('role="alert"');
    expect(html).toContain('Something went wrong');
    expect(html).toContain('Your saved armies are stored in your browser and were not deleted.');
    expect(html).toContain('Reload App');
    expect(html).toContain('Export Saved Armies');
    expect(html).toContain(`href="${ISSUE_REPORT_URL}"`);
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain('hidden');
  });
});
