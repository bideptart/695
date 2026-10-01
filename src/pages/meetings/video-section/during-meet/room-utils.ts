/* Small pure helpers shared by the in-meeting room. No React, no Jitsi. */

export const initialsOf = (name = '') => {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '?';
  const first = parts[0]?.charAt(0) || '';
  const last = parts.length > 1 ? parts[parts.length - 1]?.charAt(0) || '' : '';
  return `${first}${last}`.toUpperCase() || '?';
};

/* A stable hue per name, so the same person keeps the same avatar colour on
   every tile, row and message. */
export const hueOf = (name = '') => {
  let hash = 0;
  const value = String(name || '');
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 360;
};

export const firstNameOf = (name = '') =>
  String(name || '')
    .trim()
    .split(/\s+/)[0] || '';

export const normalizeParticipantId = (value: any = '') =>
  String(value || '')
    .trim()
    .split('/')
    .pop() || '';

/* Jitsi reports levels 0..1; the context scales them to 0..30. */
export const SPEAKING_LEVEL = 4;
export const isSpeakingLevel = (level = 0) => level >= SPEAKING_LEVEL;

export const formatClock = (totalSeconds = 0) => {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
};

export const meetingLinkFor = (meetingId = '') =>
  meetingId ? `${window.location.origin}/video-meet?meetCode=${meetingId}` : '';

/* Gallery layout (spec 2.2): try every column count and keep the one giving
   the biggest 16:9 tile. The "usual" grid (ceil(sqrt(n)) columns) wins unless
   another is more than 15% bigger. Below the minimum width the stage
   scrolls instead of shrinking tiles further. */
export const computeGallery = ({
  count,
  width,
  height,
  gap,
  minWidth,
}: {
  count: number;
  width: number;
  height: number;
  gap: number;
  minWidth: number;
}) => {
  const n = Math.max(1, count);
  if (width <= 0 || height <= 0) return { columns: 1, tileWidth: minWidth, scroll: false };
  const ratio = 16 / 9;
  const tileFor = (cols: number) => {
    const rows = Math.ceil(n / cols);
    const byWidth = (width - gap * (cols - 1)) / cols;
    const byHeight = ((height - gap * (rows - 1)) / rows) * ratio;
    return Math.max(0, Math.min(byWidth, byHeight));
  };
  const usual = Math.ceil(Math.sqrt(n));
  let bestCols = usual;
  let best = tileFor(usual);
  for (let cols = 1; cols <= n; cols += 1) {
    const w = tileFor(cols);
    if (w > best * 1.15) {
      best = w;
      bestCols = cols;
    }
  }
  if (best >= minWidth) return { columns: bestCols, tileWidth: Math.floor(best), scroll: false };
  const columns = Math.max(1, Math.floor((width + gap) / (minWidth + gap)));
  const tileWidth = Math.floor(Math.min(width, (width - gap * (columns - 1)) / columns));
  return { columns, tileWidth: Math.max(minWidth, tileWidth), scroll: true };
};

export const copyToClipboard = async (text: string) => {
  if (!text) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const input = document.createElement('textarea');
      input.value = text;
      input.setAttribute('readonly', '');
      input.style.position = 'fixed';
      input.style.opacity = '0';
      document.body.appendChild(input);
      input.select();
      const ok = document.execCommand('copy');
      input.remove();
      return ok;
    } catch {
      return false;
    }
  }
};
