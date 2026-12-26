import { untilLabel } from './track-group-labels';

describe('untilLabel', () => {
  it('names the last day a set can be played, not the midnight it goes', () => {
    expect(untilLabel(new Date('2027-01-04T00:00:00Z'))).toBe('Until 3 Jan');
  });
});
