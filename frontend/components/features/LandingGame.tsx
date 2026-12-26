'use client';

import { Fragment } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { GamePage } from '@/components/game/GamePage';
import { useHasFinishedRound } from '@/hooks/game/useHasFinishedRound';
import { gameInOneLine } from '@/lib/snippet-timeline';

/**
 * What a visitor with no session lands on: a round they can play with one tap,
 * rather than a page about one. Nothing is started until that tap, since this
 * page is crawled and a page load must not mint a user.
 */
export function LandingGame({
  canSignIn,
  hasPlayed,
}: {
  canSignIn: boolean;
  /** What the server read: this browser has finished a round before. */
  hasPlayed: boolean;
}) {
  const newPlayer = !useHasFinishedRound(hasPlayed);

  return (
    <>
      <GamePage
        canSignIn={canSignIn}
        deferStart
        syncUrl
        heading={gameInOneLine().map((sentence) => (
          <Fragment key={sentence}>
            <span className="inline-block">{sentence}</span>{' '}
          </Fragment>
        ))}
        newPlayer={newPlayer}
        headerTrailing={
          // A player with a Spotify-linked account is one tap from it here, not
          // two pages away.
          canSignIn ? (
            <a href="/api/auth/login" className="shrink-0">
              <Button
                variant="spotify"
                className="!h-9 px-4 !rounded-full text-xs font-bold"
              >
                <Image
                  src="/spotify-icon.svg"
                  alt=""
                  width={14}
                  height={14}
                  className="mr-2 shrink-0"
                />
                Continue with Spotify
              </Button>
            </a>
          ) : (
            <Link
              href="/signin?from=landing"
              className="shrink-0 rounded-full border border-fg/15 px-4 py-2 text-xs font-semibold text-fg/70 transition-colors hover:border-fg/30 hover:text-fg"
            >
              Sign in
            </Link>
          )
        }
        afterReveal={
          // The round has minted a session, so the menu has someone to show.
          <Link
            href="/?menu"
            className="mt-4 block text-center text-sm font-semibold text-spotify-green hover:underline"
          >
            More ways to play
          </Link>
        }
      />
    </>
  );
}
