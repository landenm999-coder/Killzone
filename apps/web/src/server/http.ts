import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { HttpError } from './supabase';

/** Uniform JSON error handling for route handlers. */
export function errorResponse(e: unknown): NextResponse {
  if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
  if (e instanceof ZodError) return NextResponse.json({ error: 'Invalid request', issues: e.issues.map((i) => `${i.path.join('.')}: ${i.message}`) }, { status: 400 });
  console.error('[killzone api]', e);
  return NextResponse.json({ error: e instanceof Error ? e.message : 'Internal error' }, { status: 500 });
}

/** Constant-time string compare (secrets). */
export function safeEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
