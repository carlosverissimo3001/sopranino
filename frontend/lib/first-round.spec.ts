import { PLAYED_COOKIE_NAME } from './cookies';

/** The module remembers the visit, so each test opens the page afresh. */
function openPage(cookie = '', protocol = 'https:') {
  const written: string[] = [];
  const page = {
    get cookie() {
      return cookie;
    },
    set cookie(value: string) {
      written.push(value);
    },
  };
  Object.assign(globalThis, {
    document: page,
    window: { location: { protocol } },
  });
  jest.resetModules();
  const firstRound =
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('./first-round') as typeof import('./first-round');
  return { written, ...firstRound };
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'document');
  Reflect.deleteProperty(globalThis, 'window');
});

describe('hasFinishedRound', () => {
  it('is false for a browser that has never finished one', () => {
    expect(openPage('theme=dark').hasFinishedRound()).toBe(false);
  });

  it('is true for one that finished a round on an earlier visit', () => {
    const page = openPage(`theme=dark; ${PLAYED_COOKIE_NAME}=1`);
    expect(page.hasFinishedRound()).toBe(true);
  });

  it('is not fooled by a cookie whose name only ends the same way', () => {
    expect(openPage(`x${PLAYED_COOKIE_NAME}=1`).hasFinishedRound()).toBe(false);
  });

  it('holds for the visit when the browser refuses the cookie', () => {
    const page = openPage();
    page.markRoundFinished();
    expect(page.hasFinishedRound()).toBe(true);
  });
});

describe('markRoundFinished', () => {
  it('tells whoever is listening, until they stop', () => {
    const page = openPage();
    const listener = jest.fn();
    const stop = page.subscribeFinishedRound(listener);
    page.markRoundFinished();
    stop();
    page.markRoundFinished();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('asks for a secure cookie only where one can be set', () => {
    const live = openPage();
    live.markRoundFinished();
    expect(live.written[0]).toContain('; secure');

    const local = openPage('', 'http:');
    local.markRoundFinished();
    expect(local.written[0]).not.toContain('secure');
  });
});

describe('the coach mark', () => {
  it('is only shown again, never broken, when storage is blocked', () => {
    const page = openPage();
    expect(() => page.markCoachMarkSeen()).not.toThrow();
    expect(page.coachMarkSeen()).toBe(false);
  });
});
