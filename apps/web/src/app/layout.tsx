import type { Metadata, Viewport } from 'next';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Killzone', template: '%s · Killzone' },
  description: 'NQ / ES trading desk: TJR setups detected live, alerts, chart and journal.',
  applicationName: 'Killzone',
  appleWebApp: { capable: true, title: 'Killzone', statusBarStyle: 'black-translucent' },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0b0d10' },
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
  ],
};

/**
 * Sets data-theme before first paint so there is no flash. Stored by the shell
 * (ThemeToggle) under localStorage "kz-theme": "dark" | "light" | "system".
 * "system" leaves the CSS media query in charge.
 */
const themeScript = `(function(){try{var t=localStorage.getItem('kz-theme')||'dark';document.documentElement.setAttribute('data-theme',t);}catch(e){document.documentElement.setAttribute('data-theme','dark');}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
