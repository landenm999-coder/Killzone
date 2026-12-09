import { Suspense } from 'react';
import { DeskView } from '@/features/desk/DeskView';

export const metadata = { title: 'Desk' };

export default function DeskPage() {
  return (
    <Suspense>
      <DeskView />
    </Suspense>
  );
}
