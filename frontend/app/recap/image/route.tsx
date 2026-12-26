import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { cookies } from 'next/headers';
import { coverAt, fill } from '@/lib/cover-size';
import { recapFacts, songs } from '@/lib/recap';
import type { RecapDto } from '@/sdk';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

/** Five across and four down, behind the top half. */
const WALL = 20;

const PICTURE_WAIT_MS = 4000;

/**
 * A cover as data, or nothing. Fetched here because one that fails inside the
 * drawing takes the whole picture down with it.
 */
async function picture(url: string): Promise<string | undefined> {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(PICTURE_WAIT_MS),
    });
    const type = response.headers.get('content-type') ?? '';
    // The drawing reads these two and no other.
    if (!response.ok || !/image\/(jpeg|png)/.test(type)) return undefined;
    const bytes = Buffer.from(await response.arrayBuffer());
    return `data:${type};base64,${bytes.toString('base64')}`;
  } catch {
    return undefined;
  }
}

/**
 * The player's own year as a picture, in the shape of a phone story. Drawn
 * from their session rather than an id in the url, so there is no address at
 * which anyone else can look it up.
 */
export async function GET() {
  const cookieStore = await cookies();
  const response = await fetch(`${API_BASE}/me/recap`, {
    headers: { Cookie: cookieStore.toString() },
    cache: 'no-store',
  });
  if (!response.ok) {
    return new Response(null, {
      status: response.status === 401 ? 401 : 502,
    });
  }

  const recap = (await response.json()) as RecapDto;
  if (!recap.ready || recap.songsNamed === 0)
    return new Response(null, { status: 404 });

  // The site's own typeface. next/font keeps its copy where this cannot reach,
  // and glyphs missing from this one fall back to a downloaded font.
  const quicksand = await readFile(
    join(process.cwd(), 'assets/fonts/quicksand-700.woff'),
  );

  const [wall, artists] = await Promise.all([
    Promise.all(
      (recap.covers ?? [])
        .slice(0, WALL)
        .map((url) => picture(coverAt(url, 250))),
    ),
    Promise.all(
      recap.topArtists.slice(0, 3).map(async (artist) => ({
        ...artist,
        picture:
          artist.imageUrl && (await picture(coverAt(artist.imageUrl, 250))),
      })),
    ),
  ]);
  const tiles = fill(
    wall.filter((cover) => cover !== undefined),
    WALL,
  );
  // The one that says most about the player; the rest is on the page.
  const [fact] = recapFacts(recap);

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        position: 'relative',
        background: '#000000',
        color: 'white',
        fontFamily: 'Quicksand',
      }}
    >
      <div
        style={{
          position: 'absolute',
          top: -180,
          left: -200,
          width: 1480,
          display: 'flex',
          flexWrap: 'wrap',
          transform: 'rotate(-10deg)',
        }}
      >
        {tiles.map((cover, i) => (
          <img
            key={i}
            src={cover}
            width={284}
            height={284}
            style={{ borderRadius: 18, margin: 6 }}
          />
        ))}
      </div>
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: 1080,
          height: 1920,
          display: 'flex',
          background:
            'linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,0.1) 25%, rgba(0,0,0,0.85) 42%, rgba(0,0,0,1) 54%)',
        }}
      />

      <div
        style={{
          position: 'absolute',
          left: 80,
          right: 80,
          bottom: 100,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div style={{ fontSize: 50, display: 'flex' }}>My {recap.year}</div>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            fontSize: 148,
            lineHeight: 1,
            letterSpacing: '-0.04em',
            marginTop: 6,
          }}
        >
          <span>I named</span>
          <span style={{ color: '#1ED760' }}>{songs(recap.songsNamed)}</span>
        </div>
        {fact && (
          <div
            style={{
              display: 'flex',
              fontSize: 42,
              marginTop: 26,
              color: '#d0d0d0',
            }}
          >
            {`${fact.value} ${fact.label}`}
          </div>
        )}

        <div
          style={{ display: 'flex', flexDirection: 'column', marginTop: 50 }}
        >
          {artists.map((artist) => (
            <div
              key={artist.name}
              style={{
                display: 'flex',
                alignItems: 'center',
                marginBottom: 20,
                fontSize: 48,
              }}
            >
              {artist.picture ? (
                <img
                  src={artist.picture}
                  width={104}
                  height={104}
                  style={{ borderRadius: 14 }}
                />
              ) : (
                <div
                  style={{
                    width: 104,
                    height: 104,
                    borderRadius: 14,
                    background: '#1ED760',
                  }}
                />
              )}
              <span
                style={{
                  display: 'block',
                  width: 660,
                  marginLeft: 32,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {artist.name}
              </span>
              <span style={{ marginLeft: 'auto', color: '#1ED760' }}>
                {artist.songsNamed}
              </span>
            </div>
          ))}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginTop: 34,
            height: 120,
            borderRadius: 60,
            background: '#1ED760',
            color: '#000000',
            fontSize: 48,
          }}
        >
          Beat me at sopranino.app
        </div>
      </div>
    </div>,
    {
      width: 1080,
      height: 1920,
      fonts: [{ name: 'Quicksand', data: quicksand, weight: 700 }],
      headers: { 'Cache-Control': 'private, no-store' },
    },
  );
}
