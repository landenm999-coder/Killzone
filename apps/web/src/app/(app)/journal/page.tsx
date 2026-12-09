import { Suspense } from 'react';
import { JournalPage } from '@/features/journal/JournalPage';

export const metadata = { title: 'Journal · Killzone' };

export default function Page() {
  return (
    <Suspense>
      <JournalPage />
    </Suspense>
  );
}
