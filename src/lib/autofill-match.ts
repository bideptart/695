/* Turning text the browser's address autofill typed into a pick-list into the
 * option it names.
 *
 * A pick-list (react-select) is a text box with a list under it. When Chrome or
 * Edge fill a saved address they type into that text box like a person would,
 * but nobody then picks from the list, so the form holds no value: the box
 * shows "Singapore" and the save says "Country is required". This module reads
 * the typed text and finds the one option it means, so the fill becomes a real
 * choice.
 *
 * Only an exact match counts (ignoring case, accents, dots and spacing). The
 * text is compared with each option's label, its value and any `aliases` it
 * carries, so a state list keyed by ISO code accepts both "New York" and "NY".
 * Anything else, a partial word or a name that two options share, is no match:
 * picking the wrong country or state is worse than leaving the box empty. */

export interface AutofillOption {
  label?: unknown;
  value?: unknown;
  aliases?: unknown;
}

export const normaliseAutofillText = (text: unknown): string =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[.'’]/g, '')
    .replace(/[\s,_-]+/g, ' ')
    .trim();

const namesOf = (option: AutofillOption): string[] => {
  const names: unknown[] = [option?.label, option?.value];
  if (Array.isArray(option?.aliases)) names.push(...option.aliases);
  return names
    .filter((name) => typeof name === 'string' || typeof name === 'number')
    .map(normaliseAutofillText)
    .filter(Boolean);
};

/** The one option the text names, or null when none does or more than one does. */
export const findAutofillMatch = <T extends AutofillOption>(
  text: unknown,
  options: readonly T[] | null | undefined,
): T | null => {
  const wanted = normaliseAutofillText(text);
  if (!wanted || !Array.isArray(options)) return null;
  const hits = options.filter((option) => option && namesOf(option).includes(wanted));
  /* The city lists repeat some names with the same value; that is one place. */
  const distinct = new Set(hits.map((option) => String(option?.value ?? option?.label)));
  return distinct.size === 1 ? hits[0] : null;
};
