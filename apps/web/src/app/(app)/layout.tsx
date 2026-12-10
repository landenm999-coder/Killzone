import { redirect } from 'next/navigation';
import { AppShell } from '@/components/shell';
import { getSessionUser } from '@/server/supabase';
import { isDemoServer } from '@/server/env';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Real mode: everything behind sign-in (magic link). Demo mode (NEXT_PUBLIC_DEMO=1) stays open.
  if (!isDemoServer() && !(await getSessionUser())) redirect('/sign-in');
  return <AppShell>{children}</AppShell>;
}
