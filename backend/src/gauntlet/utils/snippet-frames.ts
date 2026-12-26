/**
 * A quiet opening longer than this is left alone: it is more likely a quiet
 * song read wrongly than a wait worth skipping.
 */
const MAX_QUIET_SECONDS = 5;
/** Sound has to hold for this long to count as the song starting. */
const ONSET_HOLD_SECONDS = 0.15;
/** What a decoder loses getting going, so a snippet is never cut short. */
const SPARE_FRAMES = 2;

/**
 * Which frames make a snippet that starts where the song is first heard. Null
 * when there are too few to make one.
 */
export function snippetFrames(
  audible: boolean[],
  framesPerSecond: number,
  seconds: number,
): { start: number; end: number } | null {
  const needed = Math.ceil(seconds * framesPerSecond);
  if (audible.length < needed) {
    return null;
  }
  const hold = Math.ceil(ONSET_HOLD_SECONDS * framesPerSecond);
  const latest = Math.min(
    Math.floor(MAX_QUIET_SECONDS * framesPerSecond),
    audible.length - needed,
  );
  let start = 0;
  let run = 0;
  for (let i = 0; i < audible.length; i++) {
    run = audible[i] ? run + 1 : 0;
    if (run === hold) {
      const onset = i - hold + 1;
      start = onset <= latest ? onset : 0;
      break;
    }
  }
  return {
    start,
    end: Math.min(start + needed + SPARE_FRAMES, audible.length),
  };
}
