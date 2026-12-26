'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Music, X } from 'lucide-react';
import { CoverImage } from '@/components/ui/CoverImage';
import { coverAt } from '@/lib/cover-size';
import { songs } from '@/lib/recap';
import type { RecapDto } from '@/sdk';
import { CoverWall } from './CoverWall';
import { ShareRecap } from './ShareRecap';

interface Screen {
  id: string;
  /** Behind the whole screen; the text on it picks its own colour to match. */
  className: string;
  content: ReactNode;
}

const TITLE =
  'text-balance text-[clamp(2.5rem,12cqw,4rem)] font-bold leading-[0.95] tracking-tight';

const ARROW =
  'pointer-events-auto flex h-16 w-16 items-center justify-center rounded-full text-white/60 transition-colors hover:bg-white/10 hover:text-white';

/** One idea a screen, and only the ones this player has something for. */
function screensFor(recap: RecapDto): Screen[] {
  // Once is luck. These screens praise the player, so they wait for a reason.
  const known = recap.topArtists.filter((artist) => artist.songsNamed > 1);
  const [first, ...others] = known;
  const firstTry = recap.firstTrySongs ?? [];
  const decadeCovers = recap.decadeCovers ?? [];
  const extras: ({ value: number; label: string } | false)[] = [
    recap.bestDailyStreak > 1 && {
      value: recap.bestDailyStreak,
      label: 'days in a row on the daily song',
    },
    recap.bestSpeedRun > 0 && {
      value: recap.bestSpeedRun,
      label: 'in a row on your best speed run',
    },
    recap.roomsPlayed > 0 && {
      value: recap.roomsPlayed,
      label:
        recap.roomsPlayed === 1
          ? 'room played with friends'
          : 'rooms played with friends',
    },
  ];
  const played = extras.filter((extra) => extra !== false);

  const screens: (Screen | false | undefined)[] = [
    {
      id: 'opening',
      className: 'bg-black text-white',
      content: (
        <>
          <CoverWall covers={recap.covers ?? []} />
          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/70 via-40% to-black/20" />
          <div className="relative mt-auto">
            <p className="text-xl font-bold">Your {recap.year}</p>
            <h1 className={`${TITLE} mt-2`}>
              You named{' '}
              <span className="text-[#1ED760]">{songs(recap.songsNamed)}</span>
            </h1>
            <p className="mt-4 text-lg text-white/80">
              out of the {recap.songsPlayed.toLocaleString('en')} you played.
            </p>
          </div>
        </>
      ),
    },
    first && {
      id: 'artist',
      className: 'bg-black text-white',
      content: (
        <>
          <div aria-hidden className="absolute inset-x-0 top-0 h-[72%]">
            <CoverImage
              src={first.imageUrl}
              fill
              sizes="(min-width: 640px) 440px, 100vw"
              className="object-cover"
              fallback={<div className="h-full w-full bg-spotify-green" />}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black via-black/10 to-black/40" />
          </div>
          <div className="relative mt-auto">
            <p className="text-xl font-bold">Nobody gets past you like</p>
            <h2 className={`${TITLE} mt-2 break-words`}>{first.name}</h2>
            <p className="mt-4 text-lg text-white/80">
              You named {songs(first.songsNamed)} of theirs.
            </p>
          </div>
        </>
      ),
    },
    others.length > 0 && {
      id: 'top-artists',
      className: 'bg-[#1ED760] text-black',
      content: (
        <div className="my-auto">
          <h2 className={TITLE}>Artists you know by heart</h2>
          <ol className="mt-8 space-y-3">
            {known.map((artist, i) => (
              <motion.li
                key={artist.name}
                initial={{ opacity: 0, x: 40 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.15 + i * 0.08 }}
                className="flex items-center gap-4"
              >
                <Cover src={artist.imageUrl} className="h-16 w-16" />
                <span className="min-w-0 flex-1 truncate text-xl font-bold">
                  {artist.name}
                </span>
                <span className="text-2xl font-bold tabular-nums">
                  <span className="sr-only">songs named: </span>
                  {artist.songsNamed}
                </span>
              </motion.li>
            ))}
          </ol>
        </div>
      ),
    },
    recap.firstTryWins > 0 && {
      id: 'first-try',
      className: 'bg-[#FF5A36] text-black',
      content: (
        <>
          {firstTry.length > 0 && (
            <div className="relative mx-auto mt-6 aspect-square w-[78%]">
              {firstTry
                .map((song, i) => (
                  <motion.div
                    key={`${song.name}-${song.artistName}`}
                    initial={{ opacity: 0, y: 60, rotate: 0 }}
                    animate={{ opacity: 1, y: 0, rotate: [-4, 9, -15][i] }}
                    transition={{
                      delay: 0.1 + (2 - i) * 0.1,
                      type: 'spring',
                      bounce: 0.3,
                    }}
                    className="absolute inset-0"
                  >
                    <Cover
                      src={song.imageUrl}
                      className="h-full w-full !rounded-2xl shadow-2xl"
                    />
                  </motion.div>
                ))
                .reverse()}
            </div>
          )}
          <div className="relative mt-auto">
            <h2 className={TITLE}>
              {songs(recap.firstTryWins)} from a tenth of a second
            </h2>
            {firstTry[0] && (
              <p className="mt-4 text-lg font-medium text-black/80">
                The last one was {firstTry[0].name} by {firstTry[0].artistName}.
              </p>
            )}
          </div>
        </>
      ),
    },
    recap.topDecade !== undefined &&
      decadeCovers.length >= 3 && {
        id: 'decade',
        className: 'bg-[#FFC83D] text-black',
        content: (
          <>
            <div aria-hidden className="-mx-6 mt-4 grid grid-cols-3 gap-1.5">
              {decadeCovers
                .slice(0, decadeCovers.length === 6 ? 6 : 3)
                .map((cover) => (
                  <Cover
                    key={cover}
                    src={cover}
                    className="aspect-square w-full !rounded-none"
                  />
                ))}
            </div>
            <div className="mt-auto">
              <p className="text-xl font-bold">You were at your best in the</p>
              <h2 className="text-[clamp(5rem,30cqw,9rem)] font-bold leading-[0.9] tracking-tighter">
                {recap.topDecade}s
              </h2>
            </div>
          </>
        ),
      },
    played.length > 0 && {
      id: 'extras',
      className: 'bg-[#2B4BFF] text-white',
      content: (
        <div className="my-auto">
          <h2 className="text-xl font-bold">And while you were at it</h2>
          <dl className="mt-8 space-y-8">
            {played.map((extra) => (
              <div key={extra.label} className="flex flex-col-reverse">
                <dt className="text-lg text-white/85">{extra.label}</dt>
                <dd className="text-[clamp(4.5rem,24cqw,7rem)] font-bold leading-[0.9] tracking-tighter tabular-nums">
                  {extra.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ),
    },
    {
      id: 'share',
      className: 'bg-[#121212] text-white',
      content: <ShareRecap recap={recap} />,
    },
  ];
  return screens.filter((screen): screen is Screen => !!screen);
}

function Cover({ src, className }: { src?: string; className: string }) {
  return (
    <span
      className={`relative block shrink-0 overflow-hidden rounded-lg bg-black/20 ${className}`}
    >
      <CoverImage
        src={src && coverAt(src, 500)}
        fill
        unoptimized
        className="object-cover"
        fallback={
          <Music className="absolute inset-0 m-auto h-1/3 w-1/3 opacity-40" />
        }
      />
    </span>
  );
}

/**
 * The year as a story to tap through. It never moves on by itself: a screen
 * stays for as long as it takes to read it, or to take a picture of it.
 */
export function RecapStory({ recap }: { recap: RecapDto }) {
  const screens = screensFor(recap);
  const [index, setIndex] = useState(0);
  const screen = screens[Math.min(index, screens.length - 1)];
  const isLast = index >= screens.length - 1;
  const screenRef = useRef<HTMLElement>(null);
  const moved = useRef(false);

  const go = (step: 1 | -1) => {
    moved.current = true;
    setIndex((now) => Math.min(Math.max(now + step, 0), screens.length - 1));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      moved.current = true;
      setIndex((now) =>
        Math.min(
          Math.max(now + (e.key === 'ArrowRight' ? 1 : -1), 0),
          screens.length - 1,
        ),
      );
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screens.length]);

  // So a screen reader reads the screen that arrived, not the button pressed.
  useEffect(() => {
    if (moved.current) screenRef.current?.focus({ preventScroll: true });
  }, [index]);

  return (
    <main className="fixed inset-0 z-50 flex items-center justify-center bg-black sm:p-6">
      <div className="relative h-full w-full overflow-hidden [container-type:inline-size] sm:aspect-[9/16] sm:h-auto sm:max-h-full sm:w-[min(440px,calc((100dvh-3rem)*9/16))] sm:rounded-3xl">
        <AnimatePresence initial={false}>
          <motion.section
            key={screen.id}
            ref={screenRef}
            tabIndex={-1}
            aria-label={`${index + 1} of ${screens.length}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className={`absolute inset-0 flex flex-col overflow-hidden px-6 pb-[max(2.5rem,env(safe-area-inset-bottom))] pt-[calc(env(safe-area-inset-top)+4.5rem)] outline-none ${screen.className}`}
          >
            {screen.content}
          </motion.section>
        </AnimatePresence>

        {/* The sides of the screen, as in any story. Not over the last one,
            whose button is what a tap is for. */}
        <button
          type="button"
          onClick={() => go(-1)}
          disabled={index === 0}
          aria-label="Previous"
          className={`absolute bottom-0 left-0 top-16 z-10 touch-manipulation outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-white ${isLast ? 'w-1/6' : 'w-1/3'}`}
        />
        {!isLast && (
          <button
            type="button"
            onClick={() => go(1)}
            aria-label="Next"
            className="absolute bottom-0 right-0 top-16 z-10 w-2/3 touch-manipulation outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-white"
          />
        )}

        <div
          className={`absolute inset-x-0 top-0 z-20 px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)] ${screen.className.includes('text-black') ? 'text-black' : 'text-white'}`}
        >
          <div aria-hidden className="flex gap-1">
            {screens.map((each, i) => (
              <span
                key={each.id}
                className={`h-1 flex-1 rounded-full bg-current ${i <= index ? '' : 'opacity-30'}`}
              />
            ))}
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span className="text-sm font-black italic tracking-tight">
              SOPRANINO
            </span>
            <Link
              href="/"
              aria-label="Close"
              className="-mr-2 flex h-11 w-11 items-center justify-center"
            >
              <X className="h-6 w-6" />
            </Link>
          </div>
        </div>
      </div>

      {/* A mouse has nothing to say the sides can be clicked. These repeat the
          two buttons above, so the keyboard and screen readers skip them. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-1/2 hidden w-[600px] -translate-x-1/2 items-center justify-between sm:flex"
      >
        <button
          type="button"
          tabIndex={-1}
          onClick={() => go(-1)}
          className={`${ARROW} ${index === 0 ? 'invisible' : ''}`}
        >
          <ChevronLeft className="h-10 w-10" />
        </button>
        <button
          type="button"
          tabIndex={-1}
          onClick={() => go(1)}
          className={`${ARROW} ${isLast ? 'invisible' : ''}`}
        >
          <ChevronRight className="h-10 w-10" />
        </button>
      </div>
    </main>
  );
}
