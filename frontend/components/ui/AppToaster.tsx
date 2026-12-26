'use client';

import { useTheme } from 'next-themes';
import { Toaster } from 'sonner';
import { useIsBelowSm } from '@/hooks/useIsBelowSm';

/**
 * Toasts in the app's own theme. Sonner's "system" would read the device's,
 * which this app ignores: light mode here is a switch the player makes.
 */
export function AppToaster() {
  const { theme } = useTheme();
  // The guess box is pinned to the bottom of a phone.
  const isPhone = useIsBelowSm();

  return (
    <Toaster
      theme={theme === 'light' ? 'light' : 'dark'}
      position={isPhone ? 'top-center' : 'bottom-right'}
      mobileOffset={{ top: 'calc(env(safe-area-inset-top) + 1rem)' }}
    />
  );
}
