import { SITE_URL } from '@/lib/site-url';
import type { TrackGroupDto } from '@/sdk';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

/**
 * The kinds a visitor with no session may see. SPECIAL is deliberately absent:
 * the server only shows it to a trusted linked account, and it must never
 * reach a sitemap or a generated route.
 */
const PUBLIC_TYPES = ['ARTIST', 'DECADE', 'GENRE', 'CHART', 'EVENT'] as const;

/** Groups are reseeded rarely, so a build-time list with a daily revalidate. */
const REVALIDATE_SECONDS = 60 * 60 * 24;
/** A limited-time set starts and ends on a date, so a day late is too late. */
const EVENT_REVALIDATE_SECONDS = 60 * 60;

export async function listPublicTrackGroups(): Promise<TrackGroupDto[]> {
  const results = await Promise.all(
    PUBLIC_TYPES.map(async (type) => {
      try {
        const res = await fetch(`${API_BASE}/track-groups?type=${type}`, {
          next: {
            revalidate:
              type === 'EVENT' ? EVENT_REVALIDATE_SECONDS : REVALIDATE_SECONDS,
          },
        });
        if (!res.ok) return [];
        const groups = (await res.json()) as TrackGroupDto[];
        // An event's cover is a file of ours; a crawler needs the whole address.
        return groups.map((group) =>
          group.imageUrl?.startsWith('/')
            ? { ...group, imageUrl: `${SITE_URL}${group.imageUrl}` }
            : group,
        );
      } catch {
        // A sitemap missing a page beats a build that cannot produce one.
        return [];
      }
    }),
  );

  return results.flat();
}

export async function findPublicTrackGroup(
  slug: string,
): Promise<TrackGroupDto | undefined> {
  const groups = await listPublicTrackGroups();
  return groups.find((group) => group.slug === slug);
}
