/* Who a number's calls can be sent to, for "Send to Voicemail" and "Forward
 * to Extension".
 *
 * The forwarding screen was given only the people at the number's location.
 * This joins that list with the company's people: the location's people first,
 * as before, then everybody else, once each (by extension). A row without an
 * extension cannot take a call or a voicemail and is left out, and so is a fax
 * line, which has a number but no person's phone. */

const EXTENSION = /^\d{2,7}$/;

const extensionOf = (row: any): string => String(row?.extension ?? '').trim();

const isPersonWithExtension = (row: any): boolean =>
  Boolean(row) && EXTENSION.test(extensionOf(row)) && !row?.is_fax_line && row?.type !== 'FAX';

export const mergePeopleByExtension = (siteRows: unknown, companyRows: unknown): any[] => {
  const seen = new Set<string>();
  const merged: any[] = [];
  for (const row of [
    ...(Array.isArray(siteRows) ? siteRows : []),
    ...(Array.isArray(companyRows) ? companyRows : []),
  ]) {
    if (!isPersonWithExtension(row)) continue;
    const key = extensionOf(row);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(row);
  }
  return merged;
};

/* Which groups and menus (IVRs) a number's calls can be sent to, for "Forward
 * to Group" and "Forward to IVR".
 *
 * The forwarding screen was given only the groups and menus at the number's
 * location, so one made at another office, or with no location, never
 * appeared and the list said "No options". This joins that list with the
 * company's own: the location's first, as before, then everything else, once
 * each (by uuid). A row without a uuid cannot be routed to and is left out. */
export const mergeByUuid = (siteRows: unknown, companyRows: unknown): any[] => {
  const seen = new Set<string>();
  const merged: any[] = [];
  for (const row of [
    ...(Array.isArray(siteRows) ? siteRows : []),
    ...(Array.isArray(companyRows) ? companyRows : []),
  ]) {
    const key = String((row as any)?.uuid ?? '').trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(row);
  }
  return merged;
};
