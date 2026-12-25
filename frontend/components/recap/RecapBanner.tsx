'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { useRecap } from '@/hooks/me/useRecap';
import { isRecapSeason, songs } from '@/lib/recap';

/** Points at the recap around new year, for players who have one to see. */
export function RecapBanner() {
  const inSeason = isRecapSeason();
  const { data: recap } = useRecap({ enabled: inSeason });

  if (!inSeason || !recap?.ready) return null;

  return (
    <Link
      href="/recap"
      className="flex items-center justify-between gap-4 rounded-2xl bg-spotify-green px-5 py-4 text-black transition-opacity hover:opacity-90"
    >
      <span>
        <span className="block text-lg font-bold leading-tight">
          Your {recap.year} is ready
        </span>
        <span className="mt-0.5 block text-sm font-medium">
          You played {songs(recap.songsPlayed)} this year. See how it went.
        </span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0" aria-hidden />
    </Link>
  );
}
