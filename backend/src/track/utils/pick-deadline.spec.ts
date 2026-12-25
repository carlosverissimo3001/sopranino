import { PICK_BUDGET_MS, pickDeadline } from './pick-deadline';

describe('pickDeadline', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('lets tries go on until the budget is spent', () => {
    const outOfTime = pickDeadline();

    jest.advanceTimersByTime(PICK_BUDGET_MS - 1);
    expect(outOfTime()).toBe(false);

    jest.advanceTimersByTime(1);
    expect(outOfTime()).toBe(true);
  });
});
