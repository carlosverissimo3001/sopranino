'use client';

import { useSyncExternalStore } from 'react';
import { subscribePlayRefused, wasPlayRefused } from '@/lib/play-refusal';

/** Shown after a refused play, until one goes through. */
export function NoSoundHint({ className }: { className: string }) {
  const refused = useSyncExternalStore(
    subscribePlayRefused,
    wasPlayRefused,
    () => false,
  );

  return (
    <div role="status">
      {refused && (
        <p className={className}>
          Didn&apos;t hear anything? Tap again. On iPhone, check the ringer
          switch.
        </p>
      )}
    </div>
  );
}
