import type { Response } from 'express';

/** Contract 3.8: every list carries data_as_of and row_count. */
export interface ListEnvelope<T> {
  data: T[];
  row_count: number;
  data_as_of: string;
  next_cursor: string | null;
}

export function listEnvelope<T>(data: T[], nextCursor: string | null = null): ListEnvelope<T> {
  return {
    data,
    row_count: data.length,
    data_as_of: new Date().toISOString(),
    next_cursor: nextCursor,
  };
}

export function sendList<T>(res: Response, data: T[], nextCursor: string | null = null): void {
  res.status(200).json(listEnvelope(data, nextCursor));
}

export function sendItem<T>(res: Response, data: T, status = 200): void {
  res.status(status).json({ data, data_as_of: new Date().toISOString() });
}

export function sendError(res: Response, status: number, code: string, message: string): void {
  res.status(status).json({ error: { code, message } });
}

/** Cursor pagination over an auto-increment id, opaque to the caller. */
export function encodeCursor(id: number | string): string {
  return Buffer.from(String(id), 'utf8').toString('base64url');
}

export function decodeCursor(cursor: string): string | null {
  try {
    const decoded = Buffer.from(cursor, 'base64url').toString('utf8');
    return /^\d+$/.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}
