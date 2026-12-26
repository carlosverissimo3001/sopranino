import {
  GuessHistoryDtoResultEnum as GuessResult,
  HintDtoTypeEnum,
} from '@/sdk';
import { roundStatus } from './round-status';

const guess = (result: GuessResult | null) => ({
  trackName: 'Hello',
  artistName: 'Adele',
  result,
});
const round = (...guesses: ReturnType<typeof guess>[]) => ({
  currentRound: guesses.length,
  maxRounds: 6,
  snippetDuration: 1,
  guesses,
});

describe('roundStatus', () => {
  it('says nothing before a guess, or while one is being checked', () => {
    expect(roundStatus(round(), false)).toBe('');
    expect(roundStatus(round(guess(null)), false)).toBe('');
  });

  it('names the wrong song, the round it leads to and the hint it unlocked', () => {
    expect(
      roundStatus(round(guess(GuessResult.Wrong)), false, {
        type: HintDtoTypeEnum.Decade,
        label: 'Decade',
        value: '2010s',
        round: 1,
      }),
    ).toBe(
      'Wrong: Hello by Adele. Round 2 of 6, 1-second snippet. New hint: Decade, 2010s.',
    );
  });

  it('says what a near miss got right', () => {
    expect(roundStatus(round(guess(GuessResult.Artist)), false)).toBe(
      'Right artist, wrong song: Hello by Adele. Round 2 of 6, 1-second snippet.',
    );
  });

  it('does not name a song for a skip', () => {
    expect(
      roundStatus(
        round({
          trackName: null,
          artistName: null,
          result: GuessResult.Skip,
        } as never),
        false,
      ),
    ).toBe('Skipped. Round 2 of 6, 1-second snippet.');
  });

  it('counts the tries of a win', () => {
    expect(roundStatus(round(guess(GuessResult.Correct)), true)).toBe(
      'Got it in 1 try',
    );
    expect(
      roundStatus(
        round(guess(GuessResult.Wrong), guess(GuessResult.Correct)),
        true,
      ),
    ).toBe('Got it in 2 tries');
  });

  it('ends a lost round without promising another', () => {
    expect(roundStatus(round(guess(GuessResult.Wrong)), true)).toBe(
      'Wrong: Hello by Adele. Not this time.',
    );
  });
});
