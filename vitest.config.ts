import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({
  resolve: { alias: { '@': r('./apps/web/src'), '@kz/core': r('./packages/core/src'), '@kz/engine': r('./packages/engine/src'), '@kz/data': r('./packages/data/src'), '@kz/broker': r('./packages/broker/src') } },
  test: { include: ['packages/*/test/**/*.test.ts', 'apps/web/src/**/*.test.ts'] },
});
