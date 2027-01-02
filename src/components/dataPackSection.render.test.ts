import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DataPackStatusResult } from '../utils/dataPackStore';
import DataPackSection from './DataPackSection';

const emptyStatus: DataPackStatusResult = {
  available: true,
  packs: {
    '10th': { edition: '10th', installed: false, unitCount: 0, detachmentCount: 0 },
    '11th': { edition: '11th', installed: false, unitCount: 0, detachmentCount: 0 },
  },
};

const installedStatus: DataPackStatusResult = {
  available: true,
  packs: {
    '10th': {
      edition: '10th',
      installed: true,
      label: 'My 10th Pack',
      unitCount: 1,
      detachmentCount: 3,
    },
    '11th': {
      edition: '11th',
      installed: true,
      label: 'My 11th Pack',
      unitCount: 42,
      detachmentCount: 1,
    },
  },
};

const unavailableStatus: DataPackStatusResult = {
  available: false,
  packs: {
    '10th': { edition: '10th', installed: false, unitCount: 0, detachmentCount: 0 },
    '11th': { edition: '11th', installed: false, unitCount: 0, detachmentCount: 0 },
  },
};

describe('DataPackSection SSR rendering', () => {
  it('renders empty state with Not installed for both editions and no Clear buttons', () => {
    const html = renderToStaticMarkup(
      React.createElement(DataPackSection, { initialStatus: emptyStatus })
    );
    expect(html).toContain('Data Packs');
    expect(html).toContain('10th Ed:');
    expect(html).toContain('11th Ed:');
    expect(html).toContain('Not installed');
    expect(html).not.toContain('>Clear<');
    expect(html).not.toContain('IndexedDB is unavailable');
    expect(html).not.toContain('disabled=""');
  });

  it('renders installed labels, singular/plural counts, and Clear buttons', () => {
    const html = renderToStaticMarkup(
      React.createElement(DataPackSection, { initialStatus: installedStatus })
    );
    expect(html).toContain('My 10th Pack (1 unit, 3 detachments)');
    expect(html).toContain('My 11th Pack (42 units, 1 detachment)');
    expect(html).toContain('>Clear<');
  });

  it('renders unavailable notice and disables file input when IndexedDB is unavailable', () => {
    const html = renderToStaticMarkup(
      React.createElement(DataPackSection, { initialStatus: unavailableStatus })
    );
    expect(html).toContain('role="status"');
    expect(html).toContain('IndexedDB is unavailable');
    expect(html).toContain('disabled=""');
  });
});
