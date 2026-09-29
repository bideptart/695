# Rescued: SMPP gateway, SMS compliance and RCS compliance (default-api, compiled JS)

Found on 2026-09-25 only as loose files in `/home/ucaas/inbox-feature` on the web box
(134.119.214.215) - not in any git repository, so with no backup anywhere. Copied here byte for
byte (`MD5SUMS.source` read there, `MD5SUMS` read here, identical). File mtimes on the web box:
23 Sep 2026 07:29 UTC.

These are default-api **dist** files (compiled JS), laid out as under
`/var/www/prod/default-api/dist/`: `routers/Admin/`, `controllers/Admin/`, `services/`.
The super-admin portal's SMPP Gateways screen calls `admin/smpp-gateway/{list,create,update,
delete,status,test}`, which these serve.

**Not on the new backend (104.131.68.96) at the time of this rescue** - none of the seven files
is there, so the portal's SMPP screen would have no API behind it. Redeploying needs the files
copied into the dist AND the routers mounted in the admin router; read how the old host mounted
them before doing so, and dry-run first. No `.env` or credential file was in the folder.
