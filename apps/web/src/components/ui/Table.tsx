'use client';
import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from './cn';
import { Icon } from './icons';
import { Skeleton } from './Panel';

export interface Column<T> {
  key: string;
  header: ReactNode;
  /** Cell content. Default: String(row[key]). */
  cell?: (row: T, index: number) => ReactNode;
  /** Value used for sorting. Providing it makes the column sortable. */
  sortValue?: (row: T) => number | string | null | undefined;
  /** Numbers: right-aligned + mono. */
  numeric?: boolean;
  align?: 'left' | 'right' | 'center';
  /** CSS width, e.g. 96 or '12%'. */
  width?: number | string;
  /** Hide below the given breakpoint. */
  hideBelow?: 'sm' | 'md' | 'lg';
  className?: string;
}

export type SortState = { key: string; dir: 'asc' | 'desc' } | null;

export interface TableProps<T> {
  columns: Column<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  /** Highlight a row (open in drawer, focused on chart). */
  selectedKey?: string | null;
  /** Controlled sort; omit for internal state. */
  sort?: SortState;
  onSortChange?: (s: SortState) => void;
  defaultSort?: SortState;
  loading?: boolean;
  /** Rendered in place of rows when empty and not loading. */
  empty?: ReactNode;
  /** Row tint per row, e.g. dim invalidated setups. */
  rowClassName?: (row: T) => string | undefined;
  /** Sticky header inside a scroll container. */
  stickyHeader?: boolean;
  caption?: string;
  className?: string;
  /** Row height: 32 desktop default; 'comfortable' 40 for touch-heavy lists. */
  density?: 'compact' | 'comfortable';
}

const hideCls = { sm: 'max-sm:hidden', md: 'max-md:hidden', lg: 'max-lg:hidden' } as const;

/**
 * Dense data table. 32px rows, hairline separators, mono right-aligned numbers,
 * sortable headers (click or Enter), keyboard-activatable rows.
 */
export function Table<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  selectedKey,
  sort: sortProp,
  onSortChange,
  defaultSort = null,
  loading,
  empty,
  rowClassName,
  stickyHeader = true,
  caption,
  className,
  density = 'compact',
}: TableProps<T>) {
  const [inner, setInner] = useState<SortState>(defaultSort);
  const sort = sortProp !== undefined ? sortProp : inner;
  const setSort = (s: SortState) => {
    if (onSortChange) onSortChange(s);
    if (sortProp === undefined) setInner(s);
  };

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = columns.find((c) => c.key === sort.key);
    if (!col?.sortValue) return rows;
    const sv = col.sortValue;
    const m = sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const va = sv(a);
      const vb = sv(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      return (va < vb ? -1 : va > vb ? 1 : 0) * m;
    });
  }, [rows, sort, columns]);

  const toggle = (c: Column<T>) => {
    if (!c.sortValue) return;
    if (!sort || sort.key !== c.key) setSort({ key: c.key, dir: c.numeric ? 'desc' : 'asc' });
    else if (sort.dir === (c.numeric ? 'desc' : 'asc')) setSort({ key: c.key, dir: c.numeric ? 'asc' : 'desc' });
    else setSort(null);
  };

  const rowH = density === 'compact' ? 'h-8' : 'h-10';
  const alignOf = (c: Column<T>) => c.align ?? (c.numeric ? 'right' : 'left');

  return (
    <div className={cn('relative min-w-0 overflow-x-auto', className)}>
      <table className="w-full border-collapse text-13">
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead className={cn(stickyHeader && 'sticky top-0 z-[1]')}>
          <tr className="h-8 bg-bg hairline-b">
            {columns.map((c) => {
              const active = sort?.key === c.key;
              const al = alignOf(c);
              return (
                <th
                  key={c.key}
                  scope="col"
                  style={{ width: c.width }}
                  aria-sort={active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                  className={cn(
                    'whitespace-nowrap px-3 text-11 font-medium uppercase tracking-[0.05em] text-muted first:pl-3',
                    al === 'right' ? 'text-right' : al === 'center' ? 'text-center' : 'text-left',
                    c.hideBelow && hideCls[c.hideBelow],
                  )}
                >
                  {c.sortValue ? (
                    <button
                      type="button"
                      onClick={() => toggle(c)}
                      className={cn(
                        'group inline-flex items-center gap-1 uppercase hover:text-text',
                        al === 'right' && 'flex-row-reverse',
                        active && 'text-text',
                      )}
                    >
                      {c.header}
                      <Icon
                        name={active ? (sort!.dir === 'asc' ? 'arrow-up' : 'arrow-down') : 'sort'}
                        size={11}
                        className={active ? 'opacity-90' : 'opacity-0 group-hover:opacity-40'}
                      />
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {loading
            ? Array.from({ length: 6 }, (_, i) => (
                <tr key={i} className={cn(rowH, 'hairline-b')}>
                  {columns.map((c) => (
                    <td key={c.key} className={cn('px-3', c.hideBelow && hideCls[c.hideBelow])}>
                      <Skeleton className={cn('h-2.5', c.numeric ? 'ml-auto w-12' : 'w-20')} />
                    </td>
                  ))}
                </tr>
              ))
            : sorted.map((r, i) => {
                const k = rowKey(r);
                const selected = selectedKey === k;
                const onKey = (e: KeyboardEvent) => {
                  if (onRowClick && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onRowClick(r);
                  }
                };
                return (
                  <tr
                    key={k}
                    tabIndex={onRowClick ? 0 : undefined}
                    onClick={onRowClick ? () => onRowClick(r) : undefined}
                    onKeyDown={onRowClick ? onKey : undefined}
                    aria-selected={onRowClick ? selected : undefined}
                    className={cn(
                      rowH,
                      'hairline-b transition-colors duration-[var(--dur)]',
                      onRowClick && 'cursor-pointer hover:bg-hover focus-visible:bg-hover focus-visible:outline-none',
                      selected && 'bg-accent-soft hover:bg-accent-soft',
                      rowClassName?.(r),
                    )}
                  >
                    {columns.map((c) => {
                      const al = alignOf(c);
                      return (
                        <td
                          key={c.key}
                          className={cn(
                            'whitespace-nowrap px-3',
                            al === 'right' ? 'text-right' : al === 'center' ? 'text-center' : 'text-left',
                            c.numeric && 'num',
                            c.hideBelow && hideCls[c.hideBelow],
                            c.className,
                          )}
                        >
                          {c.cell ? c.cell(r, i) : String((r as Record<string, unknown>)[c.key] ?? '')}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
        </tbody>
      </table>
      {!loading && rows.length === 0 && empty ? <div>{empty}</div> : null}
    </div>
  );
}
