// CSV, written to the response as it is produced rather than built in memory.

import type { Response } from 'express';

/** RFC 4180 quoting, plus a guard against a value a spreadsheet would execute. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text: string;
  if (value instanceof Date) text = value.toISOString();
  else if (typeof value === 'object') text = JSON.stringify(value);
  else if (typeof value === 'string') text = value;
  else text = JSON.stringify(value) ?? '';
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function csvRow(values: readonly unknown[]): string {
  return `${values.map(csvCell).join(',')}\r\n`;
}

export interface CsvHeader {
  filename: string;
  columns: readonly string[];
  /** Printed as a comment line above the data, so a saved file still says where it came from. */
  provenance: Record<string, unknown>;
}

export function streamCsv(
  res: Response,
  header: CsvHeader,
  data: readonly Record<string, unknown>[],
): void {
  res.status(200);
  res.setHeader('content-type', 'text/csv; charset=utf-8');
  res.setHeader('content-disposition', `attachment; filename="${header.filename}"`);
  res.setHeader('cache-control', 'no-store');

  for (const [key, value] of Object.entries(header.provenance)) {
    res.write(`# ${key}: ${csvCell(value)}\r\n`);
  }
  res.write(csvRow(header.columns));
  for (const row of data) {
    res.write(csvRow(header.columns.map((c) => row[c])));
  }
  res.end();
}

export function renderCsv(
  columns: readonly string[],
  data: readonly Record<string, unknown>[],
  provenance: Record<string, unknown> = {},
): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(provenance)) parts.push(`# ${key}: ${csvCell(value)}\r\n`);
  parts.push(csvRow(columns));
  for (const row of data) parts.push(csvRow(columns.map((c) => row[c])));
  return parts.join('');
}
