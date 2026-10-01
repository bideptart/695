/* What a fax number is allowed to be, on this platform, today: a United States
 * local number. Nothing else.
 *
 * The country list endpoint will happily offer more than that. It is driven by
 * `fax_number_coverage`, whose `is_enabled` column is seeded to the United
 * States only (backend-patches/fax-coverage-p1) - but `is_enabled` is a human
 * decision in super-admin, one UPDATE away from widening, and the toll-free
 * half of each country row is a separate flag again. So the screen cannot infer
 * the offer from what the endpoint happens to return this morning; it has to
 * state it.
 *
 * Stating it here rather than inline in the step has one purpose: the country
 * filter, the type list, the empty state and the copy all read the same
 * constant, so they cannot drift into telling the customer three different
 * things. When fax widens to a second country or to toll-free, this file is
 * what changes, and the test next to it says what that breaks.
 */

export const FAX_COUNTRY_ISO = 'US';
export const FAX_COUNTRY_LABEL = 'United States';
export const FAX_NUMBER_TYPE = 'local';
export const FAX_NUMBER_TYPE_LABEL = 'Local';

/* Narrow a country list to the one country we sell fax in, and only when that
 * country can actually fill a LOCAL order. A US row whose `local.isAvailable`
 * is false is a dead end wearing the right flag - the carrier has toll-free
 * stock and nothing else - so it is dropped rather than offered.
 */
export const offeredFaxCountries = (options: any[] | null | undefined): any[] =>
  (options || []).filter(
    (option: any) =>
      String(option?.value || '').toUpperCase() === FAX_COUNTRY_ISO &&
      Boolean(option?.fax_number_types?.local),
  );

/* The single type on offer, in the shape the step's other type list uses, so
 * the two branches stay interchangeable. Empty when this country cannot sell a
 * local fax number, which is what puts the step into its unavailable state
 * rather than showing a type nobody can buy.
 */
export const offeredFaxTypes = (location: any): Array<{ name: string; id: string }> =>
  location?.fax_number_types?.local
    ? [{ name: FAX_NUMBER_TYPE_LABEL, id: FAX_NUMBER_TYPE }]
    : [];
