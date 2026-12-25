import { MAX_ROUNDS } from '../../game/consts';

/**
 * How blurred the cover is, as a share of its width. Past about a quarter the
 * cover is not obscured, it is gone, and a hint nobody can read is not a hint.
 */
const MAX_BLUR = 0.27;
/** Never sharp: a readable sleeve names the artist, and the last round lists four choices. */
const MIN_BLUR = 0.036;

/**
 * Clears fastest through the middle rounds. A linear ramp spent its first half
 * moving between two amounts of mush and only became legible at the end; this
 * gives something to work with from the third round while keeping the opening
 * round unreadable.
 */
const CURVE = 1.6;

export function coverBlur(round: number): number {
  const last = MAX_ROUNDS - 1;
  const progress = Math.max(0, Math.min(round, last)) / last;
  return MIN_BLUR + Math.pow(1 - progress, CURVE) * (MAX_BLUR - MIN_BLUR);
}
