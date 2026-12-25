import { ImageResponse } from 'next/og';
import { GuessHistoryDtoResultEnum as GuessResult } from '@/sdk';
import {
  readSharedDaily,
  sharedDailyLine,
  sharedDailyScore,
} from '@/lib/daily-share';
import { SNIPPET_STEPS } from '@/lib/snippet-timeline';

export const alt = 'A Sopranino daily result';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

/** The colours the round itself marks guesses with. */
const COLOR: Record<GuessResult, string> = {
  [GuessResult.Correct]: '#22c55e',
  [GuessResult.Artist]: '#eab308',
  [GuessResult.Album]: '#eab308',
  [GuessResult.ArtistAndAlbum]: '#eab308',
  [GuessResult.Wrong]: '#ef4444',
  [GuessResult.Skip]: '#6b7280',
};

/** What a pasted daily result shows in a chat: the grid, and never the song. */
export default async function SharedDailyImage({
  params,
}: {
  params: Promise<{ number: string; result: string }>;
}) {
  const { number, result } = await params;
  const shared = readSharedDaily(number, result);

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '72px',
        background: '#121212',
        color: 'white',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: '40px',
          fontWeight: 700,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
          <div
            style={{
              width: '56px',
              height: '56px',
              background: '#1DB954',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <svg width="34" height="34" viewBox="0 0 24 24">
              <path d="M13 2L3 14h8l-1 8 10-12h-8l1-8z" fill="#000000" />
            </svg>
          </div>
          {shared ? `Sopranino #${shared.number}` : 'Sopranino'}
        </div>
        {shared && <div>{sharedDailyScore(shared)}</div>}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        {SNIPPET_STEPS.map((seconds, round) => {
          const guess = shared?.guesses[round];
          return (
            <div
              key={seconds}
              style={{
                width: '152px',
                height: '152px',
                borderRadius: '28px',
                ...(guess
                  ? { background: COLOR[guess] }
                  : { border: '4px solid #3a3a3a' }),
              }}
            />
          );
        })}
      </div>

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div
          style={{
            fontSize: '64px',
            fontWeight: 900,
            letterSpacing: '-0.03em',
          }}
        >
          {shared ? sharedDailyLine(shared) : 'Guess the song of the day'}
        </div>
        <div style={{ fontSize: '34px', color: '#b3b3b3' }}>
          {shared?.streak
            ? `${shared.streak} days in a row. Can you beat it?`
            : 'Can you beat it?'}
        </div>
      </div>
    </div>,
    { ...size },
  );
}
