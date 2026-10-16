# DIDWW trunk plan for 695 (document only, not applied)

**Status:** owner decision of 15 Oct 2026: **keep it as it is for now.** Nothing in this
document has been applied. It is the runbook for when the owner says go.

Read-only facts, checked 15 Oct 2026 on 695 (45.58.113.194) and with read-only `GET`
calls to the DIDWW API:

- 695's `DIDWW_VOICE_TRUNK` (default-api `.env`) starts `30842888`. That is the DIDWW trunk
  named **"unified"**, which points at **104.131.68.96** (Unified's server).
- Every number 695 buys is bound to that trunk (`dist/helpers/didHelper.js`, `addTrunk` /
  `bindPurchasedDidToTrunk`). So inbound calls to 695 customers' numbers are delivered to
  Unified's server, not to 695. This is the most likely root cause of "no inbound phone-network
  calls ever reach 695".
- 695's own trunk **"695"** (id starts `c3402737`) points at 45.58.113.194:5060 UDP, codecs
  9, 10, 8, 7, 6, CLI format e164. It holds **0** numbers.
- 695 is ready to receive on that trunk:
  - Kamailio listens on 5060 UDP/TCP, and the firewall (ufw) allows 5060.
  - The Kamailio carrier allowlist (group 1) holds the DIDWW points of presence (Frankfurt,
    Hong Kong, Los Angeles, Miami, New York, Singapore, out.didww.com) and Telnyx.
  - The dialplan has inbound DID routes (`dialplan_service.py` ~L5803 onwards).
  - Not proven with a real call.
- The DIDWW account is shared with Unified (same API key fingerprint). Sharing DIDWW is
  allowed by the owner's policy, but each platform must use its own trunks and number stock.

## 695's live numbers and where they terminate today (last 4 digits only)

695's database holds 47 live numbers (`did_numbers`, not deleted): 46 type F, 1 type P, all
assigned to a company.

| DIDWW trunk today | Count | Numbers (last 4) |
|---|---|---|
| "unified" (30842888…, → 104.131.68.96) | 39 | 0190 0295 1186 1273 1343 1617 2027 2460 3029 3420 3687 3935 4131 4947 5893 6067 6073 6213 6248 6340 6635 6880 7058 7181 7206 7318 7322 7512 8021 8059 8292 8724 9065 9124 9243 9524 9548 9762 9980 |
| "captain" (24ce1598…, → 167.71.242.252) | 5 | 2026 2209 2767 7846 9285 |
| Not on this DIDWW account | 3 | 1139 1285 9495 (type P) |

**Move to the "695" trunk:** the 39 on "unified". The 5 on "captain" need an owner decision:
captain is another platform's all-in-one server. The 3 not found need checking: released,
ported, or held on another account.

**Before moving anything,** Unified's team must confirm that **none of these numbers is
assigned to a Unified customer** in Unified's own database. The 695 database was seeded from
Unified's, so a number can appear in both. Moving a number that Unified still serves would cut
off a Unified customer.

## Runbook (for when the owner says go)

Tier: T2 (env change plus a restart) for steps 1-2, in a change window. Step 3 is a
third-party account change, so T3 (owner only).

### 0. Before
- Change window: live calls 0 (two checks, 2 minutes apart); no Progressive or Predictive
  dialling; outside 09:00-19:00 IST on a weekday; no other platform mid-change.
- Fresh backup with a restore proven within the hour. The `.env` change below needs no
  database change, but the rule applies to the window.
- Read the full id of the "695" trunk without printing the key: `GET voice_in_trunks`
  filtered on name `695`, with `DID_WW_KEY` from default-api's `.env`.

### 1. Point new purchases at the 695 trunk
```bash
cp -a /var/www/prod/default-api/.env /var/www/prod/default-api/.env.bak-didww-$(date -u +%Y%m%dT%H%M%SZ)
# edit DIDWW_VOICE_TRUNK=<full id of the "695" trunk>   (one line; no other change)
grep -c '^DIDWW_VOICE_TRUNK=' /var/www/prod/default-api/.env   # must print 1
```
Leave `DIDWW_VOICE_TRUNK_WHOLESALE` and `DIDWW_SMS_TRUNK_WHOLESALE` alone. They belong to the
wholesale-api path (register row S10) and get their own decision.

### 2. Restart default-api
```bash
pm2 restart default-api
pm2 status default-api        # online, restarts +1 only
```
Smoke checks:
- `POST /api/user/list` with no token returns 401.
- The portal signs in.
- The Numbers page lists numbers.
- The nginx error rate stays normal.
- No new `DIDWW_VOICE_TRUNK is not configured` lines in the log.

Effect: only numbers bought **after** this point are bound to the 695 trunk. Existing
numbers do not move.

### 3. Move the existing numbers (owner, in the DIDWW portal or by API)
For each number in the table above (after Unified's confirmation), set its voice trunk to
"695". Then test one number: call it from a mobile phone. Kamailio should log an INVITE from
a DIDWW address, the dialplan should route it to the assigned user, the user's browser should
ring, and a `call_history` row should appear.

### Rollback
- Step 1-2: restore the `.env` backup, then `pm2 restart default-api`.
- Step 3: set each moved number's trunk back to "unified" in DIDWW.
- Rollback trigger: any 5xx increase, failed sign-in, Numbers page error, or an inbound test
  call that does not reach 695 after a move. In that last case, move that number back.

### Related
- Register rows C16 (DIDWW account), C18 (this trunk) and S10 (wholesale-api calls) in
  `docs/SHARED-CONFIG-REGISTER.md`.
- Optional later: a 695-only DIDWW API key on the same account.
