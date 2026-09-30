"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.LOGIN_SUFFIX_RE = exports.BULK_TEMPLATE_CSV = exports.BULK_COLUMNS = exports.normaliseSuppliedBy = exports.SUPPLIED_BY_VALUES = exports.MAX_BULK_ROWS = exports.PROVISIONING_SECRET_LENGTH = exports.SIP_PASSWORD_LENGTH = exports.MAC_LENGTH = exports.VENDORS_NEEDING_SERIAL = exports.VENDOR_MODELS = exports.SUPPORTED_VENDORS = void 0;
exports.normaliseMac = normaliseMac;
exports.displayMac = displayMac;
exports.normaliseVendor = normaliseVendor;
exports.normaliseModel = normaliseModel;
exports.isKnownModel = isKnownModel;
exports.generateSipPassword = generateSipPassword;
exports.generateProvisioningSecret = generateProvisioningSecret;
exports.normaliseRoomExtension = normaliseRoomExtension;
exports.validateDeviceRow = validateDeviceRow;
exports.parseBulkText = parseBulkText;
exports.checkBulkRows = checkBulkRows;
exports.proxyHostFromWss = proxyHostFromWss;
exports.realmFromDbName = realmFromDbName;
exports.deviceState = deviceState;
exports.awayFor = awayFor;
exports.classifyOwner = classifyOwner;
exports.deviceLogin = deviceLogin;
exports.extensionOfLogin = extensionOfLogin;
exports.deviceKind = deviceKind;
const crypto_1 = require("crypto");
exports.SUPPORTED_VENDORS = ["yealink", "poly", "poly-obi", "cisco", "grandstream"];
/* Models the first release supports. The list is what the reference
   providers ship provisioning for; a model outside it is still accepted (the
   phone will get the vendor's generic template) but is flagged so the admin
   knows it has not been tested. */
exports.VENDOR_MODELS = {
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
const VENDOR_ALIASES = {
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
exports.VENDORS_NEEDING_SERIAL = ["grandstream"];
exports.MAC_LENGTH = 12;
exports.SIP_PASSWORD_LENGTH = 24;
exports.PROVISIONING_SECRET_LENGTH = 32;
exports.MAX_BULK_ROWS = 1000;
/** 12 lowercase hex digits, or null when the text is not a MAC address.
 *  Accepts colons, dashes, dots and spaces between the pairs, any case. */
function normaliseMac(raw) {
    const text = String(raw !== null && raw !== void 0 ? raw : "").trim().toLowerCase().replace(/^0x/, "");
    const digits = text.replace(/[\s:\-.]/g, "");
    if (!/^[0-9a-f]{12}$/.test(digits))
        return null;
    return digits;
}
/** "AA:BB:CC:DD:EE:FF" for screens; the stored form stays bare. */
function displayMac(mac) {
    const clean = normaliseMac(mac);
    if (!clean)
        return String(mac !== null && mac !== void 0 ? mac : "");
    return clean.match(/.{2}/g).join(":").toUpperCase();
}
function normaliseVendor(raw) {
    var _a;
    const key = String(raw !== null && raw !== void 0 ? raw : "").trim().toLowerCase().replace(/[\s\-_.]/g, "");
    return (_a = VENDOR_ALIASES[key]) !== null && _a !== void 0 ? _a : null;
}
/** Upper-case, no spaces or dashes: "Edge E350" -> "EDGEE350", "T46U" -> "T46U". */
function normaliseModel(raw) {
    return String(raw !== null && raw !== void 0 ? raw : "").trim().toUpperCase().replace(/[\s\-_]/g, "").replace(/^SIP/, "").replace(/(3PCC|3PW|K9)$/, "").slice(0, 40);
}
function isKnownModel(vendor, model) {
    return exports.VENDOR_MODELS[vendor].includes(normaliseModel(model));
}
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789"; // no 0/O/1/l/I
function randomToken(length) {
    const bytes = (0, crypto_1.randomBytes)(length * 2);
    let out = "";
    for (let i = 0; i < bytes.length && out.length < length; i += 1) {
        out += ALPHABET[bytes[i] % ALPHABET.length];
    }
    return out;
}
/** The phone's SIP digest secret. Letters and digits only, so every vendor's
 *  config format takes it without escaping. */
function generateSipPassword() {
    return randomToken(exports.SIP_PASSWORD_LENGTH);
}
/** The HTTP Basic secret the phone presents to the provisioning server. */
function generateProvisioningSecret() {
    return randomToken(exports.PROVISIONING_SECRET_LENGTH);
}
/** A room phone's own extension: 3 to 6 digits, null when not given, and
 *  "invalid" for anything else. */
function normaliseRoomExtension(raw) {
    const s = String(raw !== null && raw !== void 0 ? raw : "").trim();
    if (!s)
        return null;
    return /^\d{3,6}$/.test(s) ? s : "invalid";
}
exports.SUPPLIED_BY_VALUES = ["customer", "us"];
const normaliseSuppliedBy = (v) => {
    const s = String(v !== null && v !== void 0 ? v : "").trim().toLowerCase();
    if (!s || s === "customer" || s === "byod" || s === "own" || s === "theirs")
        return "customer";
    if (s === "us" || s === "ours" || s === "vendor" || s === "supplied" || s === "purchased")
        return "us";
    return "invalid";
};
exports.normaliseSuppliedBy = normaliseSuppliedBy;
const text = (v, max) => {
    const s = String(v !== null && v !== void 0 ? v : "").trim();
    return s ? s.slice(0, max) : null;
};
/** Check one row. `row` is the 1-based line for messages. */
function validateDeviceRow(input, row = 1) {
    const problems = [];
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
            message: `Vendor must be one of: ${exports.SUPPORTED_VENDORS.join(", ")}.`,
        });
    }
    const model = normaliseModel(input.model);
    if (!model) {
        problems.push({ row, field: "model", message: "Model is required, for example T46U or VVX450." });
    }
    if (vendor && exports.VENDORS_NEEDING_SERIAL.includes(vendor) && !text(input.serial_number, 64)) {
        problems.push({ row, field: "serial_number", message: "Serial number is required for Grandstream phones. It is on the label next to the MAC." });
    }
    const suppliedBy = (0, exports.normaliseSuppliedBy)(input.supplied_by);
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
    }
    else if (roomExtension && owner) {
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
exports.BULK_COLUMNS = ["mac_address", "vendor", "model", "serial_number", "owner", "label", "site", "room_extension", "supplied_by"];
exports.BULK_TEMPLATE_CSV = exports.BULK_COLUMNS.join(",") +
    "\n805ec0a1b2c3,yealink,T46U,,alice@example.com,Alice desk,Head office," +
    "\n0004f2aa11bb,poly,VVX450,,1042,Bob desk,Head office," +
    "\n64167f001122,poly,VVX450,,,Reception,Head office,2001\n";
const HEADER_ALIASES = {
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
function splitCsvLine(line) {
    const cells = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (quoted) {
            if (ch === '"' && line[i + 1] === '"') {
                cur += '"';
                i += 1;
            }
            else if (ch === '"') {
                quoted = false;
            }
            else {
                cur += ch;
            }
        }
        else if (ch === '"') {
            quoted = true;
        }
        else if (ch === "," || ch === "\t" || ch === ";") {
            cells.push(cur);
            cur = "";
        }
        else {
            cur += ch;
        }
    }
    cells.push(cur);
    return cells.map((c) => c.trim());
}
function headerKey(cell) {
    var _a, _b;
    const key = cell.trim().toLowerCase().replace(/\s+/g, "_");
    return (_b = (_a = HEADER_ALIASES[key]) !== null && _a !== void 0 ? _a : HEADER_ALIASES[key.replace(/_/g, "")]) !== null && _b !== void 0 ? _b : null;
}
/** Turn CSV text into row objects. A header line is recognised by a "mac"
 *  column; without one the columns are taken in BULK_COLUMNS order. Blank
 *  lines and lines starting with # are skipped. */
function parseBulkText(textIn) {
    const lines = String(textIn !== null && textIn !== void 0 ? textIn : "").replace(/^\uFEFF/, "").split(/\r?\n/);
    const rows = [];
    const lineNos = [];
    let columns = [...exports.BULK_COLUMNS];
    let hadHeader = false;
    lines.forEach((raw, idx) => {
        const line = raw.trim();
        if (!line || line.startsWith("#"))
            return;
        const cells = splitCsvLine(line);
        if (!hadHeader && rows.length === 0) {
            const keys = cells.map(headerKey);
            if (keys.includes("mac_address") && normaliseMac(cells[keys.indexOf("mac_address")]) === null) {
                columns = keys;
                hadHeader = true;
                return;
            }
        }
        const row = {};
        cells.forEach((cell, i) => {
            const key = columns[i];
            if (key)
                row[key] = cell;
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
function checkBulkRows(parsed) {
    const checks = parsed.rows.map((row, i) => validateDeviceRow(row, parsed.lines[i]));
    const seenRoom = new Map();
    const seen = new Map();
    return checks.map((check) => {
        if (!check.ok)
            return check;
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
function proxyHostFromWss(wss) {
    const s = String(wss !== null && wss !== void 0 ? wss : "").trim();
    const m = s.match(/^[a-z]+:\/\/([^/:]+)/i);
    return m ? m[1] : s.replace(/:\d+$/, "");
}
/** The realm a phone registers to. Same rule the login path uses. */
function realmFromDbName(db_name, suffix) {
    const base = String(db_name !== null && db_name !== void 0 ? db_name : "").trim();
    if (!base)
        return "";
    return base.replace("mcm_", "").concat(String(suffix !== null && suffix !== void 0 ? suffix : "")).replace("@", ".");
}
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
function deviceState(row, now = new Date(), live) {
    if (!row.user_uuid && !row.sip_username)
        return "unassigned";
    if (live === true)
        return "registered";
    if (live === false)
        return row.last_seen_at || row.provisioned_at ? "offline" : "ready";
    /* The switch could not be asked. A handset that has never once been in
       touch is still simply waiting to be plugged in; for any other we have
       no idea, and say so. */
    if (!row.last_seen_at && !row.provisioned_at)
        return "ready";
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
function awayFor(last_seen_at, now = new Date()) {
    if (!last_seen_at)
        return "";
    const seen = new Date(last_seen_at).getTime();
    if (!Number.isFinite(seen))
        return "";
    const seconds = Math.floor((now.getTime() - seen) / 1000);
    if (seconds < 0)
        return "";
    if (seconds < 120)
        return "moments";
    const units = [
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
function classifyOwner(owner) {
    const s = String(owner !== null && owner !== void 0 ? owner : "").trim();
    if (!s)
        return { kind: "none" };
    if (/^\d{2,8}$/.test(s))
        return { kind: "extension", value: s };
    return { kind: "email", value: s.toLowerCase() };
}
/* Every handset has a SIP login of its own: the extension plus "_p" and a
 * number, "1000_p1", "1000_p2". Two phones on one person used to share the
 * bare extension as their login, which meant the switch could not say which
 * of them was registered, a second phone's password locked the first one
 * out, and the desk phones list marked every phone of an extension
 * "Registered" as soon as one of them was (found 8 Sep 2026). The extension
 * is always the part before "_p". Room phones follow the same rule. */
exports.LOGIN_SUFFIX_RE = /_p\d{1,3}$/;
function deviceLogin(extension, n) {
    return `${String(extension).trim()}_p${Math.max(1, Math.floor(n))}`;
}
/** "1000_p2" -> "1000"; a bare login (phones set up before 8 Sep 2026) is
 *  already the extension. */
function extensionOfLogin(login) {
    return String(login !== null && login !== void 0 ? login : "").replace(exports.LOGIN_SUFFIX_RE, "");
}
function deviceKind(row) {
    return row.user_uuid ? "user" : "room";
}
