# Credentials redacted in this copy of the live switch host

`backend-patches/switch-live/` is a **copy** of server-only files from
104.194.8.181, brought under version control by commit `56f20745`. Three of
them carried real credentials. The values are replaced here with **same-length**
placeholders so nothing that measures offsets or lengths moves, and both md5s
are recorded so anything that needs the file as 181 has it can pin the right one
deliberately.

| File | Line | Shape | md5 as read off 181 | md5 as committed, redacted |
|---|---|---|---|---|
| `etc/freeswitch/scripts/functions.lua` | 454 | `Authorization: Bearer` header | `58ffc09a387a8c1fc3598f475550c093` | `e919a37761fbc82494bd677635c0560d` |
| `etc/kamailio/kamailio.cfg` | 144 | database password inside a `mysql://` URL (`#!trydef DBURL`) | `974407333d400622021abdf56593b606` | `88be3111784d3e51fca8f857bfd36f6b` |
| `opt/fs-directory-manager/config.yaml` | 7 | database password inside a hosted `mongodb+srv://` URL | `a18974ebc997019b63eb90c6d7fcf781` | `5748bd75ab526a485fb8ddac7902c700` |

Nothing in this repository pins any of these six values today. The table exists
so that if something starts to, it pins the right one on purpose.

`etc/freeswitch/scripts/functions.lua.REDACTION.md` has the detail for the
first row.

## Redaction is not rotation, and these three differ in how much that matters

- **`kamailio.cfg`** — the value is also the Kamailio package default, and the
  URL is `@localhost`, so it is not reachable off the box. Lowest of the three.
  It is still a live credential on a pushed branch, and the repository's own
  scanner did not flag it until this release (audit D-A4).
- **`config.yaml`** — a **hosted** database, reachable from anywhere with the
  URL. This is the one to rotate first. It was found by the widened scan in
  this release; no earlier audit had it.
- **`functions.lua`** — the FreeSWITCH bearer, already tracked OPEN by the
  repository's own scanner (audit D-A5).

All three remain in this repository's git history on every branch that carries
them. Rotating the credentials makes that history harmless; nothing else does.
The requests are on the owner-decisions list in
`docs/RELEASE-CANDIDATE-RC2-2026-09-21.md`.

## Do not "fix" this by re-copying the files

Re-copying any of these off 181 re-commits the credential. If a file has to be
refreshed, redact it again in the same commit and update its row above.
