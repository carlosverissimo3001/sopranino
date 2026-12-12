'use client';

import Image from 'next/image';
import { useState } from 'react';
import { Info } from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { useUnlinkSpotify } from '@/hooks/auth/useUnlinkSpotify';
import type { AuthMeResponseDto } from '@/sdk';

const SMALL_BUTTON =
  'cursor-pointer rounded-full border border-fg/15 px-3 py-1 text-xs font-semibold text-fg/70 transition-colors hover:border-fg/30 hover:bg-fg/5 hover:text-fg disabled:cursor-default disabled:opacity-50';

/**
 * Same rule as the backend's: another way in has to survive the unlink, and a
 * password only counts once its address is proven.
 */
export function canUnlinkSpotify(user: AuthMeResponseDto): boolean {
  return user.googleLinked || (user.hasPassword && !!user.emailVerified);
}

type Step = 'idle' | 'confirm' | 'blocked';

export function SpotifyRow({ user }: { user: AuthMeResponseDto }) {
  const linked = !!user.spotifyUserId;
  const [step, setStep] = useState<Step>('idle');
  const unlink = useUnlinkSpotify();

  const onUnlinkClick = () =>
    setStep(canUnlinkSpotify(user) ? 'confirm' : 'blocked');

  return (
    <div className="px-5 py-4">
      <div className="flex items-center gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-spotify-green">
          <Image src="/spotify-icon.svg" alt="" width={16} height={16} />
        </span>
        <p className="flex-1 text-sm font-bold text-fg">Spotify</p>
        <span
          className={`text-xs font-semibold ${linked ? 'text-spotify-green' : 'text-fg/40'}`}
        >
          {linked ? 'Linked' : 'Not linked'}
        </span>
        {linked && step === 'idle' && (
          <button
            type="button"
            onClick={onUnlinkClick}
            className={SMALL_BUTTON}
          >
            Unlink
          </button>
        )}
        {/* A popover rather than a tooltip, so a tap on a phone opens it. */}
        <Popover>
          <PopoverTrigger
            aria-label="About linking Spotify"
            className="-m-1.5 rounded-full p-1.5 text-fg/35 outline-none transition-colors hover:text-fg/70 focus-visible:ring-2 focus-visible:ring-fg/20"
          >
            <Info className="h-4 w-4" />
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="w-64 border-fg/10 bg-surface/90 p-3 text-xs leading-relaxed text-fg/70 backdrop-blur-md"
          >
            Linking Spotify is invite-only: Spotify lets an app like this link
            five accounts. Anyone can play their own playlists through Deezer.
          </PopoverContent>
        </Popover>
      </div>

      {step === 'blocked' && (
        <div
          role="status"
          className="mt-3 pl-11 text-xs leading-relaxed text-fg/60"
        >
          <p>
            Spotify is the only way into this account. Link Google first, then
            you can unlink Spotify.
          </p>
          <button
            type="button"
            onClick={() => setStep('idle')}
            className="mt-2 cursor-pointer font-semibold text-fg/70 hover:text-fg"
          >
            OK
          </button>
        </div>
      )}

      {step === 'confirm' && (
        <div className="mt-3 pl-11 text-xs leading-relaxed text-fg/60">
          <p>
            Your Spotify playlists will stop showing here, and the picture and
            country from your Spotify profile are deleted. Your games, stats and
            streak stay.
          </p>
          {unlink.error && (
            <p role="alert" className="mt-2 text-red-400">
              {unlink.error.message}
            </p>
          )}
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() =>
                unlink.mutate(undefined, { onSuccess: () => setStep('idle') })
              }
              disabled={unlink.isPending}
              className="cursor-pointer rounded-full bg-red-500/90 px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-red-500 disabled:cursor-default disabled:opacity-50"
            >
              {unlink.isPending ? 'Unlinking…' : 'Unlink Spotify'}
            </button>
            <button
              type="button"
              onClick={() => {
                unlink.reset();
                setStep('idle');
              }}
              disabled={unlink.isPending}
              className={SMALL_BUTTON}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
