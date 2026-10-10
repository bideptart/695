/* Names a company may not give a role, and the one honest way to read a
 * person's role (item C14).
 *
 * The built-in names were reserved because a role NAMED admin once made its
 * holders the account owner. "Super admin" was never on that list, and the
 * same shape is still reachable: two screens matched on a role's name, and the
 * server still does in places. The word also already means the people who run
 * the platform, not a customer's own staff.
 *
 * WHY COMPARING UPPER-CASED TEXT WAS NOT ENOUGH (audit, 21 Sep 2026)
 *
 * The first version stripped spaces, hyphens and underscores and compared. An
 * audit walked it with seven spellings that all DISPLAY as "Super Admin" on
 * every screen: "SUPER.ADMIN", "superadmin2", a Cyrillic a or p, a zero-width
 * space, a zero-width joiner, and fullwidth letters. A reservation that can be
 * walked around does not do its job, because the whole point is that the word
 * must not mean two things in one product.
 *
 * So a name is reduced to a SKELETON before it is compared:
 *   1. Unicode NFKC        - fullwidth, ligatures and compatibility forms
 *   2. drop format chars   - zero-width space, joiner, bidi marks, BOM
 *   3. fold confusables    - Cyrillic and Greek look-alikes to their Latin
 *                            twin, from one small explicit map, no dependency
 *   4. lower case
 *   5. keep only [a-z0-9]  - so ".", " ", "_", "-" and combining marks go
 *   6. drop trailing digits
 * and the skeleton is compared for EQUALITY. Equality, not "contains": that is
 * what keeps "Billing Admin", "Administrator" and "Supervisors" accepted.
 *
 * Separately, a name is refused when ONE WORD mixes ASCII letters with letters
 * from another script. That is the shape of a homograph and nothing else.
 * "Café Admin" is fine - é is Latin. "Суперадмин" is fine - no Latin in it at
 * all. "Suрer Admin" with a Cyrillic р is not.
 *
 * The server refuses the same list from the same algorithm
 * (default-api src/lib/reservedRoleNames.ts, and the compiled twin the dist
 * patcher installs). This is the friendly inline version, so a person is told
 * before they press Save rather than after.
 *
 * Pure: no React, no browser globals, so the regression gate can compile it. */

/** The five keys users.role can hold. */
export const BUILT_IN_ROLE_NAMES = ['ADMIN', 'SUB-ADMIN', 'MANAGER', 'AGENT', 'SUPERVISOR'];

/** The built-in five, plus "super admin" in the three spellings the screens
    and the server already match on. */
export const RESERVED_ROLE_NAMES = [
  ...BUILT_IN_ROLE_NAMES,
  'SUPER-ADMIN',
  'SUPERADMIN',
  'SUPER ADMIN',
];

/* Letters from other alphabets that render as a Latin letter. Deliberately a
   short explicit map rather than a confusables library: every entry here is
   one somebody can read and check, and a dependency that decides who may be an
   administrator is a dependency worth not having. Cyrillic and Greek cover the
   homographs that exist on a normal keyboard; the last two are the Turkish
   dotless i, which upper-casing used to fold for us and lower-casing does not. */
const CONFUSABLE: Record<string, string> = {
  /* Cyrillic */
  А: 'A', а: 'a', В: 'B', в: 'b', Е: 'E', е: 'e', Ѕ: 'S', ѕ: 's',
  І: 'I', і: 'i', Ј: 'J', ј: 'j', К: 'K', к: 'k', М: 'M', Н: 'H',
  О: 'O', о: 'o', Р: 'P', р: 'p', С: 'C', с: 'c', Т: 'T', т: 't',
  У: 'Y', у: 'y', Х: 'X', х: 'x', Ԁ: 'D', ԁ: 'd', Ԛ: 'Q', ԛ: 'q',
  Ԝ: 'W', ԝ: 'w', Ғ: 'F', ғ: 'f', Ԍ: 'G', ԍ: 'g', Ո: 'n', Ս: 'U',
  /* Greek */
  Α: 'A', α: 'a', Β: 'B', β: 'b', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I',
  ι: 'i', Κ: 'K', κ: 'k', Μ: 'M', Ν: 'N', Ο: 'O', ο: 'o', Ρ: 'P',
  ρ: 'p', Τ: 'T', τ: 't', Υ: 'Y', υ: 'u', Χ: 'X', χ: 'x', ν: 'v',
  ϲ: 'c', Ϲ: 'C', ｍ: 'm',
  /* Latin look-alikes that case folding leaves alone */
  ı: 'i', İ: 'i', ɑ: 'a', ɡ: 'g', ǃ: 'i', ſ: 's',
  /* Latin small capitals. NFKC leaves them alone, so "Sᴜᴘᴇʀ Aᴅᴍɪɴ" read as
     a name in an unknown alphabet and was accepted until 21 September 2026. */
  ᴀ: 'a', ʙ: 'b', ᴄ: 'c', ᴅ: 'd', ᴇ: 'e', ꜰ: 'f', ɢ: 'g', ʜ: 'h',
  ɪ: 'i', ᴊ: 'j', ᴋ: 'k', ʟ: 'l', ᴍ: 'm', ɴ: 'n', ᴏ: 'o', ᴘ: 'p',
  ꞯ: 'q', ʀ: 'r', ꜱ: 's', ᴛ: 't', ᴜ: 'u', ᴠ: 'v', ᴡ: 'w', ʏ: 'y',
  ᴢ: 'z',
};

/* Zero-width and bidi control characters, by code point rather than by escape
   so that nothing in this file is invisible to somebody reading it. \p{Cf}
   covers the joiners, the bidi embeddings and the byte-order mark; U+200B is
   listed by hand as well because its Unicode category has moved between
   versions and a silent gap here is the whole defect. */
const ZERO_WIDTH = [0x200b, 0x200c, 0x200d, 0x2060, 0xfeff];
const FORMAT_CHAR = /\p{Cf}/u;

const isFormatChar = (char: string): boolean =>
  ZERO_WIDTH.includes(char.codePointAt(0) ?? 0) || FORMAT_CHAR.test(char);

const isAscii = (char: string): boolean => (char.codePointAt(0) ?? 0) < 128;

const foldConfusables = (text: string): string =>
  Array.from(text)
    .map((char) => (isAscii(char) ? char : CONFUSABLE[char] ?? char))
    .join('');

/** NFKC, format characters gone. What both checks below start from. */
const cleaned = (value: unknown): string =>
  Array.from(String(value ?? '').normalize('NFKC'))
    .filter((char) => !isFormatChar(char))
    .join('')
    .trim();

/**
 * A name reduced to what it LOOKS like. "Super Admin", "SUPER.ADMIN",
 * "superadmin2", fullwidth "Ｓｕｐｅｒ Admin", "Super" and "Admin" joined by a
 * zero-width space, and a Cyrillic "Suрer Admin" all become "superadmin".
 *
 * A letter this map does not know becomes "?" rather than disappearing. That
 * matters: dropping them outright would reduce "हिंदी Admin" to "admin" and
 * refuse a perfectly good bilingual name.
 */
export const roleNameSkeleton = (value: unknown): string =>
  foldConfusables(cleaned(value))
    /* Accents off, so a decomposed name and its precomposed twin agree. */
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/\p{L}/gu, (char) => (/[a-z]/.test(char) ? char : '?'))
    .replace(/[^a-z0-9?]+/g, '')
    .replace(/[0-9]+$/, '');

/** Kept under its old name because the screens and the tests read it. */
export const canonicalRoleName = roleNameSkeleton;

/** The reserved name a proposed role name collides with, or null. */
export const reservedRoleName = (value: unknown): string | null => {
  const key = roleNameSkeleton(value);
  if (!key) return null;
  return RESERVED_ROLE_NAMES.find((reserved) => roleNameSkeleton(reserved) === key) ?? null;
};

/* A word that mixes ASCII letters with letters of another script: the shape of
   a homograph. Accented Latin is NOT another script, and a word written wholly
   in Cyrillic, Devanagari or anything else is a real name somebody chose. */
const NON_LATIN_LETTER = /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u;

/** The first word that mixes scripts, or null. */
export const mixedScriptWord = (value: unknown): string | null => {
  for (const word of cleaned(value).split(/[\s._-]+/)) {
    if (!word) continue;
    const hasAscii = /[A-Za-z]/.test(word);
    if (!hasAscii) continue;
    for (const char of word) {
      if (/\p{L}/u.test(char) && NON_LATIN_LETTER.test(char)) return word;
    }
  }
  return null;
};

/** True when the collision is with one of the five built-in role keys. */
export const isBuiltInRoleName = (reserved: string): boolean =>
  BUILT_IN_ROLE_NAMES.some((name) => roleNameSkeleton(name) === roleNameSkeleton(reserved));

/** The refusal, naming the reserved word so the person knows what to change. */
export const reservedRoleNameRule = (proposed: unknown, reserved: string): string =>
  isBuiltInRoleName(reserved)
    ? `"${String(proposed).trim()}" is the name of a built-in role. Choose a different name.`
    : `"${String(proposed).trim()}" uses the reserved name "${reserved}". Choose a different name.`;

/** The refusal for a homograph, naming the word that mixes alphabets. */
export const mixedScriptRule = (proposed: unknown, word: string): string =>
  `"${String(proposed).trim()}" mixes letters from two alphabets in "${word}", `
  + 'which can make one role look like another. Write the name in one alphabet.';

/**
 * The one call both the server and the screens make: the reason this name is
 * refused, or null when it is fine. Reserved is judged first, so the message
 * names the reserved word rather than talking about alphabets.
 */
export const roleNameRefusal = (value: unknown): string | null => {
  const reserved = reservedRoleName(value);
  if (reserved) return reservedRoleNameRule(value, reserved);
  const word = mixedScriptWord(value);
  if (word) return mixedScriptRule(value, word);
  return null;
};

/* "SUB-ADMIN", "Sub Admin" and "sub_admin" have all been seen for one role. */
const roleKeyOf = (value: unknown): string =>
  String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s_]+/g, '-');

/**
 * The resolved system role key for a person, or null when none resolves.
 *
 * Read this, never `custom_role_data.name`. A custom role's name is free text
 * a company chose; the key is what the server decides a person IS. A screen
 * matching on the name can be told a different story by a role somebody
 * renamed, and an account owner whose custom role is called "Reports and
 * monitoring" was read as not an administrator at all.
 *
 * `role` is users.role, which the server writes from the resolved key.
 * `role_data.name` is the built-in roles row reached through role_uuid, so it
 * is a key too. A uuid or a custom name returns null, and the caller decides
 * what "no key" means for it.
 */
export const resolvedRoleKey = (person: unknown): string | null => {
  const candidate = person as { role?: unknown; role_data?: { name?: unknown } } | null;
  for (const value of [candidate?.role, candidate?.role_data?.name]) {
    const key = roleKeyOf(value);
    if (key && BUILT_IN_ROLE_NAMES.includes(key)) return key;
  }
  return null;
};
