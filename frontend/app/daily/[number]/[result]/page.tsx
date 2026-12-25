import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AppFooter } from '@/components/features/AppFooter';
import { getGuessResultStyle } from '@/components/game/guess-result-styles';
import { SNIPPET_STEPS } from '@/lib/snippet-timeline';
import {
  readSharedDaily,
  sharedDailyLine,
  sharedDailyScore,
} from '@/lib/daily-share';

interface SharedDailyPageProps {
  params: Promise<{ number: string; result: string }>;
}

export async function generateMetadata({
  params,
}: SharedDailyPageProps): Promise<Metadata> {
  const { number, result } = await params;
  const shared = readSharedDaily(number, result);
  if (!shared) return {};

  const title = `Sopranino #${shared.number}: ${sharedDailyScore(shared)}`;
  const description = `${sharedDailyLine(shared)}. Can you beat it? One song a day, the same for everyone.`;

  return {
    title,
    description,
    // One page for every result anybody shares: nothing to find in a search.
    robots: { index: false },
    openGraph: { title, description, type: 'website' },
    twitter: { card: 'summary_large_image', title, description },
  };
}

/** Where a shared daily result leads: what they got, and the way to play. */
export default async function SharedDailyPage({
  params,
}: SharedDailyPageProps) {
  const { number, result } = await params;
  const shared = readSharedDaily(number, result);
  // A link cut short on its way here still came from somebody who wanted the
  // daily played.
  if (!shared) redirect('/daily');

  return (
    <main
      className="flex min-h-[100svh] flex-col text-fg"
      style={{ background: 'rgb(var(--bg))' }}
    >
      <div className="flex flex-1 flex-col items-center justify-center gap-8 px-6 py-12 text-center">
        <p className="text-sm font-bold text-fg/60">
          Sopranino #{shared.number}
        </p>

        <div
          className="flex gap-2 sm:gap-3"
          role="img"
          aria-label={`${sharedDailyScore(shared)}. ${shared.guesses
            .map((guess) => getGuessResultStyle(guess).label)
            .join(', ')}`}
        >
          {SNIPPET_STEPS.map((seconds, round) => (
            <span
              key={seconds}
              className={`h-10 w-10 rounded-lg sm:h-14 sm:w-14 sm:rounded-xl ${
                shared.guesses[round]
                  ? getGuessResultStyle(shared.guesses[round]).barClass
                  : 'border border-fg/20'
              }`}
            />
          ))}
        </div>

        <div className="space-y-2">
          <h1 className="text-balance text-3xl font-black tracking-tighter sm:text-4xl">
            {sharedDailyLine(shared)}
          </h1>
          {shared.streak && (
            <p className="font-semibold text-amber-600 dark:text-amber-400">
              {shared.streak} days in a row
            </p>
          )}
        </div>

        <div className="flex flex-col items-center gap-3">
          <Link
            href="/daily"
            className="inline-flex h-12 items-center rounded-full bg-spotify-green px-8 text-lg font-semibold text-black transition-colors hover:bg-spotify-green/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spotify-green focus-visible:ring-offset-2 focus-visible:ring-offset-[rgb(var(--bg))]"
          >
            Can you beat it?
          </Link>
          <p className="text-sm text-fg/60">
            One song a day, the same for everyone. No account needed.
          </p>
        </div>
      </div>
      <AppFooter />
    </main>
  );
}
