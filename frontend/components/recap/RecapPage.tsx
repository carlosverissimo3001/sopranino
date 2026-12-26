'use client';

import Link from 'next/link';
import { AppHeader } from '@/components/features/AppHeader';
import { AppFooter } from '@/components/features/AppFooter';
import { Button } from '@/components/ui/button';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { useMe } from '@/hooks/auth/useMe';
import { useRecap } from '@/hooks/me/useRecap';
import { songs } from '@/lib/recap';
import type { RecapDto } from '@/sdk';
import { RecapStory } from './RecapStory';

export function RecapPage() {
  const { data: user } = useMe();
  const { data: recap, isError, refetch } = useRecap();

  if (recap?.ready && recap.songsNamed > 0) return <RecapStory recap={recap} />;

  return (
    <main className="flex min-h-screen flex-col text-fg">
      <AppHeader user={user ?? undefined} />

      <div className="mx-auto w-full max-w-xl flex-1 px-5 py-10 sm:py-14">
        {recap ? (
          recap.ready ? (
            <NoneNamed recap={recap} />
          ) : (
            <NotYet recap={recap} />
          )
        ) : isError ? (
          <div className="py-16 text-center">
            <p className="text-fg/60">Your year would not load.</p>
            <Button
              variant="outline"
              className="mt-4"
              onClick={() => void refetch()}
            >
              Try again
            </Button>
          </div>
        ) : (
          <div className="flex justify-center py-24">
            <LoadingSpinner size="md" />
          </div>
        )}
      </div>

      <AppFooter />
    </main>
  );
}

/** Ten misses is still a year, but there is no story to tell in it yet. */
function NoneNamed({ recap }: { recap: RecapDto }) {
  return (
    <>
      <h1 className="text-4xl font-bold leading-tight tracking-tight">
        You played {songs(recap.songsPlayed)} in {recap.year}
      </h1>
      <p className="mt-3 text-lg text-fg/60">
        The first one you name is still to come.
      </p>
      <PlayASong />
    </>
  );
}

function NotYet({ recap }: { recap: RecapDto }) {
  return (
    <>
      <h1 className="text-4xl font-bold leading-tight tracking-tight">
        {songs(recap.songsToGo)} to go
      </h1>
      <p className="mt-3 text-lg text-fg/60">
        {recap.songsPlayed === 0
          ? `You have not played a song in ${recap.year} yet.`
          : `You have played ${songs(recap.songsPlayed)} in ${recap.year}.`}{' '}
        At {recap.songsPlayed + recap.songsToGo} there is a year to look back
        on.
      </p>
      <PlayASong />
    </>
  );
}

function PlayASong() {
  return (
    <Button asChild variant="spotify" size="lg" className="mt-8 rounded-full">
      <Link href="/shuffle">Play a song</Link>
    </Button>
  );
}
