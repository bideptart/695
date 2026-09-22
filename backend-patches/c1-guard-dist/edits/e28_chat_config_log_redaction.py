"""chat-api dist/src/index.js - STOP PRINTING THE PLATFORM'S INTERNAL SERVICE
CREDENTIAL INTO A WORLD-READABLE LOG FILE.

Closes half of D-R2 in docs/FINAL-REAUDIT-SECURITY-RC2-2026-09-21.md.

Live on 104.194.8.181 (`mcm-api-new`) at /var/www/prod/chat-api/dist/src/index.js,
md5 86e33cf1465ccac044623be9379daeee, 666,616 bytes, mtime 2026-08-13 10:38:10.
Byte copy in live-bytes/20260922-0000/chat-api/dist/src/.

Chains on nothing. It is a different service and a different file from every
other edit in this package.

================================================================================
WHAT PRINTS IT. NAMED, NOT GUESSED
================================================================================

The re-audit found the live credential **247 times** in
`/root/.pm2/logs/chat-api-out-2.log`, mode 644, under a `/root` that is mode
0755. I found what writes it, read-only on 181, without ever printing a byte of
the value: a script loaded the credential from `/var/www/prod/default-api/.env`
into memory, found every line of the log containing it, and printed only the
part of the line BEFORE the value starts.

    247 of 247 lines, ONE distinct prefix:   "    Authorization: 'Bearer Bearer "

and the fourteen lines above the first of them are a node object dump headed

    MainApiService ~ config: {
      method: 'POST',
      url: 'http://localhost:3000/api/notification/normal/push',
      headers: {
        Authorization: 'Bearer Bearer <the credential>

which is, in this bundle, exactly one statement:

    MainApiService.callMainApi = async (endpoint, method = "GET", token, data) => {
        const headers = { Authorization: `Bearer ${token}` };
        const config = { method, url: ..., headers, data: ... };
        console.log("MainApiService ~ config:", config);      <-- THIS LINE

`console.log` of an object goes through node's inspector, which walks
`config.headers` and prints the credential in full. Measured in this bundle:
`MainApiService ~ config` 1 occurrence; `Authorization` 2 occurrences, of which
this is one and the other is a request-scoped user token being forwarded, not
logged.

THE DOUBLED WORD IS REAL AND IS NOT THIS EDIT'S BUSINESS. The line says
`Bearer Bearer`, so the caller passes `token` with the scheme already on it and
the template adds a second one. It is reported here as an observation for the
owner's developer. This edit does not change what is SENT - only what is
printed - because changing the sent value could break the accepter at the other
end, and that is a different change with a different test.

================================================================================
WHAT THIS EDIT DOES
================================================================================

The line becomes a redacting log. It prints the method and the url - which is
what the line is actually useful for - and, for each header, the header NAME
and a FIXED-LENGTH mask, never the value and never its length. It prints
`[redacted]` for a header it recognises as a credential and `[set]` for any
other header, so the shape of the request is still readable.

It does NOT print a hash of the value either. A hash of a secret is a stable
identifier for that secret, and this log is world-readable today.

It does not touch `logger.info` / `logger.error`, which were measured and log
`config.url`, a status and a response body - never headers.

WHAT THIS FILE IS. A webpack bundle whose modules are eval()-wrapped string
literals: newlines are the two characters backslash-n and quotes are
backslash-quote. Every inserted line contains NO double quote and NO newline.
"""

MARKER = "MCM_CHAT_CONFIG_LOG_REDACTION_V1"

# ------------------------------------------------------------- anchor C1
OLD_LOG = "        console.log(\\\"MainApiService ~ config:\\\", config);\\n"

NEW_LOG = (
    "        /*" + MARKER + " -- this line used to console.log the whole axios config. node's"
    " inspector walks config.headers, so it printed the platform's internal service credential in"
    " full, 247 times, into a mode-644 pm2 log under a mode-0755 /root. It now prints the method,"
    " the url and the header NAMES with a fixed mask - never a value, never a length, and never a"
    " hash, because a hash of a secret is a stable identifier for that secret and this log is"
    " world-readable. See edits/e28_chat_config_log_redaction.py and README section 8.3.*/\\n"
    "        const mcmSafeHeaders = (h) => { const out = {}; try { "
    "const src = (h && typeof h === 'object') ? h : {}; "
    "const names = Object.keys(src); "
    "for (let i = 0; i < names.length; i++) { const n = names[i]; const low = String(n).toLowerCase(); "
    "const secret = low === 'authorization' || low === 'proxy-authorization' "
    "|| low.indexOf('secret') > -1 || low.indexOf('token') > -1 || low.indexOf('api-key') > -1 "
    "|| low.indexOf('apikey') > -1 || low === 'cookie' || low === 'set-cookie'; "
    "out[n] = secret ? '[redacted]' : '[set]'; } } catch (e) { return { '[headers]': '[unreadable]' }; } "
    "return out; };\\n"
    "        console.log(\\\"MainApiService ~ config:\\\", { method: config.method, url: config.url, "
    "headers: mcmSafeHeaders(config.headers), has_body: config.data !== undefined });\\n"
)

SPEC = {
    "marker": MARKER,
    "rollback_markers": [],
    "service": "chat-api (104.194.8.181, /var/www/prod/chat-api/dist)",
    "target": "src/index.js",
    "expected_md5": "86e33cf1465ccac044623be9379daeee",
    "require_md5": [
        "86e33cf1465ccac044623be9379daeee",
    ],
    "require_md5_notes": {
        "86e33cf1465ccac044623be9379daeee":
            "the live bytes on 181, mtime 2026-08-13 10:38:10, unpatched by anything",
    },
    "anchors": [
        (OLD_LOG, 1),
        # The statement that builds the header this line printed.
        ("MainApiService.callMainApi", 8),
        ("Authorization: `Bearer ${token}`", 2),
        # Nothing redacts anything today. Zero is meaningful beside the
        # positives above and below.
        ("mcmSafeHeaders", 0),
        ("[redacted]", 0),
        # Positive controls, in the same file.
        ("MainApiError", 12),
        ("PHONE_API_URL", 3),
        ("transcribe-detail", 1),
        # Negative control: the search can see an absence.
        ("zzqq_not_in_this_bundle", 0),
    ],
    "edits": [
        ("stop printing the axios config, and with it the credential", OLD_LOG, NEW_LOG, 1),
    ],
    "install": [],
    "guard_keys": [],
}
