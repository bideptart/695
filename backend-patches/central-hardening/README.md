# Central hardening, 18 September 2026

Canonical source remains `/home/ucaas/mycountrymobile-web` on server 215.

## Deployed backend changes

- Registry v2 enforces declared policy scopes. Office role nodes cannot supply a
  role or lock, and company role templates remain lock-only. No role assignments
  or customer setting rows are rewritten.
- Effective-policy responses expose only the shareable voicemail-to-text setting,
  not private PINs, hashes or mailbox credentials. Internal resolution is unchanged.
- Audit middleware and direct service writes recursively redact sensitive fields,
  including JSON-encoded objects. Historical audit changes are also redacted at
  read time; stored history is not rewritten.
- Propagation connections require a dispatcher heartbeat no older than 300 seconds.
  Historical receipts remain delivery evidence, not current-health evidence.
- AI is explicitly deferred and does not fail a completed non-AI delivery batch.
  Acknowledgement is expressly not proof that a live runtime used a policy.

## Verification and deployment

- Targeted strict TypeScript check for pure policy/health modules passed.
- 16 policy tests, 7 service integration tests, 5 redaction tests and 6 propagation
  source checks passed (34 total). This is not a clean full-application build claim.
- Installer checked all six existing live file hashes before replacing anything,
  required all three new paths to be absent, and backed up the exact preimages.
- Installed at approximately 10:25 UTC on 18 September 2026. Only `default-api`
  restarted. Backup: `/var/backups/unified-central-hardening-2026-09-18T10-25-39-517Z`.
- Seven integration tests passed against installed artifacts. Read-only checks
  resolved policies in three tenant samples and denied cross-tenant user lookup.
- Four non-AI consumer health endpoints passed. Live dispatcher registrations were
  fresh. One sampled tenant had 6 acknowledged changes and zero pending/failed/gaps.
- Public catalogue and voicemail adoption POST routes returned 401 without auth.
  This is authentication rejection evidence, not a signed-in browser success test.
- PM2 `default-api` online, restart count 145, unstable restarts 0 after verification.
- Google comparison `Lifecycle Audit` rows 25–27 updated and visually checked.

### Follow-up at 10:40 UTC

Absent company/office/user roots are no longer reported as configured values.
The additional regression raises the policy suite to 17 and the combined targeted
suite to 35 tests. A one-file hash-guarded deployment installed the correction;
backup: `/var/backups/unified-central-hardening-2026-09-18T10-40-20-091Z`.
Read-only three-tenant/privacy/isolation and propagation checks passed again.
PM2 restart count became 146. The earlier first-release counts above are retained
as the historical deployment record, not the final suite total.

## Remaining work

These sections remain Partial. Full policy schema/default validation, adoption by
every non-AI reader/writer, runtime expected/applied-version probes, repair controls,
SLO alerts, comprehensive transactional before/after audit coverage and a correlated
financial ledger are not completed by this release. Existing dashboard wording has
not been redeployed; frontend work must be isolated from unrelated dirty changes.

`build.sh` creates a narrow reproducible bundle. Two helper copies in that bundle
support tests only; `install.cjs` installs only the nine paths in `expected-live.json`.
The install manifest is intentionally single-use: it rejects drift/reinstallation.
