# legacy/ — superseded generations of the CDR ingester

`/opt/cdr-ingest-v2.py`, `-v3.py` and `-v4.py` sit next to `/opt/cdr-ingest.py`
on 181 with nothing marking which one is authoritative. That ambiguity is a
named risk in the handover pack (§2.1). This directory settles it.

**All three are superseded. `/opt/cdr-ingest.py` — the copy at the root of this
repository — is the only authoritative ingester.** None of the three is
referenced by any systemd unit: `cdr-ingest.service` runs
`/usr/bin/python3 /opt/cdr-ingest.py --apply` and nothing else.

## The evidence for the label

Measured on the committed copies, 21 September 2026.

| | v2 | v3 | v4 | current |
|---|---|---|---|---|
| Lines | 374 | 392 | 443 | **1791** |
| Top-level functions | 10 | 10 | 13 | **52** |
| `signal_bond` correlation fallback | no | yes | yes | yes |
| NATS live-UI push | no | no | yes | yes |
| Poison quarantine / retry cap | no | no | no | **yes** |
| Campaign attribution fields | no | no | no | **yes** |
| Call-quality fields (MOS, jitter, loss) | no | no | no | **yes** |
| Missed-call alerting | no | no | no | **yes** |
| Child-leg hiding | no | no | no | **yes** |
| `CARRIER_HOSTS` leg-role rule | yes | yes | yes | yes |

The ancestry reads cleanly in one direction: v2 gains `signal_bond` and becomes
v3; v3 gains the NATS push and becomes v4; v4 grows the poison directory, the
campaign and quality columns, missed-call alerting and child-leg hiding and
becomes the current script. **Every capability present in v2, v3 or v4 is also
present in the current script.** The reverse is not true, in eight separate
places. That is what "superseded" means here, and it is why none of these three
should ever be run.

They are kept, rather than deleted, for one reason only: if a historical
`call_history` row looks wrong, these files say what the ingester was doing at
the time it was written.

## Do not run these

They are committed without the executable bit. They import the same
`/var/www/prod/default-api/.env` and would write to live tenant databases if
invoked with `--apply`.
