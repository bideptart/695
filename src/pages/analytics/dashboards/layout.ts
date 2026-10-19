import { DASH_COLS, SIZE_TO_W, clampInt, wToSize, type DashboardWidget, type WidgetSize } from '../shared/analytics-store';

/**
 * How big each widget may be on a board, and where an old board's widgets
 * land on the 12-column grid.
 *
 * A figure tile (the catalogue's S widgets) can be as narrow as two columns
 * and needs three rows for its number and line. Charts and tables need four
 * columns, and four rows for a legend and a plot; the widgets made wide (a day
 * schedule, the latest calls) need six. The defaults keep the look the ready-
 * made boards had before widgets could be resized.
 */

export interface WidgetLimits {
  minW: number;
  maxW: number;
  minH: number;
  maxH: number;
  /** Height a widget gets when nothing says otherwise. */
  defH: number;
  /** Below this many px wide the content no longer fits, so a narrow window widens the tile. */
  minPx: number;
}

const BY_SIZE: Record<WidgetSize, WidgetLimits> = {
  s: { minW: 2, maxW: DASH_COLS, minH: 3, maxH: 8, defH: 3, minPx: 150 },
  m: { minW: 4, maxW: DASH_COLS, minH: 4, maxH: 16, defH: 6, minPx: 270 },
  l: { minW: 6, maxW: DASH_COLS, minH: 4, maxH: 16, defH: 6, minPx: 320 },
};

/* Widgets whose content is shorter or taller than their kind's. */
const OVERRIDES: Record<string, Partial<WidgetLimits>> = {
  'ph-presence': { minH: 3 },
  'ph-latest': { defH: 7 },
  'wf-my-sched': { minH: 3, defH: 5 },
  'ai-sent': { defH: 4 },
};

/** What a widget needs: by its catalogue size, with the few exceptions above. */
export const limitsFor = (def: { id: string; size: WidgetSize } | undefined): WidgetLimits => {
  const base = BY_SIZE[def?.size || 'm'] || BY_SIZE.m;
  return { ...base, ...(def ? OVERRIDES[def.id] : undefined) };
};

export interface Place {
  w: number;
  h: number;
}

/**
 * Where a saved widget sits: its own w / h when it has them, otherwise the
 * width its old S / M / L meant and its kind's default height, always within
 * the widget's limits.
 */
export const placeOf = (widget: DashboardWidget, def: { id: string; size: WidgetSize } | undefined): Place => {
  const lim = limitsFor(def);
  const fromSize = SIZE_TO_W[widget.size] ?? SIZE_TO_W[def?.size || 'm'];
  const w = clampInt(widget.w, lim.minW, lim.maxW) ?? Math.min(lim.maxW, Math.max(lim.minW, fromSize));
  const h = clampInt(widget.h, lim.minH, lim.maxH) ?? lim.defH;
  return { w, h };
};

/** A widget as it is saved: w and h, and the nearest S / M / L for older copies of the app. */
export const withPlace = (widget: DashboardWidget, place: Place): DashboardWidget => ({
  id: widget.id,
  size: wToSize(place.w),
  w: place.w,
  h: place.h,
});

/** Keeps a size within a widget's limits. */
export const clampPlace = (place: Place, lim: WidgetLimits): Place => ({
  w: Math.min(lim.maxW, Math.max(lim.minW, Math.round(place.w))),
  h: Math.min(lim.maxH, Math.max(lim.minH, Math.round(place.h))),
});
