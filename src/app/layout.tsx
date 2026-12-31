// SPDX-License-Identifier: GPL-3.0-or-later
// Additional terms under GPL-3.0 Section 7(c) and 7(e) apply; see LICENSE and TRADEMARK.md.
import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import '../styles/globals.css';
import ServiceWorkerRegistrar from '../components/ServiceWorkerRegistrar';
import { ThemeProvider } from '../components/ThemeContext';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'OpenBattalion — Tabletop Wargaming Army Builder',
  description: 'OpenBattalion: Build, manage, and battle-plan your tabletop wargaming armies.',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '32x32' },
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  appleWebApp: {
    capable: true,
    title: 'OpenBattalion',
    statusBarStyle: 'black-translucent',
  },
};

export const viewport: Viewport = {
  themeColor: '#0b0d12',
};

// Runs before the first paint, so `dark:` variants are right from the first frame instead of
// after `ThemeProvider`'s effect. It only READS the `theme` key (`ThemeContext` is its one writer)
// and sets the same class the provider sets later. Blocked storage throws on access, so the dark
// default is used then, as in the provider.
const THEME_INIT_SCRIPT = `try{var t=localStorage.getItem('theme');var c=document.documentElement.classList;c.remove('light','dark');c.add(t==='light'?'light':'dark')}catch(e){var c=document.documentElement.classList;c.remove('light','dark');c.add('dark')}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The script changes <html>'s class before React hydrates it, so the server's markup differs.
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className={inter.className}>
        <ThemeProvider>
          <ServiceWorkerRegistrar />
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
