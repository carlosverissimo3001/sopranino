'use client';

import Link from 'next/link';
import { Download, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { AppHeader } from '@/components/features/AppHeader';
import { AppFooter } from '@/components/features/AppFooter';
import { Button } from '@/components/ui/button';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { useMe } from '@/hooks/auth/useMe';
import { useRecap } from '@/hooks/me/useRecap';
import { useRecapImage } from '@/hooks/me/useRecapImage';
import { recapFacts, songs } from '@/lib/recap';
import { shareImage } from '@/lib/share';
import type { RecapDto } from '@/sdk';

export function RecapPage() {
  const { data: user } = useMe();
  const { data: recap, isError, refetch } = useRecap();

  return (
    <main className="flex min-h-screen flex-col text-fg">
      <AppHeader user={user ?? undefined} />

      <div className="mx-auto w-full max-w-xl flex-1 px-5 py-10 sm:py-14">
        {recap ? (
          recap.ready ? (
            <Recap recap={recap} />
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

function Recap({ recap }: { recap: RecapDto }) {
  const facts = recapFacts(recap);
  const [first] = recap.topArtists;
  // Ten misses is still a year, but not one to put in a headline or send on.
  const namedAny = recap.songsNamed > 0;

  return (
    <>
      <h1 className="text-xl font-bold">Your {recap.year}</h1>

      <p className="mt-6 text-5xl font-bold leading-[1.05] tracking-tight sm:text-6xl">
        You {namedAny ? 'named' : 'played'}{' '}
        <span className="whitespace-nowrap text-spotify-green">
          {songs(namedAny ? recap.songsNamed : recap.songsPlayed)}
        </span>
      </p>
      <p className="mt-3 text-lg text-fg/60">
        {namedAny
          ? `out of the ${recap.songsPlayed.toLocaleString('en')} you played.`
          : 'The first one you name is still to come.'}
      </p>

      {first && (
        <section className="mt-12">
          <h2 className="text-xl font-bold">Artists you got most</h2>
          <ol className="mt-4 space-y-4">
            {recap.topArtists.map((artist) => (
              <li key={artist.name}>
                <div className="flex items-baseline justify-between gap-4">
                  <span className="min-w-0 truncate font-semibold">
                    {artist.name}
                  </span>
                  <span className="shrink-0 text-sm tabular-nums text-fg/60">
                    {songs(artist.songsNamed)}
                  </span>
                </div>
                <div className="mt-1.5 h-2 rounded-full bg-fg/10" aria-hidden>
                  <div
                    className="h-full rounded-full bg-spotify-green"
                    style={{
                      width: `${(artist.songsNamed / first.songsNamed) * 100}%`,
                    }}
                  />
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {facts.length > 0 && (
        <dl className="mt-12 divide-y divide-fg/10 border-y border-fg/10">
          {facts.map((fact) => (
            <div
              key={fact.label}
              className="flex items-baseline justify-between gap-6 py-4"
            >
              <dt className="text-fg/60">{fact.label}</dt>
              <dd className="shrink-0 text-2xl font-bold tabular-nums">
                {fact.value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {namedAny ? <ShareRecap recap={recap} /> : <PlayASong />}
    </>
  );
}

function ShareRecap({ recap }: { recap: RecapDto }) {
  const { data: image, isError, refetch } = useRecapImage(recap.songsPlayed);

  const share = async () => {
    if (!image) return void refetch();
    const outcome = await shareImage(image, `sopranino-${recap.year}.png`);
    if (outcome === 'saved') toast.success('Image saved');
  };

  return (
    <div className="mt-12">
      <Button
        variant="spotify"
        size="lg"
        className="w-full rounded-full hover:scale-100"
        onClick={() => void share()}
        disabled={!image && !isError}
      >
        {/* Which of the two happens depends on the pointer, as in shareImage. */}
        <Share2 className="mr-2 hidden h-5 w-5 [@media(pointer:coarse)]:block" />
        <Download className="mr-2 h-5 w-5 [@media(pointer:coarse)]:hidden" />
        {isError ? 'Try the image again' : 'Share your year'}
      </Button>
      <p className="mt-3 text-center text-sm text-fg/60">
        Makes an image. Nobody sees your numbers unless you send it.
      </p>
    </div>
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
