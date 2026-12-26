'use client';

import { useState, type ReactNode } from 'react';
import Image, { type ImageProps } from 'next/image';

interface CoverImageProps extends Omit<ImageProps, 'src' | 'alt'> {
  src?: string | null;
  /** The tile for a cover that is missing, or that did not load. */
  fallback: ReactNode;
}

/**
 * A cover next to the name it belongs to, so it is decoration to a screen
 * reader, and one that fails leaves the tile rather than a broken image.
 */
export function CoverImage({
  src,
  fallback,
  onError,
  ...props
}: CoverImageProps) {
  // The address rather than a flag, so the next cover gets its own try.
  const [failedSrc, setFailedSrc] = useState<string>();

  if (!src || src === failedSrc) return fallback;
  return (
    <Image
      {...props}
      src={src}
      alt=""
      onError={(event) => {
        setFailedSrc(src);
        onError?.(event);
      }}
    />
  );
}
