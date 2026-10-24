/* What a report cell says when it has no figure, instead of a bare "—".
   One rule for the Performance and Reports screens Analytics wraps:

   - a count or a total once its source has loaded: zero ("0", "00:00");
   - a rate or an average over nothing (no calls in the range): "No calls";
   - a source that is missing or has not answered: "Not measured".  */

export const NO_CALLS = 'No calls';
export const NOT_MEASURED = 'Not measured';

export type FigureKind = 'count' | 'time' | 'rate';

/**
 * known: the emptiness is a real zero (the source loaded and had nothing:
 * no calls, nothing summed). When false the figure is "Not measured".
 * zero: how this screen writes a zero time ("0:00", "00:00").
 */
export const emptyFigure = (kind: FigureKind, known = true, zero = '0:00'): string =>
  !known ? NOT_MEASURED : kind === 'count' ? '0' : kind === 'time' ? zero : NO_CALLS;

/** A value through its formatter, or the empty word for its kind. */
export const figureOr = <T,>(
  value: T | null | undefined,
  show: (v: T) => string,
  kind: FigureKind,
  known = true,
  zero?: string,
): string =>
  value === null || value === undefined || (typeof value === 'number' && !Number.isFinite(value))
    ? emptyFigure(kind, known, zero)
    : show(value);
