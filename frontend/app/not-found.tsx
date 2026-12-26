import type { Metadata } from 'next';
import Link from 'next/link';
import { AppHeader } from '@/components/features/AppHeader';
import { AppFooter } from '@/components/features/AppFooter';
import { Button } from '@/components/ui/button';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <div className="flex min-h-[100dvh] flex-col text-fg">
      {/* Nobody is looked up here: a crawler asking for a missing page is the
          usual visitor, and the logo is the way home for anyone else. */}
      <AppHeader user={undefined} />
      <main className="flex flex-1 flex-col items-center justify-center gap-6 px-6 py-12 text-center">
        <h1 className="text-3xl font-black tracking-tight">
          That page skipped
        </h1>
        <p className="max-w-sm text-balance text-sm leading-relaxed text-fg/50">
          There is nothing at this address. Here is today&apos;s song instead.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button asChild variant="spotify" className="!rounded-full px-8">
            <Link href="/daily">Play today&apos;s song</Link>
          </Button>
          <Button asChild variant="outline" className="!rounded-full px-8">
            <Link href="/">Back to sopranino</Link>
          </Button>
        </div>
      </main>
      <AppFooter />
    </div>
  );
}
