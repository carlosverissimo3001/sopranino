import { CoverImage } from '@/components/ui/CoverImage';
import { coverAt, fill } from '@/lib/cover-size';

const ROWS = 7;
const PER_ROW = 5;

/** The player's own covers, tilted and drifting, behind the opening screen. */
export function CoverWall({ covers }: { covers: string[] }) {
  const tiles = fill(covers, ROWS * PER_ROW);

  return (
    <div aria-hidden className="absolute inset-0 overflow-hidden">
      <div className="absolute left-1/2 top-1/2 flex w-[190%] -translate-x-1/2 -translate-y-1/2 -rotate-12 flex-col gap-2">
        {Array.from({ length: ROWS }, (_, row) => (
          <div
            key={row}
            className="flex animate-recap-drift gap-2 motion-reduce:animate-none"
            style={{
              animationDirection: row % 2 ? 'alternate-reverse' : 'alternate',
            }}
          >
            {tiles.slice(row * PER_ROW, (row + 1) * PER_ROW).map((cover, i) => (
              <div
                key={i}
                className="relative aspect-square flex-1 overflow-hidden rounded-lg bg-white/10"
              >
                <CoverImage
                  src={coverAt(cover, 250)}
                  fill
                  unoptimized
                  className="object-cover"
                  fallback={null}
                />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
