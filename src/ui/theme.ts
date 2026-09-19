import {Platform} from 'react-native';

/* ---------------------------------------------------------------------------
   The console's design system, not a second one.

   Every value below is copied from `src/index.css` in the web repository — the
   `--mcm-*` custom properties that the Unified Console is built on. They are
   not approximations taken from a screenshot.

   The rule: if the console changes a token, this file changes with it. A phone
   app that drifts into its own palette stops looking like the same product,
   and the drift is always invisible until the two are seen side by side.
   --------------------------------------------------------------------------- */

export const colors = {
  /* surfaces */
  bg: '#eef1f8',          // --mcm-ground
  surface: '#ffffff',     // --mcm-surface
  surfaceAlt: '#f6f8fc',  // --mcm-surface-2
  surfaceSunk: '#eaeef7', // --mcm-surface-3

  /* lines */
  line: '#dfe5f0',        // --mcm-line
  lineSoft: '#eaeef6',    // --mcm-line-2

  /* ink */
  text: '#0d1526',        // --mcm-ink
  textBody: '#3d4a63',    // --mcm-ink-2
  textDim: '#6b7891',     // --mcm-ink-3
  textFaint: '#93a0b8',   // --mcm-ink-4

  /* brand */
  accent: '#2563eb',      // --mcm-accent
  accentInk: '#1d4ed8',   // --mcm-accent-ink
  accentWash: '#e8efff',  // --mcm-accent-wash
  accentEdge: '#c3d6ff',  // --mcm-accent-edge

  /* AI — the console gives intelligence its own colour, separate from brand
     blue, so a transcript never reads as a button. */
  ai: '#7c3aed',          // --mcm-ai
  aiInk: '#6428d4',
  aiWash: '#f2ecff',
  aiEdge: '#ddccff',

  /* state */
  live: '#0d9488',        // --mcm-live
  liveWash: '#dcf5f1',
  warn: '#c2670a',        // --mcm-warn
  warnWash: '#fdf0dc',
  crit: '#d32f2f',        // --mcm-crit
  critWash: '#fde9e9',
  hold: '#0e7490',        // --mcm-hold
  holdWash: '#dcf1f7',

  /* A call button is green everywhere on earth. The console has no token for
     it because the console has no call button of this kind. */
  answer: '#1a9e5c',
  onAccent: '#ffffff',
};

/* The logo's bar ramp, resolving to the brand accent. */
export const logoBars = ['#bfd8fb', '#6aa6f2', '#2563eb'];

export const spacing = {xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32};

/* --mcm-r-sm / --mcm-r / --mcm-r-lg */
export const radius = {sm: 8, md: 12, lg: 18, pill: 999};

/* On a light ground, depth comes from shadow rather than from a lighter
   surface. These are the console's three elevations. */
export const shadow = {
  sm: Platform.select({
    ios: {
      shadowColor: '#0d1526',
      shadowOpacity: 0.06,
      shadowRadius: 2,
      shadowOffset: {width: 0, height: 1},
    },
    android: {elevation: 1},
  }) as object,
  md: Platform.select({
    ios: {
      shadowColor: '#0d1526',
      shadowOpacity: 0.07,
      shadowRadius: 14,
      shadowOffset: {width: 0, height: 4},
    },
    android: {elevation: 3},
  }) as object,
  lg: Platform.select({
    ios: {
      shadowColor: '#0d1526',
      shadowOpacity: 0.14,
      shadowRadius: 44,
      shadowOffset: {width: 0, height: 18},
    },
    android: {elevation: 8},
  }) as object,
};

export const font = {
  regular: Platform.select({ios: 'System', android: 'sans-serif'}) as string,
  medium: Platform.select({ios: 'System', android: 'sans-serif-medium'}) as string,
};

export const type = {
  h1: {fontSize: 27, fontWeight: '700' as const, color: colors.text, letterSpacing: -0.4},
  h2: {fontSize: 19, fontWeight: '600' as const, color: colors.text, letterSpacing: -0.2},
  body: {fontSize: 15.5, color: colors.text},
  small: {fontSize: 13, color: colors.textDim},
  tiny: {fontSize: 11, color: colors.textFaint},
};
