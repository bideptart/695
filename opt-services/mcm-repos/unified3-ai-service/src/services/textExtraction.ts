import * as cheerio from 'cheerio';

const FETCH_TIMEOUT_MS = 15000;
const MAX_HTML_BYTES = 5_000_000;
const CHUNK_SIZE = 1200;
const CHUNK_OVERLAP = 150;

export class ExtractionError extends Error {}

/** Fetches a URL and returns its main readable text, tags and boilerplate stripped. */
export async function extractTextFromUrl(url: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ExtractionError('Not a valid URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new ExtractionError('Only http(s) URLs are supported.');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(parsed, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; unified3-ai-bot/1.0; +https://unified3.mycountrymobile.com)' },
    });
  } catch (err) {
    throw new ExtractionError(err instanceof Error && err.name === 'AbortError' ? 'The page took too long to load.' : 'Could not reach that URL.');
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) throw new ExtractionError(`The page returned HTTP ${response.status}.`);

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
    throw new ExtractionError('That URL is not an HTML page.');
  }

  const html = await response.text();
  if (html.length > MAX_HTML_BYTES) throw new ExtractionError('That page is too large to ingest.');

  const $ = cheerio.load(html);
  $('script, style, noscript, nav, header, footer, svg, iframe').remove();
  const main = $('main').text().trim() || $('article').text().trim() || $('body').text();
  const text = main.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

  if (!text) throw new ExtractionError('No readable text found on that page.');
  return text;
}

/** Extracts text from a PDF buffer. Lazily imports pdf-parse to dodge its debug-mode side effect on module load. */
export async function extractTextFromPdf(buffer: Buffer): Promise<string> {
  const pdfParse = (await import('pdf-parse')).default;
  try {
    const result = await pdfParse(buffer);
    const text = result.text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    if (!text) throw new ExtractionError('No extractable text found in that PDF (it may be scanned images).');
    return text;
  } catch (err) {
    if (err instanceof ExtractionError) throw err;
    throw new ExtractionError('Could not read that PDF.');
  }
}

/** Splits text into overlapping chunks on paragraph/sentence boundaries where possible. */
export function chunkText(text: string): string[] {
  const chunks: string[] = [];
  let start = 0;

  while (start < text.length) {
    let end = Math.min(start + CHUNK_SIZE, text.length);
    if (end < text.length) {
      const boundary = text.lastIndexOf('\n\n', end);
      const sentenceBoundary = text.lastIndexOf('. ', end);
      const cut = boundary > start + CHUNK_SIZE / 2 ? boundary : sentenceBoundary > start + CHUNK_SIZE / 2 ? sentenceBoundary + 1 : end;
      end = cut;
    }
    const chunk = text.slice(start, end).trim();
    if (chunk) chunks.push(chunk);
    if (end >= text.length) break;
    start = Math.max(end - CHUNK_OVERLAP, start + 1);
  }

  return chunks;
}
