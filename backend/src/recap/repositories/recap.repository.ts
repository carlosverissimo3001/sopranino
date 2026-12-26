import { Injectable } from '@nestjs/common';
import { GameMode, Prisma, RoomStatus } from '@prisma/client';
import { PrismaService } from '@prisma/prisma.service';

export interface RecapRounds {
  played: number;
  named: number;
  firstTryWins: number;
}

export interface RecapRuns {
  played: number;
  named: number;
  best: number;
}

/**
 * The year's bounds as text cast to timestamp. created_at has no zone and
 * holds UTC, and a Date parameter would be read through the session's zone.
 */
function inYear(column: Prisma.Sql, year: number): Prisma.Sql {
  return Prisma.sql`${column} >= ${`${year}-01-01`}::timestamp
    AND ${column} < ${`${year + 1}-01-01`}::timestamp`;
}

/**
 * Every song the player named that year, one row a time: rounds they won in
 * any mode, and the songs a speed run got right. A run lists its songs in the
 * order played and its score is how many were right, so the right ones are the
 * first `score` of them.
 */
function namedSongs(userId: string, year: number): Prisma.Sql {
  return Prisma.sql`
    SELECT track_id FROM game_sessions
    WHERE user_id = ${userId} AND status = 'WON'
      AND ${inYear(Prisma.sql`created_at`, year)}
    UNION ALL
    SELECT unnest(track_ids[1:score]) FROM gauntlet_runs
    WHERE user_id = ${userId} AND status = 'ENDED'
      AND ${inYear(Prisma.sql`created_at`, year)}`;
}

@Injectable()
export class RecapRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Rounds played to an answer. One walked away from is not a song played. */
  async rounds(userId: string, year: number): Promise<RecapRounds> {
    const [row] = await this.prisma.$queryRaw<[RecapRounds]>`
      SELECT
        COUNT(*)::int AS "played",
        COUNT(*) FILTER (WHERE status = 'WON')::int AS "named",
        COUNT(*) FILTER (WHERE status = 'WON' AND current_round = 1)::int
          AS "firstTryWins"
      FROM game_sessions
      WHERE user_id = ${userId} AND status IN ('WON', 'LOST')
        AND ${inYear(Prisma.sql`created_at`, year)}`;
    return row;
  }

  /** A run that was missed or skipped played one song more than it scored. */
  async speedRuns(userId: string, year: number): Promise<RecapRuns> {
    const [row] = await this.prisma.$queryRaw<[RecapRuns]>`
      SELECT
        (COALESCE(SUM(score), 0)
          + COUNT(*) FILTER (WHERE end_reason IN ('WRONG_GUESS', 'SKIP')))::int
          AS "played",
        COALESCE(SUM(score), 0)::int AS "named",
        COALESCE(MAX(score), 0)::int AS "best"
      FROM gauntlet_runs
      WHERE user_id = ${userId} AND status = 'ENDED'
        AND ${inYear(Prisma.sql`created_at`, year)}`;
    return row;
  }

  async topArtists(
    userId: string,
    year: number,
    limit: number,
  ): Promise<{ name: string; songsNamed: number; imageUrl?: string }[]> {
    const rows = await this.prisma.$queryRaw<
      { name: string; songsNamed: number; imageUrl: string | null }[]
    >`
      SELECT t.artist_name AS "name", COUNT(*)::int AS "songsNamed",
        COALESCE(
          (SELECT g.image_url FROM track_groups g
            WHERE g.type = 'ARTIST' AND lower(g.name) = lower(t.artist_name)
            LIMIT 1),
          mode() WITHIN GROUP (ORDER BY t.album_image_url)
        ) AS "imageUrl"
      FROM (${namedSongs(userId, year)}) AS named
      JOIN tracks t ON t.id = named.track_id
      GROUP BY t.artist_name
      ORDER BY COUNT(*) DESC, t.artist_name
      LIMIT ${limit}`;
    return rows.map(({ imageUrl, ...row }) => ({
      ...row,
      imageUrl: imageUrl ?? undefined,
    }));
  }

  /** One of each album, so ten songs off one record are one picture. */
  async covers(
    userId: string,
    year: number,
    limit: number,
    decade?: number,
  ): Promise<string[]> {
    const fromDecade =
      decade === undefined
        ? Prisma.empty
        : Prisma.sql`AND t.release_year >= ${decade} AND t.release_year < ${decade + 10}`;
    const rows = await this.prisma.$queryRaw<{ url: string }[]>`
      SELECT t.album_image_url AS "url"
      FROM (${namedSongs(userId, year)}) AS named
      JOIN tracks t ON t.id = named.track_id
      WHERE t.album_image_url IS NOT NULL ${fromDecade}
      GROUP BY 1
      ORDER BY COUNT(*) DESC, 1
      LIMIT ${limit}`;
    return rows.map((row) => row.url);
  }

  async firstTrySongs(
    userId: string,
    year: number,
    limit: number,
  ): Promise<{ name: string; artistName: string; imageUrl?: string }[]> {
    const rows = await this.prisma.$queryRaw<
      { name: string; artistName: string; imageUrl: string | null }[]
    >`
      SELECT t.name, t.artist_name AS "artistName",
        t.album_image_url AS "imageUrl"
      FROM game_sessions s JOIN tracks t ON t.id = s.track_id
      WHERE s.user_id = ${userId} AND s.status = 'WON' AND s.current_round = 1
        AND ${inYear(Prisma.sql`s.created_at`, year)}
      GROUP BY t.id
      ORDER BY MAX(s.created_at) DESC
      LIMIT ${limit}`;
    return rows.map(({ imageUrl, ...row }) => ({
      ...row,
      imageUrl: imageUrl ?? undefined,
    }));
  }

  async topDecade(userId: string, year: number): Promise<number | undefined> {
    const [row] = await this.prisma.$queryRaw<{ decade: number }[]>`
      SELECT (t.release_year / 10 * 10)::int AS "decade"
      FROM (${namedSongs(userId, year)}) AS named
      JOIN tracks t ON t.id = named.track_id
      WHERE t.release_year IS NOT NULL
      GROUP BY 1
      ORDER BY COUNT(*) DESC, 1
      LIMIT 1`;
    return row?.decade;
  }

  /** All-time, which is the year's own while 2026 is the only year there is. */
  async bestDailyStreak(userId: string): Promise<number> {
    const stats = await this.prisma.stats.findUnique({
      where: { userId_mode: { userId, mode: GameMode.DAILY } },
      select: { bestStreak: true },
    });
    return stats?.bestStreak ?? 0;
  }

  async roomsPlayed(userId: string, year: number): Promise<number> {
    return this.prisma.multiplayerRoom.count({
      where: {
        status: RoomStatus.COMPLETED,
        players: { some: { userId } },
        createdAt: {
          gte: new Date(Date.UTC(year, 0, 1)),
          lt: new Date(Date.UTC(year + 1, 0, 1)),
        },
      },
    });
  }
}
