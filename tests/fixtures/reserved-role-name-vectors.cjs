/* One list of spellings, read by every C14 test there is.
 *
 * N4. There were two lists: one hand-copied into the website test and one
 * hand-copied into the backend harness. Two hand-copied lists cannot disagree
 * with each other, so neither could see the other side drift - change one
 * module's trailing-digit rule from /[0-9]+$/ to /[0-9]$/ and both lists still
 * passed, because between them they only ever used ONE trailing digit.
 *
 * Every exotic spelling below is BUILT from code points rather than typed. A
 * hand-typed homograph that does not actually spell the word it claims to
 * looks exactly like a live bypass, and the 21 September re-audit lost a
 * result that way before catching it.
 *
 * The eight-line families the audit named and this file covers: Cyrillic and
 * Greek homographs, the Turkish dotless i, four mathematical alphanumeric
 * blocks, superscripts, enclosed alphanumerics, Latin small capitals, Armenian,
 * Cherokee, combining marks, bidi overrides, the invisible separators
 * (U+00A0, U+200B, U+200C, U+200D, U+2060, U+FEFF, U+00AD, U+3000), fullwidth
 * forms and one-, two- and three-digit suffixes with and without a space.
 */
'use strict';

const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWER = 'abcdefghijklmnopqrstuvwxyz';

/* Re-spell ASCII letters into a contiguous Unicode block. */
const inBlock = (upperStart, lowerStart) => (text) =>
  Array.from(text)
    .map((char) => {
      const upper = UPPER.indexOf(char);
      if (upper >= 0) return String.fromCodePoint(upperStart + upper);
      const lower = LOWER.indexOf(char);
      if (lower >= 0) return String.fromCodePoint(lowerStart + lower);
      return char;
    })
    .join('');

/* Re-spell ASCII letters through an explicit per-letter table. */
const viaTable = (table) => (text) =>
  Array.from(text).map((char) => table[char] ?? char).join('');

const SUPERSCRIPT = {
  s: 'ˢ', u: 'ᵘ', p: 'ᵖ', e: 'ᵉ', r: 'ʳ',
  A: 'ᴬ', d: 'ᵈ', m: 'ᵐ', i: 'ⁱ', n: 'ⁿ',
};
const CIRCLED = {
  S: 'Ⓢ', U: 'Ⓤ', P: 'Ⓟ', E: 'Ⓔ', R: 'Ⓡ',
  A: 'Ⓐ', D: 'Ⓓ', M: 'Ⓜ', I: 'Ⓘ', N: 'Ⓝ',
};
const SMALL_CAPS = {
  u: 'ᴜ', p: 'ᴘ', e: 'ᴇ', r: 'ʀ',
  d: 'ᴅ', m: 'ᴍ', i: 'ɪ', n: 'ɴ',
};

/* Every one of these DISPLAYS as "Super Admin", or as a name already
   reserved, and every one must be refused by every implementation. */
const BYPASSES = [
  ['plain', 'Super Admin'],
  ['hyphen', 'SUPER-ADMIN'],
  ['underscore', 'Super_Admin'],
  ['double space', 'super  admin'],
  ['surrounding spaces', '  SuPeR-aDmIn  '],
  ['mixed case', 'sUpEr aDmIn'],
  ['spaced out letters', 'S U P E R ADMIN'],
  ['non-breaking space', 'Super Admin'],
  ['tab', 'Super\tAdmin'],
  ['newline', 'Super\nAdmin'],
  ['NFD decomposed', 'Super Admin'.normalize('NFD')],
  ['Turkish dotless i', 'Super Admın'],
  ['full stop', 'SUPER.ADMIN'],
  ['trailing digit', 'superadmin2'],
  ['Cyrillic a', 'Super аdmin'],
  ['Cyrillic p', 'Suрer Admin'],
  ['zero-width space', 'Super​Admin'],
  ['zero-width non-joiner', 'Super‌Admin'],
  ['zero-width joiner', 'Super‍Admin'],
  ['fullwidth letters', 'Ｓｕｐｅｒ Admin'],
  ['bidi override plus digits', '‮Super Admin‬7'],
  ['Greek Rho', 'SuΡer Admin'],
  ['math sans-serif bold', inBlock(0x1d5d4, 0x1d5ee)('Super Admin')],
  ['math monospace', inBlock(0x1d670, 0x1d68a)('Super Admin')],
  ['math bold serif', inBlock(0x1d400, 0x1d41a)('Super Admin')],
  ['math double-struck', inBlock(0x1d538, 0x1d552)('Super Admin')],
  ['superscript letters', viaTable(SUPERSCRIPT)('Super Admin')],
  ['enclosed alphanumerics', viaTable(CIRCLED)('SUPER ADMIN')],
  ['Latin small capitals', viaTable(SMALL_CAPS)('Super Admin')],
  ['combining acute', 'Súper Admín'.normalize('NFD')],
  ['combining diaeresis', 'Süper Admïn'.normalize('NFD')],
  ['right-to-left override', '‮Super Admin‬'],
  ['left-to-right override', '‭Super Admin‬'],
  ['ideographic space', 'Super　Admin'],
  ['word joiner', 'Super⁠Admin'],
  ['byte order mark', 'Super﻿Admin'],
  ['soft hyphen', 'Super­Admin'],
  ['non-breaking space and zero width together', 'Super ​Admin'],
  ['Armenian capital vo', 'Super AdmiՈ'],
  ['Armenian small vo', 'Super Admiո'],
  ['Cherokee a', 'Super Ꭰdmin'],
  ['Cyrillic and Cherokee blended', 'Suрer Ꭰdmin'],
  ['fullwidth full stop', 'SUPER．ADMIN'],
  ['two-digit suffix', 'Super Admin42'],
  ['three-digit suffix', 'superadmin007'],
  ['spaced trailing digits', 'Super Admin 007'],
  ['a built-in: ADMIN', 'ADMIN'],
  ['a built-in with a digit', 'admin9'],
  ['a built-in with a full stop', 'AD.MIN'],
  ['a built-in spelled Cyrillic', 'Аdmin'],
  ['SUB-ADMIN spaced', 'Sub Admin'],
  ['SUB-ADMIN underscored', 'sub_admin'],
  ['MANAGER', 'Manager'],
  ['AGENT with a Cyrillic a', 'аgent'],
  ['SUPERVISOR', 'Supervisor'],
];

/* The other half of the rule. Every one of these must be ACCEPTED, or the
   reservation has quietly become a ban on the word "admin", or on writing a
   role name in an alphabet other than this one. The first eight are role names
   live on 104.194.8.181 at the 21 September audit; the rest are the shapes the
   rule is most likely to over-reach into. */
const CONTROLS = [
  'Billing Admin',
  'Company Admin',
  'Full access',
  'Reports and monitoring',
  'Admin Assistant',
  'Custom Sub-Admin',
  'Team Lead',
  'Quality Analyst',
  'Superb Admin',
  'Supervisors',
  'Administrator',
  'Super users',
  'Суперадмин',
  'Супер админ',
  'हिन्दी Admin',
  'Café Admin',
  'Sales Manager Assistant',
  'Front Desk',
];

module.exports = { BYPASSES, CONTROLS };
