"use strict";
/* Configuring a mailbox and listening to it are two grants, not one.
 *
 * Installed at dist/lib/voicemailGrants.js. A new file: nothing existing
 * requires it until `mediaRoute.js` is patched to.
 *
 * -----------------------------------------------------------------------------
 * WHAT IS TRUE ON 181 TODAY (read 21 September 2026)
 *
 * `dist/routers/mediaRoute.js:27-29` gates the audio on
 * `reports.action.call_recording_listen` — but only `when` the media type is
 * `"recording"`. `voicemail` is a first-class media type
 * (`dist/helpers/mediaOwnership.js:32`), so a voicemail request takes the
 * `options.when` short-circuit at `PermissionGuard.js:129-130` and NO key is
 * evaluated at all. The controller's only test is company equality
 * (`MediaController.js:244`).
 *
 * So today: same company, same audio. There is no key with the word "voicemail"
 * or "mailbox" in it anywhere in the deployed router set — a grep over
 * `dist/routers/**` for `RequirePermission)(` returns 40-odd distinct keys and
 * not one of them. That grep's positive control is on the same line as the gap:
 * `reports.action.call_recording_listen` proves a "listen" verb is expressible
 * here, and was simply never minted for voicemail.
 *
 * -----------------------------------------------------------------------------
 * THE KEY, AND THE KEY-SHAPE TRAP
 *
 * `permissionTree.js:107-110` splits the key on dots and walks the tree, so a
 * key's own dots must already be underscores:
 *
 *     voicemail.action.mailbox_listen        reaches the box
 *     voicemail.action.mailbox.listen        returns undefined for every role,
 *                                            and reads as a clean "nobody has it"
 *
 * The browser twin is `src/lib/voicemail-grants.ts`, whose `voicemailTreePath`
 * produces exactly the first form.
 *
 * -----------------------------------------------------------------------------
 * TWO THINGS, BOTH REQUIRED
 *
 * Holding the key is not enough. The mailbox must also NAME the person. A key
 * with no list lets one contact-centre admin hear every department's messages;
 * a list with no key lets anybody named hear them whatever their role says.
 * `mayListen` requires both, and a person's own mailbox needs neither.
 *
 * PURE. No database, no Express, no clock of its own.
 */
Object.defineProperty(exports, "__esModule", { value: true });

exports.VOICEMAIL_CONFIGURE_KEY = "voicemail.action.mailbox_configure";
exports.VOICEMAIL_LISTEN_KEY = "voicemail.action.mailbox_listen";

/* The capability name a client feature-detects on. A screen that cannot see
   this renders its listen controls read-only rather than implying a gate. */
exports.VOICEMAIL_GRANT_CAPABILITY = "voicemail_listen_grant";

const text = (value) => String(value === null || value === undefined ? "" : value).trim();

const OWNER_ROLES = new Set(["ADMIN", "SUPER-ADMIN", "OWNER"]);

const normaliseRole = (role) => text(role).toUpperCase().replace(/[\s_]+/g, "-");

/**
 * Whether this person may play the messages in this mailbox.
 *
 *   hasKey       what the role tree answered for VOICEMAIL_LISTEN_KEY
 *   viewerUuid   who is asking
 *   listeners    the mailbox's own list
 *   isOwnMailbox true for a person's own; nobody needs a grant for that
 *   role         the role string, still the real gate on this platform
 */
const mayListen = (input) => {
    const state = input || {};
    if (state.isOwnMailbox === true)
        return true;
    if (state.hasKey !== true)
        return false;
    /* The account owner passes everything, which is what PermissionGuard.js:13
       already says of ADMIN. Said again here so this module answers the same
       question the same way when it is called without a tree. */
    if (OWNER_ROLES.has(normaliseRole(state.role)))
        return true;
    const viewer = text(state.viewerUuid);
    if (!viewer)
        return false;
    const listeners = Array.isArray(state.listeners) ? state.listeners : [];
    return listeners.some((uuid) => text(uuid) === viewer);
};
exports.mayListen = mayListen;

/** The refusal body. One shape, so a screen only has to learn one. */
const listenRefusal = () => ({
    success: false,
    message: "Setting up a mailbox and listening to it are two different permissions.",
    permission_key: exports.VOICEMAIL_LISTEN_KEY,
});
exports.listenRefusal = listenRefusal;

/** True when this request is for voicemail audio rather than any other media. */
const isVoicemailMedia = (req) => {
    var _a;
    const params = (req && req.params) || {};
    return text((_a = params.type) !== null && _a !== void 0 ? _a : "").toLowerCase() === "voicemail";
};
exports.isVoicemailMedia = isVoicemailMedia;
