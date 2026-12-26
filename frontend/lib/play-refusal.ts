/**
 * Whether the last press of play was refused by the browser. Kept outside the
 * round's props because the cover and the play button both say so, and the
 * hook that finds out sits above the page that draws them.
 */
let refused = false;
const listeners = new Set<() => void>();

export function setPlayRefused(next: boolean): void {
  if (refused === next) return;
  refused = next;
  listeners.forEach((listener) => listener());
}

export function wasPlayRefused(): boolean {
  return refused;
}

export function subscribePlayRefused(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
