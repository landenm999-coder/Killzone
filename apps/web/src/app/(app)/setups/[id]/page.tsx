import { SetupDetail } from '@/features/setups/SetupDetail';

export const metadata = { title: 'Setup' };

export default async function SetupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SetupDetail id={decodeURIComponent(id)} />;
}
