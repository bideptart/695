# PBX test plan — 22 September 2026

For the owner and testers. Every scenario has steps, the expected result, and where to
look afterwards. Record the **UTC time**, the extensions and numbers used, and PASS/FAIL,
so the switch logs on 104.194.8.181 can be matched to each test.

## Before you start

| Fact | State on 22 Sep, 06:30 UTC |
|---|---|
| Website | `12131280` (deployed 06:28). It does **not** contain the in-call fixes `9b943e6c`/`41bb55c7`/`99ce0624` — transfer status, Add-then-Merge, "With …" on conference rows are OFF until redeployed. |
| Switch transfer fix (outside caller → person via loopback) | Installed 21 Sep 12:59. Ran once (22 Sep 05:10, target offline → voicemail, correct). Unproven with a signed-in agent. |
| Call-history fix (merged call keeps the dialled number) | NOT installed. Conference rows show the host's own extension. |
| Conference per-person mute/hold on the switch (esl-manager) | NOT installed. Removing a person may work; per-person mute/hold may not. |
| Inbound capacity | 5 simultaneous inbound calls on the DIDWW group. A 6th hears busy. |

You need: two test people signed in on the browser phone (call them **A** and **B**, e.g. 1000 and 8706),
one person signed **out** (**C**), a US mobile, an Indian mobile, and one company US number that
points at A, one at an IVR menu, one at a queue.

Sections: 1 Basic calls · 2 Rules · 3 In-call controls · 4 Transfer · 5 Merge · 6 Recording ·
7 Voicemail · 8 IVR · 9 Queues · 10 Call list · 11 Capacity & blocking · 12 Campaign

---

## 1. Basic calls

| # | Test | Steps | Expected |
|---|---|---|---|
| 1.1 | Extension to extension | A dials B's extension | B rings within 2 s, A hears ringback, audio both ways, hang-up from either side ends it cleanly |
| 1.2 | Extension to extension, B signed out | A dials C | A hears C's voicemail greeting after the ring time (default 15 s), can leave a message |
| 1.3 | Extension to desk phone | A dials an extension with a handset | Browser and handset ring together; answering one stops the other |
| 1.4 | Outbound to a US mobile | A dials +1… | Mobile rings; caller ID shown is the company's number (or A's own caller ID if set); audio both ways |
| 1.5 | Outbound to an Indian mobile | A dials +91… | If Company › Calling permissions allows international: rings. If not: A hears "call cannot be completed" and the call log shows it blocked |
| 1.6 | Inbound from a US mobile to a number pointing at A | Call the company number | A's browser rings, screen shows the caller's number (and name if a saved contact); answer, audio both ways |
| 1.7 | Inbound from an Indian mobile | Same | Same as 1.6; the +91 number shows with the Indian flag |
| 1.8 | Missed inbound | Don't answer 1.6 | After the ring time the caller reaches A's voicemail; the call shows under Phone › Missed |
| 1.9 | Caller ID name | Save the US mobile as a contact, repeat 1.6 | The contact's name shows while ringing and in the call list |
| 1.10 | On-net call | A dials another company's number that is hosted on this platform | It rings that company's route (no carrier hop); log says "on-net call, staying inside the platform" |
| 1.11 | Wrong extension | A dials 9999 (not assigned) | A hears "cannot be completed"; no hang or dead air |

## 2. Person and company rules

| # | Test | Steps | Expected |
|---|---|---|---|
| 2.1 | Do not disturb | A turns DND on; B dials A | A does not ring; caller goes to A's voicemail (or A's DND rule) |
| 2.2 | Forward all | A sets Forward all → US mobile; call A's number | The mobile rings, not A's browser |
| 2.3 | Busy | A is on a call; B dials A | B gets A's busy rule (voicemail by default), not endless ringing |
| 2.4 | Ring time | Set A's ring time to 10 s; call A, don't answer | Voicemail after ~10 s |
| 2.5 | Business hours closed | Set company hours so now is "closed"; call the IVR number | The closed-hours destination answers (closed greeting / voicemail), not the open menu |
| 2.6 | Holiday | Add today as a holiday; repeat 2.5 | Holiday routing applies |
| 2.7 | Blocked number | Add the Indian mobile to Blocked; call in from it | Call is refused; call list shows it as blocked, not missed |
| 2.8 | Off duty agent | B goes Off duty; call the queue | B is not offered the call |

## 3. In-call controls (Interactions › Phone)

| # | Test | Steps | Expected |
|---|---|---|---|
| 3.1 | Mute | During 1.4 press Mute | Far end hears nothing; unmute restores |
| 3.2 | Hold | Press Hold | Far end hears hold music; resume restores audio |
| 3.3 | Keypad / DTMF | Call an IVR (e.g. your own menu) and press keys | The menu reacts to each key |
| 3.4 | Speaker / device | Toggle speaker | Audio moves to the chosen device |
| 3.5 | Park | Press More › Park (dials *70) | Announced slot (71–79); caller hears hold music |
| 3.6 | Pick up a parked call | B dials *71 (or announced slot) | B is connected to the parked caller |
| 3.7 | Second incoming call while on a call | While A is on 1.4, call A from B | A sees a second call; can answer (first goes on hold) or decline |
| 3.8 | Switch between calls | With two calls, click the other in the strip | Active call swaps; the other is on hold |

## 4. Transfer

| # | Test | Steps | Expected |
|---|---|---|---|
| 4.1 | Transfer now, inside caller | B calls A; A: Transfer › B2 (another signed-in agent) › Transfer now | B2 rings and can answer; A drops out |
| 4.2 | **Transfer now, outside caller** (the fix installed 21 Sep) | US mobile calls A; A: Transfer › B › Transfer now | **B's phone rings** and B can talk to the mobile. Switch log: "transfer of an outside caller, via loopback". This was going to voicemail before |
| 4.3 | Transfer now to an offline person (control) | Same, target C | Caller reaches C's voicemail — expected; the screen (once redeployed) says "offline, will go to voicemail" |
| 4.4 | Ask first, complete | US mobile calls A; A: Transfer › B › Ask first; A speaks to B; press Complete | Caller was on hold with music; now caller and B are connected; A drops out |
| 4.5 | Ask first, cancel | As 4.4, press Cancel / go back | B's leg ends; A is back with the caller |
| 4.6 | Ask first, to voicemail | As 4.4, press To voicemail | Caller lands in B's voicemail; A drops out |
| 4.7 | Transfer to voicemail directly | Transfer › B › To voicemail (dials *99+ext) | Caller hears B's greeting immediately |
| 4.8 | Transfer to a department | Transfer › a department | Its members ring per the department's ring strategy |
| 4.9 | Transfer to a queue | Transfer › a queue | Caller enters the queue (hold music, position announcement if on) |
| 4.10 | Transfer to a menu | Transfer › an IVR | Caller hears the menu |
| 4.11 | Transfer to an outside US number | Transfer › type +1… | Allowed only if Calling permissions › transfers › allow external is ON; otherwise refused with a reason |
| 4.12 | Transfer to an Indian number | Transfer › +91… | Needs allow external AND allow international; otherwise refused |
| 4.13 | Transfer a call you dialled to an outside number | A dials US mobile, then Transfer › another outside number | Needs the third rule (allow outbound call external). If the switch patch for it isn't installed, it follows 4.11 |
| 4.14 | Transfer keeps the recording | Recording on; do 4.2 | Recordings tab shows the whole call (recording follows the transfer) |
| 4.15 | Call list after a transfer | Open Phone › Calls | The call shows once for A (transferred) and once for B (received), with the caller's name/number, not "Not in contacts" if saved |

## 5. Merge / conference

| # | Test | Steps | Expected (with in-call fixes redeployed) |
|---|---|---|---|
| 5.1 | Add a person (consult first) | A on a call with the US mobile; Add › B | B rings; caller on hold; when B answers, A talks to B privately; **nothing merges until A presses "Merge into one call"** |
| 5.2 | Merge | Press Merge into one call | All three hear each other; the participant list shows "3 of 20" with names |
| 5.3 | Host sees who is on the call | Look at the participant list | Every party listed with name/number; the count is right |
| 5.4 | Remove one person | Press Remove next to B | B is dropped; A and the mobile stay connected |
| 5.5 | Mute one person | Press Mute next to B | B is muted for everyone (may NOT work until the esl-manager patch is installed — record the result) |
| 5.6 | Add a fourth person to a conference | Add › C2 | C2 rings and joins directly (already a conference) |
| 5.7 | Host hangs up | A hangs up | Note what happens: do B and the mobile stay connected? (Genesys: yes.) Record the result |
| 5.8 | Merge two separate calls | A has two calls (3.7); press Merge | Both calls become one conference |
| 5.9 | Call list after a merge | Open Phone › Calls | One "Conference call" row saying "With <names>", and each other leg tagged "Merged call". Until the call-history fix is installed the host's dialled number is missing |
| 5.10 | Recording of a conference | Recording on; do 5.2 | The recording contains all parties |

## 6. Recording

| # | Test | Steps | Expected |
|---|---|---|---|
| 6.1 | Company recording ON, inbound | Set Company › Policies recording on; do 1.6 | Call shows a Recorded badge; Recordings tab plays it; both sides audible |
| 6.2 | Company recording ON, outbound | Do 1.4 | Same |
| 6.3 | Recording OFF | Turn off; repeat | No badge, nothing in Recordings |
| 6.4 | Manual record | Recording off; during a call press More › Record this call | Recording exists from the moment pressed |
| 6.5 | Recording announcement | Turn on the announcement; call in | Caller hears the notice before A answers |
| 6.6 | Pause / resume (if the button exists) | Press Pause during card details, Resume after | The gap is silent / absent in the file |
| 6.7 | Who can play recordings | Sign in as a non-admin from another company | They cannot open this company's recordings |

## 7. Voicemail

| # | Test | Steps | Expected |
|---|---|---|---|
| 7.1 | Leave a voicemail from outside | Do 1.8 and leave a message | Message appears under Phone › Voicemails within a minute; playable; transcript if enabled |
| 7.2 | Voicemail light / badge | After 7.1 | A's phone shows unread voicemail |
| 7.3 | Listen by phone | A dials *97 | PIN asked (if set); messages play; marked read afterwards |
| 7.4 | Voicemail email | Check A's mailbox | Notification email from the platform (SendGrid) with the message |
| 7.5 | Greeting | A sets a custom greeting in Greetings; repeat 7.1 | Caller hears the custom greeting |
| 7.6 | Direct to voicemail | B dials *99 + A's extension | A's greeting immediately, no ring |
| 7.7 | Voicemail from a merged/transferred call | 4.6 | Message lands in B's box, not A's |

## 8. IVR menus

| # | Test | Steps | Expected |
|---|---|---|---|
| 8.1 | Menu greeting | Call the IVR number | The Menu recording chosen under Media plays (including one uploaded from Media Files) |
| 8.2 | Key → extension | Press the key mapped to A | A rings |
| 8.3 | Key → queue / department / voicemail / outside number | Press each mapped key | Each destination is reached |
| 8.4 | Invalid key | Press an unmapped key | "Invalid" message plays; menu repeats |
| 8.5 | Timeout | Press nothing | Timeout action runs (repeat / route) |
| 8.6 | Repeat | Press * | Menu greeting repeats |
| 8.7 | Menu hours | Set the menu's own hours to closed | Closed action runs |

## 9. Call queues

| # | Test | Steps | Expected |
|---|---|---|---|
| 9.1 | Queue call reaches an on-duty agent | B On duty; call the queue number | B rings; caller hears hold music until answered |
| 9.2 | No agent on duty | All agents Off duty; call the queue | Caller hears hold/wait message; after the timeout the no-agent action runs |
| 9.3 | Agent doesn't answer | B lets it ring | The call moves on per the ring strategy; B's status may go to no-answer |
| 9.4 | Position announcement | Turn it on; two callers | Second caller hears their position |
| 9.5 | Callback | Offer callback; caller presses the key | Caller is called back when an agent is free |
| 9.6 | Wrap-up | B answers and hangs up | Wrap-up timer shows; B is not offered another call until it ends |
| 9.7 | Queue call in the call list | After 9.1 | Row shows the queue name; caller name if saved |

## 10. Call list, contacts and history

| # | Test | Steps | Expected |
|---|---|---|---|
| 10.1 | Saved contact name | Call a saved contact / be called by one | Name shows in the list, not "Not in contacts" |
| 10.2 | Contact saved with no type / lead | Same for a contact saved from a campaign lead | Name shows (per-number lookup) |
| 10.3 | Unsaved number | Call an unsaved number | "Not in contacts" — correct |
| 10.4 | Colleague by extension | Call B | B's name shows |
| 10.5 | Filters | Use All / Inbound / Outbound / Missed | Each shows the right calls |
| 10.6 | Duration and time | Compare with your watch | Correct in the company time zone |
| 10.7 | Recordings and Voicemails tabs | Open each | Items from 6 and 7 present and playable |
| 10.8 | Transcript badge | Transcription on; make a call | Transcript badge and readable transcript |
| 10.9 | Repeat calls grouped | Call the same number three times | One row with a "3" count; opening it lists all three |

## 11. Capacity and safety

| # | Test | Steps | Expected |
|---|---|---|---|
| 11.1 | Inbound capacity | Six inbound calls at once | Five connect; the sixth hears busy (486). Known limit |
| 11.2 | Concurrent outbound | Several agents dial out together | All connect (up to the company's channel limit, if set) |
| 11.3 | Toll fraud guard | Dial a premium/high-risk range | Refused |
| 11.4 | Two browsers, one extension | Sign in A in two tabs; call A | Both ring; answering one stops the other |

## 12. Campaign / dialer (quick)

| # | Test | Steps | Expected |
|---|---|---|---|
| 12.1 | Preview campaign | B joins a preview campaign with one lead (US mobile) | B sees the lead, presses Call, mobile rings |
| 12.2 | Disposition | B hangs up, picks a disposition | Saved on the lead; wrap-up timer respected |
| 12.3 | Predictive/progressive | Start a small predictive campaign | Mobile rings and is connected to B on answer |

---

## Recording results

For each row: UTC time, A/B extensions, the outside number's last 4 digits, PASS/FAIL, and one
line on what you saw. FAILs go to the reviewing session with the time, so the switch log on
104.194.8.181 (freeswitch.log and `journalctl -u fs-xml-api`) can be read for that minute.
