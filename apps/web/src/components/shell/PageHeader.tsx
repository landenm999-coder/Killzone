import type { ReactNode } from 'react';
import { cn } from '@/components/ui';

export interface PageHeaderProps {
  title: ReactNode;
  /** Muted text after the title (count, date range). */
  meta?: ReactNode;
  /** Right side: filters, primary action. */
  actions?: ReactNode;
  /** Optional row under the title (tabs). */
  children?: ReactNode;
  className?: string;
}

/** Standard 48px page header with a hairline. Every page starts with one. */
export function PageHeader({ title, meta, actions, children, className }: PageHeaderProps) {
  return (
    <div className={cn('border-b border-line', className)}>
      <div className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 sm:px-4">
        <h1 className="text-15 font-semibold">{title}</h1>
        {meta ? <span className="num text-12 text-muted">{meta}</span> : null}
        {actions ? <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children ? <div className="px-3 sm:px-4">{children}</div> : null}
    </div>
  );
}
