import type { RecapDto } from '@/sdk';
import { isRecapSeason, recapFacts, songs } from './recap';

const recap: RecapDto = {
  year: 2026,
  ready: true,
  songsToGo: 0,
  songsPlayed: 40,
  songsNamed: 30,
  firstTryWins: 4,
  topArtists: [],
  topDecade: 1980,
  bestDailyStreak: 6,
  bestSpeedRun: 3,
  roomsPlayed: 1,
};

describe('recapFacts', () => {
  it('has a line for everything the player did', () => {
    expect(recapFacts(recap).map((fact) => fact.value)).toEqual([
      '4',
      '1980s',
      '6 days',
      '3',
      '1',
    ]);
  });

  it('leaves out what they never played instead of showing a zero', () => {
    expect(
      recapFacts({
        ...recap,
        firstTryWins: 0,
        topDecade: undefined,
        bestDailyStreak: 0,
        bestSpeedRun: 0,
        roomsPlayed: 0,
      }),
    ).toEqual([]);
  });
});

describe('songs', () => {
  it('counts one song as one', () => {
    expect(songs(1)).toBe('1 song');
    expect(songs(1200)).toBe('1,200 songs');
  });
});

describe('isRecapSeason', () => {
  it('ends in the middle of January', () => {
    expect(isRecapSeason(Date.UTC(2027, 0, 15))).toBe(true);
    expect(isRecapSeason(Date.UTC(2027, 0, 16))).toBe(false);
  });
});
