/* One CSV writer for the report screens. Each report used to carry its own
   copy of the quoting rule and the Blob-and-click download; a table exported
   from two screens should not be able to differ in how a comma is escaped. */

export type CsvCell = string | number | boolean | null | undefined;

export const csvValue = (value: CsvCell): string => {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const csvText = (head: CsvCell[], rows: CsvCell[][]): string =>
  [head, ...rows].map((row) => row.map(csvValue).join(',')).join('\n');

/* Hands the browser a .csv to save. Names with spaces or slashes are tidied
   so the file lands with a sensible name on every OS. */
export const downloadCsv = (fileName: string, head: CsvCell[], rows: CsvCell[][]): void => {
  const safeName = `${fileName.replace(/\.csv$/i, '').replace(/[^a-z0-9_.-]+/gi, '_') || 'export'}.csv`;
  const blob = new Blob([csvText(head, rows)], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
