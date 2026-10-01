// Vanilla-JS timezone conversion helpers (no date-fns-tz/luxon dependency in
// this app) shared by Send RCS's own schedule panel and the Scheduled tab's
// "Edit" dialog, so both convert a wall-clock date+time <-> UTC the exact
// same (DST-aware) way.

/** Wall-clock date+time picked in `timeZone` -> a UTC ISO instant. Round-trip
 * through Intl trick: format the same instant as both UTC and as seen in
 * `timeZone`; the numeric difference between the two readings IS that
 * zone's offset at this instant. */
export const zonedTimeToUtcIso = (dateStr: string, timeStr: string, timeZone: string) => {
  const asIfUtc = new Date(`${dateStr}T${timeStr}:00Z`);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(asIfUtc);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asZoned = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  const offsetMs = asZoned - asIfUtc.getTime();
  return new Date(asIfUtc.getTime() - offsetMs).toISOString();
};

/** The reverse — a UTC instant (ISO string) -> the date/time fields an
 * `<input type="date">`/`<input type="time">` pair need to show it as wall-clock
 * in `timeZone`. */
export const utcIsoToZonedParts = (iso: string, timeZone: string) => {
  const date = new Date(iso);
  return {
    date: new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date),
    time: new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(date),
  };
};
