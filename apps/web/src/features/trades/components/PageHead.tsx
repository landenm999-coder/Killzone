import type { ReactNode } from 'react';
import { cn } from '@/components/ui';

/**
 * Page header row (48px, hairline under it): title + meta + actions. Same anatomy as the shell's
 * PageHeader; kept local so the journal pages don't depend on shell internals.
 */
export function PageHead({ title, meta, actions, className, children }: { title: ReactNode; meta?: ReactNode; actions?: ReactNode; className?: string; children?: ReactNode }) {
  return (
    <header className={cn('flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 hairline-b max-sm:px-3', className)}>
      <h1 className="text-15 font-semibold">{title}</h1>
      {meta ? <div className="flex min-w-0 items-center gap-2 text-12 text-muted">{meta}</div> : null}
      {children}
      {actions ? <div className="ml-auto flex shrink-0 items-center gap-1.5">{actions}</div> : null}
    </header>
  );
}
