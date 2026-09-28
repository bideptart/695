export const getEnv = () => import.meta.env;

export const secondsToHHMMSS = (seconds: number) => {
  const sec = Math.max(0, Math.floor(seconds));
  const hh = Math.floor(sec / 3600);
  const mm = Math.floor((sec % 3600) / 60);
  const ss = sec % 60;
  return [hh, mm, ss].map((num) => String(num).padStart(2, '0')).join(':');
};

export const stringToColour = (str: string) => {
  if (!str || !str.length) return '#64748b';
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  let colour = '#';
  for (let i = 0; i < 3; i += 1) {
    const value = (hash >> (i * 8)) & 0xff;
    colour += (`00${value.toString(16)}`).slice(-2);
  }
  return colour;
};

export const darkenColor = (hexColor: string, factor = 20) => {
  if (!hexColor) return '#fff';
  const normalized = hexColor.replace('#', '');
  const r = parseInt(normalized.slice(0, 2), 16);
  const g = parseInt(normalized.slice(2, 4), 16);
  const b = parseInt(normalized.slice(4, 6), 16);
  const newR = Math.max(0, r - factor);
  const newG = Math.max(0, g - factor);
  const newB = Math.max(0, b - factor);
  return `#${newR.toString(16).padStart(2, '0')}${newG.toString(16).padStart(2, '0')}${newB.toString(16).padStart(2, '0')}`;
};

export const lightenColorWithAlpha = (hexColor: string, lightenFactor = 30, alpha = 0.2) => {
  if (!hexColor) return `rgba(220, 220, 220, ${alpha})`;
  const normalized = hexColor.replace('#', '');
  const r = parseInt(normalized.slice(0, 2), 16);
  const g = parseInt(normalized.slice(2, 4), 16);
  const b = parseInt(normalized.slice(4, 6), 16);
  const newR = Math.min(255, r + lightenFactor);
  const newG = Math.min(255, g + lightenFactor);
  const newB = Math.min(255, b + lightenFactor);
  return `rgba(${newR}, ${newG}, ${newB}, ${alpha})`;
};
