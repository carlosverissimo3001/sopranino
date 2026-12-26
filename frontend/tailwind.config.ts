import type { Config } from 'tailwindcss';
import colors from 'tailwindcss/colors';
import plugin from 'tailwindcss/plugin';

/**
 * Shades 100 to 400 were chosen as text on the dark theme, and on white most of
 * them are under 2:1. As text, and only as text, they are variables, so
 * `text-amber-300` is a dark amber in light mode and itself in dark mode.
 * Backgrounds, borders and rings keep the shade they name.
 *
 * A card that stays dark in both themes takes the class `dark`, which gives
 * everything inside it the dark values back.
 */
const HUES = [
  'gray',
  'zinc',
  'slate',
  'red',
  'orange',
  'amber',
  'yellow',
  'green',
  'emerald',
  'cyan',
  'sky',
  'blue',
  'purple',
  'rose',
] as const;
/** The lightest shade that still passes 4.5:1 on a tint of its own colour. */
const ON_LIGHT = 800;
const PALE = [100, 200, 300, 400] as const;

const triplet = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');

const textVariables = (theme: 'light' | 'dark') =>
  Object.fromEntries(
    HUES.flatMap((hue) =>
      PALE.map((shade) => [
        `--text-${hue}-${shade}`,
        triplet(colors[hue][theme === 'light' ? ON_LIGHT : shade]),
      ]),
    ),
  );

const paleText = Object.fromEntries(
  HUES.map((hue) => [
    hue,
    Object.fromEntries(
      PALE.map((shade) => [
        shade,
        `rgb(var(--text-${hue}-${shade}) / <alpha-value>)`,
      ]),
    ),
  ]),
);

const config: Config = {
  darkMode: ['class'],
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    // Class lists kept in lib (difficulty palettes) are otherwise never emitted.
    './lib/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      screens: {
        xs: '480px',
      },
      fontFamily: {
        sans: ['Quicksand', 'system-ui', 'sans-serif'],
      },
      colors: {
        // Semantic theme tokens — driven by CSS custom properties
        fg: 'rgb(var(--fg) / <alpha-value>)',
        bg: 'rgb(var(--bg) / <alpha-value>)',
        surface: 'rgb(var(--surface) / <alpha-value>)',
        spotify: {
          green: '#1DB954',
          black: '#191414',
        },
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        chart: {
          '1': 'hsl(var(--chart-1))',
          '2': 'hsl(var(--chart-2))',
          '3': 'hsl(var(--chart-3))',
          '4': 'hsl(var(--chart-4))',
          '5': 'hsl(var(--chart-5))',
        },
      },
      textColor: paleText,
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      keyframes: {
        shimmer: {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(200%)' },
        },
        'recap-drift': {
          from: { transform: 'translateX(-4%)' },
          to: { transform: 'translateX(4%)' },
        },
      },
      animation: {
        shimmer: 'shimmer 2s ease-in-out infinite',
        'recap-drift': 'recap-drift 14s ease-in-out infinite',
      },
    },
  },
  plugins: [
    require('tailwindcss-animate'),
    plugin(({ addBase }) =>
      addBase({
        ':root': textVariables('light'),
        '.dark': textVariables('dark'),
      }),
    ),
  ],
};

export default config;
