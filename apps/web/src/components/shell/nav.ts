import type { IconName } from '@/components/ui';

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  /** Second key of the "G then …" shortcut. */
  key: string;
}

export const NAV: NavItem[] = [
  { href: '/desk', label: 'Desk', icon: 'desk', key: 'd' },
  { href: '/setups', label: 'Setups', icon: 'setups', key: 's' },
  { href: '/journal', label: 'Journal', icon: 'journal', key: 'j' },
  { href: '/trades', label: 'Trades', icon: 'trades', key: 't' },
  { href: '/analytics', label: 'Analytics', icon: 'analytics', key: 'a' },
  { href: '/backtest', label: 'Backtest', icon: 'backtest', key: 'b' },
  { href: '/playbook', label: 'Playbook', icon: 'playbook', key: 'p' },
  { href: '/account', label: 'Account', icon: 'account', key: 'c' },
];

export const isActive = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);
