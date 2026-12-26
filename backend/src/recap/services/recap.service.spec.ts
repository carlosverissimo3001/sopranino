import { AuthService } from '@auth/services/auth.service';
import { RecapRepository } from '../repositories/recap.repository';
import { RecapService } from './recap.service';

describe('RecapService', () => {
  const auth = { getUserBySessionId: jest.fn() };
  const repository = {
    rounds: jest.fn(),
    speedRuns: jest.fn(),
    topArtists: jest.fn(),
    topDecade: jest.fn(),
    bestDailyStreak: jest.fn(),
    roomsPlayed: jest.fn(),
    covers: jest.fn(),
    firstTrySongs: jest.fn(),
  };
  const service = new RecapService(
    auth as unknown as AuthService,
    repository as unknown as RecapRepository,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    auth.getUserBySessionId.mockResolvedValue({ id: 'me' });
    repository.rounds.mockResolvedValue({
      played: 7,
      named: 4,
      firstTryWins: 1,
    });
    repository.speedRuns.mockResolvedValue({ played: 6, named: 5, best: 3 });
    repository.topArtists.mockResolvedValue([{ name: 'Queen', songsNamed: 2 }]);
    repository.topDecade.mockResolvedValue(1980);
    repository.bestDailyStreak.mockResolvedValue(3);
    repository.roomsPlayed.mockResolvedValue(1);
    repository.covers.mockResolvedValue(['cover']);
    repository.firstTrySongs.mockResolvedValue([]);
  });

  it('asks for the covers of the decade it names, and none without one', async () => {
    await expect(service.get('session')).resolves.toMatchObject({
      decadeCovers: ['cover'],
    });
    expect(repository.covers).toHaveBeenCalledWith('me', 2026, 6, 1980);

    repository.topDecade.mockResolvedValue(undefined);
    await expect(service.get('session')).resolves.toMatchObject({
      decadeCovers: [],
    });
  });

  it('adds speed-run songs to the rounds, so no mode is left out', async () => {
    await expect(service.get('session')).resolves.toMatchObject({
      year: 2026,
      ready: true,
      songsToGo: 0,
      songsPlayed: 13,
      songsNamed: 9,
      bestSpeedRun: 3,
      topDecade: 1980,
    });
    expect(repository.rounds).toHaveBeenCalledWith('me', 2026);
  });

  it('says how many songs are missing when there is too little to go on', async () => {
    repository.speedRuns.mockResolvedValue({ played: 0, named: 0, best: 0 });

    await expect(service.get('session')).resolves.toMatchObject({
      ready: false,
      songsToGo: 3,
    });
  });
});
