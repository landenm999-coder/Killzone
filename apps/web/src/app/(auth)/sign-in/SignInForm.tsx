'use client';
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Button, Field, Input, Panel } from '@/components/ui';
import { isDemoEnv } from '@/lib/env';

export function SignInForm({ initialError, next }: { initialError: string | null; next: string }) {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(initialError);
  const demo = isDemoEnv();

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setState('sending');
    try {
      const { supabaseBrowser } = await import('@/lib/supabase/browser');
      const redirect = `${window.location.origin}/api/auth/callback?next=${encodeURIComponent(next)}`;
      const { error: err } = await supabaseBrowser().auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: redirect } });
      if (err) throw err;
      setState('sent');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the link');
      setState('idle');
    }
  }

  return (
    <Panel title="Killzone" meta="Sign in" variant="boxed" className="w-full max-w-sm">
      {demo ? (
        <div className="flex flex-col gap-3">
          <p className="text-muted">Demo mode. Supabase is not configured, so data stays in this browser and the market is a replay.</p>
          <Link href="/desk" className="text-accent underline-offset-2 hover:underline">Open the desk</Link>
        </div>
      ) : state === 'sent' ? (
        <div className="flex flex-col gap-3" aria-live="polite">
          <p>Link sent to <span className="num">{email}</span>.</p>
          <p className="text-muted">Open it on this device. It expires in one hour.</p>
          <Button variant="ghost" onClick={() => setState('idle')}>Use a different email</Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
          <Field label="Email" error={error ?? undefined}>
            {(id) => (
              <Input id={id} type="email" autoComplete="email" inputMode="email" required autoFocus value={email}
                onChange={(e) => setEmail(e.target.value)} invalid={!!error} placeholder="you@example.com" />
            )}
          </Field>
          <Button type="submit" variant="primary" block loading={state === 'sending'} disabled={!/^\S+@\S+\.\S+$/.test(email)}>
            Email me a sign-in link
          </Button>
        </form>
      )}
    </Panel>
  );
}
