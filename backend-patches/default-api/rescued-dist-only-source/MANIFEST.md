# Manifest — every file rescued, with the md5 and mtime it had on 181

Read read-only from **181** (`104.194.8.181`, hostname `reliablesite`) on
**21 September 2026, 08:5x UTC**. Every md5 below was re-computed after the copy
landed on 215 and matched.

## `default-api-dist/` — compiled JavaScript with NO TypeScript source anywhere

| md5 | mtime on 181 | bytes | live path |
|---|---|---|---|
| `58ffc7c95e8f3e2951043565ec2ac7a5` | 2026-09-18 13:55:17 | 8757 | `/var/www/prod/default-api/dist/services/policyRegistry.js` |
| `d12f4840759aa6a2b1cb0a0bc7fb9423` | 2026-09-18 13:27:31 | 23161 | `/var/www/prod/default-api/dist/services/SitePolicyService.js` |
| `fcb30b59a55606d42a408736029d4c52` | 2026-09-18 09:56:07 | 3796 | `/var/www/prod/default-api/dist/services/sitePolicyEvent.js` |
| `489ae519119a16ec3947b4fb0b93e3d1` | 2026-09-18 10:25:39 | 2181 | `/var/www/prod/default-api/dist/services/SettingsHierarchyService.js` |
| `e06238327f75d76063d294954c2acd57` | 2026-09-18 13:27:35 | 10045 | `/var/www/prod/default-api/dist/controllers/SitePolicyController.js` |
| `fd86b9fcbca0558aee77ee66f2ad1b00` | 2026-09-14 14:10:45 | 24010 | `/var/www/prod/default-api/dist/helpers/companyRuleFlags.js` |

`companyRuleFlags.js` was added on **21 September 2026** and its md5 re-verified
against 181 the same day. It is required by `policyRegistry.js` at load time, so
without it `test-routing-options-contract.cjs` cannot load the real registry at
all. It is listed again in the section below because it also has TypeScript
source in `mcm-repos/default-api`; the copy here is the **deployed** file, which
is what the patcher is tested against.

## `fs-xml-api/` — Python with NO source repository at all

| md5 | mtime on 181 | bytes | live path |
|---|---|---|---|
| `390acb4386a1696ad8fb7ade24bd4449` | 2026-09-20 06:08:29 | 301621 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` |
| `579d22178995fde23f872509716896b3` | 2026-09-20 02:55:55 | 29133 | `/opt/fs-xml-api-1.2.5/queue_media.py` |
| `20bcd2f807c3da62316c4f1fe5f79dd7` | 2026-09-19 14:04:22 | 13287 | `/opt/fs-xml-api-1.2.5/person_endpoints.py` |
| `471d02d3e2ceee22a92e5c9e15571d09` | 2026-09-03 12:23:25 | 3476 | `/opt/fs-xml-api-1.2.5/channel_limit.py` |
| `aefb3527f038985256f7db062e009d9a` | 2026-09-09 11:18:56 | 5844 | `/opt/fs-xml-api-1.2.5/toll_fraud.py` |
| `0b5134d27acd149bc982298a1435f911` | 2026-09-14 14:44:44 | 3501 | `/opt/fs-xml-api-1.2.5/consent_notice.py` |
| `34bb76ad7db88ecd6fd70a6dae70ccfd` | 2026-09-10 17:24:34 | 6512 | `/opt/fs-xml-api-1.2.5/voicemail_inbox.py` |
| `d1f4389a94d4cb6d89b41640aee19323` | 2026-09-10 18:01:47 | 5408 | `/opt/fs-xml-api-1.2.5/call_waiting.py` |
| `aafd3de32f01c503d82d3ae384271c33` | 2026-09-09 15:09:03 | 11146 | `/opt/fs-xml-api-1.2.5/mwi.py` |
| `cccf5f5b0ceab43da9d0733cab22b4f7` | 2026-09-15 16:20:12 | 4988 | `/opt/fs-xml-api-1.2.5/campaign_connect.py` |

## Files in scope that DO have source — not rescued, but check them

| Live file | Source | Note |
|---|---|---|
| `dist/helpers/companyRuleFlags.js` (md5 `fd86b9fcbca0558aee77ee66f2ad1b00`, 14 Sep 14:10) | `mcm-repos/default-api` tracks `src/helpers/companyRuleFlags.ts` | source exists; drift not checked |
| `dist/routers/siteRoute.js` (md5 `628695f002cbc64388e27a6b0134f9f0`, 18 Sep 13:27) | `mcm-repos/default-api` tracks `src/routers/siteRoute.ts` | source exists, but the dist is **4 days newer** than the last commit on that repo's branch — drift is likely and is not established here |

## How this was taken

`md5sum` + `stat` on 181, then `tar cf -` over ssh into this directory. **No
file was written on 181 and nothing was restarted.** Re-verify at any time:

```
ssh mcm-api-new 'md5sum /opt/fs-xml-api-1.2.5/dialplan_service.py'
md5sum backend-patches/default-api/rescued-dist-only-source/fs-xml-api/dialplan_service.py
```
