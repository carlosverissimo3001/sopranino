import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { cookies } from 'next/headers';
import { recapFacts, songs } from '@/lib/recap';
import type { RecapDto } from '@/sdk';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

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

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        padding: '120px 90px',
        background: '#121212',
        color: 'white',
        fontFamily: 'Quicksand',
      }}
    >
      <div style={{ fontSize: 52, display: 'flex' }}>My {recap.year}</div>

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          marginTop: 60,
          fontSize: 132,
          lineHeight: 1.05,
          letterSpacing: '-0.03em',
        }}
      >
        <span>I named</span>
        <span style={{ color: '#1DB954' }}>{songs(recap.songsNamed)}</span>
      </div>

      {recap.topArtists.length > 0 && (
        <div
          style={{ display: 'flex', flexDirection: 'column', marginTop: 90 }}
        >
          {recap.topArtists.map((artist) => (
            <div
              key={artist.name}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: 48,
                marginBottom: 22,
              }}
            >
              <span
                style={{
                  display: 'block',
                  width: 740,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {artist.name}
              </span>
              <span style={{ color: '#1DB954' }}>{artist.songsNamed}</span>
            </div>
          ))}
        </div>
      )}

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          marginTop: 60,
          borderTop: '2px solid #333333',
          paddingTop: 50,
        }}
      >
        {recapFacts(recap).map((fact) => (
          <div
            key={fact.label}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              marginBottom: 26,
            }}
          >
            <span style={{ fontSize: 38, color: '#b3b3b3' }}>{fact.label}</span>
            <span style={{ fontSize: 54 }}>{fact.value}</span>
          </div>
        ))}
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 24,
          marginTop: 'auto',
          fontSize: 44,
        }}
      >
        <div
          style={{
            width: 72,
            height: 72,
            borderRadius: 20,
            background: '#1DB954',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <svg width="42" height="42" viewBox="0 0 24 24">
            <path d="M13 2L3 14h8l-1 8 10-12h-8l1-8z" fill="#000000" />
          </svg>
        </div>
        sopranino.app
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
