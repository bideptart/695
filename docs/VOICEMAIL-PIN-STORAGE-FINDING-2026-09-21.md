# How voicemail PINs are stored, and why it should change

**For the owner. A decision is needed; nothing here has been changed.**
Written 21 September 2026. Raised by the independent audit of C10 as **D-10**.

---

## In one paragraph

A voicemail PIN is the number somebody types on a phone to hear their messages.
Ours are stored in a way that was normal about twenty years ago. If a person
with access to one of our servers copied two files, they could work out **every
voicemail PIN on the platform** in a few seconds. Nobody can do that from the
internet, and there is no sign anybody has. But the phone system also lets
someone guess a PIN over and over with no limit, which is a separate and simpler
problem. Neither is caused by the C10 work; C10 is simply the change that made
us look.

---

## What is actually stored

Two copies of the same secret, in two places.

**One.** The clear PIN, as digits, in the person's record.
`users.settings.voicemail_pin.value` in the central database. The API compares
it directly (`dist/middlewares/VoicemailPinPolicy.js` on 181,
md5 `770c85807b8ffa8b64c5a41bccf8a172`). It is not scrambled at all.

**Two.** A scrambled copy for the phone switch.
`/opt/fs-xml-api-1.2.5/dialplan_service.py`, `voicemail_pin_digest()`:

```python
digest = hashlib.md5((pepper + ":" + pin).encode("utf-8")).hexdigest()
```

and the matching check in `/etc/freeswitch/scripts/verify-voicemail-pin.lua:99`:

```lua
local actual = entered ~= "" and trim(api:execute("md5", pepper .. ":" .. entered)) or ""
```

`pepper` is one secret string shared by the whole estate, read from a file on
the switch. Both files were read on **104.194.8.181** on 21 September 2026.

---

## Why that is weak, in plain English

A scrambled password is meant to be slow and hard to reverse. This one is
neither.

- **MD5 is fast.** An ordinary computer tries billions of MD5s a second.
- **A PIN is 4 to 10 digits.** Every possible 4-to-6-digit PIN can be tried in
  well under a second. Ten digits is minutes, not years.
- **There is one pepper for everybody, and no per-person salt.** Normally each
  person's stored secret is scrambled with a different random value, so cracking
  one tells you nothing about the next. Here, once somebody has the pepper, they
  can work out **everybody's** PIN in one pass, not one at a time.
- **The clear PIN is stored anyway.** So the scrambled copy is a second door,
  not the only one. Whoever reaches the central database reads the PINs without
  any cracking at all.

**And there is no lockout.** `verify-voicemail-pin.lua` counts nothing.
Searching it for `lockout`, `attempts` or `expiry` finds nothing, against a
control of **7** uses of `pepper` in the same file — so the zero is a real
absence and not a bad search. Somebody who can call the voicemail number can try
PIN after PIN at the speed the phone system answers, for as long as they like.

## What is NOT wrong

Worth saying, because it changes how urgent this is.

- The clear PIN never appears in dial plan XML and never appears in a
  FreeSWITCH log.
- When the pepper or the stored digest is missing, a configured mailbox fails
  **closed** — the caller is refused, not let in.
- A mailbox with no PIN set keeps its historical no-challenge behaviour, so
  nothing breaks for people who never set one.
- None of this is reachable from the public internet. It needs either access to
  a server, or the ability to place calls to the voicemail number.

## How bad is it

**Medium, and it gets worse if C10 ships as specified.** C10 deliberately lets
an office set a **4-digit** exception to a company's longer minimum, which is
the right product decision and also the weakest case this storage has to carry.
The lockout gap is the part a person outside the company could use; the storage
gap needs somebody already inside.

---

## The change I recommend, and what it would cost

Three pieces. They are independent and can be done in this order.

### 1 · A lockout in the phone system — smallest, biggest effect, do first

Count wrong entries per mailbox and stop answering for a while after a handful.
Five tries then a fifteen-minute pause is the usual shape. This lives entirely
in `verify-voicemail-pin.lua` plus a small counter the switch can keep (Redis is
already on that box). Nobody has to change their PIN and nothing else moves.

The counter must be per **mailbox**, not per caller, or somebody calling from a
new number each time walks straight past it. And it must be written down what
happens when the counter store is unreachable: **refuse**, as the rest of this
path already does.

### 2 · A proper scrambling scheme — the real fix

Each person gets their own random **salt**, and the PIN is put through a
**deliberately slow** function (bcrypt, scrypt or PBKDF2 with a high work
factor) instead of MD5. Cracking one person's PIN then costs real time, and
cracking a second costs the same again rather than nothing.

Two ways to do it, and the owner should pick:

**(a) Verify in the API.** The switch asks the API "is this PIN right for this
mailbox?" and the API does the slow comparison. Cleanest, because the slow
function lives where slow functions belong, and the switch stores no secret at
all. Costs one network call per voicemail login, on a box that already talks to
the API for everything else. **This is the one I would choose.**

**(b) Keep it on the switch, as a keyed HMAC with a rotating key.** Faster, no
new dependency, but the switch still holds a secret and a slow function inside
the lua is awkward. Better than today, not as good as (a).

### 3 · Stop storing the clear PIN

Once (2) is in, `users.settings.voicemail_pin.value` should hold nothing but a
marker saying a PIN exists. Until then the scrambling is decoration: the plain
copy is right there.

### Rolling it out without making anybody reset their PIN

Nobody should be forced to pick a new PIN. The standard approach works here:

1. Add the new stored format beside the old one. Nothing is removed.
2. When somebody **enters their PIN successfully** — which happens naturally,
   on a real call — quietly write the new format for them and delete the old.
3. When somebody **changes** their PIN, write only the new format.
4. Report how many mailboxes are still on the old format. When it is small
   enough, ask those few people to set a new PIN, and switch the old path off.

Step 2 is what avoids the reset. It needs no announcement and no downtime.

---

## What I am asking the owner to decide

1. **Do the lockout now, separately?** It is the smallest change here and it is
   the only part of this that someone outside the company could use.
2. **Verify in the API (a), or HMAC on the switch (b)?** My recommendation is
   (a).
3. **Is dropping the clear PIN acceptable?** Anything that reads
   `voicemail_pin.value` expecting digits has to stop. I have not yet counted
   those readers; that is the first task if the answer is yes.

Nothing in this document has been implemented, and C10 neither worsens nor
addresses any of it.

---

## Evidence, so this can be checked

All on **104.194.8.181**, read-only, 21 September 2026.

| What | Where |
|---|---|
| MD5 + shared pepper, switch side | `/opt/fs-xml-api-1.2.5/dialplan_service.py`, `voicemail_pin_digest()` |
| MD5 + shared pepper, lua side | `/etc/freeswitch/scripts/verify-voicemail-pin.lua:99` |
| No lockout, no expiry | `grep -nE "lockout\|attempts\|expiry"` on that lua → **0**. CONTROL: `grep -c "pepper"` on the same file → **7** |
| Clear PIN compared directly | `dist/middlewares/VoicemailPinPolicy.js:57`, md5 `770c85807b8ffa8b64c5a41bccf8a172` |
| Nothing in the API enforces expiry or lockout | `grep -rln "lockout_attempts\|expiry_days\|pin_expires"` over the live dist → **0 files**. CONTROL: the same grep for `min_pin_length` → **4 files** |
| PIN length range | 4 to 10 digits, clamped in four separate readers |
