/**
 * The same cover from the catalogue's own server, smaller. A wall of thirty is
 * thirty megabytes at the size they are stored in.
 */
export function coverAt(url: string, size: 250 | 500): string {
  if (url.includes('dzcdn.net'))
    return url.replace(/\/\d+x\d+-/, `/${size}x${size}-`);
  // Spotify has 300 and 640, named by a prefix rather than by the size.
  if (url.includes('i.scdn.co') && size === 250)
    return url.replace('ab67616d0000b273', 'ab67616d00001e02');
  return url;
}

/** Repeats a short list until it fills the space, or nothing out of nothing. */
export function fill<T>(items: T[], count: number): T[] {
  if (!items.length) return [];
  return Array.from({ length: count }, (_, i) => items[i % items.length]);
}
