import { Suspense } from 'react';
import { TradesPage } from '@/features/trades';

export const metadata = { title: 'Trades · Killzone' };

export default function Page() {
  return (
    <Suspense>
      <TradesPage />
    </Suspense>
  );
}
