'use client';

import { useEffect, useState } from 'react';
import { Download, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { useRecapImage } from '@/hooks/me/useRecapImage';
import { shareImage } from '@/lib/share';
import type { RecapDto } from '@/sdk';

/** The picture itself, so nobody sends one they have not seen. */
export function ShareRecap({ recap }: { recap: RecapDto }) {
  const { data: image, isError, refetch } = useRecapImage(recap.songsPlayed);
  const [preview, setPreview] = useState<string>();

  useEffect(() => {
    if (!image) return;
    const url = URL.createObjectURL(image);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- The address is a resource to release, so it is made where it is cleaned up
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);

  const share = async () => {
    if (!image) return void refetch();
    const outcome = await shareImage(image, `sopranino-${recap.year}.png`);
    if (outcome === 'saved') toast.success('Image saved');
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center">
      <h2 className="text-2xl font-bold">Your year, to send</h2>
      <div className="mt-4 flex min-h-0 w-full flex-1 items-center justify-center">
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- A picture made in the browser's memory, which next/image cannot read
          <img
            src={preview}
            alt={`Your ${recap.year} as a picture`}
            className="max-h-full max-w-full rounded-2xl object-contain ring-1 ring-white/15"
          />
        ) : isError ? (
          <p className="text-white/70">The image would not load.</p>
        ) : (
          <LoadingSpinner size="md" />
        )}
      </div>
      <Button
        variant="spotify"
        size="lg"
        className="relative z-20 mt-5 w-full shrink-0 rounded-full hover:scale-100"
        onClick={() => void share()}
        disabled={!image && !isError}
      >
        {/* Which of the two happens depends on the pointer, as in shareImage. */}
        <Share2 className="mr-2 hidden h-5 w-5 [@media(pointer:coarse)]:block" />
        <Download className="mr-2 h-5 w-5 [@media(pointer:coarse)]:hidden" />
        {isError ? 'Try the image again' : 'Share your year'}
      </Button>
      <p className="mt-3 shrink-0 text-center text-sm text-white/70">
        Nobody sees your numbers unless you send it.
      </p>
    </div>
  );
}
