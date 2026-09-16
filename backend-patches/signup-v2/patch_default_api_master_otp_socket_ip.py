#!/usr/bin/env python3
"""F3: master-OTP allow-list must not trust a spoofable client-IP header.

CommonHelper.getClientIp() prefers the request's CF-Connecting-IP /
X-Forwarded-For header. On the nginx-fronted path (port 443) nginx overwrites
those headers with the real client address, so the header is safe there. But
default-api listens on *:3000 and that port is reachable from the internet
(104 has no host firewall), so an attacker can hit /api/verify-otp and
/api/signup-on-trial directly on :3000 with a forged CF-Connecting-IP equal to
an allow-listed tester address and the master OTP (MASTER_OTP) is accepted -
proven 12 Sep 2026 (forged 8.8.8.8 -> rejected, forged 103.149.154.164 -> 200).

Fix: the master-OTP allow-list decision honours the forwarded IP ONLY when the
socket peer is the local reverse proxy (127.0.0.1 / ::1). For a direct hit the
socket peer is the caller's own address, so the forged header is ignored and
the caller's true (non-allow-listed) address is used -> master refused.
IPv6-mapped v4 (::ffff:) is stripped; real v6 socket addresses fall through
un-matched (allow-list is v4), which is correct - they are not allow-listed.

Anchored + idempotent. Backs up as .bak-masterotpip-<stamp>. Two identical
blocks (verify-otp + signup-on-trial), so every anchor count must be 2.

    python3 patch_default_api_master_otp_socket_ip.py            # dry run (prints md5, counts)
    python3 patch_default_api_master_otp_socket_ip.py --apply    # backup + write; then node --check + pm2 reload default-api
"""
import hashlib, os, shutil, sys, time

DIST = os.environ.get("DIST", "/var/www/prod/default-api/dist")
FILE = os.path.join(DIST, "controllers", "AuthController.js")

OLD_DECISION = '                const masterOtpIpAllowed = masterOtpAllowedIps.includes("*") || masterOtpAllowedIps.includes(normalizedClientIp);\n'
NEW_DECISION = (
    '                const masterOtpSocketIp = String((req && req.socket && req.socket.remoteAddress) || (req && req.connection && req.connection.remoteAddress) || "").trim().replace(/^::ffff:/, "");\n'
    '                const masterOtpSocketIsLocalProxy = masterOtpSocketIp === "127.0.0.1" || masterOtpSocketIp === "::1";\n'
    '                const trustedClientIp = masterOtpSocketIsLocalProxy ? normalizedClientIp : masterOtpSocketIp;\n'
    '                const masterOtpIpAllowed = masterOtpAllowedIps.includes("*") || masterOtpAllowedIps.includes(trustedClientIp);\n'
)
LOG_REJECT_OLD = 'rejected: correct code, ip not allowed ip=${normalizedClientIp} allowlist_size='
LOG_REJECT_NEW = 'rejected: correct code, ip not allowed ip=${trustedClientIp} allowlist_size='
LOG_BYPASS_OLD = 'device=${normalizedDeviceId} ip=${normalizedClientIp} env='
LOG_BYPASS_NEW = 'device=${normalizedDeviceId} ip=${trustedClientIp} env='

EDITS = [
    (OLD_DECISION, NEW_DECISION, 2),
    (LOG_REJECT_OLD, LOG_REJECT_NEW, 2),
    (LOG_BYPASS_OLD, LOG_BYPASS_NEW, 2),
]


def main():
    apply = "--apply" in sys.argv
    src = open(FILE).read()
    print(FILE, "(md5 %s)" % hashlib.md5(src.encode()).hexdigest())
    if "masterOtpSocketIsLocalProxy" in src:
        print("already patched"); return
    for old, _new, n in EDITS:
        c = src.count(old)
        if c != n:
            raise SystemExit("anchor found %d times (expected %d): %r" % (c, n, old[:70]))
    for old, new, _n in EDITS:
        src = src.replace(old, new)
    if not apply:
        print("dry run OK - anchors matched; re-run with --apply"); return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    bak = FILE + ".bak-masterotpip-" + stamp
    shutil.copy2(FILE, bak)
    open(FILE, "w").write(src)
    print("patched; backup", bak)


if __name__ == "__main__":
    main()
