// Generates the PWA icon set from one SVG mark: a candle whose lower wick sweeps through a level.
// Monochrome, no gradients. Run: node apps/web/src/server/scripts/gen-icons.mjs
import sharp from 'sharp';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../public/icons');
mkdirSync(out, { recursive: true });

const BG = '#0B0D10';
const FG = '#E6E8EB';
const MUTED = '#8B93A1';

/** @param {{ bg?: string|null, fg?: string, level?: string, scale?: number, radius?: number }} o */
function mark({ bg = BG, fg = FG, level = MUTED, scale = 1, radius = 0 } = {}) {
  const s = scale;
  const c = 256;
  const t = (x) => c + (x - c) * s; // scale around centre
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
${bg ? `<rect width="512" height="512" rx="${radius}" fill="${bg}"/>` : ''}
<line x1="${t(104)}" y1="${t(312)}" x2="${t(408)}" y2="${t(312)}" stroke="${level}" stroke-width="${14 * s}" stroke-linecap="butt"/>
<line x1="${t(256)}" y1="${t(104)}" x2="${t(256)}" y2="${t(392)}" stroke="${fg}" stroke-width="${16 * s}" stroke-linecap="butt"/>
<rect x="${t(212)}" y="${t(160)}" width="${88 * s}" height="${120 * s}" fill="${fg}"/>
</svg>`;
}

const files = {
  'icon.svg': mark({ radius: 96 }),
  'icon-any.svg': mark({ radius: 0 }),
  'maskable.svg': mark({ radius: 0, scale: 0.72 }),
  'badge.svg': mark({ bg: null, fg: '#FFFFFF', level: '#FFFFFF' }),
};
for (const [name, svg] of Object.entries(files)) writeFileSync(path.join(out, name), svg);

const png = async (svg, size, name) => sharp(Buffer.from(svg)).resize(size, size).png({ compressionLevel: 9 }).toFile(path.join(out, name));
await png(files['icon-any.svg'], 192, 'icon-192.png');
await png(files['icon-any.svg'], 512, 'icon-512.png');
await png(files['maskable.svg'], 192, 'maskable-192.png');
await png(files['maskable.svg'], 512, 'maskable-512.png');
await png(files['icon-any.svg'], 180, 'apple-touch-icon.png');
await png(files['badge.svg'], 96, 'badge-96.png');
await png(files['icon.svg'], 32, 'favicon-32.png');
console.log('icons written to', out);
