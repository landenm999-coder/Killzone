import { notFound } from 'next/navigation';
import { Kit } from './Kit';

export const metadata = { title: 'UI kit' };

/** Dev-only catalogue of every primitive. 404 in production builds. */
export default function KitPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <Kit />;
}
