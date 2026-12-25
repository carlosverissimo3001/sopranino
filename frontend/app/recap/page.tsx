import type { Metadata } from 'next';
import { RecapPage } from '@/components/recap/RecapPage';

export const metadata: Metadata = {
  title: 'Your 2026',
};

export default function Page() {
  return <RecapPage />;
}
