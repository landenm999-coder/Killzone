import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Killzone',
    short_name: 'Killzone',
    description: 'NQ/ES futures desk: TJR model setups, live alerts and trade journal.',
    start_url: '/desk',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#0B0D10',
    theme_color: '#0B0D10',
    categories: ['finance', 'productivity'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
    shortcuts: [
      { name: 'Desk', url: '/desk', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
      { name: 'Log trade', url: '/trades?new=1', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
      { name: 'Journal', url: '/journal', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
    ],
  };
}
