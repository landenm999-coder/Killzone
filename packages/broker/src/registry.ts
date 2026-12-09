/**
 * Broker registry: what the Account page lists, and the single factory the server uses.
 * Adapters are constructed server-side only (credentials never reach the browser).
 */
import type { BrokerAdapter, BrokerId } from '@kz/core';
import { PaperBroker, type PaperBrokerOptions } from './paper';
import { ProjectXAdapter, type ProjectXAdapterOptions } from './projectx/adapter';
import { TradovateAdapter, type TradovateConfig } from './tradovate';

export type BrokerStatus = 'active' | 'skeleton' | 'stub' | 'planned';

export interface BrokerDescriptor {
  id: BrokerId;
  label: string;
  status: BrokerStatus;
  /** One line for the connection card. */
  summary: string;
  /** Firms known to offer this platform (verify with the firm). */
  firms: string[];
  /** What the user must provide, in order. */
  needs: string[];
  /** What the app does once connected. */
  provides: string[];
  /** Server env vars the adapter reads. */
  env: string[];
}

export const BROKERS: BrokerDescriptor[] = [
  {
    id: 'paper',
    label: 'Paper',
    status: 'active',
    summary: 'Built in. Balance and risk come from your journal.',
    firms: [],
    needs: [],
    provides: ['Balance from journal trades', 'Risk meters against your chosen preset'],
    env: [],
  },
  {
    id: 'projectx',
    label: 'ProjectX',
    status: 'skeleton',
    summary: 'TopstepX and other ProjectX-based prop firms. REST + real-time hubs.',
    firms: ['Topstep (TopstepX)'], // TODO(verify) other ProjectX firms
    needs: ['ProjectX username', 'API key from the platform settings (API access add-on)', 'Server env KZ_BROKER_NETWORK=1'],
    provides: [
      'Real-time NQ/ES data replaces synthetic bars',
      'Fills auto-journal as trades (source: broker)',
      'Live balance, open P&L and drawdown from the firm',
      'Optional tap-to-confirm order entry (off by default)',
    ],
    env: ['PROJECTX_USERNAME', 'PROJECTX_API_KEY', 'PROJECTX_ENV', 'KZ_BROKER_NETWORK'],
  },
  {
    id: 'tradovate',
    label: 'Tradovate',
    status: 'stub',
    summary: 'Interface only. Many firms run on Tradovate but restrict API access.',
    firms: ['Apex', 'Topstep', 'others'], // TODO(verify)
    needs: ['Tradovate API add-on', 'App id, cid and secret', 'Firm permission for API access'],
    provides: ['Same as ProjectX once implemented'],
    env: ['TRADOVATE_*'],
  },
  {
    id: 'rithmic',
    label: 'Rithmic',
    status: 'planned',
    summary: 'Not planned for now: R|Protocol needs a paid conformance test.',
    firms: ['Apex', 'Topstep', 'others'],
    needs: ['Rithmic conformance approval'],
    provides: [],
    env: [],
  },
];

export type BrokerFactoryConfig =
  | { id: 'paper'; options: PaperBrokerOptions }
  | { id: 'projectx'; options: ProjectXAdapterOptions }
  | { id: 'tradovate'; options?: Partial<TradovateConfig> };

export function createBroker(cfg: BrokerFactoryConfig): BrokerAdapter {
  switch (cfg.id) {
    case 'paper':
      return new PaperBroker(cfg.options);
    case 'projectx':
      return new ProjectXAdapter(cfg.options);
    case 'tradovate':
      return new TradovateAdapter(cfg.options);
  }
}

export function brokerDescriptor(id: BrokerId): BrokerDescriptor | undefined {
  return BROKERS.find((b) => b.id === id);
}

/** Read ProjectX config from server env. Network stays off unless KZ_BROKER_NETWORK=1. */
export function projectXConfigFromEnv(env: Record<string, string | undefined>) {
  return {
    userName: env.PROJECTX_USERNAME ?? '',
    apiKey: env.PROJECTX_API_KEY ?? '',
    env: (env.PROJECTX_ENV === 'demo' ? 'demo' : 'topstepx') as 'demo' | 'topstepx',
    apiBaseUrl: env.PROJECTX_API_URL || undefined,
    rtcBaseUrl: env.PROJECTX_RTC_URL || undefined,
    networkEnabled: env.KZ_BROKER_NETWORK === '1',
    live: env.PROJECTX_LIVE === '1',
  };
}
