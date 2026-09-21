#!/usr/bin/env python3
"""D23 - import the customer's spreadsheet, not ours.

Dist patch for the live campaign-api bundle, scoped to the LeadRepository
module. The lead upload refused any file whose header row was not EXACTLY
firstName,lastName,email,phone[,skill] in that order ("Invalid headers"). A
customer's export says Mobile, Surname, First Name - so every real spreadsheet
was refused until somebody renamed its columns by hand.

Now the header row is read through an alias table (case, spaces and punctuation
ignored): Mobile / Cell / Telephone / Phone Number -> phone; Surname / Last /
Family Name -> lastName; First / Given Name / Forename -> firstName;
E-mail / Email Address -> email; Skills / Language -> skill;
Organisation / Company Name -> company. Any order. The only thing a file MUST
have is a phone column. Every other column is still kept on the lead as a
field (that was already true once a file got past the header check).

Two columns that mean the same thing: the FIRST keeps the name, the second keeps
its own header and becomes an ordinary field. Nothing is overwritten, and a file
resolves identically whether it arrives as CSV or as XLSX. (The first draft let
the LAST column win in CSV and the FIRST in XLSX, so the same spreadsheet saved
both ways imported different phone numbers - found in audit round three.)

Anchors are matched INSIDE the LeadRepository module only: the same csv-parser
call appears in this module and in DncRepository, and do-not-call uploads must
not inherit this.

    python3 patch_upload_header_aliases.py --check <bundle>
    python3 patch_upload_header_aliases.py --apply <bundle>
"""
import io, json, re, sys, time

MARK = "MCM_UPLOAD_HEADER_ALIASES"
MODULE_SUFFIX = "src/repositories/LeadRepository.ts"

HELPERS_ANCHOR = '''    static normalizeUploadedLeadRow(row, phone) {
'''
HELPERS_INSERT = '''    /* MCM_UPLOAD_HEADER_ALIASES: the customer's column names, read as ours. */
    static UPLOAD_HEADER_ALIASES = {
        phone: ["phone", "phonenumber", "phoneno", "mobile", "mobilenumber", "mobileno", "mobilephone", "cell", "cellphone", "cellnumber", "telephone", "telephonenumber", "tel", "number", "contactnumber", "msisdn"],
        firstName: ["firstname", "first", "givenname", "forename", "fname", "name", "fullname", "contactname"],
        lastName: ["lastname", "last", "surname", "familyname", "lname"],
        email: ["email", "emailaddress", "mail", "emailid"],
        skill: ["skill", "skills", "language"],
        company: ["company", "companyname", "organisation", "organization", "business", "businessname"],
    };
    /** "First Name" / "first_name" / "FIRSTNAME" -> "firstName"; an unknown header is returned trimmed, unchanged. */
    static canonicalUploadHeader(header) {
        const raw = String(header ?? "").replace(/^\\uFEFF/, "").trim();
        const key = raw.toLowerCase().replace(/[^a-z0-9]/g, "");
        if (!key)
            return raw;
        for (const [canonical, aliases] of Object.entries(LeadRepository.UPLOAD_HEADER_ALIASES)) {
            if (aliases.includes(key))
                return canonical;
        }
        return raw;
    }
    /** The name this column will be read as. The FIRST column to claim a name
        keeps it; a later one that would collide keeps its own header instead and
        becomes an ordinary field, so no value is ever overwritten and lost.
        `taken` is one Set per file, so CSV and XLSX resolve a file identically. */
    static claimUploadHeader(header, taken) {
        const raw = String(header ?? "").replace(/^\uFEFF/, "").trim();
        const canonical = LeadRepository.canonicalUploadHeader(header);
        const name = taken.has(canonical) ? raw : canonical;
        taken.add(name);
        return name;
    }
    /** A row keyed by our names, by the same first-wins rule. */
    static canonicalUploadRow(row) {
        const out = {};
        const taken = new Set();
        for (const [k, v] of Object.entries(row || {})) {
            out[LeadRepository.claimUploadHeader(k, taken)] = v;
        }
        return out;
    }
    /** The one thing a file must have is a phone column. */
    static uploadHeadersUsable(headers) {
        const list = (Array.isArray(headers) ? headers : []).map((h) => LeadRepository.canonicalUploadHeader(h));
        return list.includes("phone");
    }
'''

# validation, CSV: the parser hands us canonical names, and the check asks only for a phone column
CSV_VALIDATE_ANCHOR = '''                    .pipe((0, csv_parser_1.default)())
                    .on("headers", (headers) => {
                    const isValid = (0, SkillRouting_1.uploadHeadersAccepted)(headers, allowedColumns);
                    if (!isValid) {
                        return reject(new HttpException_1.HttpException(422, `Invalid headers. Allowed: ${allowedColumns.join(", ")}, optionally followed by ${SkillRouting_1.SKILL_COLUMN}`));
                    }
'''
CSV_VALIDATE_REPLACEMENT = '''                    .pipe((0, csv_parser_1.default)({ mapHeaders: (() => { const taken = new Set(); return ({ header }) => LeadRepository.claimUploadHeader(header, taken); })() }))
                    .on("headers", (headers) => {
                    const isValid = LeadRepository.uploadHeadersUsable(headers);
                    if (!isValid) {
                        return reject(new HttpException_1.HttpException(422, "This file has no phone column. Name one column Phone, Mobile, Cell or Telephone; every other column is optional."));
                    }
'''
XLSX_VALIDATE_ANCHOR = '''                const headers = Object.keys(rows[0]);
                const isValid = (0, SkillRouting_1.uploadHeadersAccepted)(headers, allowedColumns);
                if (!isValid) {
                    throw new HttpException_1.HttpException(422, `Invalid headers. Allowed: ${allowedColumns.join(", ")}, optionally followed by ${SkillRouting_1.SKILL_COLUMN}`);
                }
'''
XLSX_VALIDATE_REPLACEMENT = '''                const headers = Object.keys(rows[0]);
                const isValid = LeadRepository.uploadHeadersUsable(headers);
                if (!isValid) {
                    throw new HttpException_1.HttpException(422, "This file has no phone column. Name one column Phone, Mobile, Cell or Telephone; every other column is optional.");
                }
'''
# processing, CSV
CSV_PROCESS_ANCHOR = '''                    .pipe((0, csv_parser_1.default)())
                    .on("headers", () => {
                    headersValidated = true;
'''
CSV_PROCESS_REPLACEMENT = '''                    .pipe((0, csv_parser_1.default)({ mapHeaders: (() => { const taken = new Set(); return ({ header }) => LeadRepository.claimUploadHeader(header, taken); })() }))
                    .on("headers", () => {
                    headersValidated = true;
'''
# processing, XLSX
XLSX_PROCESS_ANCHOR = '''                        .map((r, i) => {
                        r.__row = i + 2; // line 1 is the header
'''
XLSX_PROCESS_REPLACEMENT = '''                        .map((r, i) => {
                        r = LeadRepository.canonicalUploadRow(r);
                        r.__row = i + 2; // line 1 is the header
'''

EDITS = [
    ("helpers", HELPERS_ANCHOR, HELPERS_INSERT + HELPERS_ANCHOR),
    ("csv-validate", CSV_VALIDATE_ANCHOR, CSV_VALIDATE_REPLACEMENT),
    ("xlsx-validate", XLSX_VALIDATE_ANCHOR, XLSX_VALIDATE_REPLACEMENT),
    ("csv-process", CSV_PROCESS_ANCHOR, CSV_PROCESS_REPLACEMENT),
    ("xlsx-process", XLSX_PROCESS_ANCHOR, XLSX_PROCESS_REPLACEMENT),
]


def esc(text):
    return text.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")


def module_span(text, suffix):
    """(start, end) of the eval'd string literal whose sourceURL ends with `suffix`."""
    i = 0
    while True:
        i = text.find('eval("', i)
        if i < 0:
            return None
        j = i + 6
        while j < len(text):
            c = text[j]
            if c == "\\":
                j += 2; continue
            if c == '"':
                break
            j += 1
        literal = text[i + 6:j]
        m = re.search(r"sourceURL=webpack://[^/]+/([^?\\\\]*)\\?", literal) or re.search(r"sourceURL=webpack://[^/]+/([^?]*)\?", literal)
        if m and m.group(1).endswith(suffix):
            return i + 6, j
        i = j


def main(argv):
    if len(argv) != 3 or argv[1] not in ("--check", "--apply"):
        print(__doc__); return 2
    mode, path = argv[1], argv[2]
    s = io.open(path, encoding="utf-8").read()
    if MARK in s:
        print("already applied"); return 0
    span = module_span(s, MODULE_SUFFIX)
    if not span:
        print("LeadRepository module not found in the bundle; not touching the file"); return 2
    a, b = span
    module = s[a:b]
    for name, anchor, _ in EDITS:
        n = module.count(esc(anchor))
        if n != 1:
            print(f"{name} anchor found {n} times inside the module, expected 1; not touching the file"); return 2
    for _, anchor, replacement in EDITS:
        module = module.replace(esc(anchor), esc(replacement))
    if mode == "--check":
        print("check ok: all five anchors found once inside LeadRepository; nothing written"); return 0
    bak = f"{path}.bak-upload-header-aliases-{time.strftime('%Y%m%d-%H%M%S')}"
    io.open(bak, "w", encoding="utf-8").write(s)
    io.open(path, "w", encoding="utf-8").write(s[:a] + module + s[b:])
    print(f"applied; backup: {bak}"); return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
