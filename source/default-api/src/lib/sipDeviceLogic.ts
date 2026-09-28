/* Desk phones: the pure rules, with no database or HTTP in them.
 *
 * A desk phone is a physical SIP handset (Yealink, Poly) that belongs to a
 * company and, usually, to one person. It is identified by its MAC address,
 * the 12-hex-digit hardware id printed on the label under the phone. Every
 * phone gets its OWN SIP password here, generated on this side and never the
 * person's login password: the login secret must never be printed into a
 * phone config file, and a person changing their password must not break
 * their handset.
 *
 * Everything in this file is unit-tested (tests/sip-devices-test.cjs); the
 * service and controller are thin wrappers around it.
 */

import { randomBytes } from "crypto";

export const SUPPORTED_VENDORS = ["yealink", "poly", "poly-obi", "cisco", "grandstream"] as const;
export type Vendor = (typeof SUPPORTED_VENDORS)[number];

/* Models the first release supports. The list is what the reference
   providers ship provisioning for; a model outside it is still accepted (the
   phone will get the vendor's generic template) but is flagged so the admin
   knows it has not been tested. */
export const VENDOR_MODELS: Record<Vendor, string[]> = {
    yealink: [
        "T31P", "T31G", "T33G", "T34W", "T42U", "T43U", "T44U", "T44W", "T46U", "T48U",
        "T53", "T53W", "T54W", "T57W", "T58W", "T73U", "T73W", "T74U", "T74W", "T77U",
        "T87W", "T88W", "CP925", "CP965", "W70B", "W80B", "W90B",
    ],
    poly: [
        "VVX150", "VVX250", "VVX350", "VVX450", "VVX501", "VVX601",
        "EDGEE100", "EDGEE220", "EDGEE300", "EDGEE320", "EDGEE350", "EDGEE400",
        "EDGEE450", "EDGEE500", "EDGEE550", "TRIO8300", "TRIO8500", "TRIO8800", "TRIOC60",
        "CCX400", "CCX500", "CCX600",
    ],
    /* Poly "OBi Edition": the VVX 250/350/450 sold with OBi firmware (the old
       Obihai line). Same model numbers as the UC Software phones above, a
       completely different file format, so it is its own vendor here. */
    "poly-obi": ["VVX250", "VVX350", "VVX450", "OBI2182", "OBI1062", "OBI1032", "OBI1022", "OBI300", "OBI302"],
    /* Cisco: the old Linksys SPA line (end of sale 2019-2020, still in the
       field) and the current MPP desk phones. Both read the same "flat
       profile" XML, so one template covers both. */
    cisco: [
        /* The SPA900 series is the oldest of these, sold as Linksys before
           Cisco. It reads the same flat-profile file as the rest, so the
           configuration side needs nothing special - but the handsets are
           from around 2008 and only speak TLS 1.0, which our provisioning
           host no longer accepts. They can be set up by hand from the
           Credentials screen; automatic provisioning will not reach them. */
        "SPA901", "SPA921", "SPA922", "SPA941", "SPA942", "SPA962",
        "SPA301", "SPA303", "SPA501G", "SPA502G", "SPA504G", "SPA508G", "SPA509G", "SPA512G", "SPA514G",
        "SPA525G", "SPA525G2", "SPA112", "SPA122",
        "CP6821", "CP6841", "CP6851", "CP6861", "CP7811", "CP7821", "CP7841", "CP7861",
        "CP8811", "CP8841", "CP8845", "CP8851", "CP8861", "CP8865",
    ],
    grandstream: [
        "GRP2601", "GRP2602", "GRP2603", "GRP2604", "GRP2612", "GRP2613", "GRP2614", "GRP2615", "GRP2616",
        "GRP2624", "GRP2634", "GRP2636", "GRP2650", "GRP2670",
        "GXP1610", "GXP1615", "GXP1620", "GXP1625", "GXP1628", "GXP1630",
        "GXP2130", "GXP2135", "GXP2140", "GXP2160", "GXP2170",
    ],
};

/* Vendor names people actually type. */
const VENDOR_ALIASES: Record<string, Vendor> = {
    yealink: "yealink",
    yl: "yealink",
    poly: "poly",
    polycom: "poly",
    hp: "poly",
    hppoly: "poly",
    polyobi: "poly-obi",
    "poly-obi": "poly-obi",
    obi: "poly-obi",
    obihai: "poly-obi",
    obiedition: "poly-obi",
    polyobiedition: "poly-obi",
    vvxobi: "poly-obi",
    cisco: "cisco",
    linksys: "cisco",
    spa: "cisco",
    ciscospa: "cisco",
    ciscompp: "cisco",
    mpp: "cisco",
    grandstream: "grandstream",
    gs: "grandstream",
    grp: "grandstream",
    gxp: "grandstream",
};

/* The maker's cloud claims a Grandstream phone by MAC AND serial, and the
   reference products ask for the serial only for this brand. Ask for it up
   front so a later zero-touch link does not need every phone re-edited. */
export const VENDORS_NEEDING_SERIAL: ReadonlyArray<Vendor> = ["grandstream"];

export const MAC_LENGTH = 12;
export const SIP_PASSWORD_LENGTH = 24;
export const PROVISIONING_SECRET_LENGTH = 32;
export const MAX_BULK_ROWS = 1000;

/** 12 lowercase hex digits, or null when the text is not a MAC address.
 *  Accepts colons, dashes, dots and spaces between the pairs, any case. */
export function normaliseMac(raw: unknown): string | null {
    const text = String(raw ?? "").trim().toLowerCase().replace(/^0x/, "");
    const digits = text.replace(/[\s:\-.]/g, "");
    if (!/^[0-9a-f]{12}$/.test(digits)) return null;
    return digits;
}

/** "AA:BB:CC:DD:EE:FF" for screens; the stored form stays bare. */
export function displayMac(mac: string): string {
    const clean = normaliseMac(mac);
    if (!clean) return String(mac ?? "");
    return clean.match(/.{2}/g)!.join(":").toUpperCase();
}

export function normaliseVendor(raw: unknown): Vendor | null {
    const key = String(raw ?? "").trim().toLowerCase().replace(/[\s\-_.]/g, "");
    return VENDOR_ALIASES[key] ?? null;
}

/** Upper-case, no spaces or dashes: "Edge E350" -> "EDGEE350", "T46U" -> "T46U". */
export function normaliseModel(raw: unknown): string {
    return String(raw ?? "").trim().toUpperCase().replace(/[\s\-_]/g, "").replace(/^SIP/, "").replace(/(3PCC|3PW|K9)$/, "").slice(0, 40);
}

export function isKnownModel(vendor: Vendor, model: string): boolean {
    return VENDOR_MODELS[vendor].includes(normaliseModel(model));
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789"; // no 0/O/1/l/I

function randomToken(length: number): string {
    const bytes = randomBytes(length * 2);
    let out = "";
    for (let i = 0; i < bytes.length && out.length < length; i += 1) {
        out += ALPHABET[bytes[i] % ALPHABET.length];
    }
    return out;
}

/** The phone's SIP digest secret. Letters and digits only, so every vendor's
 *  config format takes it without escaping. */
export function generateSipPassword(): string {
    return randomToken(SIP_PASSWORD_LENGTH);
}

/** The HTTP Basic secret the phone presents to the provisioning server. */
export function generateProvisioningSecret(): string {
    return randomToken(PROVISIONING_SECRET_LENGTH);
}

/** A room phone's own extension: 3 to 6 digits, null when not given, and
 *  "invalid" for anything else. */
export function normaliseRoomExtension(raw: unknown): string | null | "invalid" {
    const s = String(raw ?? "").trim();
    if (!s) return null;
    return /^\d{3,6}$/.test(s) ? s : "invalid";
}

/* ---------- one row of input, from the form or from a spreadsheet ---------- */

export interface DeviceRowInput {
    mac_address?: unknown;
    vendor?: unknown;
    model?: unknown;
    serial_number?: unknown;
    owner?: unknown;
    label?: unknown;
    site?: unknown;
    room_extension?: unknown;
    /** "customer" (they brought it, the default) or "us" (we supplied it). */
    supplied_by?: unknown;
}

export interface CleanDeviceRow {
    mac_address: string;
    vendor: Vendor;
    model: string;
    model_known: boolean;
    serial_number: string | null;
    owner: string | null;
    label: string | null;
    site: string | null;
    /** A room phone's own extension. Always null when the row has an owner. */
    room_extension: string | null;
    supplied_by: SuppliedBy;
}

/** Who supplied the handset. A phone the customer brought (BYOD) provisions
 *  exactly like one we shipped; the flag is for the inventory and the
 *  invoice, not the switch. Unset reads as "customer" so every phone added
 *  before the flag existed keeps its meaning. */
export type SuppliedBy = "customer" | "us";
export const SUPPLIED_BY_VALUES: SuppliedBy[] = ["customer", "us"];
export const normaliseSuppliedBy = (v: unknown): SuppliedBy | "invalid" => {
    const s = String(v ?? "").trim().toLowerCase();
    if (!s || s === "customer" || s === "byod" || s === "own" || s === "theirs") return "customer";
    if (s === "us" || s === "ours" || s === "vendor" || s === "supplied" || s === "purchased") return "us";
    return "invalid";
};

export interface RowProblem {
    row: number;
    field: string;
    message: string;
}

export type RowCheck =
    | { ok: true; row: number; value: CleanDeviceRow }
    | { ok: false; row: number; problems: RowProblem[] };

const text = (v: unknown, max: number): string | null => {
    const s = String(v ?? "").trim();
    return s ? s.slice(0, max) : null;
};

/** Check one row. `row` is the 1-based line for messages. */
export function validateDeviceRow(input: DeviceRowInput, row: number = 1): RowCheck {
    const problems: RowProblem[] = [];

    const mac = normaliseMac(input.mac_address);
    if (!mac) {
        problems.push({
            row,
            field: "mac_address",
            message: "MAC address must be 12 hex characters, for example 80:5E:C0:A1:B2:C3.",
        });
    }

    const vendor = normaliseVendor(input.vendor);
    if (!vendor) {
        problems.push({
            row,
            field: "vendor",
            message: `Vendor must be one of: ${SUPPORTED_VENDORS.join(", ")}.`,
        });
    }

    const model = normaliseModel(input.model);
    if (!model) {
        problems.push({ row, field: "model", message: "Model is required, for example T46U or VVX450." });
    }

    if (vendor && VENDORS_NEEDING_SERIAL.includes(vendor) && !text(input.serial_number, 64)) {
        problems.push({ row, field: "serial_number", message: "Serial number is required for Grandstream phones. It is on the label next to the MAC." });
    }

    const suppliedBy = normaliseSuppliedBy(input.supplied_by);
    if (suppliedBy === "invalid") {
        problems.push({ row, field: "supplied_by", message: "Supplied by must be \"customer\" (they brought it) or \"us\" (we supplied it)." });
    }

    /* A phone belongs to a person or to a room, never to both: the owner
       decides which extension it registers as, so two answers is a question
       with no correct reading. Checked here rather than silently preferring
       one, which would put a reception phone on somebody's desk. */
    const owner = text(input.owner, 190);
    const roomExtension = normaliseRoomExtension(input.room_extension);
    if (roomExtension === "invalid") {
        problems.push({ row, field: "room_extension", message: "Room extension must be 3 to 6 digits." });
    } else if (roomExtension && owner) {
        problems.push({
            row,
            field: "room_extension",
            message: "A phone has an owner or a room extension, not both. Clear one of them.",
        });
    }

    if (problems.length || !mac || !vendor) {
        return { ok: false, row, problems };
    }

    return {
        ok: true,
        row,
        value: {
            mac_address: mac,
            vendor,
            model,
            model_known: isKnownModel(vendor, model),
            serial_number: text(input.serial_number, 64),
            owner,
            label: text(input.label, 100),
            site: text(input.site, 100),
            room_extension: roomExtension === "invalid" ? null : roomExtension,
            supplied_by: suppliedBy === "invalid" ? "customer" : suppliedBy,
        },
    };
}

/* ---------- a whole spreadsheet pasted or uploaded as text ---------- */

export const BULK_COLUMNS = ["mac_address", "vendor", "model", "serial_number", "owner", "label", "site", "room_extension", "supplied_by"] as const;

export const BULK_TEMPLATE_CSV =
    BULK_COLUMNS.join(",") +
    "\n805ec0a1b2c3,yealink,T46U,,alice@example.com,Alice desk,Head office," +
    "\n0004f2aa11bb,poly,VVX450,,1042,Bob desk,Head office," +
    "\n64167f001122,poly,VVX450,,,Reception,Head office,2001\n";

const HEADER_ALIASES: Record<string, (typeof BULK_COLUMNS)[number]> = {
    mac: "mac_address",
    macaddress: "mac_address",
    mac_address: "mac_address",
    hardwareid: "mac_address",
    vendor: "vendor",
    brand: "vendor",
    manufacturer: "vendor",
    model: "model",
    device_model: "model",
    serial: "serial_number",
    serialnumber: "serial_number",
    serial_number: "serial_number",
    supplied_by: "supplied_by",
    suppliedby: "supplied_by",
    supplied: "supplied_by",
    byod: "supplied_by",
    sn: "serial_number",
    owner: "owner",
    user: "owner",
    email: "owner",
    extension: "owner",
    assign_to: "owner",
    label: "label",
    name: "label",
    device_name: "label",
    site: "site",
    location: "site",
    office: "site",
    /* Not "extension": that already means the owner, who may be named by
       theirs. A room phone's own extension needs a word of its own. */
    room: "room_extension",
    room_ext: "room_extension",
    room_extension: "room_extension",
    roomextension: "room_extension",
};

function splitCsvLine(line: string): string[] {
    const cells: string[] = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (quoted) {
            if (ch === '"' && line[i + 1] === '"') {
                cur += '"';
                i += 1;
            } else if (ch === '"') {
                quoted = false;
            } else {
                cur += ch;
            }
        } else if (ch === '"') {
            quoted = true;
        } else if (ch === "," || ch === "\t" || ch === ";") {
            cells.push(cur);
            cur = "";
        } else {
            cur += ch;
        }
    }
    cells.push(cur);
    return cells.map((c) => c.trim());
}

function headerKey(cell: string): (typeof BULK_COLUMNS)[number] | null {
    const key = cell.trim().toLowerCase().replace(/\s+/g, "_");
    return HEADER_ALIASES[key] ?? HEADER_ALIASES[key.replace(/_/g, "")] ?? null;
}

export interface ParsedBulk {
    rows: DeviceRowInput[];
    /** 1-based line numbers of the data rows, parallel to `rows`. */
    lines: number[];
    hadHeader: boolean;
}

/** Turn CSV text into row objects. A header line is recognised by a "mac"
 *  column; without one the columns are taken in BULK_COLUMNS order. Blank
 *  lines and lines starting with # are skipped. */
export function parseBulkText(textIn: unknown): ParsedBulk {
    const lines = String(textIn ?? "").replace(/^\uFEFF/, "").split(/\r?\n/);
    const rows: DeviceRowInput[] = [];
    const lineNos: number[] = [];
    let columns: Array<(typeof BULK_COLUMNS)[number] | null> = [...BULK_COLUMNS];
    let hadHeader = false;

    lines.forEach((raw, idx) => {
        const line = raw.trim();
        if (!line || line.startsWith("#")) return;
        const cells = splitCsvLine(line);
        if (!hadHeader && rows.length === 0) {
            const keys = cells.map(headerKey);
            if (keys.includes("mac_address") && normaliseMac(cells[keys.indexOf("mac_address")]) === null) {
                columns = keys;
                hadHeader = true;
                return;
            }
        }
        const row: DeviceRowInput = {};
        cells.forEach((cell, i) => {
            const key = columns[i];
            if (key) (row as any)[key] = cell;
        });
        rows.push(row);
        lineNos.push(idx + 1);
    });

    return { rows, lines: lineNos, hadHeader };
}

/** Validate every row and report the MACs, and the room extensions, that
 *  repeat inside the file. Two phones cannot share either one, and catching
 *  it here names both line numbers - the database can only say "already
 *  taken", which is no help when the clash is three lines further down. */
export function checkBulkRows(parsed: ParsedBulk): RowCheck[] {
    const checks = parsed.rows.map((row, i) => validateDeviceRow(row, parsed.lines[i]));
    const seenRoom = new Map<string, number>();
    const seen = new Map<string, number>();
    return checks.map((check) => {
        if (!check.ok) return check;
        if (check.value.room_extension) {
            const firstRoom = seenRoom.get(check.value.room_extension);
            if (firstRoom !== undefined) {
                return {
                    ok: false,
                    row: check.row,
                    problems: [{
                        row: check.row,
                        field: "room_extension",
                        message: `Same room extension as line ${firstRoom} in this file.`,
                    }],
                };
            }
            seenRoom.set(check.value.room_extension, check.row);
        }
        const first = seen.get(check.value.mac_address);
        if (first !== undefined) {
            return {
                ok: false,
                row: check.row,
                problems: [
                    {
                        row: check.row,
                        field: "mac_address",
                        message: `Same MAC address as line ${first} in this file.`,
                    },
                ],
            };
        }
        seen.set(check.value.mac_address, check.row);
        return check;
    });
}

/* ---------- what the phone will be told ---------- */

/** "sip2.mycountrymobile.com" out of "wss://sip2.mycountrymobile.com:8080". */
export function proxyHostFromWss(wss: unknown): string {
    const s = String(wss ?? "").trim();
    const m = s.match(/^[a-z]+:\/\/([^/:]+)/i);
    return m ? m[1] : s.replace(/:\d+$/, "");
}

/** The realm a phone registers to. Same rule the login path uses. */
export function realmFromDbName(db_name: unknown, suffix: unknown): string {
    const base = String(db_name ?? "").trim();
    if (!base) return "";
    return base.replace("mcm_", "").concat(String(suffix ?? "")).replace("@", ".");
}

export type DeviceState = "unassigned" | "ready" | "registered" | "offline" | "unknown";

/** One word for the list. `registered` only ever comes from the switch.
 *
 * `live` is the switch's answer right now - true registered, false not - or
 * undefined when the switch could not be asked at all.
 *
 * That last case used to be answered by guessing: a phone seen within the
 * past two hours was reported "Registered". A phone that is unplugged, or
 * whose broadband has dropped, goes on looking perfectly healthy for those
 * two hours, which is the one moment this column exists to be useful. It says
 * "unknown" now. A column that admits it cannot tell is worth more than one
 * that is confidently wrong, and the two cases need different actions: chase
 * the phone, or chase the switch.
 */
export function deviceState(
    row: { user_uuid?: string | null; sip_username?: string | null; last_seen_at?: Date | string | null; provisioned_at?: Date | string | null },
    now: Date = new Date(),
    live?: boolean | null,
): DeviceState {
    if (!row.user_uuid && !row.sip_username) return "unassigned";
    if (live === true) return "registered";
    if (live === false) return row.last_seen_at || row.provisioned_at ? "offline" : "ready";
    /* The switch could not be asked. A handset that has never once been in
       touch is still simply waiting to be plugged in; for any other we have
       no idea, and say so. */
    if (!row.last_seen_at && !row.provisioned_at) return "ready";
    return "unknown";
}

/** How long a phone has been out of touch, in words: "4 minutes", "18 hours",
 *  "3 days". Empty when it has never been in touch at all, or when the clock
 *  says it was last seen in the future, which is a clock problem rather than
 *  something to report as an outage.
 *
 *  This is what turns "Offline" into something a person can act on. Offline
 *  for six minutes is a phone being moved between desks; offline since
 *  yesterday evening is someone who has been unreachable all morning. */
export function awayFor(last_seen_at: Date | string | null | undefined, now: Date = new Date()): string {
    if (!last_seen_at) return "";
    const seen = new Date(last_seen_at).getTime();
    if (!Number.isFinite(seen)) return "";
    const seconds = Math.floor((now.getTime() - seen) / 1000);
    if (seconds < 0) return "";
    if (seconds < 120) return "moments";
    const units: Array<[number, string]> = [
        [86400, "day"],
        [3600, "hour"],
        [60, "minute"],
    ];
    for (const [size, name] of units) {
        if (seconds >= size) {
            const n = Math.floor(seconds / size);
            return `${n} ${name}${n === 1 ? "" : "s"}`;
        }
    }
    return "moments";
}

/** An owner typed as "1042" is an extension; anything with @ is an email. */
export function classifyOwner(owner: unknown): { kind: "extension"; value: string } | { kind: "email"; value: string } | { kind: "none" } {
    const s = String(owner ?? "").trim();
    if (!s) return { kind: "none" };
    if (/^\d{2,8}$/.test(s)) return { kind: "extension", value: s };
    return { kind: "email", value: s.toLowerCase() };
}

/* ---------- room phones ---------- */

/** A room phone has no person, so it registers as its own extension. 3 to 6
 *  digits, like a person's. Null when blank; "invalid" when not digits. */
export type DeviceKind = "user" | "room";

/* Every handset has a SIP login of its own: the extension plus "_p" and a
 * number, "1000_p1", "1000_p2". Two phones on one person used to share the
 * bare extension as their login, which meant the switch could not say which
 * of them was registered, a second phone's password locked the first one
 * out, and the desk phones list marked every phone of an extension
 * "Registered" as soon as one of them was (found 8 Sep 2026). The extension
 * is always the part before "_p". Room phones follow the same rule. */
export const LOGIN_SUFFIX_RE = /_p\d{1,3}$/;

export function deviceLogin(extension: string | number, n: number): string {
    return `${String(extension).trim()}_p${Math.max(1, Math.floor(n))}`;
}

/** "1000_p2" -> "1000"; a bare login (phones set up before 8 Sep 2026) is
 *  already the extension. */
export function extensionOfLogin(login: string | null | undefined): string {
    return String(login ?? "").replace(LOGIN_SUFFIX_RE, "");
}

export function deviceKind(row: { user_uuid?: string | null }): DeviceKind {
    return row.user_uuid ? "user" : "room";
}
