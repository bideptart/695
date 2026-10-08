/* Puts a cover page in front of the PDF somebody attached to a fax.
 *
 * docs/FAX-ROUND-3.md, section D. What the page says, and every rule around
 * it, is in lib/fax-cover-page.ts; this file only draws that text onto a new
 * first page of the same document and hands the document back.
 *
 * It needs a PDF library, and the portal carries none for anybody who does
 * not use a cover page: `pdf-lib` is asked for here, at the moment a cover is
 * wanted, and nowhere else (the import below is the only one). The existing
 * page counter (lib/pdf-page-count.ts) reads a count out of a file; putting a
 * page into an arbitrary PDF means rewriting its page tree, its cross-reference
 * table and - in most files made today - its compressed object streams, and a
 * document a fax carrier then refuses is a fax that fails. That is what the
 * library is for.
 *
 * What comes back is the attached document with one page added in front, and
 * nothing else: the text drawn here is plain text in a standard font - no
 * link, no image, no attachment and nothing fetched from anywhere - and every
 * page of the original is still there, in its order. The page count returned
 * is the library's own count of the finished document, which is what is sent
 * to the server.
 */

import {
  COVER_FAILED_TEXT,
  COVER_PROTECTED_TEXT,
  coverContent,
  wrapLines,
  type CoverDetails,
} from './fax-cover-page';

/** Thrown with a sentence the composer can show as it is. */
export class CoverPageError extends Error {}

/* US Letter, in points. Used when the document's own first page is not a
   size a cover page can sensibly copy. */
const LETTER: [number, number] = [612, 792];

/* The cover is the same size as the document's first page when that is an
   upright page of ordinary proportions - so a document on A4 gets an A4 cover -
   and Letter otherwise: a cover page the shape of a till receipt or a
   landscape drawing would not hold the text. */
const coverSize = (width: number, height: number): [number, number] => {
  const ordinary = width >= 500 && width <= 700 && height >= 700 && height <= 900 && height > width;
  return ordinary ? [width, height] : LETTER;
};

export interface CoveredDocument {
  file: File;
  /** Pages in the finished document, the cover included. */
  pages: number;
}

/**
 * The document with a cover page in front.
 *
 * `details.totalPages` is ignored: the count printed on the cover is worked
 * out here, from the document as the library read it, so that the page and
 * the count that is sent can never disagree.
 */
export const addCoverPage = async (
  file: File,
  details: Omit<CoverDetails, 'totalPages'>,
): Promise<CoveredDocument> => {
  /* The only place the library is loaded. */
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');

  let document;
  try {
    document = await PDFDocument.load(await file.arrayBuffer());
  } catch (error) {
    const protectedFile = /encrypt/i.test(String((error as Error)?.message ?? error));
    throw new CoverPageError(protectedFile ? COVER_PROTECTED_TEXT : COVER_FAILED_TEXT);
  }

  try {
    const documentPages = document.getPageCount();
    if (documentPages < 1) throw new Error('The document has no pages.');

    const first = document.getPage(0).getSize();
    const [width, height] = coverSize(first.width, first.height);
    const page = document.insertPage(0, [width, height]);
    const total = document.getPageCount();
    if (total !== documentPages + 1) throw new Error('The cover page was not added.');

    const content = coverContent({ ...details, totalPages: total });
    const regular = await document.embedFont(StandardFonts.Helvetica);
    const bold = await document.embedFont(StandardFonts.HelveticaBold);
    const ink = rgb(0, 0, 0);

    const margin = 72;
    const labelWidth = 76;
    const textWidth = width - margin * 2;
    const valueWidth = textWidth - labelWidth;
    const bodySize = 12;
    const lineHeight = 17;
    let y = height - margin - 24;

    page.drawText(content.title, { x: margin, y, size: 30, font: bold, color: ink });
    y -= 18;
    page.drawLine({ start: { x: margin, y }, end: { x: width - margin, y }, thickness: 1.5, color: ink });
    y -= 34;

    for (const row of content.rows) {
      page.drawText(`${row.label}:`, { x: margin, y, size: bodySize, font: bold, color: ink });
      const lines = wrapLines(row.value, valueWidth, (line) => regular.widthOfTextAtSize(line, bodySize));
      for (const line of lines.length ? lines : ['']) {
        page.drawText(line, { x: margin + labelWidth, y, size: bodySize, font: regular, color: ink });
        y -= lineHeight;
      }
      y -= 7;
    }

    if (content.note) {
      y -= 6;
      page.drawLine({ start: { x: margin, y: y + 10 }, end: { x: width - margin, y: y + 10 }, thickness: 0.5, color: ink });
      y -= 12;
      page.drawText('Note:', { x: margin, y, size: bodySize, font: bold, color: ink });
      y -= lineHeight + 3;
      for (const line of wrapLines(content.note, textWidth, (text) => regular.widthOfTextAtSize(text, bodySize))) {
        /* The note is short enough to fit a page by the form's own limit; if
           a page this small ever could not hold it, stop at the margin rather
           than print over the edge. */
        if (y < margin) break;
        if (line) page.drawText(line, { x: margin, y, size: bodySize, font: regular, color: ink });
        y -= lineHeight;
      }
    }

    /* Written the plain way - an ordinary cross-reference table, no object
       streams - which every PDF reader since the 1990s takes. */
    const bytes = await document.save({ useObjectStreams: false });
    return {
      file: new File([bytes], file.name, { type: 'application/pdf', lastModified: file.lastModified }),
      pages: total,
    };
  } catch (error) {
    if (error instanceof CoverPageError) throw error;
    throw new CoverPageError(COVER_FAILED_TEXT);
  }
};
