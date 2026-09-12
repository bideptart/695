# The message waiting light

Built and proved live on 9 September 2026. Before this, the lamp on every desk
phone was dark: a handset asked the switch about its mailbox, the switch
accepted the question and answered with an empty body, and nothing on the
platform ever published a count.

## What runs where

| File | Where it lives | What it does |
|---|---|---|
| `mwi.py` | `/opt/fs-xml-api-1.2.5/` | counting, addressing, and the push over the event socket |
| `mwi_unit_test.py` | same | 30 tests, no database and no switch |
| `mwi_sweep_test.py` | same | 12 tests over the router's decisions |
| watcher block in `dialplan_service.py` | same | two threads: the sweep, and the listener that answers a phone asking |
| the migration | `default-api/migrations/tenant/` | adds `call_history.vm_target_extension` |
| `mwi_watch.py` | anywhere | a software handset, for proving the light by hand |

## Three things that are easy to get wrong

**A handset subscribes as its login, not its extension.** The phone on
extension 2002 held three subscriptions and every one named `2002_p1`. An
event addressed to `sip:2002@domain` reaches nothing at all, so the push goes
to every login of the extension as well as the bare extension.

**FreeSWITCH remembers no mailbox state.** A fresh subscription is answered
with an empty NOTIFY, so a phone that reboots would stay dark forever. It does
raise a `MESSAGE_QUERY` event on every subscribe, with the address
URL-encoded, and the listener answers that. This is the same hook
`mod_voicemail` uses; that module is not loaded here.

**`is_voicemail` is a tinyint.** Comparing it to `'Y'` matches every ordinary
call, because MySQL reads `'Y'` as 0. That mistake made 282 normal calls look
like unread messages while this was being written.

## Why a sweep instead of a hook where the message is recorded

There are three ways into voicemail here - two dialplan routes and the queue
script - and a hook would have to be added to each and to the next one. The
message also reaches the database seconds *after* the caller hangs up, so a
hook at recording time counts one message too few. And a light that turns on
and never off is worse than no light: only something that re-checks can put
the lamp out when the message is read. One grouped query per company every 20
seconds does all three. A company that cannot be read returns nothing rather
than zero, so a database problem never darkens a phone.

## Making the phones ask

Every vendor ships the mailbox subscription switched off, so the switch was
publishing to nobody. All four templates now carry the key.

| Vendor | Key | Note |
|---|---|---|
| Yealink | `account.1.subscribe_mwi = 1` | with `subscribe_mwi_to_vm = 0`, so it asks about its own account |
| Poly | `msg.mwi.1.subscribe` | NULL means the phone never asks; `callBackMode` is the Messages key, not the subscription |
| Cisco | `Voice_Mail_Server_1_`, `Mailbox_ID_1_`, `Voice_Mail_Enable_1_` | the server is the tenant domain, never the proxy |
| Grandstream | `P99 = 1` | "SUBSCRIBE for MWI", default 0 on every model of both series |

Two traps in the Cisco documentation are deliberately avoided.
`Message_Waiting_1_` is the lamp's own state, kept in the phone's long-term
memory, so writing it on every resync would pin the light on for good.
`CFWD_Notify_Serv_1_` subscribes to missed-call-summary, which most switches
answer with "489 Bad Event".

SPA9xx is the one case documentation cannot settle: the vendor documents no
subscribe switch for that generation and describes its lamp as toggled by a
message from the proxy. Watch for `4061_p1` in the switch's
`sip_subscriptions` after its next hourly resync.

## Listening from the phone

Dial `*97`, or press Message on a provisioned handset, and the switch says how
many new messages are waiting and plays them. `voicemail_inbox.py` builds the
whole call; there is no script on the switch and no API involved, because the
recordings are already files the switch can see and `vm_target_extension` can
finally say whose they are.

The switch's own menu, `read-voicemail.lua`, is left alone. It has never been
able to run: it builds its URL from a variable that is defined nowhere on the
box, reads prompts from a directory that does not exist inside the container,
and asks for messages by COMPANY, so it would have played every colleague's
messages to whoever dialled in.

One honest limitation: a message is marked read when the menu is built, not as
each one finishes playing. Doing it at the right moment would need the switch
to call back per message, and the modules for that are not loaded. Hanging up
halfway therefore counts the rest as read. Nothing is ever deleted, and they
are all still in the web app.

## The trap that broke every call from a desk phone

A handset set to "SRTP optional" - which is what all four vendor templates ask
for over TLS - offers its encryption keys inside a plain `RTP/AVP` media line.
RFC 3711 does not allow that, and FreeSWITCH refused the whole call with `488
Not Acceptable Here`. The symptom was baffling: the message light worked
perfectly and every call the phone made came back rejected.

Permitting that offer on the switch is only half of it, and on its own it is
not a fix. In `vars.xml`:

    rtp_allow_crypto_in_avp=true

All it buys is a different failure. FreeSWITCH then sets up the encryption,
answers 200 OK, and puts `m=audio 0 RTP/AVP 19` in that answer - media
switched off. The handset rings off about a third of a second later. To the
person holding it that is still "call rejected", and the switch log looks
healthy right down to "Activating audio Secure RTP SEND/RECV". Only the answer
SDP gives it away, so capture it with `sofia profile internal siptrace on`.

The real fix is to REQUIRE encryption on the handset, so it offers `RTP/SAVP`
instead of smuggling keys into a plain line. The same switch then answers with
a real port and a real codec.

| Vendor | Key | Value |
|---|---|---|
| Yealink | `account.1.srtp_encryption` | `2`, not `1` |
| Poly | `sec.srtp.require` | `1` |
| Cisco | `Secure_Call_Option_1_` | `Required` |
| Grandstream | `P183` | `2` |

Three scripts reproduce the whole story: `crypto_avp_test.py` shows the 488,
`yealink_exact_test.py` sends the handset's exact offer and draws the
`m=audio 0` answer, and `savp_test.py` sends a proper encrypted offer and gets
a working call.

## Still open

The web app ignores the notification, so there is no badge in the browser.
