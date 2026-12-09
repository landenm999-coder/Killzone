'use client';
import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Drawer, Icon, cn } from '@/components/ui';
import { NAV, isActive } from './nav';
import { ThemeButton } from './Rail';

const MAIN = ['/desk', '/setups'] as const;
const AFTER = ['/journal'] as const;

function Tab({ href, label, icon, on }: { href: string; label: string; icon: (typeof NAV)[number]['icon']; on: boolean }) {
  return (
    <Link
      href={href}
      aria-current={on ? 'page' : undefined}
      className={cn('flex flex-1 flex-col items-center justify-center gap-1 text-[10.5px]', on ? 'text-text' : 'text-muted')}
    >
      <Icon name={icon} size={18} />
      {label}
    </Link>
  );
}

/** Phone bottom bar: Desk · Setups · [+ log trade] · Journal · More (sheet). */
export function MobileTabBar({ onLogTrade }: { onLogTrade: () => void }) {
  const pathname = usePathname() ?? '/desk';
  const [more, setMore] = useState(false);
  const item = (h: string) => NAV.find((n) => n.href === h)!;
  const moreItems = NAV.filter((n) => !(MAIN as readonly string[]).includes(n.href) && !(AFTER as readonly string[]).includes(n.href));
  const moreActive = moreItems.some((n) => isActive(pathname, n.href));
  return (
    <>
      <nav
        aria-label="Primary"
        className="safe-b fixed inset-x-0 bottom-0 z-40 border-t border-line bg-panel md:hidden"
      >
        <div className="flex h-14 items-stretch">
          {MAIN.map((h) => {
            const n = item(h);
            return <Tab key={h} href={h} label={n.label} icon={n.icon} on={isActive(pathname, h)} />;
          })}
          <div className="flex flex-1 items-center justify-center">
            <button
              type="button"
              onClick={onLogTrade}
              aria-label="Log trade"
              className="flex h-9 w-12 items-center justify-center rounded-panel bg-accent text-on-accent active:opacity-80"
            >
              <Icon name="plus" size={18} />
            </button>
          </div>
          {AFTER.map((h) => {
            const n = item(h);
            return <Tab key={h} href={h} label={n.label} icon={n.icon} on={isActive(pathname, h)} />;
          })}
          <button
            type="button"
            onClick={() => setMore(true)}
            aria-haspopup="dialog"
            className={cn('flex flex-1 flex-col items-center justify-center gap-1 text-[10.5px]', moreActive ? 'text-text' : 'text-muted')}
          >
            <Icon name="more" size={18} />
            More
          </button>
        </div>
      </nav>
      <Drawer open={more} onClose={() => setMore(false)} title="More" side="bottom">
        <ul className="py-1">
          {moreItems.map((n) => {
            const on = isActive(pathname, n.href);
            return (
              <li key={n.href}>
                <Link
                  href={n.href}
                  onClick={() => setMore(false)}
                  aria-current={on ? 'page' : undefined}
                  className={cn('flex h-12 items-center gap-3 px-4 text-15 hairline-b', on ? 'text-text' : 'text-text/90')}
                >
                  <Icon name={n.icon} className="text-muted" />
                  {n.label}
                  {on ? <Icon name="check" size={14} className="ml-auto text-muted" /> : <Icon name="chevron-right" size={14} className="ml-auto text-faint" />}
                </Link>
              </li>
            );
          })}
        </ul>
        <div className="safe-b px-4 py-3">
          <ThemeButton withLabel className="h-10 w-full px-2" />
        </div>
      </Drawer>
    </>
  );
}
