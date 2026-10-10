/* A fax cover page: what is on it, and the rules around it.
 *
 * docs/FAX-ROUND-3.md, section D. The composer can put a cover page in front
 * of the PDF somebody attached: who the fax is to, who it is from (the fax
 * line and the sender's name), the date, a subject, a short note, and how many
 * pages the fax has counting the cover itself. It is made in the browser and
 * becomes the first page of the one PDF that is uploaded, so the server and
 * the carrier see a single document - and so it is a page like any other: it
 * is counted in the page count that is sent, in the sentence about the line's
 * allowance, and against the most pages one fax may carry.
 *
 * This file is everything about that which is not drawing: what the page
 * says, which characters can be printed, how a long line is broken, whether
 * the choice is remembered, and what makes one covered fax a different fax
 * from another. The drawing - which needs a PDF library, loaded only when a
 * cover page is used - is in lib/fax-cover-pdf.ts.
 *
 * No React, no PDF library and no browser-only API (tests/fax-cover-page-test.cjs).
 */

/* How much somebody may type. These are the size of a form, not of anybody's
   plan: a cover page is one page, and a note that runs past the bottom of it
   would be cut off without anybody being told. */
export const COVER_NAME_MAX = 80;
export const COVER_SUBJECT_MAX = 120;
export const COVER_NOTE_MAX = 600;

/** What the person typed. Everything else on the page is worked out. */
export interface CoverInput {
  toName: string;
  subject: string;
  note: string;
}

export const EMPTY_COVER: CoverInput = { toName: '', subject: '', note: '' };

export interface CoverDetails extends CoverInput {
  /** The number the fax is going to. */
  toNumber: string;
  /** The fax line it is sent from, and the sender's name. */
  fromNumber: string;
  fromName: string;
  /** The day it is sent, as the sender sees it. */
  date: Date;
  /** Every page of the fax, the cover included. */
  totalPages: number;
}

/* ---- what can be printed ---------------------------------------------------- */

/* The page is set in a standard PDF font, which every renderer has and which
   costs the document nothing to carry. Those fonts cover Western European
   text (the WinAnsi set) and no more. A character outside it cannot be drawn,
   and the library refuses the whole page rather than leave a gap - so such a
   character is replaced with "?" here, and the composer says that it will be,
   before anything is sent. */
const WIN_ANSI_EXTRAS =
  '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';

const isPrintable = (char: string): boolean => {
  const code = char.codePointAt(0) ?? 0;
  if (code >= 0x20 && code <= 0x7e) return true;
  if (code >= 0xa0 && code <= 0xff) return true;
  return WIN_ANSI_EXTRAS.includes(char);
};

/* Line endings made one kind, tabs made spaces, and every other control
   character dropped: none of them is something to print. */
const tidy = (value: unknown): string =>
  String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '');

/** The text as it will be printed: unprintable characters become "?". */
export const printable = (value: unknown): string =>
  Array.from(tidy(value))
    .map((char) => (char === '\n' || isPrintable(char) ? char : '?'))
    .join('');

/** The characters in this text that cannot be printed, each once, in order. */
export const unprintableIn = (value: unknown): string[] => {
  const found: string[] = [];
  for (const char of Array.from(tidy(value))) {
    if (char !== '\n' && !isPrintable(char) && !found.includes(char)) found.push(char);
  }
  return found;
};

/** What to say under the cover fields when something typed cannot be printed, or null. */
export const unprintableNotice = (input: CoverInput): string | null => {
  const found = unprintableIn(`${input.toName}\n${input.subject}\n${input.note}`);
  if (!found.length) return null;
  const shown = found.slice(0, 6).join(' ');
  return `A cover page is printed in Western European letters only. ${found.length === 1 ? 'This character' : 'These characters'} will be printed as "?": ${shown}${found.length > 6 ? ' …' : ''}`;
};

/* One line of at most `max` characters: a name or a subject has no line breaks. */
const oneLine = (value: unknown, max: number): string =>
  printable(value).replace(/\s+/g, ' ').trim().slice(0, max);

/* ---- what the page says ------------------------------------------------------ */

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/* "2 October 2026": the month as a word, so it reads the same to somebody who
   writes dates day-first and somebody who writes them month-first. */
export const coverDate = (date: Date): string =>
  `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;

export const coverPagesText = (totalPages: number): string =>
  `${totalPages} ${totalPages === 1 ? 'page' : 'pages'}, including this cover page`;

/* A number and a name on one line, whichever of them there is. */
const party = (name: string, number: string): string => [name, number].filter(Boolean).join(' · ');

export interface CoverContent {
  title: string;
  /** Label and value, top to bottom. A row with nothing to say is left out. */
  rows: { label: string; value: string }[];
  /** The note, as paragraphs' lines; empty when there is none. */
  note: string;
}

/**
 * Everything printed on the cover page, as text ready to draw.
 *
 * To and From always appear - a cover page that does not say who the fax is
 * for is not one - and so do the date and the page count. Subject and note
 * appear when something was typed.
 */
export const coverContent = (details: CoverDetails): CoverContent => {
  const subject = oneLine(details.subject, COVER_SUBJECT_MAX);
  const rows = [
    { label: 'To', value: party(oneLine(details.toName, COVER_NAME_MAX), oneLine(details.toNumber, 40)) },
    { label: 'From', value: party(oneLine(details.fromName, COVER_NAME_MAX), oneLine(details.fromNumber, 40)) },
    { label: 'Date', value: coverDate(details.date) },
    ...(subject ? [{ label: 'Subject', value: subject }] : []),
    { label: 'Pages', value: coverPagesText(details.totalPages) },
  ];

  return {
    title: 'FAX',
    rows,
    note: printable(details.note).trim().slice(0, COVER_NOTE_MAX),
  };
};

/* ---- breaking a long line ----------------------------------------------------- */

/**
 * `text` as lines no wider than `maxWidth`, by `measure`.
 *
 * Broken at spaces; a single word wider than the line is broken where it has
 * to be, since a long address or reference with no space in it would otherwise
 * run off the page. Line breaks in the text are kept. `measure` is handed in -
 * the drawing code passes the font's own - so this needs no font to be tested.
 */
export const wrapLines = (text: string, maxWidth: number, measure: (line: string) => number): string[] => {
  const lines: string[] = [];

  for (const paragraph of String(text ?? '').split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ').filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      /* The word alone is too wide: take as many characters as fit, repeatedly. */
      let rest = word;
      while (measure(rest) > maxWidth && rest.length > 1) {
        let fit = 1;
        while (fit < rest.length && measure(rest.slice(0, fit + 1)) <= maxWidth) fit += 1;
        lines.push(rest.slice(0, fit));
        rest = rest.slice(fit);
      }
      line = rest;
    }
    lines.push(line);
  }

  /* No empty lines at the very end: they are where the text stopped. */
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  return lines;
};

/* ---- pages -------------------------------------------------------------------- */

/**
 * How many pages the fax has, given the document's own count and whether a
 * cover page goes in front of it. Null stays null: a document whose pages
 * could not be counted does not become "1" by having a cover put on it.
 */
export const pagesWithCover = (documentPages: number | null | undefined, coverOn: boolean): number | null => {
  if (typeof documentPages !== 'number' || !Number.isFinite(documentPages) || documentPages < 1) return null;
  return Math.floor(documentPages) + (coverOn ? 1 : 0);
};

/** "3 pages + cover page = 4", for the line under the file name. */
export const coverPagesSummary = (documentPages: number | null | undefined): string => {
  const total = pagesWithCover(documentPages, true);
  if (total === null) return 'page count unavailable + cover page';
  const own = total - 1;
  return `${own} page${own === 1 ? '' : 's'} + cover page = ${total}`;
};

/* ---- which fax it is ------------------------------------------------------------ */

/**
 * What the cover page adds to "which document is this", for the key that
 * stops one fax being sent twice (lib/fax-idempotency.ts).
 *
 * The same PDF with a cover page is a different document from the same PDF
 * without one, and a changed subject is a different cover - so a retry of the
 * same fax keeps its key, and a fax that was edited gets a new one. Empty
 * when there is no cover page, so a fax without one keeps the identity it
 * always had.
 */
export const coverIdentity = (coverOn: boolean, input: CoverInput): string =>
  coverOn
    ? JSON.stringify(['cover', oneLine(input.toName, COVER_NAME_MAX), oneLine(input.subject, COVER_SUBJECT_MAX), printable(input.note).trim().slice(0, COVER_NOTE_MAX)])
    : '';

/* ---- remembering the choice ------------------------------------------------------ */

/* Only whether a cover page is wanted is kept - one flag per person. What was
   typed on a cover page is about one fax and can name a patient or a client;
   none of it is written to the browser's storage. */
const CHOICE_KEY = 'mcm.faxCoverPage.v1';

export const coverChoiceKey = (userUuid: unknown): string => `${CHOICE_KEY}:${String(userUuid ?? '').trim() || 'nobody'}`;

type ChoiceStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Off unless this person turned it on in this browser. A store that cannot be read is "off". */
export const readCoverChoice = (store: ChoiceStore | null | undefined, userUuid: unknown): boolean => {
  try {
    return store?.getItem(coverChoiceKey(userUuid)) === 'on';
  } catch {
    return false;
  }
};

/** A store that cannot be written to loses the choice and nothing else. */
export const writeCoverChoice = (store: ChoiceStore | null | undefined, userUuid: unknown, on: boolean): void => {
  try {
    if (on) store?.setItem(coverChoiceKey(userUuid), 'on');
    else store?.removeItem(coverChoiceKey(userUuid));
  } catch {
    /* Private browsing, or storage full. The composer still works. */
  }
};

/* ---- when it cannot be done -------------------------------------------------------- */

export const COVER_FAILED_TEXT =
  'A cover page could not be added to this PDF, so nothing was sent. Send it without a cover page, or choose another PDF.';
export const COVER_PROTECTED_TEXT =
  'This PDF is password-protected, so a cover page cannot be added to it and nothing was sent. Send it without a cover page, or remove the protection first.';
/* The part of the portal that draws the page is fetched when a cover page is
   first used. A connection that drops just then is said as what it is. */
export const COVER_UNAVAILABLE_TEXT =
  'The cover page could not be prepared just now, so nothing was sent. Check your connection and try again, or send without a cover page.';
/* `limit` is the composer's own upload ceiling, in its words ("10MB"). */
export const coverTooLargeText = (limit: string): string =>
  `With a cover page this PDF is over ${limit}, so nothing was sent. Send it without a cover page, or use a smaller file.`;
