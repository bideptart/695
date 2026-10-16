"use strict";
/* MCM_MEDIA_PATH_FIX_V1
 *
 * One validator for every default-api media route (read, upload-url, delete).
 *
 * The bug: default-api forwards <uuid>/<type>/<file_name> to media-api as an
 * HTTP URL path (services/MediaApiService.callMediaApi builds
 * http://localhost:<port>/api/v1/<endpoint>). axios / the WHATWG URL parser
 * normalise "../" in that path BEFORE the request leaves this process, so a
 * file_name of "..%2F..%2F<other>%2Frecording%2Fx.wav" (Express has already
 * decoded %2F to "/") collapses the key out of the caller's own prefix and into
 * another tenant's - the company check on the uuid SEGMENT still reads as the
 * caller's own company and passes. The bucket is flat and shared, so this reads
 * any tenant's (and possibly Unified's) recordings/voicemail/fax.
 *
 * The cure: never let a path separator, an encoded character or a dot-segment
 * reach the forwarded path. Each segment is validated against a strict
 * allow-list here and then the media-api endpoint is assembled with
 * encodeURIComponent per segment (so even a validated name cannot be read as a
 * path). Invalid input is refused with 400 before media-api is called.
 *
 * No dependencies; CommonJS; pure functions so the test can drive them directly.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MEDIA_PATH_FIX_MARKER = "MCM_MEDIA_PATH_FIX_V1";

/* The types media-api's own upload validator accepts (joi .valid(...) in the
 * media-api bundle), plus "logo" which the portal uses only as a READ alias of
 * company_logo (src/lib/company-logo.ts). A read/delete asks for one of these;
 * anything else is refused. Keep in sync with media-api Media.uploadUrl. */
var READ_TYPES = Object.freeze([
    "profile", "resource", "company_logo", "logo",
    "recording", "greeting", "voicemail", "prompt",
    "chat", "contact", "slider_image", "video_recording",
    "mms", "ai", "fax",
]);
/* Upload uses media-api's mediaType[] list (same set, plus the switch-only
 * capture types). We accept exactly what media-api accepts so default-api never
 * refuses a legitimate upload media-api would have taken. */
var UPLOAD_TYPES = Object.freeze(READ_TYPES.concat([
    "sms_media", "support", "porting_doc", "call_screenshot_log",
]));
/* The stock "/default/<type>/<file>" route: the product only ever stores stock
 * objects under default/recording/ (seeder + dialplan). Nothing else is stock. */
var DEFAULT_TYPES = Object.freeze(["recording"]);

/* A real media file name: a uuid, a timestamp, a slug, with an extension.
 * No "/", "\", "..", "%", control character, and never a leading dot. */
var NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/;
var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/* Anything that could be, or decode to, a path separator or a dot-segment.
 * Checked on the RAW value too, in case a layer decodes it later. */
var DANGER_RE = /%2e|%2f|%5c|%25|\.\.|[\/\\\0]/i;

function hasControlChars(s) {
    for (var i = 0; i < s.length; i++) {
        var c = s.charCodeAt(i);
        if (c < 0x20 || c === 0x7f)
            return true;
    }
    return false;
}

/* The one gate. Returns {ok:true, path} with the media-api endpoint built
 * segment-by-segment with encodeURIComponent, or {ok:false, status, message}. */
function validateMedia(opts) {
    opts = opts || {};
    var kind = opts.kind; // "read" | "direct" | "default" | "upload" | "delete"
    var rawType = opts.type;
    var rawName = opts.file_name;
    var rawUuid = opts.uuid;

    var type = typeof rawType === "string" ? rawType.trim() : "";
    var name = typeof rawName === "string" ? rawName : "";
    var uuid = typeof rawUuid === "string" ? rawUuid.trim() : "";

    var bad = function (message) { return { ok: false, status: 400, message: message }; };

    /* type */
    var allow = kind === "default" ? DEFAULT_TYPES
        : (kind === "upload" || kind === "delete") ? UPLOAD_TYPES
            : READ_TYPES;
    if (!type)
        return bad("A media type is required.");
    if (allow.indexOf(type) === -1)
        return bad("That media type is not allowed.");

    /* file_name.
     * read/direct/default read an EXISTING object whose name the product
     * generated (a uuid, a recording/meeting name, a stock name) - those are
     * always NAME_RE-safe, so the strict pattern is enforced and a crafted
     * name is refused outright.
     * upload/delete carry a name in a JSON body that media-api concatenates
     * into the S3 Key (opaque, so "../" cannot cross a prefix there) and for
     * most types media-api replaces the name with a uuid anyway. A person may
     * legitimately upload "My Greeting (final).mp3", so here we only forbid a
     * path separator, an encoded sequence, a dot-segment or a control char -
     * defence in depth without refusing an ordinary filename. */
    if (!name)
        return bad("A file name is required.");
    if (hasControlChars(name) || DANGER_RE.test(name) || DANGER_RE.test(rawName == null ? "" : String(rawName)))
        return bad("That file name is not allowed.");
    var strictName = !(kind === "upload" || kind === "delete");
    if (strictName && !NAME_RE.test(name))
        return bad("That file name is not allowed.");

    /* uuid (not required on the /default route) */
    if (kind !== "default") {
        if (!uuid)
            return bad("A company id is required.");
        if (!UUID_RE.test(uuid))
            return bad("That company id is not valid.");
        /* On non-default READ routes the object must be in the caller's own
         * company. direct is a public fax/video link and has no session, so it
         * is not company-checked here (the type is already limited to the two
         * public types by the router). upload/delete do their own ownership
         * check in the controller against the SESSION company. */
        if (kind === "read") {
            var caller = typeof opts.companyUuid === "string" ? opts.companyUuid.trim() : "";
            if (!caller || caller.toLowerCase() !== uuid.toLowerCase())
                return { ok: false, status: 403, message: "That file does not belong to your company." };
        }
    }

    /* Build the forwarded media-api path from the validated parts, each encoded
     * so it can only ever be one path segment. */
    var enc = encodeURIComponent;
    var path;
    if (kind === "default")
        path = "default/" + enc(type) + "/" + enc(name);
    else if (kind === "direct")
        path = "direct/" + enc(uuid) + "/" + enc(type) + "/" + enc(name);
    else
        path = enc(uuid) + "/" + enc(type) + "/" + enc(name); // read
    return { ok: true, path: path, type: type, file_name: name, uuid: uuid };
}

exports.READ_TYPES = READ_TYPES;
exports.UPLOAD_TYPES = UPLOAD_TYPES;
exports.DEFAULT_TYPES = DEFAULT_TYPES;
exports.NAME_RE = NAME_RE;
exports.UUID_RE = UUID_RE;
exports.isValidMediaName = function (s) { return typeof s === "string" && !hasControlChars(s) && !DANGER_RE.test(s) && NAME_RE.test(s); };
exports.validateMedia = validateMedia;
