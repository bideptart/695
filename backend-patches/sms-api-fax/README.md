# sms-api fax module — recovered from the running bundle

**The fax feature exists in no source repository.** Both copies of the sms-api
source — `/root/code-garage-ucaas/mcm-repos/sms-api` (60 files) and
`/root/UCAAS/mcm-repos/sms-api` (62 files) — contain **zero** occurrences of
"fax". The live bundle contains a complete, working fax module.

> ⚠️ **Rebuilding sms-api from source deletes fax from production.**
> Same trap as campaign-api. Do not `npm run build` / redeploy sms-api from
> either repo until the modules below are merged back into it.

Recovered 16 Sep 2026 from the live bundle
`/var/www/prod/sms-api/dist/src/index.js` (md5 `5f426036`, built 13 Aug 2026)
on 104.194.8.181.

## What is here

`recovered/src/` — the seven modules, extracted from the webpack eval bundle and
saved at their original paths:

| file | size | what it does |
|---|---|---|
| `controllers/FaxController.js` | 4.1 KB | `sendFaxByTelnyx`, `faxList`, `faxToNumberList`, `handleFaxWebhook` |
| `repositories/FaxRepository.js` | 28.7 KB | the real work: Telnyx send, tenant-DB history, rating, webhook handling |
| `models/FaxHistoryModel.js` | 2.5 KB | `fax_histories` (Mongo, per tenant) |
| `models/FaxLogHistoryModel.js` | 1.1 KB | `fax_log_histories` |
| `models/FaxContactHistoryModel.js` | 1.7 KB | `fax_contact_histories` |
| `schemas/Fax.js` | 4.3 KB | `faxValidation`, `faxListSchema` |
| `routes/api.js` | 8.4 KB | the whole route table; the four fax routes are at the `${this.path}/fax/*` lines |

`recovered/sms-api.index.js.asbuilt` — the entire bundle as it ran on 16 Sep, so
the recovery can be redone or diffed if any extraction is questioned.

**These are compiled JavaScript, not the original TypeScript.** Types and
comments are gone; structure, names, and control flow are intact and readable.
Treat them as a faithful record of the behaviour to re-author from, not as a
drop-in `src/`.

## The four routes this restores

    POST ${path}/fax/send             -> FaxController.sendFaxByTelnyx
    POST ${path}/fax/list             -> FaxController.faxList
    POST ${path}/fax/to-number-list   -> FaxController.faxToNumberList
    POST ${path}/fax/webhook/inbound  -> FaxController.handleFaxWebhook

`this.path` is `/api/v1`, so the live URLs are `/api/v1/fax/*` on the sms-api
port (`SMS_PORT`, 3004). default-api reaches them through
`SmsApiService.callSmsApi("fax/send", ...)`, which builds
`http://localhost:${SMS_PORT}/api/v1/${endpoint}`.

**Testing note:** probing `http://127.0.0.1:3004/fax/list` returns 404 and looks
like the feature is missing. It is not — the `/api/v1` prefix is required. With
it the routes answer 422 (validation), which is the proof they are mounted.

## How the recovery was done

`bundle.py` (the same helper used for the campaign-api and contact-api patches)
splits the webpack eval bundle by module key and decodes each one:

    python3 -c "import bundle as B; s=open('index.js').read(); \
      a,b = B.module_span(s, './src/repositories/FaxRepository.ts'); \
      print(B.decode(s[a:b]))"

## What still needs doing

1. Merge these modules back into the sms-api source repo so a rebuild is safe.
   Until that happens the warning at the top stands.
2. MMS lives in the same bundle (`mediaUrl` / `media_url` handling) and carries
   the same risk — it was not audited here.
