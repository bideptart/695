"""Keep the carrier that actually carried a leg, instead of discarding it.

`cdr-ingest.py` already works out which of a call's two legs faced the phone
network, by testing the leg's SIP hosts against CARRIER_HOSTS. It uses that
answer to decide which leg's facts to trust, and then throws the identity away:
the `_`-prefixed leg fields are not in COLS, so nothing about the carrier
reaches `call_history`. Handover pack section 7 names that discard as the reason
no cost figure exists on the platform.

This module keeps it. The attribution is written to ONE table in the main
database, never to `call_history`, so no migration has to run across 83 tenant
databases to switch cost on.

Two rules that are not negotiable here:

  * **A failure to attribute must never block or alter mediation.** Attribution
    is a by-product of ingesting a call. If it cannot be written, the call is
    still ingested, and the run still succeeds. Every entry point below returns
    rather than raises.
  * **Never guess which carrier.** Two active providers share the host
    38.147.130.91 today, and the DIDWW signalling IPs have no provider row at
    all. A host that does not resolve to exactly one provider is recorded with
    its host and its label and a NULL provider, not with a plausible one.
"""
import re

ATTRIBUTION_DDL = """
CREATE TABLE IF NOT EXISTS call_carrier_attribution (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  db_name VARCHAR(64) NOT NULL,
  call_history_id BIGINT NOT NULL,
  xml_cdr_uuid VARCHAR(36) NULL,
  provider_uuid VARCHAR(36) NULL,
  carrier_host VARCHAR(100) NULL,
  carrier_label VARCHAR(40) NULL,
  resolution VARCHAR(12) NOT NULL DEFAULT 'unmapped',  -- provider | ambiguous | unmapped | unknown_host
  direction VARCHAR(10) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_attribution (db_name, call_history_id),
  KEY k_provider (provider_uuid),
  KEY k_host (carrier_host)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
"""

# The same signalling IPs cdr-ingest.py tests leg roles against, with the name
# each one belongs to. Used only as a fallback label when no provider row owns
# the host - never to invent a provider_uuid.
CARRIER_LABELS = {
    "46.19.210.19": "DIDWW", "46.19.209.14": "DIDWW", "46.19.210.14": "DIDWW",
    "46.19.212.14": "DIDWW", "46.19.213.14": "DIDWW",
    "38.147.130.91": "46 Labs", "54.229.21.111": "46 Labs",
}

IPV4 = re.compile(r"^\d{1,3}(\.\d{1,3}){3}$")

RESOLVED = "provider"
UNKNOWN_HOST = "unknown_host"
AMBIGUOUS = "ambiguous"
UNMAPPED = "unmapped"


def bare_host(value):
    """A SIP host without its port, comparable to CARRIER_HOSTS entries."""
    host = str(value or "").strip()
    if not host:
        return None
    if host.startswith("["):                       # bracketed IPv6, with or without a port
        end = host.find("]")
        return host[1:end] if end > 0 else host[1:]
    if host.count(":") == 1:                       # host:port
        host = host.split(":", 1)[0]
    return host or None


def carrier_host_of(leg, carrier_hosts):
    """Which SIP host on this leg is the carrier's, or None if neither is.

    Deliberately the same test cdr-ingest.py's leg_role() applies, so the
    attribution can never disagree with the leg role that produced the row."""
    if not leg:
        return None
    for key in ("_sip_from_host", "_sip_to_host"):
        host = bare_host(leg.get(key))
        if host and host in carrier_hosts:
            return host
    return None


def external_host_of(leg):
    """A bare IP on this leg that is NOT a known carrier, or None.

    D-PA4-9. A trunk host that nobody has added to CARRIER_HOSTS is exactly the
    thing an operator needs to find out about: cdr-ingest.py will not treat its
    leg as the carrier leg, so the pair does not merge and one call becomes two
    call_history rows. Recording the host makes a new carrier IP discoverable
    instead of invisible. A tenant SIP domain is a name, not an IP, so testing
    for a bare address keeps ordinary user legs out of this."""
    for key in ("_sip_from_host", "_sip_to_host"):
        host = bare_host((leg or {}).get(key))
        if not host or not IPV4.match(host):
            continue
        if host.startswith(("127.", "10.", "192.168.")):
            continue
        return host
    return None


def note(bucket, db_name, row_id, leg, row, carrier_hosts):
    """Record this call's carrier. Never raises.

    A known carrier host is recorded for resolution. An unrecognised bare IP is
    recorded too, as `unknown_host`, so it can be found and added rather than
    silently costing nothing."""
    try:
        if not row_id:
            return
        host = carrier_host_of(leg, carrier_hosts)
        unknown = False
        if not host:
            host = external_host_of(leg)
            unknown = True
        if not host:
            return
        bucket.append({
            "db_name": db_name,
            "call_history_id": int(row_id),
            "xml_cdr_uuid": (row or {}).get("xml_cdr_uuid") or (leg or {}).get("xml_cdr_uuid"),
            "carrier_host": host,
            "unknown_host": unknown,
            "direction": (row or {}).get("direction") or (leg or {}).get("direction"),
        })
    except Exception:
        return


def load_provider_hosts(main_db):
    """host -> provider uuid, for hosts owned by exactly one active provider.

    A host claimed by two or more providers maps to None: the platform cannot
    say which of them carried the call from the SIP host alone, and a cost row
    against the wrong carrier is worse than no cost row."""
    claims = {}
    try:
        with main_db.cursor() as cur:
            cur.execute("select uuid, host_ip_outbound, host_ip_inbound from providers "
                        "where status = 'A' and deleted_at is null and uuid is not null")
            for r in cur.fetchall():
                for column in ("host_ip_outbound", "host_ip_inbound"):
                    host = bare_host(r.get(column))
                    if host:
                        claims.setdefault(host, set()).add(r["uuid"])
    except Exception:
        return {}
    return {host: (next(iter(owners)) if len(owners) == 1 else None) for host, owners in claims.items()}


def resolve(record, provider_hosts):
    """Fill in provider_uuid, carrier_label and resolution for one record."""
    host = record.get("carrier_host")
    owners_known = host in provider_hosts
    provider = provider_hosts.get(host) if owners_known else None
    if provider:
        resolution = RESOLVED
    elif owners_known:
        resolution = AMBIGUOUS
    elif record.get("unknown_host"):
        resolution = UNKNOWN_HOST
    else:
        resolution = UNMAPPED
    return {**record, "provider_uuid": provider, "resolution": resolution,
            "carrier_label": CARRIER_LABELS.get(host)}


ATTRIBUTION_COLS = ["db_name", "call_history_id", "xml_cdr_uuid", "provider_uuid",
                    "carrier_host", "carrier_label", "resolution", "direction"]


def write(main_db, bucket, apply_):
    """Write the run's attributions. Idempotent, and never raises.

    Returns (written, skipped). A second run over the same calls writes nothing
    and reports every row as skipped."""
    if not bucket:
        return 0, 0
    try:
        with main_db.cursor() as cur:
            if apply_:
                cur.execute(ATTRIBUTION_DDL)
        provider_hosts = load_provider_hosts(main_db)
        rows = [resolve(r, provider_hosts) for r in bucket]
        if not apply_:
            return 0, len(rows)
        cols = ", ".join(f"`{c}`" for c in ATTRIBUTION_COLS)
        marks = ", ".join(["%s"] * len(ATTRIBUTION_COLS))
        written = 0
        with main_db.cursor() as cur:
            for r in rows:
                cur.execute(f"insert ignore into call_carrier_attribution ({cols}) values ({marks})",
                            [r.get(c) for c in ATTRIBUTION_COLS])
                written += 1 if cur.rowcount == 1 else 0
        return written, len(rows) - written
    except Exception as exc:
        print(f"  [carrier attribution not written, mediation unaffected]: {exc}")
        return 0, 0
