import type { Metadata } from 'next';
import { SignInForm } from './SignInForm';

export const metadata: Metadata = { title: 'Sign in · Killzone' };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const sp = await searchParams;
  return (
    <main className="grid min-h-dvh place-items-center bg-bg px-4 text-text">
      <SignInForm initialError={sp.error ?? null} next={sp.next && sp.next.startsWith('/') && !sp.next.startsWith('//') ? sp.next : '/desk'} />
    </main>
  );
}
