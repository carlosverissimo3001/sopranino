import type { ImageLoaderProps } from 'next/image';

/** Any size works on Deezer, but these are the ones it already has made. */
const DEEZER_SIZES = [56, 120, 250, 500, 1000];

/** How far a cover may be stretched. 1000 weighs four times what 500 does, and
    a card on a phone asks for 640. */
const STRETCH = 1.3;

/** Spotify names a size by a prefix, and only has these three of a cover. */
const SPOTIFY_COVER = 'ab67616d0000b273';
const SPOTIFY_COVER_SIZES: [number, string][] = [
  [64, 'ab67616d00004851'],
  [300, 'ab67616d00001e02'],
];

/**
 * Asks whoever hosts a picture for it at the width needed, so none of them pass
 * through Vercel, which resizes 5,000 a month before new ones stop loading.
 */
export default function imageLoader({ src, width }: ImageLoaderProps): string {
  if (src.includes('.dzcdn.net/')) {
    const size = DEEZER_SIZES.find((each) => each * STRETCH >= width) ?? 1000;
    return src.replace(/\/\d+x\d+-/, `/${size}x${size}-`);
  }
  if (src.includes('i.scdn.co/')) {
    const smaller = SPOTIFY_COVER_SIZES.find(([size]) => size >= width);
    return smaller ? src.replace(SPOTIFY_COVER, smaller[1]) : src;
  }
  if (src.includes('res.cloudinary.com/')) {
    return src.replace(
      /\/image\/upload\/(?=v\d+\/)/,
      `/image/upload/w_${width},c_limit,f_auto,q_auto/`,
    );
  }
  // Our own files are saved at the size they are shown.
  return src;
}
