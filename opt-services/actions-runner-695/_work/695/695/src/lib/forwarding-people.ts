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
