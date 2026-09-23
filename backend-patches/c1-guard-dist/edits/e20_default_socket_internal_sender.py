"""default-api dist/services/SocketApiService.js - SEND the platform's internal
service credential on every call into socket-api.

THE SENDER, AND IT GOES BEFORE THE REQUIRER. e21 makes socket-api's internal
HTTP routes require this header. If e21 landed first, the AI receptionist's
warm transfer would stop working the moment enforcement was turned on. So this
edit ships first, adds a header nothing checks yet, and changes no behaviour on
its own.

Live on 104.194.8.181 (`mcm-api-new`) at
/var/www/prod/default-api/dist/services/SocketApiService.js, md5
c2123609b1569d7f2495a8aac9216717, 6,202 bytes, mtime 2026-09-03 11:51:21.
Byte copy in live-bytes/20260921-1403/default-api/dist/services/.

================================================================================
WHAT IS THERE TODAY, MEASURED
================================================================================

`callSocketApi(endpoint, method, data)` builds its axios config as

    const config = { method, url: `${process.env.SOCKET_API_URL}/${endpoint}`,
                     data: ["POST"].includes(method) ? data : undefined,
                     timeout: SOCKET_TIMEOUT_MS };

There is NO `headers` key. Measured in that file on 181: `Authorization` 0,
`authorization` 0, against the positive control `axios` (present, the module
is built on it). So default-api sends socket-api no credential at all today.

`SOCKET_API_URL` on 181 is `http://localhost:3003/api/v1`, which is why
socket-api's `req.hostname` test passes for this caller - the Host header says
`localhost` because the URL does. That is not authentication; see e21.

THE CREDENTIAL IS THE PLATFORM'S OWN, NOT A NEW ONE. `PRIVATE_CALL_SECRET` is
already in default-api's `.env` on 181 (1 occurrence; the value is never read,
printed or copied by this package - only its presence and the line length were
checked) and `middlewares/PrivateCallAuth.js` already enforces it as
`Authorization: Bearer <secret>`, compared constant-time after a sha256 of both
sides. This edit sends exactly what that middleware already accepts, so there
is one internal credential on the platform and not two.

IT IS ABSENT FROM socket-api's `.env` ON 181 - measured, 0 occurrences, against
the control `PORT`, 1. Giving socket-api the same value is an ENV step in the
ORDER, not a file edit, and e21 fails OPEN when the variable is unset so that
missing it cannot take the routes down.

================================================================================
WHAT THIS EDIT DOES
================================================================================

One edit. The config gains a `headers` object carrying the bearer when the
secret is configured, and carrying nothing when it is not. No value is logged:
the existing winston lines log `config.url` and the response, never headers.
"""

MARKER = "MCM_SOCKET_INTERNAL_SENDER_V1"

# ---------------------------------------------------------------- anchor S1
OLD_CONFIG = (
    "        const config = {\n"
    "            method: method,\n"
    "            url: `${process.env.SOCKET_API_URL}/${endpoint}`,\n"
    "            data: [\"POST\"].includes(method) ? data : undefined,\n"
    "            timeout: SOCKET_TIMEOUT_MS,\n"
    "        };\n"
)
NEW_CONFIG = (
    "        /* " + MARKER + ": the platform's own internal service credential, the same\n"
    "           Bearer PrivateCallAuth already accepts. Sent before socket-api requires it. */\n"
    "        const mcmInternalSecret = String(process.env.PRIVATE_CALL_SECRET || \"\").trim();\n"
    "        const config = {\n"
    "            method: method,\n"
    "            url: `${process.env.SOCKET_API_URL}/${endpoint}`,\n"
    "            data: [\"POST\"].includes(method) ? data : undefined,\n"
    "            timeout: SOCKET_TIMEOUT_MS,\n"
    "            headers: mcmInternalSecret\n"
    "                ? { Authorization: `Bearer ${mcmInternalSecret}` }\n"
    "                : {},\n"
    "        };\n"
)

SPEC = {
    "marker": MARKER,
    "rollback_markers": [],
    "service": "default-api (104.194.8.181, /var/www/prod/default-api/dist)",
    "target": "services/SocketApiService.js",
    "expected_md5": "c2123609b1569d7f2495a8aac9216717",
    "require_md5": [
        "c2123609b1569d7f2495a8aac9216717",
    ],
    "require_md5_notes": {
        "c2123609b1569d7f2495a8aac9216717": "the 21 Sep live bytes, unpatched by anything",
    },
    "anchors": [
        (OLD_CONFIG, 1),
        # Nothing sends a credential today. Zero here is meaningful because
        # every row below is positive.
        ("Authorization", 0),
        ("PRIVATE_CALL_SECRET", 0),
        # Positive controls, in the same file.
        ("callSocketApi", 1),
        ("SOCKET_API_URL", 1),
        ("SocketApiError", 12),
        ("breaker.fire", 1),
        # Negative control: the search can see an absence.
        ("zzqq_not_in_this_file", 0),
    ],
    "edits": [
        ("send the internal service credential to socket-api", OLD_CONFIG, NEW_CONFIG, 1),
    ],
    "install": [],
    "guard_keys": [],
}
