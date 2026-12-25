import { dailyDateIn } from './daily-date';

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
