/* The company's main number, as a company-settings section.
 *
 * Stored at section "numbers":
 *   { main_did_uuid: "<did uuid>", main_did_number: "+1415…" }
 *
 * The switch reads main_did_number (router: company_main_number) and presents
 * it as caller ID on outside forwards and mobile legs and as the home country
 * for the calling rules, but only while it is still one of the company's
 * active numbers; otherwise it falls back to the oldest number, which is what
 * every company got before this setting existed. So an unset or stale value
 * can never break a call. The uuid is kept so the screen can badge the row
 * even if the number is later reformatted. */

export const MAIN_NUMBER_SECTION = 'numbers';

export interface MainNumberSettings {
  main_did_uuid: string;
  main_did_number: string;
}

const digitsOf = (value: unknown): string => String(value ?? '').replace(/\D/g, '');

/** The section value to save for this number row. */
export const mainNumberSettings = (did: { uuid?: string; did_number?: string }): MainNumberSettings => ({
  main_did_uuid: String(did?.uuid || ''),
  main_did_number: String(did?.did_number || ''),
});

/** Is this row the company's main number? By uuid first, then by digits, so
 *  a number stored with or without "+" still matches. Unset → nobody is. */
export const isMainNumber = (
  settings: Partial<MainNumberSettings> | null | undefined,
  did: { uuid?: string; did_number?: string } | null | undefined,
): boolean => {
  if (!settings || !did) return false;
  if (settings.main_did_uuid && did.uuid && settings.main_did_uuid === did.uuid) return true;
  const stored = digitsOf(settings.main_did_number);
  return Boolean(stored) && stored === digitsOf(did.did_number);
};
