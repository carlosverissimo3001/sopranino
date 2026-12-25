import { dailyDateIn, dailyDatesThrough } from './daily-date';

describe('dailyDateIn', () => {
  // 04:00 UTC on a Tuesday is still Monday evening on the US west coast.
  const tuesdayEarlyUtc = new Date('2026-12-22T04:00:00Z');

  it('is the date where the player is, not the date in UTC', () => {
    expect(dailyDateIn('America/Los_Angeles', tuesdayEarlyUtc)).toEqual(
      new Date('2026-12-21T00:00:00Z'),
    );
    expect(dailyDateIn('UTC', tuesdayEarlyUtc)).toEqual(
      new Date('2026-12-22T00:00:00Z'),
    );
  });

  it('runs a day ahead of UTC on the far side of the date line', () => {
    expect(dailyDateIn('Pacific/Kiritimati', tuesdayEarlyUtc)).toEqual(
      new Date('2026-12-22T00:00:00Z'),
    );
    expect(
      dailyDateIn('Pacific/Kiritimati', new Date('2026-12-22T11:00:00Z')),
    ).toEqual(new Date('2026-12-23T00:00:00Z'));
  });

  it('keys a date at midnight UTC, the way the daily tables store one', () => {
    const day = dailyDateIn('Asia/Tokyo', tuesdayEarlyUtc);
    expect(day.getUTCHours()).toBe(0);
    expect(day.getUTCMinutes()).toBe(0);
  });
});

describe('dailyDatesThrough', () => {
  const dates = (daysAhead: number, now: string) =>
    dailyDatesThrough(daysAhead, new Date(now)).map((date) =>
      date.toISOString(),
    );

  it('starts at the date the last timezone is still on', () => {
    // Before noon UTC it is still yesterday at UTC-12.
    expect(dates(0, '2026-12-22T09:59:00Z')).toEqual([
      '2026-12-21T00:00:00.000Z',
      '2026-12-22T00:00:00.000Z',
    ]);
    expect(dates(0, '2026-12-22T12:00:00Z')[0]).toBe(
      '2026-12-22T00:00:00.000Z',
    );
  });

  it('counts ahead from the first timezone to reach a date, not from UTC', () => {
    // From ten in the morning UTC it is already tomorrow at UTC+14.
    expect(dates(7, '2026-12-22T10:00:00Z').at(-1)).toBe(
      '2026-12-30T00:00:00.000Z',
    );
  });
});
