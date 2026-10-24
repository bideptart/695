/* The value axis of an Analytics chart: evenly spaced round steps (1, 2, 2.5
   or 5 times a power of ten), at most five of them, and never two gridlines
   with the same label. A count (calls, people, meetings) steps by whole
   numbers, so a peak of 1 reads 0, 1 and not 0, 0, 1, 1, 1, and six people
   off read 0, 2, 4, 6 rather than 0, 3, 5, 8. */

const MAX_STEPS = 5;

/** The round steps from a size just below `raw` upwards. */
const stepsFrom = (raw: number): number[] => {
  const p = Math.pow(10, Math.floor(Math.log10(raw)) - 1);
  const out: number[] = [];
  for (let e = 0; e < 4; e += 1) for (const m of [1, 2, 2.5, 5]) out.push(Number((m * p * Math.pow(10, e)).toPrecision(12)));
  return out;
};

/**
 * Ticks from `lo` to the first round step at or above `hi`.
 * whole: steps are whole numbers of at least 1 (counts).
 * format: when given, a step whose labels repeat is passed over.
 */
export const axisTicks = (hi: number, { lo = 0, whole = true, format }: { lo?: number; whole?: boolean; format?: (v: number) => string } = {}): number[] => {
  const span = Number.isFinite(hi - lo) && hi - lo > 0 ? hi - lo : 1;
  const candidates = stepsFrom(span / MAX_STEPS).filter((s) => (whole ? s >= 1 && Number.isInteger(s) : true));
  for (const step of candidates) {
    const n = Math.max(1, Math.ceil(span / step - 1e-9));
    if (n > MAX_STEPS) continue;
    const ticks = Array.from({ length: n + 1 }, (_, i) => Number((lo + step * i).toPrecision(12)));
    if (format) {
      const labels = ticks.map(format);
      if (new Set(labels).size !== labels.length) continue;
    }
    return ticks;
  }
  /* Nothing round fits (a format that rounds everything to one label): just the two ends. */
  return [lo, lo + span];
};
