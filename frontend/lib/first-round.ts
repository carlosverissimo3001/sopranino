import { PLAYED_COOKIE_NAME } from './cookies';

const COACH_MARK_KEY = 'unpaused:coach-mark-seen';
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

const listeners = new Set<() => void>();
/** Covers a browser that refuses the cookie, for as long as the page is open. */
let finishedThisVisit = false;

export function subscribeFinishedRound(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Whether this browser has ever played a round to its end, in any mode. */
export function hasFinishedRound(): boolean {
  return (
    finishedThisVisit ||
    document.cookie
      .split('; ')
      .some((cookie) => cookie.startsWith(`${PLAYED_COOKIE_NAME}=`))
  );
}

/** Written again on every round, so the year counts from the last one played. */
export function markRoundFinished(): void {
  finishedThisVisit = true;
  const secure = window.location.protocol === 'https:' ? '; secure' : '';
  document.cookie = `${PLAYED_COOKIE_NAME}=1; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax${secure}`;
  listeners.forEach((listener) => listener());
}

export function coachMarkSeen(): boolean {
  try {
    return localStorage.getItem(COACH_MARK_KEY) !== null;
  } catch {
    return false;
  }
}

export function markCoachMarkSeen(): void {
  try {
    localStorage.setItem(COACH_MARK_KEY, '1');
  } catch {
    // A blocked store only costs a new player the same tip on another visit.
  }
}
