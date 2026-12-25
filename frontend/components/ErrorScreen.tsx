'use client';

import { Button } from '@/components/ui/button';

/**
 * What a crash leaves on screen. Both ways out load the page afresh instead of
 * rendering it again: the crash may come from a file that a new release
 * replaced, or from data still held in memory, and either would only fail again.
 */
export function ErrorScreen({ title }: { title: string }) {
  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-6 px-6 text-center">
      <h1 className="text-3xl font-black tracking-tight text-fg">{title}</h1>
      <p className="max-w-sm text-sm leading-relaxed text-fg/50">
        It is our fault, not yours. Try again, and if it keeps happening, come
        back in a few minutes.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Button
          variant="spotify"
          className="!rounded-full px-8"
          onClick={() => window.location.reload()}
        >
          Try again
        </Button>
        <Button asChild variant="outline" className="!rounded-full px-8">
          <a href="/">Back to sopranino</a>
        </Button>
      </div>
    </main>
  );
}
