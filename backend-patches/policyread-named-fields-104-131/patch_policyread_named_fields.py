#!/usr/bin/env python3
"""Company rules are read again on every signed-in request (MCM_POLICYREAD_V1, re-cut for 104.131.68.96).

AuthMiddleware's session idle check asks CompanyPolicyService for the company's rules with
Object.assign({}, user) - but `user` is a Sequelize row, whose uuid and role are prototype
getters, so the spread carries neither. tenant-api's TenantAuthMiddleware refuses the call
(400 "Tenant and User headers are required") and the service falls back to "no rules". On
25 Sep that happened 2,927 times for 12 companies between 10:35 and 13:00 UTC, one failed
tenant-api round trip on nearly every request. The old host fixed this on 11-15 Sep by
passing named fields; the fix did not come across to this host. Same fix, re-cut here.

Usage: <dist dir> --check | <dist dir>   (backup: *.bak-MCM_POLICYREAD_V1-<stamp>)"""
import sys, os, shutil, time, hashlib
d = sys.argv[1]; CHECK = "--check" in sys.argv[2:]
TAG = "MCM_POLICYREAD_V1"; REL = "middlewares/AuthMiddleware.js"; WANT = "f7bdccd3991439b29ca94a8a9e865375"
OLD = '.idleSecondsFor(Object.assign(Object.assign({}, user), { db_name: user.company.db_name, company_uuid: user.company_uuid || user.company.uuid }));'
NEW = ('.idleSecondsFor(/*MCM_POLICYREAD_V1 named fields, not a spread: `user` is a Sequelize row whose uuid/role are prototype getters, so the spread carried neither and tenant-api refused every read (re-applied on 104.131.68.96, 25 Sep 2026) */'
       '{ uuid: user.uuid, role: user.role, company_uuid: user.company_uuid || user.company.uuid, db_name: user.company.db_name, extension: user.extension, caller_id: user.caller_id, first_name: user.first_name, last_name: user.last_name });')
p = os.path.join(d, REL); b = open(p, "rb").read(); s = b.decode()
if TAG in s: print(f"  {REL}: already patched"); sys.exit(0)
if hashlib.md5(b).hexdigest() != WANT: print(f"NOT SAFE: {REL} md5 {hashlib.md5(b).hexdigest()} is not the measured {WANT}"); sys.exit(1)
if s.count(OLD) != 1: print(f"NOT SAFE: anchor found {s.count(OLD)} times"); sys.exit(1)
if CHECK: print(f"  {REL}: md5 matches, anchor found once\n--check: nothing written"); sys.exit(0)
stamp = time.strftime("%Y%m%d-%H%M%S"); shutil.copy2(p, p + f".bak-{TAG}-{stamp}")
open(p, "w").write(s.replace(OLD, NEW)); print(f"  patched {REL} (backup .bak-{TAG}-{stamp})")
