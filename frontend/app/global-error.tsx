'use client';

import './globals.css';
import { ErrorScreen } from '@/components/ErrorScreen';
import { ThemeProvider } from '@/components/providers/ThemeProvider';
import { quicksand } from '@/lib/fonts';

/**
 * Shown when the root layout itself fails. It stands in for that layout, so
 * nothing the layout sets up is there: styles, font and theme are brought here.
 */
export default function GlobalError() {
  return (
    // Dark until the saved theme is read, as everywhere else.
    <html lang="en" className="dark" suppressHydrationWarning>
      <body
        className={`${quicksand.variable} font-sans antialiased max-w-[100vw] overflow-x-hidden`}
      >
        <title>Sopranino</title>
        <ThemeProvider>
          <ErrorScreen title="Sopranino stopped working" />
        </ThemeProvider>
      </body>
    </html>
  );
}
