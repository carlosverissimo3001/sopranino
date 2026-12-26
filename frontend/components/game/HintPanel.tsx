'use client';

import { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { HintDto, HintDtoTypeEnum as HintType } from '@/sdk';
import { Music, Calendar, Users, Disc3, Lightbulb } from 'lucide-react';

const HINT_ICONS: Record<HintType, React.ElementType> = {
  [HintType.Genre]: Music,
  [HintType.Decade]: Calendar,
  [HintType.Popularity]: Users,
  [HintType.Album]: Disc3,
};

interface HintPanelProps {
  hints: HintDto[];
  currentRound: number;
  /** What a near miss proved, which stays on screen rather than flashing past. */
  known?: { artist?: string; album?: string };
}

export function HintPanel({ hints, currentRound, known }: HintPanelProps) {
  // The newest hint is at the front, so a row left scrolled goes back to it.
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    row.current?.scrollTo({ left: 0 });
  }, [hints.length]);

  const proved = [
    known?.artist && { label: 'Artist', value: known.artist, Icon: Users },
    known?.album && { label: 'Album', value: known.album, Icon: Disc3 },
  ].filter(Boolean) as {
    label: string;
    value: string;
    Icon: React.ElementType;
  }[];
  if (currentRound === 0 && hints.length === 0 && !proved.length) {
    return (
      // Said once, then out of the way. It floats in the gap above the guess box
      // instead of taking a row, so nothing moves as it comes and goes.
      <div className="relative h-0" aria-hidden>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, 1, 1, 0] }}
          transition={{ duration: 5, times: [0, 0.1, 0.8, 1], delay: 0.5 }}
          className="pointer-events-none absolute inset-x-0 -top-2 flex h-5 items-center justify-center gap-2 text-xs text-fg/40 sm:-top-7 sm:text-sm md:-top-8"
        >
          <Lightbulb className="h-3.5 w-3.5" />
          <span>Guesses and skips unlock hints and longer clips</span>
        </motion.div>
      </div>
    );
  }

  // The album is a hint of its own: once a guess has proved it, the hint would
  // say the same thing twice.
  const visibleHints = hints
    .filter(
      (hint) => hint.value && !(hint.type === HintType.Album && known?.album),
    )
    .reverse();

  if (!visibleHints.length && !proved.length) {
    return null;
  }

  return (
    // One scrolling row on a phone: the page holds its height from the start.
    <div
      ref={row}
      className="mx-auto mb-3 flex w-fit max-w-full items-center gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mb-5 sm:flex-wrap sm:justify-center"
    >
      <span className="shrink-0 text-[10px] text-fg/40 font-semibold uppercase tracking-widest mr-0.5">
        Hints
      </span>
      {proved.map(({ label, value, Icon }) => (
        <span
          key={label}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-1.5"
        >
          <Icon className="h-3.5 w-3.5 shrink-0 text-amber-300" />
          <span className="whitespace-nowrap text-[13px] leading-snug text-amber-200 dark:text-amber-200/90">
            <span className="text-amber-300 dark:text-amber-300/60">
              {label}:{' '}
            </span>
            {value}
          </span>
        </span>
      ))}
      <AnimatePresence mode="popLayout">
        {visibleHints.map((hint, i) => {
          const Icon = HINT_ICONS[hint.type] ?? Music;
          return (
            <motion.div
              key={hint.type}
              layout
              initial={{ opacity: 0, scale: 0.8, filter: 'blur(4px)' }}
              animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
              exit={{ opacity: 0, scale: 0.8, filter: 'blur(4px)' }}
              transition={{
                duration: 0.35,
                delay: i * 0.06,
                ease: [0.34, 1.56, 0.64, 1],
              }}
              className="inline-flex shrink-0 items-center gap-1.5 px-2.5 py-1.5 rounded-full sm:max-w-full sm:min-w-0 sm:shrink
                bg-fg/10 border border-fg/[0.15]
                shadow-[0_0_8px_rgba(29,185,84,0.06)]"
            >
              <Icon className="w-3.5 h-3.5 shrink-0 text-spotify-green" />
              {/* No nowrap: one pill can hold a whole list of genres, and a
                  pill wider than the screen cannot wrap onto the next line. */}
              <span className="min-w-0 whitespace-nowrap text-[13px] leading-snug text-fg/70 sm:whitespace-normal">
                <span className="text-fg/45">{hint.label}: </span>
                {hint.value}
              </span>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
