import { clsx, type ClassValue } from 'clsx';

/** Join class names. Thin wrapper over clsx so every primitive uses the same helper. */
export function cn(...v: ClassValue[]): string {
  return clsx(v);
}
