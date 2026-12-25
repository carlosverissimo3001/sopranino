import { GuessHistoryDtoResultEnum as GuessResult } from '@/sdk';
import {
  readSharedDaily,
  sharedDailyLine,
  sharedDailyScore,
} from './daily-share';

describe('readSharedDaily', () => {
  it('reads the guesses and the streak back out of the link', () => {
    const shared = readSharedDaily('212', 'wac5')!;

    expect(shared).toEqual({
      number: 212,
      guesses: [GuessResult.Wrong, GuessResult.Artist, GuessResult.Correct],
      won: true,
      streak: 5,
    });
    expect(sharedDailyScore(shared)).toBe('3/6');
    expect(sharedDailyLine(shared)).toBe('Got it after hearing 2s');
  });

  it('reads a loss as every round used', () => {
    const shared = readSharedDaily('212', 'wwswaw')!;

    expect(shared.won).toBe(false);
    expect(sharedDailyScore(shared)).toBe('X/6');
  });

  it.each([
    ['212', ''],
    ['212', 'ww'],
    ['212', 'cw'],
    ['212', 'wwwwwwc'],
    ['212', 'wac123456'],
    ['212', '<b>c'],
    ['today', 'c'],
  ])('makes nothing of /daily/%s/%s', (number, result) => {
    expect(readSharedDaily(number, result)).toBeNull();
  });
});
