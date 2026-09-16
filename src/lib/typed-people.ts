/**
 * People typed straight into the New Group dialog.
 *
 * A group is not always built out of people the directory already holds. Most
 * of the time somebody has a list in front of them — a sheet, an email, a page
 * of names — and wants to make the group and put those people in it in one go.
 * Before this, the only way in was ticking names that were already saved, so a
 * brand new company with an empty directory could make a group and nothing
 * else.
 *
 * The rows are turned into the same CSV the upload dialog accepts and sent to
 * the same import endpoint, so typed rows and an uploaded sheet get identical
 * treatment: the server normalises the numbers, skips duplicates, and reports
 * per-row failures the dialog can show.
 */

export interface TypedPersonRow {
  name: string;
  phone: string;
}

export const emptyPersonRow = (): TypedPersonRow => ({ name: '', phone: '' });

/* Loose on purpose: a number may arrive as +91 98765 43210, (205) 555-0142 or
   919876543210. Nothing but digits and the punctuation people put between
   them, and at least six digits — fewer than that is a label, not a number. */
const PHONE_SHAPE = /^[+(\d][\d\s\-().]*$/;

export const looksLikePhone = (value: unknown): boolean => {
  const text = String(value ?? '').trim();
  return PHONE_SHAPE.test(text) && text.replace(/\D/g, '').length >= 6;
};

/** A row is only worth sending if it carries a number to call. */
export const usablePeopleRows = (rows: TypedPersonRow[]): TypedPersonRow[] =>
  (rows || []).filter((row) => String(row?.phone ?? '').trim().length > 0);

/**
 * A block pasted from a spreadsheet, an email or a text file.
 *
 * One person per line; columns split on tabs or commas. Which column holds the
 * number is worked out from the value rather than its position, because a
 * sheet copied from elsewhere is as likely to read "number, name" as the other
 * way round. Everything that is not the number is treated as the name.
 */
export const parsePastedPeople = (text: string): TypedPersonRow[] =>
  String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const cells = line
        .split(/\t|,|;/)
        .map((cell) => cell.trim())
        .filter((cell) => cell.length > 0);

      if (cells.length === 0) return emptyPersonRow();
      if (cells.length === 1) {
        return looksLikePhone(cells[0])
          ? { name: '', phone: cells[0] }
          : { name: cells[0], phone: '' };
      }

      const phoneIndex = cells.findIndex(looksLikePhone);
      const phone = phoneIndex >= 0 ? cells[phoneIndex] : '';
      const name = cells
        .filter((_, index) => index !== phoneIndex)
        .join(' ')
        .trim();

      return { name, phone };
    });

const csvCell = (value: string): string =>
  /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

/** First word is the first name, the rest is the surname — as the sample file expects. */
const splitName = (name: string): { first: string; last: string } => {
  const parts = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return { first: '', last: '' };
  return { first: parts[0], last: parts.slice(1).join(' ') };
};

/**
 * The same columns as the sample file the upload dialog hands out, so one
 * importer serves both routes.
 *
 * A row with a number and no name is filed under its number rather than
 * dropped: an unnamed number is still somebody to call, and the import refuses
 * a row with no first name at all.
 */
export const typedPeopleToCsv = (rows: TypedPersonRow[]): string => {
  const head = 'firstName,lastName,email,phone';
  const body = usablePeopleRows(rows).map((row) => {
    const phone = String(row.phone ?? '').trim();
    const { first, last } = splitName(row.name);
    return [first || phone, last, '', phone].map(csvCell).join(',');
  });
  return [head, ...body].join('\n');
};

export const typedPeopleToCsvFile = (rows: TypedPersonRow[], filename = 'typed-list.csv'): File =>
  new File([typedPeopleToCsv(rows)], filename, { type: 'text/csv' });
