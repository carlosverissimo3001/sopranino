import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  GauntletDifficulty,
  GauntletEndReason,
  GauntletRunStatus,
  GauntletSource,
  TrackGroupType,
} from '@prisma/client';
import { Transactional } from '@transaction/transactional.decorator';
import { AuthService } from '@auth/services/auth.service';
import { PlaylistService } from '@/playlist/services/playlist.service';
import { PoolService } from '@/pool/services/pool.service';
import { TrackGroupService } from '@/track-group/services/track-group.service';
import { TrackService } from '@/track/services/track.service';
import { AppLoggerService } from '../../logger/logger.service';
import { TrackDto } from '../../track/dto/track.dto';
import { pickDeadline } from '../../track/utils/pick-deadline';
import { evaluateGuess } from '../../game/utils/guess-evaluator';
import { GuessResult } from '../../game/consts';
import {
  GauntletRunRepository,
  RoundOpening,
} from '../repositories/gauntlet-run.repository';
import { GauntletRunEntity } from '../entities/gauntlet-run.entity';
import {
  GAUNTLET_ABANDONED_AFTER_MS,
  GAUNTLET_LATE_GUESS_GRACE_MS,
  GAUNTLET_LOAD_WAIT_MS,
  GAUNTLET_MAX_PLAYS,
  GAUNTLET_ROUND_MS,
  GAUNTLET_SNIPPET_DURATIONS,
  GAUNTLET_MAX_SAMPLING_BATCHES,
  GAUNTLET_MAX_PREVIEW_ATTEMPTS,
} from '../consts';
import { StartRunDto } from '../dto/start-run.dto';
import {
  GauntletRoundDto,
  GauntletRunStateDto,
} from '../dto/gauntlet-run-state.dto';
import {
  ActualTrackDto,
  GauntletGuessResultDto,
} from '../dto/gauntlet-guess-result.dto';
import { GauntletLeaderboardDto } from '../dto/gauntlet-leaderboard.dto';
import { SubmitGauntletGuessDto } from '../dto/submit-gauntlet-guess.dto';
import { PersonalBestDto } from '../dto/personal-best.dto';
import {
  GauntletHistoryDto,
  GauntletHistoryEntryDto,
  GauntletHistorySummaryDto,
} from '../dto/gauntlet-history.dto';
import { GetGauntletHistoryDto } from '../dto/get-gauntlet-history.dto';
import { paginate } from '../../utils/pagination/paginate';
import { LeaderboardPeriod } from '../dto/get-leaderboard.dto';
import { LIKED_SONGS_ID_SUFFIX } from '../../consts';
import { differenceInSeconds, formatDate } from 'date-fns';
import { randomUUID } from 'crypto';
import { GauntletClipService } from './gauntlet-clip.service';
import type { Clip } from '../utils/trim-clip';
import type { TrackEntity } from '../../track/entities/track.entity';

/** What a pick needs to know of a run, which may not exist yet. */
type RunSource = Pick<GauntletRunEntity, 'source' | 'sourceId' | 'difficulty'>;

/**
 * Where a round's audio is, as the browser reaches it: the site forwards /api
 * here. The token stands in for the song, which the link must not name.
 */
function clipUrl(run: GauntletRunEntity): string {
  return run.roundToken
    ? `/api/gauntlet/${run.id}/rounds/${run.roundToken}/clip`
    : '';
}

/** The deadline allows for the audio to load, until the player says it has. */
function newRound(): RoundOpening {
  return {
    roundToken: randomUUID(),
    roundDeadlineAt: new Date(
      Date.now() + GAUNTLET_LOAD_WAIT_MS + GAUNTLET_ROUND_MS,
    ),
  };
}

/** Whether the time to answer ran out, by more than `graceMs`. */
function isTimedOut(run: GauntletRunEntity, graceMs = 0): boolean {
  return (
    run.roundDeadlineAt !== undefined &&
    Date.now() > run.roundDeadlineAt.getTime() + graceMs
  );
}

function toRound(run: GauntletRunEntity): GauntletRoundDto | undefined {
  if (
    run.status !== GauntletRunStatus.PLAYING ||
    !run.roundToken ||
    !run.roundDeadlineAt
  ) {
    return undefined;
  }
  const left = Math.max(run.roundDeadlineAt.getTime() - Date.now(), 0);
  const msLeft = Math.min(left, GAUNTLET_ROUND_MS);
  return {
    token: run.roundToken,
    msLeft,
    loadMsLeft: left - msLeft,
    totalMs: GAUNTLET_ROUND_MS,
    maxPlays: GAUNTLET_MAX_PLAYS,
  };
}

@Injectable()
export class GauntletService {
  private readonly logger: AppLoggerService;

  constructor(
    private readonly gauntletRunRepository: GauntletRunRepository,
    private readonly authService: AuthService,
    private readonly playlistService: PlaylistService,
    private readonly poolService: PoolService,
    private readonly trackGroupService: TrackGroupService,
    private readonly trackService: TrackService,
    private readonly clipService: GauntletClipService,
    appLogger: AppLoggerService,
  ) {
    this.logger = appLogger.child(GauntletService.name);
  }

  /** Not a transaction: the first song waits on Deezer. */
  async startRun(
    sessionId: string,
    dto: StartRunDto,
  ): Promise<GauntletRunStateDto> {
    const { source, playlistId, trackGroupId, difficulty } = dto;
    const user = await this.authService.getUserBySessionId(sessionId);
    const userId = user.id;

    // The route cannot express this: only a playlist run needs a library.
    if (source === GauntletSource.PLAYLIST && !user.spotifyUserId) {
      throw new ForbiddenException('Playing your own playlists needs Spotify');
    }

    // Listing hides a group this player is not meant to have; starting one has
    // to say so too, or the id is the only thing keeping them out.
    const group = trackGroupId
      ? await this.trackGroupService.requireVisible(trackGroupId, user)
      : null;
    // Played like any set, ranked like none: an import is songs its player chose.
    const runSource =
      group?.type === TrackGroupType.IMPORTED
        ? GauntletSource.IMPORTED
        : source;

    // Resume a run only when it is the one being asked for. A player who picks
    // a different source has moved on; handing back the old run would replay a
    // song from a playlist they have left.
    let existing = await this.gauntletRunRepository.findActiveRun(userId);
    // Coming back after the time ran out does not bring the song back.
    if (existing && isTimedOut(existing)) {
      await this.gauntletRunRepository.endTimedOut(new Date(), existing.id);
      existing = null;
    }
    const wanted = trackGroupId ?? playlistId ?? null;
    const isSameSource =
      existing?.source === runSource && (existing?.sourceId ?? null) === wanted;

    if (
      existing?.currentTrack &&
      isSameSource &&
      (await this.clipOf(existing.currentTrack, existing.difficulty))
    ) {
      const resumed = existing.roundDeadlineAt
        ? existing
        : await this.gauntletRunRepository.addRoundClock(
            existing.id,
            newRound(),
          );
      if (resumed) {
        return this.toRunState(resumed);
      }
    }

    const sourceId = wanted ?? undefined;
    const trackId = await this.pickNextTrack(
      sessionId,
      { source: runSource, sourceId, difficulty },
      [],
    );
    const run = await this.openRun({
      closes: existing?.id,
      userId,
      difficulty,
      source: runSource,
      sourceId: wanted,
      trackId,
    });

    return this.toRunState(run);
  }

  /**
   * Closes the run they walked away from, at the score it reached, so it keeps
   * its place in their history instead of blocking the next one. Left until
   * there is a song to replace it with, so a failed start costs nothing.
   */
  @Transactional()
  private async openRun({
    closes,
    trackId,
    ...run
  }: {
    closes?: string;
    userId: string;
    difficulty: GauntletDifficulty;
    source: GauntletSource;
    sourceId: string | null;
    trackId: string;
  }): Promise<GauntletRunEntity> {
    if (closes) {
      await this.gauntletRunRepository.quitIfPlaying(closes);
    }
    const { id } = await this.gauntletRunRepository.create(run);
    return this.gauntletRunRepository.setCurrentTrack(id, trackId, newRound());
  }

  /**
   * Not a transaction: a right answer looks for the next song, which waits on
   * Deezer. Each outcome is one guarded write instead.
   */
  async submitGuess(
    sessionId: string,
    runId: string,
    guess: SubmitGauntletGuessDto,
  ): Promise<GauntletGuessResultDto> {
    const { id: userId } = await this.authService.getUserBySessionId(sessionId);

    const run = await this.gauntletRunRepository.findById(runId);
    if (!run) {
      throw new NotFoundException('Gauntlet run not found');
    }
    if (run.userId !== userId) {
      throw new NotFoundException('Gauntlet run not found');
    }
    if (run.status !== GauntletRunStatus.PLAYING) {
      throw new BadRequestException('Gauntlet run is already over');
    }
    if (!run.currentTrack) {
      throw new BadRequestException('No current track to guess');
    }
    // A second tab, still on a song the first one has answered.
    if (guess.round && guess.round !== run.roundToken) {
      throw new ConflictException('This song was already answered');
    }

    const timedOut = isTimedOut(run, GAUNTLET_LATE_GUESS_GRACE_MS);

    // In gauntlet, only CORRECT counts. Everything else ends the run.
    const result = evaluateGuess(
      {
        trackId: guess.trackId,
        // Whatever a late guess says, it is a skip.
        skip: guess.skip || timedOut,
        trackName: guess.trackName,
        artistName: guess.artistName,
        albumName: guess.albumName,
        isrc: guess.isrc,
      },
      run.currentTrack,
    );

    // The run as this guess read it. Whatever it does is written only if the
    // run is still like this, so a second guess sent at once changes nothing.
    const guard = {
      score: run.score,
      currentTrackId: run.currentTrackId ?? null,
    };

    const isCorrect = result === GuessResult.Correct;
    const isSkip = result === GuessResult.Skip;

    const actualTrack = run.currentTrack
      ? {
          name: run.currentTrack.name,
          artistName: run.currentTrack.artistName,
          albumArt: run.currentTrack.albumImageUrl,
        }
      : undefined;

    if (!isCorrect) {
      const [prevPersonalBest, prevDailyBest] = await Promise.all([
        this.gauntletRunRepository.findPersonalBest(userId),
        this.gauntletRunRepository.findDailyBest(userId),
      ]);

      const endReason = isSkip
        ? GauntletEndReason.SKIP
        : GauntletEndReason.WRONG_GUESS;
      const ended = await this.gauntletRunRepository.claimEnd(
        run.id,
        endReason,
        guard,
        timedOut ? run.roundDeadlineAt : undefined,
      );
      if (!ended) {
        throw new ConflictException('This song was already answered');
      }

      return {
        correct: false,
        runOver: true,
        score: ended.score,
        status: ended.status,
        timedOut,
        actualTrack,
        isNewPersonalBest: ended.score > prevPersonalBest,
        isNewDailyBest: ended.score > prevDailyBest,
        guessedTracks: await this.guessedTracks(
          run.trackIds.filter((id) => id !== run.currentTrackId),
        ),
      };
    }

    // The next song is found before the point is claimed. The other way round,
    // the run would sit on an answered song for as long as Deezer takes, and a
    // second guess sent in that time would score it again.
    const nextTrackId = await this.pickNextTrack(
      sessionId,
      run,
      run.trackIds,
    ).catch((err: Error) => {
      this.logger.warn(
        `Could not pick next track for run ${run.id}: ${err.message}`,
      );
      return null;
    });

    if (nextTrackId) {
      const scored = await this.gauntletRunRepository.claimCorrect(
        run.id,
        guard,
        {
          trackId: nextTrackId,
          trackIds: [...run.trackIds, nextTrackId],
          ...newRound(),
        },
      );
      if (!scored) {
        throw new ConflictException('This song was already answered');
      }
      return {
        correct: true,
        runOver: false,
        score: scored.score,
        status: scored.status,
        actualTrack,
        nextPreviewUrl: clipUrl(scored),
        nextSnippetDuration: GAUNTLET_SNIPPET_DURATIONS[run.difficulty],
        nextRound: toRound(scored),
      };
    }

    // No song left to play: the point counts, and the run ends on it.
    const [prevPersonalBest, prevDailyBest] = await Promise.all([
      this.gauntletRunRepository.findPersonalBest(userId),
      this.gauntletRunRepository.findDailyBest(userId),
    ]);
    const ended = await this.gauntletRunRepository.claimCorrectAndEnd(
      run.id,
      GauntletEndReason.QUIT,
      guard,
    );
    if (!ended) {
      throw new ConflictException('This song was already answered');
    }
    return {
      correct: true,
      runOver: true,
      score: ended.score,
      status: ended.status,
      actualTrack,
      isNewPersonalBest: ended.score > prevPersonalBest,
      isNewDailyBest: ended.score > prevDailyBest,
      guessedTracks: await this.guessedTracks(run.trackIds),
    };
  }

  private async guessedTracks(trackIds: string[]): Promise<ActualTrackDto[]> {
    const tracks = await this.trackService.findMany(trackIds);
    const byId = new Map(tracks.map((track) => [track.id, track]));
    return trackIds.flatMap((id) => {
      const track = byId.get(id);
      return track
        ? [
            {
              name: track.name,
              artistName: track.artistName,
              albumArt: track.albumImageUrl,
            },
          ]
        : [];
    });
  }

  async endRun(sessionId: string, runId: string): Promise<GauntletRunStateDto> {
    const { id: userId } = await this.authService.getUserBySessionId(sessionId);

    const run = await this.gauntletRunRepository.findById(runId);
    if (!run) {
      throw new NotFoundException('Gauntlet run not found');
    }
    if (run.userId !== userId) {
      throw new NotFoundException('Gauntlet run not found');
    }
    if (run.status !== GauntletRunStatus.PLAYING) {
      throw new BadRequestException('Gauntlet run is already over');
    }

    const ended = await this.gauntletRunRepository.endRun(
      runId,
      GauntletEndReason.QUIT,
    );

    return this.toRunState(ended);
  }

  async getRunState(
    sessionId: string,
    runId: string,
  ): Promise<GauntletRunStateDto> {
    const { id: userId } = await this.authService.getUserBySessionId(sessionId);

    const run = await this.gauntletRunRepository.findById(runId);
    if (!run) {
      throw new NotFoundException('Gauntlet run not found');
    }
    if (run.userId !== userId) {
      throw new NotFoundException('Gauntlet run not found');
    }

    return this.toRunState(run);
  }

  private toRunState(run: GauntletRunEntity): GauntletRunStateDto {
    return {
      runId: run.id,
      score: run.score,
      status: run.status,
      difficulty: run.difficulty,
      previewUrl: run.status === GauntletRunStatus.PLAYING ? clipUrl(run) : '',
      snippetDuration: GAUNTLET_SNIPPET_DURATIONS[run.difficulty],
      round: toRound(run),
    };
  }

  /** The audio of the round a player is on, and of no other. */
  async getRoundClip(
    sessionId: string,
    runId: string,
    roundToken: string,
  ): Promise<Clip> {
    const run = await this.requireRound(sessionId, runId, roundToken);
    const clip = await this.clipOf(run.currentTrack, run.difficulty);
    if (!clip) {
      throw new ServiceUnavailableException('This song has no audio right now');
    }
    return clip;
  }

  /** The player has the audio, so the clock need not wait for it any more. */
  async startClock(
    sessionId: string,
    runId: string,
    roundToken: string,
  ): Promise<void> {
    const run = await this.requireRound(sessionId, runId, roundToken);
    await this.gauntletRunRepository.bringDeadlineForward(run.id, {
      roundToken,
      roundDeadlineAt: new Date(Date.now() + GAUNTLET_ROUND_MS),
    });
  }

  private async requireRound(
    sessionId: string,
    runId: string,
    roundToken: string,
  ): Promise<GauntletRunEntity & { currentTrack: TrackEntity }> {
    const { id: userId } = await this.authService.getUserBySessionId(sessionId);

    const run = await this.gauntletRunRepository.findById(runId);
    if (
      run?.userId !== userId ||
      run.status !== GauntletRunStatus.PLAYING ||
      run.roundToken !== roundToken ||
      !run.currentTrack
    ) {
      throw new NotFoundException('Round not found');
    }
    return { ...run, currentTrack: run.currentTrack };
  }

  /**
   * The page ends its own round when the time runs out. This is for the runs
   * whose page was closed, so their score still reaches the board.
   */
  async endAbandonedRuns(): Promise<void> {
    const ended = await this.gauntletRunRepository.endTimedOut(
      new Date(Date.now() - GAUNTLET_ABANDONED_AFTER_MS),
    );
    if (ended > 0) {
      this.logger.log(`Ended ${ended} speed runs nobody came back to`);
    }
  }

  private clipOf(
    track: TrackEntity,
    difficulty: GauntletDifficulty,
  ): Promise<Clip | null> {
    return this.clipService.getClip(
      track.id,
      GAUNTLET_SNIPPET_DURATIONS[difficulty],
      () => this.trackService.playableUrl(track),
    );
  }

  /** Cut while the song is picked, so the player is not left waiting for it. */
  private async hasClip(
    trackId: string,
    previewUrl: string,
    { difficulty }: RunSource,
  ): Promise<boolean> {
    const clip = await this.clipService.getClip(
      trackId,
      GAUNTLET_SNIPPET_DURATIONS[difficulty],
      () => Promise.resolve(previewUrl),
    );
    return clip !== null;
  }

  async getPersonalBest(sessionId: string): Promise<PersonalBestDto> {
    const { id: userId } = await this.authService.getUserBySessionId(sessionId);

    const personalBest =
      await this.gauntletRunRepository.findPersonalBest(userId);

    return { personalBest };
  }

  async getHistory(
    sessionId: string,
    dto: GetGauntletHistoryDto,
  ): Promise<GauntletHistoryDto> {
    const { id: userId } = await this.authService.getUserBySessionId(sessionId);

    const [{ items, total }, summary] = await Promise.all([
      this.gauntletRunRepository.findUserHistory({
        userId,
        page: dto.page,
        limit: dto.limit,
        difficulty: dto.difficulty,
      }),
      this.gauntletRunRepository.findUserHistorySummary({
        userId,
        difficulty: dto.difficulty,
      }),
    ]);

    const uniqueTrackIds = [...new Set(items.flatMap((run) => run.trackIds))];
    const tracks = await this.trackService.findMany(uniqueTrackIds);
    const trackMap = new Map(tracks.map((track) => [track.id, track]));

    const entries: GauntletHistoryEntryDto[] = items.map((run) => {
      const completedAt = run.completedAt ?? run.createdAt;
      const playedTracks = run.trackIds
        .map((trackId) => trackMap.get(trackId))
        .filter((track): track is NonNullable<typeof track> => !!track);

      return {
        id: run.id,
        date: formatDate(completedAt, 'yyyy-MM-dd'),
        score: run.score,
        difficulty: run.difficulty,
        source: run.source,
        durationSeconds: Math.max(
          differenceInSeconds(completedAt, run.createdAt),
          0,
        ),
        tracks: playedTracks,
      };
    });

    const historySummary: GauntletHistorySummaryDto = {
      totalRuns: summary.totalRuns,
      bestScore: summary.bestScore,
      averageScore: summary.averageScore,
      totalCorrectAnswers: summary.totalCorrectAnswers,
    };

    return {
      ...paginate(entries, total, dto),
      summary: historySummary,
    };
  }

  async getLeaderboard(
    sessionId: string | undefined,
    period: LeaderboardPeriod,
    limit: number,
    offset: number,
    difficulty: GauntletDifficulty,
  ): Promise<GauntletLeaderboardDto> {
    // Public, so there may be nobody asking. A stale cookie resolves to nobody
    // too, rather than failing a page that does not need an identity.
    const userId = await this.leaderboardViewer(sessionId);

    const startDate = this.getPeriodStartDate(period);

    const rawEntries = await this.gauntletRunRepository.findLeaderboardEntries(
      startDate,
      limit,
      offset,
      difficulty,
    );

    const entries = rawEntries.map((entry, index) => {
      const rank = offset + index + 1;

      // A hidden player keeps their rank but loses every handle on their
      // identity — the id included, or a room roster would unmask them.
      if (!entry.showStatsToOthers && entry.userId !== userId) {
        return {
          rank,
          userId: `hidden:${rank}`,
          displayName: 'Anonymous',
          isHidden: true,
          score: entry.score,
          trackGroupName: entry.trackGroupName ?? undefined,
        };
      }

      return {
        rank,
        userId: entry.userId,
        displayName: entry.displayName,
        isHidden: false,
        avatarUrl: entry.avatarUrl ?? undefined,
        score: entry.score,
        trackGroupName: entry.trackGroupName ?? undefined,
      };
    });

    const userBest = userId
      ? await this.gauntletRunRepository.findUserBestInPeriod(
          userId,
          startDate,
          difficulty,
        )
      : null;

    let userEntry: GauntletLeaderboardDto['userEntry'];
    if (userBest !== null) {
      const betterCount =
        await this.gauntletRunRepository.countUsersWithHigherScore(
          userBest,
          startDate,
          difficulty,
        );
      userEntry = { rank: betterCount + 1, score: userBest };
    }

    return { entries, userEntry, period, difficulty };
  }

  /** Nobody, when there is no session or the one presented has expired. */
  private async leaderboardViewer(
    sessionId: string | undefined,
  ): Promise<string | undefined> {
    if (!sessionId) {
      return undefined;
    }
    try {
      return (await this.authService.getUserBySessionId(sessionId)).id;
    } catch {
      return undefined;
    }
  }

  private getPeriodStartDate(period: LeaderboardPeriod): Date | null {
    if (period === 'alltime') {
      return null;
    }
    const now = new Date();
    now.setUTCHours(0, 0, 0, 0);
    if (period === 'daily') {
      return now;
    }
    // weekly: past 7 days
    now.setUTCDate(now.getUTCDate() - 6);
    return now;
  }

  /**
   * Picks a random track from the run's source that hasn't been used yet
   * and has a valid preview URL. Persists it in the DB for guess evaluation.
   * Tries up to maxBatches random batches before giving up, so a single
   * batch that happens to contain only already-used tracks doesn't prematurely
   * end the run.
   */
  private async pickNextTrack(
    sessionId: string,
    run: RunSource,
    usedTrackIds: string[],
  ): Promise<string> {
    if (
      run.source === GauntletSource.CURATED ||
      run.source === GauntletSource.IMPORTED
    ) {
      return this.pickPoolTrack(run, usedTrackIds);
    }

    const playlistId = this.sourcePlaylistId(run);
    const usedSet = new Set(usedTrackIds);
    let sawAnyTracks = false;
    let sawAnyUnusedTracks = false;

    const outOfTime = pickDeadline();
    for (
      let batch = 0;
      batch < GAUNTLET_MAX_SAMPLING_BATCHES && !outOfTime();
      batch++
    ) {
      const spotifyTracks = await this.fetchPlaylistTracks(
        sessionId,
        playlistId,
      );

      if (!spotifyTracks.length) {
        continue;
      }

      sawAnyTracks = true;

      const unusedTracks = spotifyTracks.filter((t) => !usedSet.has(t.id));

      if (!unusedTracks.length) {
        continue;
      }

      sawAnyUnusedTracks = true;

      const shuffled = [...unusedTracks].sort(() => Math.random() - 0.5);
      const maxAttempts = Math.min(
        GAUNTLET_MAX_PREVIEW_ATTEMPTS,
        shuffled.length,
      );

      for (let i = 0; i < maxAttempts && !outOfTime(); i++) {
        const spotifyTrack = shuffled[i];
        try {
          const withPreview = await this.trackService.getTrackWithPreview(
            spotifyTrack.id,
            spotifyTrack,
          );
          if (
            !withPreview?.previewUrl ||
            !(await this.hasClip(spotifyTrack.id, withPreview.previewUrl, run))
          ) {
            continue;
          }

          // Persist track in DB for the guess evaluator
          await this.trackService.upsertTrack(spotifyTrack.id, {
            name: spotifyTrack.name,
            artistName: spotifyTrack.primaryArtist,
            albumImageUrl: spotifyTrack.imageUrl,
            albumName: spotifyTrack.albumName,
            albumUrl: `https://open.spotify.com/album/${spotifyTrack.albumId}`,
            releaseYear: spotifyTrack.releaseYear,
            isrc: spotifyTrack.isrc,
            previewUrl: withPreview.previewUrl,
            allArtists: spotifyTrack.allArtists,
          });

          return spotifyTrack.id;
        } catch (err) {
          this.logger.warn(
            `Preview failed for ${spotifyTrack.id}: ${(err as Error).message}`,
          );
        }
      }
      // This batch had unused tracks but none yielded a valid preview; try another batch.
    }

    if (!sawAnyTracks) {
      throw new BadRequestException('No playable tracks in playlist');
    }

    if (!sawAnyUnusedTracks) {
      throw new BadRequestException(
        'No unused tracks available in playlist for this run (after sampling multiple batches)',
      );
    }

    throw new BadRequestException(
      'No tracks with preview audio available for gauntlet',
    );
  }

  /**
   * Pool rows carry no preview: Deezer's links expire within minutes, so audio
   * is resolved per draw. A track that resolves to nothing is set aside and
   * another drawn, rather than ending the run on a dead link.
   */
  private async pickPoolTrack(
    run: RunSource,
    usedTrackIds: string[],
  ): Promise<string> {
    const tried = [...usedTrackIds];

    const outOfTime = pickDeadline();
    for (let i = 0; i < GAUNTLET_MAX_PREVIEW_ATTEMPTS && !outOfTime(); i++) {
      const track = await this.poolService.pickTrack(tried, run.sourceId);
      try {
        const previewUrl = await this.trackService.resolvePreview(track);
        if (previewUrl && (await this.hasClip(track.id, previewUrl, run))) {
          return track.id;
        }
      } catch (err) {
        this.logger.warn(
          `Preview failed for ${track.id}: ${(err as Error).message}`,
        );
      }
      tried.push(track.id);
    }

    throw new BadRequestException(
      'No tracks with preview audio in the pool right now',
    );
  }

  /**
   * The run says what it draws from, so a guess cannot quietly move it to
   * another playlist mid-run.
   */
  private sourcePlaylistId(run: RunSource): string {
    if (run.source !== GauntletSource.PLAYLIST || !run.sourceId) {
      throw new BadRequestException('This run has no playlist to draw from');
    }
    return run.sourceId;
  }

  private async fetchPlaylistTracks(
    sessionId: string,
    playlistId: string,
  ): Promise<TrackDto[]> {
    if (playlistId.endsWith(LIKED_SONGS_ID_SUFFIX)) {
      const { totalTracks } =
        await this.playlistService.getLikedSongsMetadata(sessionId);
      if (!totalTracks) {
        throw new BadRequestException('Liked Songs is empty');
      }
      const offset = Math.floor(Math.random() * Math.max(1, totalTracks - 49));
      return this.playlistService.getLikedTracksBatch(sessionId, offset);
    }

    return this.playlistService.getPlaylistFirstTracks(sessionId, playlistId);
  }
}
