import { Injectable } from '@nestjs/common';
import { AuthService } from '@auth/services/auth.service';
import {
  RECAP_COVERS,
  RECAP_DECADE_COVERS,
  RECAP_FIRST_TRY_SONGS,
  RECAP_MIN_SONGS,
  RECAP_TOP_ARTISTS,
  RECAP_YEAR,
} from '../consts';
import { RecapDto } from '../dto/recap.dto';
import { RecapRepository } from '../repositories/recap.repository';

@Injectable()
export class RecapService {
  constructor(
    private readonly authService: AuthService,
    private readonly recapRepository: RecapRepository,
  ) {}

  /** The player's year, added up from every mode they played. */
  async get(sessionId: string): Promise<RecapDto> {
    const { id: userId } = await this.authService.getUserBySessionId(sessionId);
    const year = RECAP_YEAR;

    const [
      rounds,
      runs,
      topArtists,
      topDecade,
      bestDailyStreak,
      roomsPlayed,
      covers,
      firstTrySongs,
    ] = await Promise.all([
      this.recapRepository.rounds(userId, year),
      this.recapRepository.speedRuns(userId, year),
      this.recapRepository.topArtists(userId, year, RECAP_TOP_ARTISTS),
      this.recapRepository.topDecade(userId, year),
      this.recapRepository.bestDailyStreak(userId),
      this.recapRepository.roomsPlayed(userId, year),
      this.recapRepository.covers(userId, year, RECAP_COVERS),
      this.recapRepository.firstTrySongs(userId, year, RECAP_FIRST_TRY_SONGS),
    ]);
    const decadeCovers =
      topDecade === undefined
        ? []
        : await this.recapRepository.covers(
            userId,
            year,
            RECAP_DECADE_COVERS,
            topDecade,
          );

    const songsPlayed = rounds.played + runs.played;

    return {
      year,
      ready: songsPlayed >= RECAP_MIN_SONGS,
      songsToGo: Math.max(0, RECAP_MIN_SONGS - songsPlayed),
      songsPlayed,
      songsNamed: rounds.named + runs.named,
      firstTryWins: rounds.firstTryWins,
      topArtists,
      covers,
      firstTrySongs,
      decadeCovers,
      topDecade,
      bestDailyStreak,
      bestSpeedRun: runs.best,
      roomsPlayed,
    };
  }
}
