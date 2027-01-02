// SPDX-License-Identifier: GPL-3.0-or-later
// Additional terms under GPL-3.0 Section 7(c) and 7(e) apply; see LICENSE and TRADEMARK.md.
'use client';
import AppErrorBoundary from '../components/AppErrorBoundary';
import OpenBattalionApp from '../components/OpenBattalionApp';

export default function Home() {
  return (
    <AppErrorBoundary>
      <OpenBattalionApp />
    </AppErrorBoundary>
  );
}
