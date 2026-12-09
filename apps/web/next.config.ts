import type { NextConfig } from 'next';
const config: NextConfig = { devIndicators: false, transpilePackages: ['@kz/core', '@kz/engine', '@kz/data', '@kz/broker'] };
export default config;
