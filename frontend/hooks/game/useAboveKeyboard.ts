'use client';

import { useEffect, type RefObject } from 'react';

/** Less than this is the browser's own bars coming and going, not a keyboard. */
const KEYBOARD_MIN_PX = 120;

/** How long the keyboard takes to say how tall it is, if one comes at all. */
const KEYBOARD_WAIT_MS = 700;

/** Before the first keyboard there is only a guess, and too high is safe. */
const FIRST_GUESS = 0.55;

/** Only Safari on iOS lays the keyboard over the page and then moves the page. */
const isTouchSafari = () =>
  typeof CSS !== 'undefined' && CSS.supports('-webkit-touch-callout', 'none');

let lastCovered = 0;

/**
 * Keeps a box pinned to the bottom of the screen on top of the keyboard.
 *
 * Safari on iOS shows a covered field by pushing the whole page up, which takes
 * the round off the top and leaves a gap below the field, and no scroll undoes
 * it. It only does so to a field the keyboard would cover. So the box moves up
 * as it takes focus, before Safari looks, and settles once the keyboard has a
 * height. Other browsers shrink the page and need none of this.
 */
export function useAboveKeyboard(
  ref: RefObject<HTMLElement | null>,
  enabled: boolean,
): void {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!enabled || !viewport || !isTouchSafari()) return;

    const box = ref.current;
    let focused = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const lift = (covered: number) => {
      const target = ref.current;
      if (!target) return;
      // Measured without the shift already on it, so each pass lands the same.
      target.style.transform = '';
      if (covered <= KEYBOARD_MIN_PX) return;
      const visible = document.documentElement.clientHeight - covered;
      const shift = visible - target.getBoundingClientRect().bottom;
      if (shift < 0)
        target.style.transform = `translateY(${Math.round(shift)}px)`;
    };

    const settle = () => {
      // Zoomed in, the visible part is small for another reason.
      if (!focused || viewport.scale > 1.05) return lift(0);
      const covered = document.documentElement.clientHeight - viewport.height;
      if (covered > KEYBOARD_MIN_PX) lastCovered = covered;
      lift(covered);
    };

    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as HTMLElement;
      if (target.tagName !== 'INPUT' || !ref.current?.contains(target)) return;
      focused = true;
      lift(lastCovered || document.documentElement.clientHeight * FIRST_GUESS);
      clearTimeout(timer);
      timer = setTimeout(settle, KEYBOARD_WAIT_MS);
    };
    const onFocusOut = () => {
      focused = false;
      clearTimeout(timer);
      lift(0);
    };

    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    viewport.addEventListener('resize', settle);
    return () => {
      clearTimeout(timer);
      if (box) box.style.transform = '';
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      viewport.removeEventListener('resize', settle);
    };
  }, [ref, enabled]);
}
