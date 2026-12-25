'use client';

import { useEffect, useState } from 'react';

/** True once `value` has held for `ms`, and false as soon as it stops. */
export function useStaysTrue(value: boolean, ms: number): boolean {
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    if (!value) return;
    const timer = setTimeout(() => setSettled(true), ms);
    return () => {
      clearTimeout(timer);
      setSettled(false);
    };
  }, [value, ms]);

  return value && settled;
}
