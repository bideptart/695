/* People CSV import: turns a spreadsheet export into rows for the Add users form.
 * No React, no network, so the tests load it straight from source.
 *
 * It only prepares what a person could have typed. Nothing is saved here: the
 * rows go into the same form as hand-typed people, so seats, payment, licences
 * and the server's own checks all apply exactly as they do today.
 *
 * Rules kept deliberately small:
 *   - a row with a problem is left out and listed with its line number, never
 *     quietly fixed or quietly dropped;
 *   - a role is used only when it names a role on the account that is not an
 *     administrative one. Anything else leaves the role to the form, which
 *     picks the narrowest role or asks. A file must never hand out admin.
 */

import { ADMINISTRATIVE_TIERS, type RoleChoice } from './invite-role';

export const PEOPLE_CSV_TEMPLATE =
  'first_name,last_name,email,phone,role\nAsha,Rao,asha.rao@example.com,+15551230001,Agent\n';

/** The most people one import may add. Matches the Add users form. */
export const PEOPLE_CSV_MAX_ROWS = 10;

export interface ImportedPerson {
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  /** The account role this person's row named, when it was usable. */
  role: RoleChoice | null;
}

export interface ImportIssue {
  /** Line in the file, counting the header as line 1. 0 for whole-file problems. */
  line: number;
  message: string;
}

export interface ImportResult {
  people: ImportedPerson[];
  /** Rows left out, and why. */
  errors: ImportIssue[];
  /** Rows kept, but something about them needs a look. */
  warnings: ImportIssue[];
}

/* ------------------------------------------------------------------------ */
/* Reading the file                                                          */
/* ------------------------------------------------------------------------ */

const detectDelimiter = (firstLine: string): string => {
  const counts: Array<[string, number]> = [',', ';', '\t'].map((d) => [d, firstLine.split(d).length - 1]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ',';
};

/** Split CSV text into rows of cells. Handles quotes, doubled quotes, CRLF and a BOM. */
export const parseCsv = (input: string): string[][] => {
  const text = String(input ?? '').replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(text.split(/\r?\n/, 1)[0] || '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
};

/* ------------------------------------------------------------------------ */
/* Columns                                                                   */
/* ------------------------------------------------------------------------ */

type Column = 'first_name' | 'last_name' | 'email' | 'phone' | 'role';

const flat = (value: unknown): string => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

const COLUMN_ALIASES: Record<Column, string[]> = {
  first_name: ['firstname', 'first', 'givenname'],
  last_name: ['lastname', 'last', 'surname', 'familyname'],
  email: ['email', 'emailaddress', 'workemail'],
  phone: ['phone', 'phonenumber', 'mobile', 'mobilenumber', 'cell'],
  role: ['role', 'rolename'],
};

const columnFor = (header: string): Column | null => {
  const key = flat(header);
  const hit = (Object.keys(COLUMN_ALIASES) as Column[]).find((column) => COLUMN_ALIASES[column].includes(key));
  return hit || null;
};

/* ------------------------------------------------------------------------ */
/* Cells                                                                     */
/* ------------------------------------------------------------------------ */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Keep a leading + and the digits, so "+1 (555) 123-0001" becomes "+15551230001". */
const cleanPhone = (raw: string): string => {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const digits = trimmed.replace(/\D/g, '');
  return trimmed.startsWith('+') ? `+${digits}` : digits;
};

const usableRole = (name: string, roles: readonly RoleChoice[]): RoleChoice | null => {
  const wanted = flat(name);
  if (!wanted) return null;
  const match = roles.find((role) => flat(role.name) === wanted);
  if (!match) return null;
  if (match.tier && ADMINISTRATIVE_TIERS.includes(match.tier)) return null;
  return match;
};

/* ------------------------------------------------------------------------ */
/* The import                                                                */
/* ------------------------------------------------------------------------ */

export const readPeopleCsv = (
  text: string,
  roles: readonly RoleChoice[],
  /** Emails already on the form or the account, lower-cased. */
  existingEmails: ReadonlySet<string> = new Set(),
): ImportResult => {
  const result: ImportResult = { people: [], errors: [], warnings: [] };
  const rows = parseCsv(text).filter((cells) => cells.some((cell) => cell.trim() !== ''));

  if (rows.length === 0) {
    result.errors.push({ line: 0, message: 'The file is empty.' });
    return result;
  }

  const columns = rows[0].map(columnFor);
  const has = (column: Column) => columns.includes(column);
  if (!has('email') || !has('first_name')) {
    result.errors.push({
      line: 1,
      message: 'The first row must name the columns, at least first_name and email. Download the template.',
    });
    return result;
  }
  const cell = (cells: string[], column: Column): string => {
    const at = columns.indexOf(column);
    return at >= 0 ? String(cells[at] ?? '').trim() : '';
  };

  const seen = new Set<string>(existingEmails);
  let unmatchedRoles = 0;
  let adminRoles = 0;

  rows.slice(1).forEach((cells, index) => {
    const line = index + 2;
    const first = cell(cells, 'first_name');
    const last = cell(cells, 'last_name');
    const email = cell(cells, 'email');
    const phone = cleanPhone(cell(cells, 'phone'));
    const roleText = cell(cells, 'role');

    const problem =
      !first || first.length > 50
        ? 'First name is required (up to 50 characters).'
        : !last || last.length > 50
          ? 'Last name is required (up to 50 characters).'
          : !EMAIL.test(email)
            ? 'Email is not valid.'
            : phone && (phone.replace(/\D/g, '').length < 9 || phone.replace(/\D/g, '').length > 15)
              ? 'Phone must have 9 to 15 digits.'
              : seen.has(email.toLowerCase())
                ? 'This email appears twice, or is already added.'
                : '';

    if (problem) {
      result.errors.push({ line, message: problem });
      return;
    }

    let role: RoleChoice | null = null;
    if (roleText) {
      role = usableRole(roleText, roles);
      if (!role) {
        const named = roles.find((candidate) => flat(candidate.name) === flat(roleText));
        if (named) adminRoles += 1;
        else unmatchedRoles += 1;
      }
    }

    seen.add(email.toLowerCase());
    result.people.push({ first_name: first, last_name: last, email, phone, role });
  });

  if (result.people.length > PEOPLE_CSV_MAX_ROWS) {
    const extra = result.people.length - PEOPLE_CSV_MAX_ROWS;
    result.people = result.people.slice(0, PEOPLE_CSV_MAX_ROWS);
    result.warnings.push({
      line: 0,
      message: `Only the first ${PEOPLE_CSV_MAX_ROWS} people are added at a time. ${extra} more were not added: import them next.`,
    });
  }
  if (unmatchedRoles > 0) {
    result.warnings.push({
      line: 0,
      message: `${unmatchedRoles} role${unmatchedRoles === 1 ? ' was' : 's were'} not found on this account. Choose the role on each card.`,
    });
  }
  if (adminRoles > 0) {
    result.warnings.push({
      line: 0,
      message: `${adminRoles} administrator role${adminRoles === 1 ? ' was' : 's were'} not applied from the file. Choose administrator roles by hand.`,
    });
  }
  return result;
};
