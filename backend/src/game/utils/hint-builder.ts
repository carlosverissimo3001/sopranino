import { TrackGroupType } from '@prisma/client';
import { TrackMetadataVo } from '../../track/vo/track-metadata.vo';
import { TrackEntity } from '../../track/entities/track.entity';
import { getDecade } from 'date-fns';
import { foldForMatch, normalizeTrackNameForMatch } from '../../utils/text';
import { HintDto } from '../dto/hint/hint.dto';
import { HintType } from '../types';
import { isDescriptiveTag } from '../../track/utils/lastfm-tags';
import { titleKey } from './guess-evaluator';

/** Past the first few, tags repeat each other more than they add. */
const MAX_GENRES = 3;

/** The set a round is drawn from, when it is one. */
export interface HintSet {
  type: TrackGroupType;
  name: string;
}

type HintProducer = (
  track: TrackEntity,
  metadata: TrackMetadataVo,
  set?: HintSet,
) => Omit<HintDto, 'round'> | null;

const squash = (value: string) =>
  normalizeTrackNameForMatch(value)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** Tags that only say a genre set's name back, spelled the ways Last.fm spells them. */
const GENRE_ALIASES: Record<string, string[]> = {
  hiphop: ['rap'],
  rb: ['rnb'],
  soundtracks: ['soundtrack', 'ost', 'score'],
  electronic: ['electronica'],
};

function genreSetTerms(name: string): Set<string> {
  // Split on a spaced "&" only, so "R&B & soul" is "R&B" and "soul".
  const terms = name
    .split(/\s+&\s+|,|\s+and\s+/i)
    .map(squash)
    .filter(Boolean);
  return new Set(
    terms.flatMap((term) => [term, ...(GENRE_ALIASES[term] ?? [])]),
  );
}

const genreHint: HintProducer = (track, metadata, set) => {
  const rawTags = metadata.lastfm?.tags;
  if (!rawTags?.length) {
    return null;
  }

  // Only for a song or an artist named like a genre, as "Disco" is: any other
  // name, featured artists included, is not a descriptive tag to begin with.
  const forbidden = new Set(
    [track.name, track.artistName, ...track.allArtists].map(titleKey),
  );
  const setTerms =
    set?.type === TrackGroupType.GENRE ? genreSetTerms(set.name) : null;
  // Filtered here as well as on the way in, because tags are cached on the
  // track and the ones already stored were never checked.
  const seen = new Set<string>();
  const tags = rawTags
    .filter((t) => {
      // "R&B" and "rnb" are one genre, and should not take two places.
      const spelling = squash(t).replace(/^rb$/, 'rnb');
      if (
        seen.has(spelling) ||
        !isDescriptiveTag(t) ||
        forbidden.has(titleKey(t)) ||
        setTerms?.has(spelling)
      ) {
        return false;
      }
      seen.add(spelling);
      return true;
    })
    .slice(0, MAX_GENRES);

  // Every tag was a giveaway, so there is no hint to give.
  if (tags.length === 0) {
    return null;
  }

  return { type: HintType.GENRE, label: 'Genre', value: tags.join(', ') };
};

const decadeHint: HintProducer = (track, _metadata, set) => {
  if (!track.releaseYear) {
    return null;
  }
  // The player picked the decade, so the year is the part still worth knowing.
  if (set?.type === TrackGroupType.DECADE) {
    return {
      type: HintType.DECADE,
      label: 'Year',
      value: `${track.releaseYear}`,
    };
  }
  const decade = getDecade(new Date(track.releaseYear, 0, 1));
  return { type: HintType.DECADE, label: 'Decade', value: `${decade}s` };
};

const popularityHint: HintProducer = (_track, metadata) => {
  const playcount = metadata.lastfm?.playcount;
  if (!playcount) {
    return null;
  }
  const formatted =
    playcount >= 1_000_000
      ? `${(playcount / 1_000_000).toFixed(1)}M`
      : playcount >= 1_000
        ? `${(playcount / 1_000).toFixed(0)}K`
        : `${playcount}`;
  return {
    type: HintType.POPULARITY,
    label: 'Plays',
    value: `${formatted} on Last.fm`,
  };
};

/**
 * Albums a song was put on rather than made for. "Killer Queen" on the
 * Bohemian Rhapsody soundtrack points at the wrong song and the wrong decade,
 * and "The Best Of ABBA" points at nothing but the artist.
 */
const COLLECTED_ALBUM =
  /\b(?:soundtrack|ost|motion picture|original (?:cast|score)|(?:music|songs) (?:from|inspired)|hit[sz]|best of|collections?|essentials?|the singles|number ones|now thats what i call|grandes exitos|lo mejor de)\b/;

const albumHint: HintProducer = (track) => {
  if (!track.albumName) {
    return null;
  }

  const album = titleKey(track.albumName);
  const song = titleKey(track.name);
  if (
    !album ||
    !song ||
    album.includes(song) ||
    // The whole name, as "(Original Soundtrack)" is a suffix the key drops.
    COLLECTED_ALBUM.test(foldForMatch(track.albumName))
  ) {
    return null;
  }

  return { type: HintType.ALBUM, label: 'Album', value: track.albumName };
};

/**
 * Ordered list of hint producers. Each round reveals the next available hint.
 */
const HINT_PRODUCERS: HintProducer[] = [
  genreHint,
  decadeHint,
  popularityHint,
  albumHint,
];

/**
 * Builds the list of hints visible up to and including `currentRound`.
 * Round 0 = no hints. Round 1 = first available hint, etc.
 * Skips hints where data is missing and moves to the next producer.
 */
export function buildHintsForRound(
  track: TrackEntity,
  currentRound: number,
  set?: HintSet,
): HintDto[] {
  if (currentRound <= 0) {
    return [];
  }

  const metadata = track.metadata ?? {};
  const hints: HintDto[] = [];
  let revealedCount = 0;

  for (const producer of HINT_PRODUCERS) {
    if (revealedCount >= currentRound) {
      break;
    }

    const result = producer(track, metadata, set);
    if (result) {
      revealedCount++;
      hints.push({ round: revealedCount, ...result });
    }
  }

  return hints;
}
