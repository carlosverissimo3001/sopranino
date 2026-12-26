import type { RoundClock } from '@/hooks/speed-run/useRoundClock';

/** From here on the ring turns red. */
export const HURRY_SECONDS = 5;

const RADIUS = 47;
const LENGTH = 2 * Math.PI * RADIUS;

/** The time left, drawn around the play button it is placed over. */
export function RoundClockRing({
  secondsLeft,
  totalSeconds,
  isRunning,
}: RoundClock) {
  // Towards where this second will end, as the drawing takes all of it to get
  // there. Without motion it moves once a second instead.
  const drawn = isRunning ? Math.max(secondsLeft - 1, 0) : secondsLeft;
  return (
    <svg
      aria-hidden
      viewBox="0 0 100 100"
      className="pointer-events-none absolute -inset-2.5 -rotate-90"
      fill="none"
      strokeWidth={5}
    >
      <circle cx={50} cy={50} r={RADIUS} className="stroke-fg/10" />
      <circle
        cx={50}
        cy={50}
        r={RADIUS}
        strokeDasharray={LENGTH}
        strokeDashoffset={LENGTH * (1 - drawn / totalSeconds)}
        className={`transition-[stroke-dashoffset] duration-1000 ease-linear motion-reduce:transition-none ${
          secondsLeft <= HURRY_SECONDS ? 'stroke-red-500' : 'stroke-orange-500'
        }`}
      />
    </svg>
  );
}
