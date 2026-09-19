import {Platform} from 'react-native';

export const colors = {
  bg: '#0F1419',
  surface: '#171F26',
  surfaceAlt: '#1F2A33',
  line: '#2A3742',
  text: '#ECF1F4',
  textDim: '#9AAAB5',
  textFaint: '#66787F',
  accent: '#2AA79B',
  accentDim: '#1B6A63',
  green: '#37B26C',
  red: '#D9534F',
  amber: '#D79A3C',
};

export const spacing = {xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32};

export const radius = {sm: 6, md: 10, lg: 16, pill: 999};

export const font = {
  regular: Platform.select({ios: 'System', android: 'sans-serif'}) as string,
  medium: Platform.select({ios: 'System', android: 'sans-serif-medium'}) as string,
};

export const type = {
  h1: {fontSize: 28, fontWeight: '700' as const, color: colors.text},
  h2: {fontSize: 20, fontWeight: '600' as const, color: colors.text},
  body: {fontSize: 16, color: colors.text},
  small: {fontSize: 13, color: colors.textDim},
  tiny: {fontSize: 11, color: colors.textFaint},
};
