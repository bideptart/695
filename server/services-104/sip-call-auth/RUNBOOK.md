# SIP call auth on 695: rollout runbook (MCM_SIP_CALL_AUTH_V1)

Kit: `server/services-104/apply-sip-call-auth.sh` plus this folder. Run it as root on 45.58.113.194.

## The problem (checked read-only on 16 Oct 2026)

- Every user INVITE goes Kamailio (`/etc/kamailio/main.cfg`, which is the file systemd loads through `/etc/default/kamailio`, not `kamailio.cfg`) to FreeSWITCH profile `internal` (127.0.0.1:5066).
- That profile has `auth-calls=true` but also `apply-inbound-acl=sipcore`, and `sipcore` allows 127.0.0.1. FreeSWITCH logs `IP 127.0.0.1 Approved by acl "sipcore[]". Access Granted.` for all 311 calls in its current log. No call has ever been challenged.
- Kamailio keeps no registrations. It does not call `save("location")`. It adds `add_path()` and a contact alias and relays REGISTER to FreeSWITCH, which is the only registrar. So Kamailio cannot tell whether a source is registered.
- Lab baseline result: an INVITE with no password, a wrong password, made-up credentials, or the password of a SUSPENDED person all got **200 OK**. The only requirement was a From of `<ext>@<company-id>.mycountrymobile.com`.

## Design

| Option | Verdict |
|---|---|
| A. Kamailio digest (`auth_db`) | Rejected. The passwords live in remote MySQL behind per-company logic: `users.password`, desk phones in `sip_devices`, and the person-state refusal in `directory_service.py`. Kamailio would need a copy of that logic (a SQL view or http_client) and so a second source of truth. |
| B. FreeSWITCH challenges | **Chosen for the interim.** One ACL list, applied with `reloadacl` and `sofia profile internal rescan`. Nothing restarts, and calls and registrations stay up. The password check reuses exactly the directory code REGISTER already uses. |
| C. "Registered source" htable in Kamailio | Rejected. It needs a new htable fed from REGISTER 200s. It is lost on every Kamailio restart, after which UDP desk phones are refused for up to their full registration expiry. It breaks on NAT rebinding and TCP reconnects, and it proves nothing more than "same IP as a registered phone". |
| B + Kamailio edge checks | **Chosen as the proper fix.** FreeSWITCH checks the password. Kamailio checks that the password belongs to the caller in From, and logs refused credentials with the real source IP. |

Lab finding that changed the plan: with B alone, an authenticated call takes the directory user's `user_context=default`, so the call runs in context `default`, not `internal`. The live dialplan accepts `default`. But `esl-manager` (`CallController.ts` `isInternalExtensionCreate`) and `cdr-ingest.py` (extension-to-extension merge and missed-call logic) test for `context == "internal"`. So the interim also patches `fs-directory-manager`: for an INVITE challenge only, it publishes `user_context=internal` and nothing else. With that, an authenticated call carries the same variables as today's unauthenticated call. REGISTER and `user_call` answers are byte-for-byte unchanged.

Lab finding for the proper fix: FreeSWITCH accepts a valid login of company B while From says company A (lab T8). The dialplan takes the company from `X-Domain`, which is the From domain. So someone who knows a password in one company could place calls as another company. Only the Kamailio binding (enforce mode) closes this.

## What each mode changes

**interim**: no Kamailio restart and no FreeSWITCH restart.
1. `/opt/fs-directory-manager/directory_service.py`: INVITE-only answer. Then `pm2 restart fs-directory-manager`, about 1 to 2 s during which REGISTERs may fail once and retry.
2. `/etc/freeswitch/autoload_configs/acl.conf.xml`: new list `mcm_users_digest`, default deny.
3. `/etc/freeswitch/autoload_configs/sofia.conf.xml`: profile `internal` switches to `apply-inbound-acl=mcm_users_digest`. Profiles `inbound` and `external-carrier` are not touched.

**proper**: interim, plus `/etc/kamailio/include/routing.cfg`. This needs a Kamailio restart.
- `route[MCM_CALLAUTH_BIND]` requires realm == From domain and the same extension before `_`, so `1000_web`, `1000_mobile` and `1000_p2` all count as From `1000*`. With `--bind log` a mismatch is only logged as `MCM_CALLAUTH identity mismatch`. With `--bind enforce` it gets `403 Credentials do not match caller`.
- A FreeSWITCH auth 403 on an INVITE is logged as `SIPAUTHFAIL from <real ip>`. A dialplan 403 is not, because it carries `Reason: Q.850`.
- A client-sent `X-Domain` header is removed before Kamailio appends its own.

## Window and order

1. `bash apply-sip-call-auth.sh check`. Nothing changes. It patches copies, runs `kamailio -c` on the copy, checks XML and `py_compile`, and shows the diffs.
2. Optional: `bash apply-sip-call-auth.sh lab`. This reruns the isolated docker lab (108 checks). It needs docker.
3. **Interim, any quiet moment**. The change is invisible to working phones.
   `bash apply-sip-call-auth.sh apply --mode interim`
   The script asks to confirm, backs up, installs, and then probes. Its own unauthenticated INVITE must get 407, or everything is restored automatically. The probe uses From/To `callauth-probe@callauth-probe.mycountrymobile.com`, a domain no company has, so it never rings anyone or reaches a carrier.
4. Watch for a day (see below).
5. **Proper, in a low-traffic window.** The Kamailio restart closes every WebSocket. Browsers re-register by themselves within seconds, but a browser that is mid-call loses that call's signalling (hold and hang-up). Registrations stay in FreeSWITCH, so UDP desk phones are unaffected.
   `bash apply-sip-call-auth.sh apply --mode proper --bind log`
6. After a day with zero `MCM_CALLAUTH identity mismatch` lines from real users:
   `bash apply-sip-call-auth.sh set-bind enforce` (another Kamailio restart)

## Who to watch, right after each step

| Who | What to do | Expected |
|---|---|---|
| Browser phone (JsSIP 3.13.8) | Reload the tab, place an outbound call and an extension call | Rings normally. One extra 407 round-trip, which is invisible. Lab T6/T17 pass with the real JsSIP. |
| Desk phones (none registered today) | Call from a provisioned handset | 407, then 200. Lab T10/T11 cover From `1000` with login `1000_p1`. |
| Mobile app (`_mobile` logins, none registered today) | Place a call | **UNKNOWN**: not tested. Any normal SIP stack answers 407. |
| Campaign agents / queue / park ring-back / transfers | One campaign call, a park plus ring-back, a blind and an attended transfer | Unchanged. These legs are placed by FreeSWITCH, not received by it. A transfer is an in-dialog REFER (`auth-all-packets=false`). An attended-transfer INVITE with Replaces from a phone is challenged like any INVITE. |
| Carriers (DIDWW, Telnyx, 46 Labs) | An inbound DID call | Unchanged. They use profile `inbound` and ACL `sipcore` (lab T5). |
| Calls to users | Call an extension from outside | Unchanged (lab T7/T7b: callee really answers). |
| Live calls view / CDRs | Check that an extension-to-extension call shows up as before | Context stays `internal` (lab: X-Lab-Ctx=internal). |

Commands to watch with:
```
journalctl -u kamailio -f | grep -E 'SIPAUTHFAIL|MCM_CALLAUTH'
docker exec mcm-freeswitch fs_cli -x 'sofia status profile internal' | grep -E 'CALLS-IN|FAILED-CALLS-IN'
pm2 logs fs-directory-manager --lines 50 | grep -iE 'refus|not found|error'
bash apply-sip-call-auth.sh status
```

## Rollback triggers

Roll back at once if any of these happens:
- A user with a working browser or phone cannot place calls after the change (407 loops, 403 with the right password).
- `FAILED-CALLS-IN` on profile `internal` climbs while the calls really are users'.
- An extension-to-extension call is missing from the live view or from CDRs.
- (proper) Kamailio does not come back, or browsers stay unregistered more than 2 minutes after the restart.

Rollback command (the stamp is printed by `apply` and kept in `/root/backups/sip-call-auth-<STAMP>.manifest`):
```
bash apply-sip-call-auth.sh restore <STAMP>
```
It puts back FreeSWITCH first and runs `reloadacl` and rescan, which stops the challenges within seconds. Then it puts back the directory (pm2 restart) and then Kamailio, restarting Kamailio only if its file changed. The lab proved this: in phase "restored" everything behaves exactly as in the baseline.

## Risk estimate

- Interim: **low**. Seven days of traffic had 99 user INVITEs, all from browsers (6 `_web` registrations, no desk phones and no app today). Real JsSIP is proven in the lab, and rollback is a rescan.
- Proper: **low to medium**. The only real cost is the Kamailio restart, which drops WebSockets. Enforce mode refuses a client whose From user differs from its login by more than the `_suffix`. Run `--bind log` first to catch that case.

## Not done / unproven

- Not tested in the lab: the mobile app's SIP stack, real Yealink/Poly firmware, and an attended transfer that uses INVITE/Replaces.
- The Kamailio restart's effect on a call in progress was not reproduced in the lab.
- SUBSCRIBE (BLF/presence) and out-of-dialog MESSAGE are not challenged. SUBSCRIBE would need `auth-subscriptions=true` and a desk-phone test. MESSAGE is dropped by Kamailio today anyway. An out-of-dialog NOTIFY without `Event: check-sync` is relayed by `route[CHECKSYNC]`. That is a separate finding.
- There is no fail2ban jail for `SIPAUTHFAIL` on this host (only sshd). The log lines exist, but nothing bans on them yet. If a jail is added, put 45.58.113.194 in `ignoreip`, because the kit's own probes come from there.
- `apply-kamailio-ws-lifecycle.sh` (on staging) edits `kamailio.cfg`, but the live service loads `main.cfg`. Its change 3 would have no effect.
