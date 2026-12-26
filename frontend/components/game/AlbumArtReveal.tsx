'use client';

import Image from 'next/image';
import { NoSoundHint } from './NoSoundHint';
import { Equalizer } from './StartingRound';
import { motion, AnimatePresence } from 'framer-motion';
import { Music, Pause, Play } from 'lucide-react';

interface AlbumArtRevealProps {
  /**
   * The cover, blurred by the server for this round. Absent until the round's
   * track is known; the box is held either way.
   */
  albumImageUrl?: string | null;
  /** When given, the cover is also the play control on a phone. */
  isPlaying?: boolean;
  onPlay?: () => void;
  onPause?: () => void;
  /** No round yet: a still cover, not a loading one. */
  idle?: boolean;
  /** A round is being picked: an equalizer stands in for the cover. */
  waiting?: boolean;
}

export function AlbumArtReveal({
  albumImageUrl,
  isPlaying = false,
  onPlay,
  onPause,
  idle = false,
  waiting,
}: AlbumArtRevealProps) {
  // Only ever a picture sent inline. An address would be the sharp cover, which
  // an API one release behind this page still sends.
  const hint = albumImageUrl?.startsWith('data:') ? albumImageUrl : null;

  return (
    <AnimatePresence>
      <motion.div
        className="relative mb-3 flex max-h-[38svh] min-h-24 w-full flex-1 justify-center sm:mb-6 sm:max-h-none sm:min-h-0 sm:flex-none"
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.4, ease: [0.25, 0.46, 0.45, 0.94] }}
      >
        {/* Safari drops the rounded clip on a blurred child unless the frame is
            masked, which is why the cover flicked between square and round. */}
        {/* Absolute on a phone because only a definite height can be measured
            in container units, and a flexed one is not. */}
        <div className="absolute inset-0 flex items-center justify-center [container-type:size] sm:static sm:[container-type:normal]">
          <div className="relative isolate h-[min(100cqw,100cqh)] w-[min(100cqw,100cqh)] overflow-hidden rounded-2xl bg-fg/10 [-webkit-mask-image:-webkit-radial-gradient(white,black)] sm:h-40 sm:w-40 sm:rounded-2xl">
            {waiting ? (
              <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-spotify-green/20 via-fg/5 to-fg/10">
                <Equalizer className="h-8 sm:h-10" />
              </div>
            ) : idle ? (
              <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-spotify-green/25 via-fg/5 to-fg/10">
                <Music className="hidden h-8 w-8 text-fg/40 sm:block" />
              </div>
            ) : (
              !hint && (
                <div className="absolute inset-0 animate-pulse bg-fg/10" />
              )
            )}
            {/* Each round's hint fades in over the last, which stays put under
                it until then. */}
            <AnimatePresence>
              {hint && (
                <motion.div
                  key={hint}
                  className="absolute inset-0 [container-type:size]"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1, zIndex: 1 }}
                  exit={{
                    opacity: 0,
                    zIndex: 0,
                    transition: { opacity: { delay: 0.6, duration: 0 } },
                  }}
                  transition={{ duration: 0.6, ease: 'easeOut' }}
                >
                  {/* A few dozen pixels wide, so it is softened to hide them.
                      Larger than the frame, because a blur fades to transparent
                      at its own edges. On a layer of its own, because Safari
                      paints the page in tiles and blurs each one separately,
                      which left a line where two of them met. */}
                  <Image
                    src={hint}
                    alt="Album art"
                    fill
                    unoptimized
                    className="scale-105 object-cover will-change-transform [filter:blur(1cqw)]"
                  />
                </motion.div>
              )}
            </AnimatePresence>
            {onPlay && onPause && !waiting && (
              <button
                type="button"
                onClick={isPlaying ? onPause : onPlay}
                aria-label={isPlaying ? 'Pause snippet' : 'Play snippet'}
                className="absolute inset-0 z-10 flex items-center justify-center touch-manipulation sm:hidden"
              >
                <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#1DB954] text-black shadow-lg shadow-black/40">
                  {isPlaying ? (
                    <Pause className="h-7 w-7" fill="currentColor" />
                  ) : (
                    <Play
                      className="h-7 w-7 translate-x-px"
                      fill="currentColor"
                    />
                  )}
                </span>
              </button>
            )}
          </div>
        </div>
        {/* The play button that says this is hidden while the cover is it. Laid
            over the whole row, as a short screen leaves the cover too narrow. */}
        {onPlay && (
          <div className="pointer-events-none absolute inset-x-0 bottom-1.5 z-20 flex justify-center sm:hidden">
            <NoSoundHint className="max-w-64 text-balance rounded-xl bg-black/80 px-3 py-1.5 text-center text-xs/tight font-medium text-white" />
          </div>
        )}
      </motion.div>
    </AnimatePresence>
  );
}
