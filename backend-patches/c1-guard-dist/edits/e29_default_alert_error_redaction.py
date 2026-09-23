"""default-api dist/services/SecurityAlertApiService.js - an axios error
carrying the internal service credential in `config.headers` escapes this
service and is dumped, whole, into default-api's error log.

Closes the other half of D-R2 in
docs/FINAL-REAUDIT-SECURITY-RC2-2026-09-21.md.

Live on 104.194.8.181 (`mcm-api-new`) at
/var/www/prod/default-api/dist/services/SecurityAlertApiService.js, md5
e3149d65cbd586a8b019cd8312e197f9, 5,982 bytes, mtime 2026-09-03 11:51:21.
Byte copy in live-bytes/20260922-0000/default-api/dist/services/.

Chains on nothing.

================================================================================
WHAT PRINTS IT. NAMED, NOT GUESSED
================================================================================

The re-audit found the live credential twice in
`/root/.pm2/logs/default-api-error-23.log`, mode 644. Read-only on 181, without
printing a byte of the value, both lines have the same shape:

    'x-secure-code': '<the credential>

and the twelve lines above them are an axios config dump - `adapter`,
`transformRequest`, `xsrfCookieName`, `maxBodyLength`, `validateStatus`,
`headers: Object [AxiosHeaders] { ... }`. That is an AxiosError being handed to
something that stringifies it.

`x-secure-code` is set in EXACTLY ONE place in the whole of default-api's dist:

    SecurityAlertApiService.getHeaders()   line 24
        "x-secure-code": String(process.env.PRIVATE_CALL_SECRET || "").trim()

Control for that search: `grep -rn x-secure-code` over default-api's dist
returns two files - this one, which SETS it, and
`middlewares/SecurityAlertBarrier.js`, which READS it off an incoming request.
No third file.

`SecurityAlertApiService.request` awaits axios and does not catch. So on any
failure - security-api on 127.0.0.1:3022 down, or any 4xx/5xx - the AxiosError,
with `error.config.headers['x-secure-code']` on it, propagates to the caller.
`OtpCountryService.bootstrap` rethrows it unchanged; whatever finally logs it
prints the config with it.

================================================================================
WHAT THIS EDIT DOES, AND WHY IT IS THE NARROW VERSION
================================================================================

`request` gains a try/catch that STRIPS the request-describing parts off the
error and rethrows the same error object:

    delete error.config; delete error.request;
    delete error.response.config; delete error.response.request;

and adds a plain `error.mcm_request` naming the method and the path, so an
operator still knows which call failed.

IT DELIBERATELY KEEPS `error.response.status` AND `error.response.data`,
because its callers read exactly those two:
`SignupIdentityValidationService.extractErrorStatus` reads
`error.response.status` and `extractErrorMessage` reads
`error.response.data.message` and `error.response.data.data.message`. Replacing
the error with a fresh one would silently turn every 422 from security-api into
a 503 and change what a signing-up customer is told. This version changes
nothing a caller reads.

THE SAME HEADER WILL BE RE-LEAKED BY ANY OTHER SERVICE THAT DUMPS AN AXIOS
ERROR. This closes the one path that is measurably leaking. The general rule -
never log an Authorization header or a config object that carries one - is
written into README section 8.3 with the operator steps for purging the two log
files that already hold it.
"""

MARKER = "MCM_ALERT_ERROR_REDACTION_V1"

# ------------------------------------------------------------- anchor A1
OLD_REQUEST = (
    "    static request(path, method, data) {\n"
    "        return __awaiter(this, void 0, void 0, function* () {\n"
    "            const response = yield (0, axios_1.default)({\n"
    "                url: `${this.getBaseUrl()}${path}`,\n"
    "                method,\n"
    "                data,\n"
    "                timeout: 15000,\n"
    "                headers: this.getHeaders(),\n"
    "            });\n"
    "            return this.extractResult(response);\n"
    "        });\n"
    "    }\n"
)

NEW_REQUEST = (
    "    /* " + MARKER + ": an AxiosError carries config.headers, and getHeaders() puts the\n"
    "       platform's internal service credential in x-secure-code. Uncaught, that error was\n"
    "       dumped whole into default-api's error log. Strip the request-describing parts and\n"
    "       rethrow the SAME object, so callers that read error.response.status and\n"
    "       error.response.data still work. See edits/e29_default_alert_error_redaction.py. */\n"
    "    static scrubError(error, method, path) {\n"
    "        try {\n"
    "            if (error && typeof error === \"object\") {\n"
    "                delete error.config;\n"
    "                delete error.request;\n"
    "                if (error.response && typeof error.response === \"object\") {\n"
    "                    delete error.response.config;\n"
    "                    delete error.response.request;\n"
    "                }\n"
    "                error.mcm_request = `${method} ${path}`;\n"
    "            }\n"
    "        }\n"
    "        catch (e) { /* never let redaction itself throw */ }\n"
    "        return error;\n"
    "    }\n"
    "    static request(path, method, data) {\n"
    "        return __awaiter(this, void 0, void 0, function* () {\n"
    "            try {\n"
    "                const response = yield (0, axios_1.default)({\n"
    "                    url: `${this.getBaseUrl()}${path}`,\n"
    "                    method,\n"
    "                    data,\n"
    "                    timeout: 15000,\n"
    "                    headers: this.getHeaders(),\n"
    "                });\n"
    "                return this.extractResult(response);\n"
    "            }\n"
    "            catch (error) {\n"
    "                throw SecurityAlertApiService.scrubError(error, method, path);\n"
    "            }\n"
    "        });\n"
    "    }\n"
)

SPEC = {
    "marker": MARKER,
    "rollback_markers": [],
    "service": "default-api (104.194.8.181, /var/www/prod/default-api/dist)",
    "target": "services/SecurityAlertApiService.js",
    "expected_md5": "e3149d65cbd586a8b019cd8312e197f9",
    "require_md5": [
        "e3149d65cbd586a8b019cd8312e197f9",
    ],
    "require_md5_notes": {
        "e3149d65cbd586a8b019cd8312e197f9":
            "the live bytes on 181, mtime 2026-09-03 11:51:21, unpatched by anything",
    },
    "anchors": [
        (OLD_REQUEST, 1),
        # The one place on the platform that sets this header.
        ("\"x-secure-code\": String(process.env.PRIVATE_CALL_SECRET || \"\").trim()", 1),
        # Nothing catches anything in this file today. Zero is meaningful
        # beside the positives above and below.
        ("catch (error)", 0),
        ("scrubError", 0),
        ("delete error.config", 0),
        # Positive controls, in the same file.
        ("SecurityAlertApiService", 4),
        ("extractResult", 2),
        ("getBaseUrl", 2),
        ("ingestAlert", 1),
        # Negative control: the search can see an absence.
        ("zzqq_not_in_this_file", 0),
    ],
    "edits": [
        ("strip the credential-bearing config off an escaping axios error", OLD_REQUEST, NEW_REQUEST, 1),
    ],
    "install": [],
    "guard_keys": [],
}
