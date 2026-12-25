import { TrackArtistsService } from '../../track/services/track-artists.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { GameStatus, RoomStatus } from '@prisma/client';
import {
  CLOSE_ROOM_FINISH_WINDOW_JOB,
  ROOM_CLEANUP_QUEUE,
  ROOM_FINISH_WINDOW_MAX_MS,
  ROOM_FINISH_WINDOW_PER_ROUND_MS,
} from '../../consts';
import { AuthService } from '../../auth/services/auth.service';
import { AppLoggerService } from '../../logger/logger.service';
import { GuessDto } from '../../game/dto/guess/guess.dto';
import { GuessResultDto } from '../../game/dto/guess/guess-result.dto';
import { GuessHistoryDto } from '../../game/dto/guess/guess-history.dto';
import { MAX_ROUNDS, ROUND_DURATIONS } from '../../game/consts';
import { assertRoundIsCurrent } from '../../game/utils/guess-round';
import {
  scoreGuess,
  addGuessToHistory,
  calculateNextState,
  getSnippetDuration,
} from '../../game/utils/guess-evaluator';
import { buildHintsForRound } from '../../game/utils/hint-builder';
import { normalizeText } from '../../utils/text';
import {
  RoomRepository,
  RoomWithPlayers,
} from '../repositories/room.repository';
import { MultiplayerGameSessionRepository } from '../repositories/multiplayer-game-session.repository';
import { MultiplayerRoundStateDto } from '../dto/multiplayer-round-state.dto';
import {
  ScoreboardDto,
  ScoreboardRoundDto,
  ScoreboardPlayerRoundDto,
  ScoreboardPlayerTotalDto,
} from '../dto/scoreboard.dto';
import { RoomsGateway } from '../gateways/rooms.gateway';
import { RoomPresenceService } from './room-presence.service';
import { RoomDto } from '../dto/room.dto';
import { TrackEntity } from '../../track/entities/track.entity';
import { TrackService } from '../../track/services/track.service';
import { catalogueTrackUrl } from '../../utils/utils';
import { mapTrack } from '../../utils/mappers';

function toStandings(room: RoomWithPlayers): ScoreboardPlayerTotalDto[] {
  return room.players
    .map((p) => ({
      userId: p.userId,
      displayName: p.user.displayName,
      avatarUrl: p.user.avatarUrl ?? undefined,
      totalScore: p.totalScore,
      leftEarly: p.leftEarly,
    }))
    .sort(
      (a, b) =>
        Number(a.leftEarly) - Number(b.leftEarly) ||
        b.totalScore - a.totalScore,
    );
}

@Injectable()
export class MultiplayerGameService {
  private readonly logger: AppLoggerService;

  constructor(
    private readonly authService: AuthService,
    private readonly roomRepository: RoomRepository,
    private readonly gameSessionRepository: MultiplayerGameSessionRepository,
    @Inject(forwardRef(() => RoomsGateway))
    private readonly roomsGateway: RoomsGateway,
    private readonly trackService: TrackService,
    private readonly trackArtists: TrackArtistsService,
    private readonly presence: RoomPresenceService,
    @InjectQueue(ROOM_CLEANUP_QUEUE) private readonly roomQueue: Queue,
    appLogger: AppLoggerService,
  ) {
    this.logger = appLogger.child(MultiplayerGameService.name);
  }

  /**
   * @param roundIndex the round the page is showing. Without it the player's
   * furthest round is returned, which after a finished song is already the next
   * one, and the answer would never be seen.
   */
  async getRoundState(
    sessionId: string,
    roomId: string,
    roundIndex?: number,
  ): Promise<MultiplayerRoundStateDto> {
    const { id: userId } = await this.authService.getUserBySessionId(sessionId);
    const room = await this.roomRepository.findById(roomId);

    if (!room) {
      throw new NotFoundException('Room not found');
    }

    if (
      room.status !== RoomStatus.PLAYING &&
      room.status !== RoomStatus.COMPLETED
    ) {
      throw new BadRequestException('Game has not started yet');
    }

    const isPlayer = room.players.some((p) => p.userId === userId);
    if (!isPlayer) {
      throw new ForbiddenException('You are not in this room');
    }

    // Find all this player's sessions in this room, ordered by creation
    const playerSessions = await this.gameSessionRepository.findPlayerSessions(
      userId,
      roomId,
    );

    // Determine current round index for this player
    const completedRounds = playerSessions.filter(
      (s) => s.status !== GameStatus.PLAYING,
    ).length;
    const furthestRound = Math.min(completedRounds, room.trackIds.length - 1);
    if (roundIndex !== undefined && roundIndex > furthestRound) {
      throw new BadRequestException('That round has not been reached yet');
    }
    const currentRoundIndex = roundIndex ?? furthestRound;

    // Find or create session for the current round
    const trackId = room.trackIds[currentRoundIndex];
    let currentSession = playerSessions.find((s) => s.trackId === trackId);

    const isNewSession = !currentSession;
    if (!currentSession) {
      currentSession = await this.gameSessionRepository.createSession(
        userId,
        roomId,
        trackId,
      );
    }

    const track = mapTrack(currentSession.track);
    if (isNewSession) {
      this.trackService.enrichInBackground(track);
    }
    const guesses =
      (currentSession.guesses as unknown as GuessHistoryDto[]) ?? [];
    const isComplete = currentSession.status !== GameStatus.PLAYING;
    // resolvePreview, not playableUrl: a pool track is seeded without audio
    // because Deezer's links expire in minutes, so it has to be minted here.
    const previewUrl = (await this.trackService.resolvePreview(track)) ?? '';

    return {
      sessionId: currentSession.id,
      roundIndex: currentRoundIndex,
      totalRounds: room.roundCount,
      currentGuess: currentSession.currentRound,
      snippetDuration: getSnippetDuration(currentSession.currentRound),
      snippetSteps: [...ROUND_DURATIONS],
      maxGuessesPerSong: MAX_ROUNDS,
      status: currentSession.status,
      guesses,
      previewUrl,
      // Per player and never broadcast: the same spent guesses unlock the same
      // hints for everyone.
      hints: isComplete
        ? undefined
        : buildHintsForRound(
            track,
            currentSession.currentRound,
            room.trackGroup ?? undefined,
          ),
      answer: isComplete
        ? {
            id: track.id,
            name: track.name,
            normalizedName: normalizeText(track.name),
            artist: track.artistName,
            normalizedArtist: normalizeText(track.artistName),
            allArtists: track.allArtists,
            trackUrl: catalogueTrackUrl(track.id),
            albumImageUrl: track.albumImageUrl || undefined,
            albumName: track.albumName || undefined,
            albumUrl: track.albumUrl || undefined,
            releaseYear: track.releaseYear || undefined,
          }
        : undefined,
    };
  }

  async submitGuess(
    sessionId: string,
    roomId: string,
    guess: GuessDto,
  ): Promise<GuessResultDto> {
    const { id: userId } = await this.authService.getUserBySessionId(sessionId);
    const room = await this.roomRepository.findById(roomId);

    if (!room) {
      throw new NotFoundException('Room not found');
    }

    if (room.status !== RoomStatus.PLAYING) {
      throw new BadRequestException('Game is not in progress');
    }

    const isPlayer = room.players.some((p) => p.userId === userId);
    if (!isPlayer) {
      throw new ForbiddenException('You are not in this room');
    }

    // Find the player's current active session in this room
    const activeSession = await this.gameSessionRepository.findActiveSession(
      userId,
      roomId,
    );

    if (!activeSession) {
      throw new BadRequestException(
        'No active round — all rounds may be complete',
      );
    }

    assertRoundIsCurrent(guess.round, activeSession.currentRound);

    const actual = activeSession.track;
    // TODO, fix this cast
    const result = await scoreGuess(guess, actual as TrackEntity, (track) =>
      this.trackArtists.artistsOf(track),
    );

    const existingGuesses =
      (activeSession.guesses as unknown as GuessHistoryDto[]) ?? [];
    const updatedGuesses = addGuessToHistory(
      existingGuesses,
      result,
      actual as TrackEntity,
      guess,
    );
    const nextRound = activeSession.currentRound + 1;
    const { status, gameOver } = calculateNextState(result, nextRound);

    // Only the guess that claims the round goes on to score it.
    const claimed = await this.gameSessionRepository.updateSessionProgress(
      activeSession.id,
      {
        fromRound: activeSession.currentRound,
        currentRound: nextRound,
        guesses: updatedGuesses,
        status,
        completedAt: gameOver ? new Date() : null,
      },
    );
    if (!claimed) {
      throw new ConflictException('This round was already answered');
    }

    // If round is over, update player's total score
    if (gameOver) {
      const roundScore =
        status === GameStatus.WON ? MAX_ROUNDS - nextRound + 1 : 0;

      if (roundScore > 0) {
        const player = room.players.find((p) => p.userId === userId)!;
        await this.roomRepository.addToPlayerScore(player.id, roundScore);
      }

      // Notify other players in the room about round completion
      const displayName =
        room.players.find((p) => p.userId === userId)?.user.displayName ??
        'Unknown';
      const roundIndex = room.trackIds.indexOf(activeSession.trackId);
      const isFirstSolve =
        status === GameStatus.WON &&
        (await this.presence.claimFirstSolve(roomId, roundIndex, userId));

      this.roomsGateway.emitPlayerRoundComplete(roomId, {
        userId,
        displayName,
        roundIndex,
        isFirstSolve,
      });
      this.roomsGateway.standingsChanged(roomId);

      // Check if all players have finished all rounds → complete room.
      // Never at the guess's expense: it is already saved and announced, and
      // a failure here would leave the player who made it stuck on the round.
      try {
        await this.checkRoomCompletion(roomId, room.roundCount);
      } catch (error) {
        this.logger.error(
          `Could not settle room ${roomId} after a round: ${(error as Error).message}`,
        );
      }
    }

    return {
      result,
      gameOver,
      status,
      currentRound: nextRound,
      snippetDuration: getSnippetDuration(Math.min(nextRound, MAX_ROUNDS - 1)),
      maxRounds: MAX_ROUNDS,
      hints: gameOver
        ? undefined
        : buildHintsForRound(
            mapTrack(activeSession.track),
            nextRound,
            room.trackGroup ?? undefined,
          ),
    };
  }

  /**
   * The half of a scoreboard that is the same for everyone. Rounds are scoped
   * to what the reader has played; totals are not, so these can be broadcast.
   */
  async getStandings(roomId: string): Promise<ScoreboardPlayerTotalDto[]> {
    const room = await this.roomRepository.findById(roomId);
    if (!room) {
      throw new NotFoundException('Room not found');
    }
    return toStandings(room);
  }

  async getScoreboard(
    sessionId: string,
    roomId: string,
  ): Promise<ScoreboardDto> {
    const { id: userId } = await this.authService.getUserBySessionId(sessionId);
    let room = await this.roomRepository.findById(roomId);

    if (!room) {
      throw new NotFoundException('Room not found');
    }

    // Completion is otherwise only judged at the moment a round ends. Anyone
    // opening the scoreboard is a second chance to notice the room is over.
    if (room.status === RoomStatus.PLAYING) {
      await this.checkRoomCompletion(roomId, room.roundCount);
      room = (await this.roomRepository.findById(roomId)) ?? room;
    }

    const isPlayer = room.players.some((p) => p.userId === userId);
    if (!isPlayer) {
      throw new ForbiddenException('You are not in this room');
    }

    // Get all game sessions for this room
    const allSessions =
      await this.gameSessionRepository.findAllRoomSessions(roomId);

    // Group sessions by trackId to determine round index
    const trackToRoundIndex = new Map<string, number>();
    room.trackIds.forEach((tid, idx) => trackToRoundIndex.set(tid, idx));

    // Find which rounds the requesting player has completed
    const callerCompletedRounds = new Set<number>();
    for (const s of allSessions) {
      if (s.userId === userId && s.status !== GameStatus.PLAYING) {
        const ri = trackToRoundIndex.get(s.trackId);
        if (ri !== undefined) {
          callerCompletedRounds.add(ri);
        }
      }
    }

    // A round the caller has not played is a spoiler until the room is over;
    // after that nobody can guess, and the unfinished see every answer too.
    const isComplete = room.status === RoomStatus.COMPLETED;
    const rounds: ScoreboardRoundDto[] = [];
    for (const [trackId, roundIndex] of trackToRoundIndex) {
      if (!isComplete && !callerCompletedRounds.has(roundIndex)) {
        continue;
      }

      const roundSessions = allSessions.filter(
        (s) => s.trackId === trackId && s.status !== GameStatus.PLAYING,
      );
      // Nobody played it out, so there is nothing to show for it.
      if (roundSessions.length === 0) {
        continue;
      }
      const track = roundSessions[0]?.track;

      const players: ScoreboardPlayerRoundDto[] = roundSessions.map((s) => {
        const won = s.status === GameStatus.WON;
        const score = won ? MAX_ROUNDS - s.currentRound + 1 : 0;
        return {
          userId: s.userId,
          displayName: s.user.displayName,
          avatarUrl: s.user.avatarUrl ?? undefined,
          score,
          guessCount: s.currentRound,
          won,
        };
      });

      rounds.push({
        roundIndex,
        players,
        trackName: track?.name,
        artistName: track?.artistName,
        albumImageUrl: track?.albumImageUrl ?? undefined,
      });
    }

    rounds.sort((a, b) => a.roundIndex - b.roundIndex);

    return {
      rounds,
      standings: toStandings(room),
      roomStatus: room.status,
      isComplete,
    };
  }

  /**
   * Called when someone drops out of a room, because a player who closes their
   * tab mid-round never finishes and would otherwise hold the results hostage.
   */
  async reconcileCompletion(roomId: string): Promise<void> {
    const room = await this.roomRepository.findById(roomId);
    if (room) {
      await this.checkRoomCompletion(roomId, room.roundCount);
    }
  }

  /**
   * The host cutting the finish window short. Only once they have played the
   * room out themselves, so it ends a wait rather than everyone else's game;
   * the unfinished keep the score they have, as when the window runs out.
   */
  async endGame(sessionId: string, roomId: string): Promise<RoomDto> {
    const { id: userId } = await this.authService.getUserBySessionId(sessionId);
    const room = await this.roomRepository.findById(roomId);
    if (!room) {
      throw new NotFoundException('Room not found');
    }

    if (room.hostId !== userId) {
      throw new ForbiddenException('Only the host can end the game');
    }

    if (room.status !== RoomStatus.PLAYING) {
      throw new BadRequestException('The game is not under way');
    }

    const completed =
      await this.gameSessionRepository.countCompletedByPlayer(roomId);
    if ((completed.get(userId) ?? 0) < room.roundCount) {
      throw new BadRequestException('Finish your own rounds first');
    }

    await this.markLeftEarly(
      room,
      completed,
      await this.presence.onlineUserIds(roomId),
    );
    const updated = await this.roomRepository.updateStatus(
      roomId,
      RoomStatus.COMPLETED,
      { completedAt: new Date(), finishDeadline: null, endedByHost: true },
    );
    const dto = RoomDto.fromEntity(updated);
    this.roomsGateway.emitRoomUpdate(roomId, dto);
    return dto;
  }

  /** Called by the job when a room's window runs out. */
  async closeFinishWindow(roomId: string): Promise<void> {
    const room = await this.roomRepository.findById(roomId);
    if (room?.status === RoomStatus.PLAYING) {
      await this.checkRoomCompletion(roomId, room.roundCount);
    }
  }

  /**
   * Starts the window the moment the first player is done, and asks for it to
   * be closed when it runs out. Already running, it is left alone: the clock
   * belongs to the room, and restarting it would move the deadline every time
   * somebody guessed.
   */
  private async openFinishWindow(room: RoomWithPlayers): Promise<void> {
    if (room.finishDeadline) {
      return;
    }

    const window = Math.min(
      room.roundCount * ROOM_FINISH_WINDOW_PER_ROUND_MS,
      ROOM_FINISH_WINDOW_MAX_MS,
    );
    const finishDeadline = new Date(Date.now() + window);
    const updated = await this.roomRepository.updateStatus(
      room.id,
      RoomStatus.PLAYING,
      { finishDeadline },
    );
    this.roomsGateway.emitRoomUpdate(room.id, RoomDto.fromEntity(updated));

    await this.roomQueue.add(
      CLOSE_ROOM_FINISH_WINDOW_JOB,
      { roomId: room.id },
      {
        // One per room: a second guess must not queue a second closing.
        // No colon in it: BullMQ refuses those, and the window never closed.
        jobId: `${CLOSE_ROOM_FINISH_WINDOW_JOB}-${room.id}`,
        delay: window,
      },
    );
  }

  /**
   * Notes who had walked away with rounds left, as the game ends. Only now can
   * it be told: afterwards the unfinished may be offline for having read the
   * results and closed them. A refresh is taken back when they reconnect.
   */
  private async markLeftEarly(
    room: RoomWithPlayers,
    completed: Map<string, number>,
    onlineUserIds: string[],
  ): Promise<void> {
    const gone = room.players
      .map((player) => player.userId)
      .filter(
        (userId) =>
          (completed.get(userId) ?? 0) < room.roundCount &&
          !onlineUserIds.includes(userId),
      );
    if (gone.length > 0) {
      await this.roomRepository.setLeftEarly(room.id, gone, true);
    }
  }

  private async checkRoomCompletion(
    roomId: string,
    roundCount: number,
  ): Promise<void> {
    const room = await this.roomRepository.findById(roomId);
    if (!room || room.status !== RoomStatus.PLAYING) {
      return;
    }

    // A player who walked away cannot be waited on. Presence lapses only after
    // the heartbeat window, so a refresh does not count as leaving.
    const present = new Set(await this.presence.onlineUserIds(roomId));

    let anyoneFinished = false;
    let hostFinished = false;
    const stillPlaying: string[] = [];
    const completed =
      await this.gameSessionRepository.countCompletedByPlayer(roomId);

    for (const player of room.players) {
      const completedCount = completed.get(player.userId) ?? 0;

      if (completedCount >= roundCount) {
        anyoneFinished = true;
        hostFinished ||= player.userId === room.hostId;
        continue;
      }

      // Only a player who is both unfinished and still here is worth waiting
      // on. Presence is not a condition for ending a room everyone has already
      // played out: their results are here when they come back, and a socket
      // that blinked at the wrong moment used to strand them forever.
      if (present.has(player.userId)) {
        stillPlaying.push(player.userId);
      }
    }

    // Nobody played it out, so there is no result to announce. Expiry is the
    // cleanup job's business; completing it here would invent one.
    if (!anyoneFinished) {
      return;
    }

    // Past the deadline nobody is waited on: that is what the window is for.
    const windowOpen =
      !room.finishDeadline || room.finishDeadline.getTime() > Date.now();
    if (stillPlaying.length > 0 && windowOpen) {
      // The host's finish starts the clock, nobody else's: a player can skip
      // every song in seconds, and that must not be a way to cut the room off.
      if (hostFinished) {
        await this.openFinishWindow(room);
      }
      return;
    }

    // Nobody is left with rounds to play
    await this.markLeftEarly(room, completed, [...present]);
    const updated = await this.roomRepository.updateStatus(
      roomId,
      RoomStatus.COMPLETED,
      // The window is spent with the room; a finished room counts down to
      // nothing.
      { completedAt: new Date(), finishDeadline: null },
    );
    this.roomsGateway.emitRoomUpdate(roomId, RoomDto.fromEntity(updated));
  }
}
