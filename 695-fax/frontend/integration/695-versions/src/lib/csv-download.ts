/* One CSV writer for the report screens. Each report used to carry its own
   copy of the quoting rule and the Blob-and-click download; a table exported
   from two screens should not be able to differ in how a comma is escaped.

   The text is plain (csvText); the FILE starts with a UTF-8 byte-order mark.
   Without it Excel on Windows reads the file as Latin-1 and the "≈" and "×"
   the agent reports carry turn into three characters of noise. */

export type CsvCell = string | number | boolean | null | undefined;

export const CSV_BOM = '﻿';

export const csvValue = (value: CsvCell): string => {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/* A cell a spreadsheet will not run.
 *
 * Excel, Sheets and LibreOffice treat a cell that begins with `=`, `+`, `-` or
 * `@` as a formula, and a formula in a file somebody was sent can read the
 * rest of the sheet or reach out to another machine. Anything a customer or a
 * caller can put a value into - a name, a label, a number that arrives from
 * outside - can begin with one of those. So text that does is written with an
 * apostrophe in front, which makes the cell text. Some spreadsheets show the
 * apostrophe; that is the price of the cell not being run.
 *
 * THE RULE, which is the strictest one any export in the portal had (the
 * change log's) and is now the only one:
 *   - leading white space is looked past, because spreadsheets look past it:
 *     spaces, tabs, carriage returns, LINE FEEDS and every other control
 *     character before the first real one;
 *   - the full-width forms count too (`＝`, `＋`, `－`, `＠`): some spreadsheets
 *     read them as the plain ones;
 *   - a cell that itself begins with a tab, a carriage return or a line feed
 *     is guarded whatever follows.
 *
 * A real number is left alone: -1.5 is a figure, not a formula, and with an
 * apostrophe it would stop adding up.
 *
 * TWO KINDS OF TEXT THAT BEGIN WITH A SIGN ARE LEFT ALONE TOO, because they
 * cannot call anything and the apostrophe does harm - it shows in the
 * spreadsheet, and it breaks the file when it is imported again:
 *   - a cell that is ONLY a signed number: `-12.50`, `+5`;
 *   - a `+` followed by digits and spaces and nothing else: a phone number,
 *     `+16146359495`, `+44 20 7946 0000`.
 * "Only" is exact. A sign followed by anything that is not a plain number -
 * `-2+3`, `+1+cmd|' /C calc'!A0`, `-5%`, `+1 (614) 635-9495`, a sign behind a
 * space - is guarded like everything else.
 *
 * EVERY CSV THE PORTAL WRITES GOES THROUGH THIS. `csvText` (and so
 * `downloadCsv`) applies it to every cell; a writer that builds its own lines
 * uses `csvGuarded` or `csvQuoted` below. tests/csv-guard-test.cjs walks src/
 * and fails on a writer that does neither.
 */
const FORMULA_START = /^[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]/;
/* The whole cell, with the plain ASCII sign only: a full-width sign, or white
   space on either side, is not a plain number. */
const ONLY_A_SIGNED_NUMBER = /^[+-]\d+(?:\.\d+)?$/;
const ONLY_A_PHONE_NUMBER = /^\+\d[\d ]*$/;

/** Text that begins with a sign and still cannot be a formula. */
export const csvIsPlainSignedValue = (value: string): boolean =>
  ONLY_A_SIGNED_NUMBER.test(value) || (ONLY_A_PHONE_NUMBER.test(value) && !value.endsWith(' '));

export const csvSafeCell = (value: CsvCell): CsvCell => {
  if (typeof value !== 'string') return value;
  if (csvIsPlainSignedValue(value)) return value;
  let start = 0;
  while (start < value.length && (value.charCodeAt(start) <= 32 || /\s/.test(value[start]))) start += 1;
  return FORMULA_START.test(value.slice(start)) || /^[\t\r\n]/.test(value) ? `'${value}` : value;
};

/** Any value as guarded text, not yet quoted. Numbers and booleans as they are. */
export const csvGuarded = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value);
  return String(csvSafeCell(String(value)));
};

/** Guarded, and quoted only where the text needs it. */
export const csvCellText = (value: unknown): string => csvValue(csvGuarded(value));

/** Guarded, and always in quotes - for the writers that quote every cell. */
export const csvQuoted = (value: unknown): string => `"${csvGuarded(value).replace(/"/g, '""')}"`;

export const csvText = (head: CsvCell[], rows: CsvCell[][]): string =>
  [head, ...rows].map((row) => row.map((cell) => csvValue(csvSafeCell(cell))).join(',')).join('\n');

/* The bytes that go in the file: BOM, then the text. */
export const csvFileText = (head: CsvCell[], rows: CsvCell[][]): string => CSV_BOM + csvText(head, rows);

/* A file name that lands sensibly on every OS. */
export const csvFileName = (fileName: string): string =>
  `${fileName.replace(/\.csv$/i, '').replace(/[^a-z0-9_.-]+/gi, '_') || 'export'}.csv`;

/* Hands the browser a .csv to save. */
export const downloadCsv = (fileName: string, head: CsvCell[], rows: CsvCell[][]): void => {
  const blob = new Blob([csvFileText(head, rows)], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = csvFileName(fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
