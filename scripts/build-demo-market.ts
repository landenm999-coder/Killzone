// Writes the demo-mode market (fixture days) as a static file so the server bundle never reads the repo at runtime.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loadDemoMarket } from '../apps/web/src/server/fixtures';

const m = await loadDemoMarket();
if (!m) { console.error('No fixtures found'); process.exit(1); }
const out = path.resolve('apps/web/public/demo/market.json');
await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(m));
console.log('wrote', out);
