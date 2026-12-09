'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Icon, Kbd, Tooltip, cn } from '@/components/ui';
import { useTheme, type ThemePref } from '@/hooks/useTheme';
import { NAV, isActive } from './nav';

export function Logo({ className }: { className?: string }) {
  // Monogram: a candle body bracketed by a sweep wick. Drawn, not an emoji/stock glyph.
  return (
    <svg viewBox="0 0 20 20" width={20} height={20} aria-hidden className={className} fill="none">
      <rect x="0.75" y="0.75" width="18.5" height="18.5" rx="4" stroke="currentColor" strokeWidth="1.5" opacity="0.35" />
      <path d="M10 3.5v3M10 13.5v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <rect x="7.5" y="6.5" width="5" height="7" rx="1" fill="currentColor" />
    </svg>
  );
}

const nextTheme: Record<ThemePref, ThemePref> = { dark: 'light', light: 'system', system: 'dark' };
const themeIcon = { dark: 'moon', light: 'sun', system: 'monitor' } as const;

export function ThemeButton({ className, withLabel }: { className?: string; withLabel?: boolean }) {
  const { theme, setTheme } = useTheme();
  const label = `Theme: ${theme}`;
  return (
    <button
      type="button"
      onClick={() => setTheme(nextTheme[theme])}
      aria-label={`${label}. Switch to ${nextTheme[theme]}`}
      title={label}
      className={cn('flex items-center gap-2 rounded-ctl text-muted hover:bg-hover hover:text-text', className)}
    >
      <Icon name={themeIcon[theme]} />
      {withLabel ? <span className="text-13 capitalize">{theme} theme</span> : null}
    </button>
  );
}

/** Desktop left rail: 64px, icon + label, active item marked with a 2px bar. */
export function Rail({ onShortcuts }: { onShortcuts: () => void }) {
  const pathname = usePathname() ?? '/desk';
  return (
    <nav
      aria-label="Primary"
      className="fixed inset-y-0 left-0 z-40 hidden w-16 flex-col border-r border-line bg-panel md:flex"
    >
      <Link href="/desk" className="flex h-11 shrink-0 items-center justify-center text-text hairline-b" aria-label="Killzone — desk">
        <Logo />
      </Link>
      <ul className="flex flex-1 flex-col gap-px py-1.5">
        {NAV.map((n) => {
          const on = isActive(pathname, n.href);
          return (
            <li key={n.href}>
              <Tooltip
                side="right"
                wrapperClassName="flex w-full"
                content={
                  <span className="flex items-center gap-2">
                    {n.label}
                    <span className="flex gap-0.5">
                      <Kbd>G</Kbd>
                      <Kbd>{n.key.toUpperCase()}</Kbd>
                    </span>
                  </span>
                }
              >
                <Link
                  href={n.href}
                  aria-current={on ? 'page' : undefined}
                  className={cn(
                    'relative mx-1.5 flex h-12 flex-1 flex-col items-center justify-center gap-1 rounded-ctl transition-colors duration-[var(--dur)]',
                    on ? 'bg-hover text-text' : 'text-muted hover:bg-hover hover:text-text',
                  )}
                >
                  <span
                    aria-hidden
                    className={cn('absolute -left-1.5 top-3 h-6 w-[2px] rounded-r-full bg-text transition-opacity', on ? 'opacity-100' : 'opacity-0')}
                  />
                  <Icon name={n.icon} />
                  <span className="text-[10.5px] leading-none tracking-[0.01em]">{n.label}</span>
                </Link>
              </Tooltip>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-col items-center gap-1 py-2 hairline-t">
        <button
          type="button"
          onClick={onShortcuts}
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
          className="flex h-8 w-8 items-center justify-center rounded-ctl text-muted hover:bg-hover hover:text-text"
        >
          <Icon name="keyboard" />
        </button>
        <ThemeButton className="h-8 w-8 justify-center" />
      </div>
    </nav>
  );
}
