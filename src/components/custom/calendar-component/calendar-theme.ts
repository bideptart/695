/**
 * Theme for tui-calendar v1.15.3.
 *
 * The library ships a light-only theme (`common.backgroundColor: 'white'`), and
 * the component never passed a `theme` option — so the month/week grid stayed a
 * white slab under the dark theme while everything around it went dark.
 *
 * Both palettes are returned from one function over an identical key set. That
 * matters: `setTheme()` merges rather than replaces, so switching back to light
 * has to send explicit light values, not an absent key.
 *
 * Values are literal hex rather than `var(--token)` because the library
 * interpolates several of them into border shorthands and reads them back for
 * its own bookkeeping. They mirror the neutral scale the `.dark` block defines:
 *
 *   --background        oklch(0.145)  #0a0a0a
 *   --card / --popover  oklch(0.205)  #171717
 *   --muted / --accent  oklch(0.269)  #262626
 *   --muted-foreground  oklch(0.708)  #a3a3a3
 *   --foreground        oklch(0.985)  #fafafa
 *
 * Contrast against the dark grid (#171717): day numbers 17.2:1, day names
 * 7.1:1, other-month days 3.8:1, Sunday 6.5:1, current-time marker 8.4:1.
 * Grid rules sit at ~1.5:1 — separators, not content, and the structure is
 * carried by layout as well as by the line.
 */

/**
 * `common.backgroundColor` is deliberately 'inherit' in BOTH palettes rather
 * than a colour.
 *
 * tui-calendar applies it via `Layout.prototype.applyTheme()`, which is called
 * exactly once — from the Layout constructor (layout.js:37). `setTheme()` never
 * calls it again, so the container's inline background is frozen at whatever
 * the theme said when the calendar was built. Loading the page in dark and then
 * switching to light left a #171717 container with light-palette day numbers on
 * top of it: every cell inherits that stale background, which is exactly the
 * "dark grid in light mode" bug.
 *
 * Leaving it as 'inherit' in both palettes means the inline value is identical
 * in both themes and can never go stale; the surface is painted by the
 * container's own `bg-white dark:bg-card`, which follows the `.dark` class with
 * no JS involved. `d.surface` is kept below because the more-view and the
 * datepicker still need a real colour.
 */
const DARK = {
  surface: '#171717',
  raised: '#262626',
  weekend: '#1b1b1b',
  line: '#333333',
  text: '#fafafa',
  subdued: '#a3a3a3',
  faint: '#737373',
  sunday: '#f87171',
  sundayFaint: 'rgba(248, 113, 113, 0.45)',
  accent: '#38bdf8',
  accentWash: 'rgba(56, 189, 248, 0.12)',
};

export function buildTuiTheme(isDark: boolean): Record<string, string> {
  const d = DARK;

  if (!isDark) {
    // The library's own defaults, restated so setTheme() can switch back.
    return {
      'common.border': '1px solid #e5e5e5',
      'common.backgroundColor': 'inherit',
      'common.holiday.color': '#ff4040',
      'common.saturday.color': '#333',
      'common.dayname.color': '#333',
      'common.today.color': '#333',
      'common.creationGuide.backgroundColor': 'rgba(81, 92, 230, 0.05)',
      'common.creationGuide.border': '1px solid #515ce6',

      'month.dayname.borderLeft': 'none',
      'month.dayname.backgroundColor': 'inherit',
      'month.holidayExceptThisMonth.color': 'rgba(255, 64, 64, 0.4)',
      'month.dayExceptThisMonth.color': 'rgba(51, 51, 51, 0.4)',
      'month.weekend.backgroundColor': 'inherit',
      'month.moreView.border': '1px solid #d5d5d5',
      'month.moreView.boxShadow': '0 2px 6px 0 rgba(0, 0, 0, 0.1)',
      'month.moreView.backgroundColor': 'white',
      'month.moreViewTitle.borderBottom': 'none',

      'week.dayname.borderTop': '1px solid #e5e5e5',
      'week.dayname.borderBottom': '1px solid #e5e5e5',
      'week.dayname.borderLeft': 'none',
      'week.dayname.backgroundColor': 'inherit',
      'week.today.color': 'inherit',
      'week.today.backgroundColor': 'rgba(81, 92, 230, 0.05)',
      'week.pastDay.color': '#bbb',
      'week.weekend.backgroundColor': 'inherit',
      'week.vpanelSplitter.border': '1px solid #e5e5e5',
      'week.daygrid.borderRight': '1px solid #e5e5e5',
      'week.daygrid.backgroundColor': 'inherit',
      'week.daygridLeft.backgroundColor': 'inherit',
      'week.daygridLeft.borderRight': '1px solid #e5e5e5',
      'week.timegridLeft.backgroundColor': 'inherit',
      'week.timegridLeft.borderRight': '1px solid #e5e5e5',
      'week.timegridLeftAdditionalTimezone.backgroundColor': 'white',
      'week.timegridHalfHour.borderBottom': 'none',
      'week.timegridHorizontalLine.borderBottom': '1px solid #e5e5e5',
      'week.timegrid.borderRight': '1px solid #e5e5e5',
      'week.pastTime.color': '#bbb',
      'week.futureTime.color': '#333',
      'week.currentTime.color': '#515ce6',
      'week.currentTimeLinePast.border': '1px dashed #515ce6',
      'week.currentTimeLineBullet.backgroundColor': '#515ce6',
      'week.currentTimeLineToday.border': '1px solid #515ce6',
      'week.currentTimeLineFuture.border': 'none',
      'week.creationGuide.color': '#515ce6',
    };
  }

  return {
    'common.border': `1px solid ${d.line}`,
    'common.backgroundColor': 'inherit',
    'common.holiday.color': d.sunday,
    'common.saturday.color': d.subdued,
    // Drives both the day-name header row and the in-month day numbers, so it
    // has to stay bright; the header row is muted back down in styles.css.
    'common.dayname.color': d.text,
    'common.today.color': d.text,
    'common.creationGuide.backgroundColor': d.accentWash,
    'common.creationGuide.border': `1px solid ${d.accent}`,

    'month.dayname.borderLeft': 'none',
    'month.dayname.backgroundColor': 'inherit',
    'month.holidayExceptThisMonth.color': d.sundayFaint,
    'month.dayExceptThisMonth.color': d.faint,
    'month.weekend.backgroundColor': d.weekend,
    'month.moreView.border': `1px solid ${d.line}`,
    'month.moreView.boxShadow': '0 10px 15px -3px rgba(0, 0, 0, 0.5)',
    'month.moreView.backgroundColor': d.raised,
    'month.moreViewTitle.borderBottom': `1px solid ${d.line}`,

    'week.dayname.borderTop': `1px solid ${d.line}`,
    'week.dayname.borderBottom': `1px solid ${d.line}`,
    'week.dayname.borderLeft': 'none',
    'week.dayname.backgroundColor': 'inherit',
    'week.today.color': d.text,
    'week.today.backgroundColor': d.accentWash,
    'week.pastDay.color': d.faint,
    'week.weekend.backgroundColor': d.weekend,
    'week.vpanelSplitter.border': `1px solid ${d.line}`,
    'week.daygrid.borderRight': `1px solid ${d.line}`,
    'week.daygrid.backgroundColor': 'inherit',
    'week.daygridLeft.backgroundColor': 'inherit',
    'week.daygridLeft.borderRight': `1px solid ${d.line}`,
    'week.timegridLeft.backgroundColor': 'inherit',
    'week.timegridLeft.borderRight': `1px solid ${d.line}`,
    // defaults to literal 'white' — a bright strip beside the week grid
    'week.timegridLeftAdditionalTimezone.backgroundColor': d.surface,
    'week.timegridHalfHour.borderBottom': 'none',
    'week.timegridHorizontalLine.borderBottom': `1px solid ${d.line}`,
    'week.timegrid.borderRight': `1px solid ${d.line}`,
    'week.pastTime.color': d.faint,
    'week.futureTime.color': '#d4d4d4',
    'week.currentTime.color': d.accent,
    'week.currentTimeLinePast.border': `1px dashed ${d.accent}`,
    'week.currentTimeLineBullet.backgroundColor': d.accent,
    'week.currentTimeLineToday.border': `1px solid ${d.accent}`,
    'week.currentTimeLineFuture.border': 'none',
    'week.creationGuide.color': d.accent,
  };
}
