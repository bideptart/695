# The Console Handbook
### How to use every part of the system, step by step

---

## Before you start

**What this is.** A how-to guide. Every feature, in the order you would meet it,
with the exact buttons to press.

**Two words you need.**

- **Extension** — the short internal number a person answers on. Four digits.
- **Number** — a real phone number the outside world can dial. Also called a DID.

**How the screen is laid out.** Along the top there are five areas. Everything
lives in one of them.

| Area | What is in it |
|---|---|
| **Home** | Your dashboard |
| **Directory** | People, groups, roles, locations, contacts |
| **Activity** | Phone, Chat, Video, Campaigns, Inbox — the things you do all day |
| **Performance** | Live boards and reports |
| **Admin** | Every setting |

Click an area at the top, and a narrow strip of icons appears down the left with
the pages inside it.

**A note on symbols.** A padlock 🔒 on a menu item means your plan does not
include it, or your role cannot open it. Ask an administrator.

---

# Part 1 — Getting started

## Signing up

**Step 1 — Choose a plan.**

Go to `/pricing`. You will see plan cards side by side and a **Monthly /
Annually** switch.

- Press **Subscribe Now** on the plan you want, or
- Press **{n}-days free trial** if the plan offers one, or
- Press **Contact Us** on the Customize card to ask for a custom plan.

> **Worth knowing:** the Monthly/Annually switch does not carry through to
> signup. Whichever you pick, you will be signed up monthly. If you want annual
> billing, ask your account manager after you sign up.

**Step 2 — Tell us about you and your company.**

Fill in eleven fields:

| Field | What to put | Rules |
|---|---|---|
| First name | Your first name | 3–50 letters |
| Last name | Your surname | 3–50 letters |
| Phone number | Your mobile | Pick the country flag first |
| Email | Your work email | This becomes your sign-in name |
| Company name | Your registered company name | 2–50 characters |
| Company address | Street address | 2–50 characters |
| Country | Where the company is | Pick from the list |
| State / Province | | Hidden if your country has no states |
| City | | |
| Postal code | | Checked against your country's format |
| Time zone | Your working clock | Fills in automatically when you pick a country |

Press **Continue**.

> **If it refuses and does not say why:** the two usual causes are (a) the
> address does not match the postcode, or (b) the email, company name or phone
> number is already registered. Try a different email first, then check the
> address.

**Step 3 — Type the code from your email.**

A box appears asking for six digits. Check your inbox.

- It submits **by itself** the moment you type the sixth digit. Do not look for
  a button.
- **Resend code** unlocks after two minutes.
- If you get it wrong too many times, the box closes and you start again.

*Signing up with Google or your work account skips this step.*

**Step 4 — Pay.**

- **Number of lines** — use **+** and **−**. One line is one person. You can add
  more later.
- The panel on the right shows Subtotal, Taxes and Total. It updates as you
  change the line count.
- Enter your card. Press **Pay $x** (on a trial it says **Add Card** and the
  total is $0).

If your bank asks for extra confirmation, a box appears. Complete it.

> **If the payment is refused,** you will see a short red message at the top of
> the screen and nothing else will happen. Check the card and try again.

**Step 5 — Pick your phone number.**

This is the last step, and you cannot use the system until you finish it.

1. **Country** — where you want the number to be.
2. **Number type** — Local or Mobile.
3. **Region** — the state or area.
4. **Area code** — the dialling prefix.
5. A table of available prefixes appears. **Click the circle** next to the one
   you want.
6. Up to ten available numbers appear underneath. **Click the circle** next to
   your number.
7. Press **Submit**, then **Confirm Number**.

> **You have two minutes.** A countdown starts when you pick a number, because
> numbers are held for you only briefly. If it runs out the choice clears and
> the list reloads — just pick again.

You are done. Press **Login Now**.

## Signing in

Go to the front page.

1. Type your **email** and **password**.
2. Wait for the security check to finish — **the Sign In button does not appear
   until it has.** This is normal; give it a second.
3. Press **Sign In**.
4. Type the six-digit code from your email.

**To stop being asked for the code every time:** tick **"Skip the code on this
device for 30 days"** before you sign in. On that computer, in that browser, you
will go straight in for a month.

**Other ways in:**

- **Sign in with Google** — one click, no code needed.
- **Login via SSO** — press it, type your work email, and you will be handed to
  your company's own sign-in page. If it says "Your company hasn't enabled SSO
  yet", use your password instead.

## If you forget your password

1. On the sign-in page press **Forgot password**.
2. Type your email and wait for the security check.
3. Press **Send**.
4. Open the email and click the link.
5. Choose a new password. The rules are shown as a tick list and go green as you
   satisfy them: at least 8 characters, one capital, one small letter, one
   number, one symbol from `@$!%*?&`, and no spaces.

> The page tells you the email was sent with a small message at the top, then
> hides the form. That is success, not an error.

## Joining a company you were invited to

You will get an email with a link. The link works for **3 days**.

1. Click it.
2. You will see **"Welcome, {your name}"**.
3. Choose a password. This one needs **at least 12 characters**, and it cannot
   be the same as your email address.
4. Press **Accept**.

You are then sent to the sign-in page. **Accepting does not sign you in** — sign
in normally with your new password.

If the link has expired, ask your administrator to send a new one.

---

# Part 2 — Setting your company up

Do these five things in this order. Each one depends on the one before it.

```
1. Company details  →  2. Locations  →  3. People  →  4. Numbers  →  5. Call handling
```

Everything below lives under **Admin** in the top bar.

## Company details

**Where:** Admin ▸ Company ▸ Company & Locations

At the top is a card with your company name and address. Press **Edit**, change
what you need, press **Save**.

Only the fields you actually changed are sent, so you cannot accidentally blank
something by opening the form.

> If you see an amber note saying your billing record is held separately, your
> console has been updated but the name on your invoice has not. Contact support
> to change that.

**Your logo.** Below the company card. Press **Upload**, choose a file, and it
appears immediately. **Remove** takes it away.

## Locations

A location is a place your company works from. It decides three things:

- **The clock** — opening hours for people there are read on that location's
  time zone.
- **The number shown** when people there call out.
- **The address on record** for that site.

**To add one:**

1. Admin ▸ Company ▸ Company & Locations
2. Press **New location**
3. Fill in:

| Field | Notes |
|---|---|
| Name | 2–50 characters, e.g. "London Office" |
| Address | Must contain a letter, 2–50 characters |
| Country / State / City | Pick from the lists |
| Postal code | Checked against the country |
| Time zone | Required — hours are judged on this clock |

4. Press **Next**, check the summary, press **Save**.

**To make a location the main one:** find its card, press **Make main**.

The system re-reads the list afterwards and checks the change actually took. If
it did not, it tells you plainly rather than pretending it worked.

**To edit or delete:** use the buttons on the location's card. You cannot delete
the main location.

**Managing lots of locations at once:** press **Manage all locations**. This
gives you a table with:

- A search box, a **Country** filter and a **Status** filter (All / Needs
  attention / Complete)
- A **Right now** column showing whether each site is open at this moment
- **Export** — downloads the whole list, not just what is filtered
- **Bulk time zone** — tick several locations, choose a time zone, press
  **Apply**. It changes them one at a time and reports how many actually moved.

**What "To complete" means.** Each location is checked for:

| Missing thing | Why it matters |
|---|---|
| Street address | No emergency dialling, and some numbers cannot be bought |
| City or country | Cannot verify or buy local numbers |
| Time zone | Hours will run on the account default instead |
| Postal code | Several countries refuse a number purchase without it |

## Company rules

**Where:** Admin ▸ Company ▸ Company Rules

Nine tabs across the top. These are the rules that apply to everybody.

### Understanding the two switches

Almost every setting here has **two switches** underneath it. They do different
jobs and this trips people up:

| Switch | What it means |
|---|---|
| **Give this to everyone** | Copy the company's answer onto every person's record |
| **Lock it** | Stop people changing it on their own phone |

Four sensible combinations:

- **Both on** — everyone gets it and nobody can change it.
- **Give on, Lock off** — a starting point people may change.
- **Give off, Lock on** — leave everyone as they are, but freeze it.
- **Both off** — the company has no opinion; people do as they like.

### Tab: Phone rules

| Card | What it does |
|---|---|
| **Where this company works** | Country and time zone. Opening hours are judged on this clock. |
| **When you are open** | Either "24 Hours, all times" or a weekly schedule. Set each weekday's open/close times. |
| **Call recording** | Automatic (records everything) and On-demand (agents press a button). |
| **Transcription** | Writes calls out as text. |
| **Call monitoring** | Reads the transcript for you. Only available when transcription is on. |
| **The number people see** | The number shown when people call out. |

**To set opening hours:**

1. Press **Configure** on "When you are open"
2. Choose **24 Hours, all times** or **Weekly Schedule**
3. For weekly: switch each day on or off, then set start and end times. Tick
   **24 Hours** on a day to make it `00:00`–`23:59`.
4. Under **Closed Hour Type**, choose what happens to callers outside those
   hours: Send to Voicemail, Play an Announcement, Forward to Extension, Forward
   to External Number, Forward to IVR, Forward to Group, Forward to Call Queue,
   or Hangup.
5. Press **Save**

> **Important:** a number pointing at a menu or a queue needs its own
> closed-hours destination. If it has none, it rings through on a holiday like
> any other day.

### Tab: Greetings

Four recordings everyone shares:

- **Welcome message** — played as soon as the call is answered
- **On-hold music** — while the caller waits
- **Voicemail message** — before the caller leaves a message
- **Ringback tone** — instead of normal ringing

Switch a slot on and pick a recording. Turning a slot on picks the standard
recording for you automatically.

> These are saved and waiting. Callers do not hear them yet.

### Tab: Emergency address

The address emergency services would be given.

Fill in address line 1 and 2, city, state, postal code, country, and a
**callback number** (7–15 digits).

**PO boxes are refused** — an emergency address must be a place someone can
drive to.

You must tick the box confirming you understand this address is **written down
only**. It does not route emergency calls today.

### Tab: Holidays

Days your company is closed.

**To add one by hand:** press **Add holiday**, fill in a title, a From date and
a To date, tick **Repeats every year** if it does, press **Save**.

**To add a country's public holidays:** choose a country (United States, United
Kingdom, India or Canada) and a year, then press **Add**. Anything already in
your list is skipped.

Press **Save** at the bottom. The Save button only appears once you have changed
something.

**Copying holidays onto your phone lines.** Underneath is an optional tool. It
copies these dates onto each queue, menu, person and number so their own screens
show them. Choose which lines, press **Apply**, and it works through them one at
a time. A line it cannot safely change is skipped and named.

### Tab: Messaging

- **Inbound and outbound SMS/MMS** — the master switch for texting.
- **Outbound from unregistered US numbers** — off by default. US carriers
  require registration.
- **HELP message** — the reply sent when someone texts HELP. Required if texting
  is on. Maximum 500 characters, and it shows you the message count as you type.

The panel underneath checks your 10DLC brand status live.

### Tab: Policies

| Setting | Range |
|---|---|
| Default language | 10 languages — used when you record a new greeting |
| Default country | Where the country box starts when buying a number |
| Who may listen to recordings | Own calls / administrators hear everything |
| Voicemail PIN length | 4–10 |
| Voicemail message length | 3–15 minutes |
| Call recording announcement | The wording callers hear |
| Data retention | 1–100 days for recordings and voicemails |
| International calling for new people | Blocked or allowed |

**The recording announcement is checked as you type.** It must say **two**
things: that the call may be recorded, **and** that a third party may be doing
it. "This call may be recorded for quality purposes" is not enough on its own.
Example wordings are offered as buttons — click one to use it.

### Tab: Security

| Setting | Notes |
|---|---|
| Require two-step sign-in | Coming soon |
| Exception list | Coming soon |
| **Idle timeout** | 5 minutes to 8 hours. Signs people out after inactivity. **Never interrupts a call.** |
| **IP allowlist / blocklist** | Live and enforced |
| Single sign-on (SAML) | Coming soon |

**Setting up an IP allowlist — read this carefully.**

An allow list means *only* those addresses can sign in. Get it wrong and you
lock yourself out.

1. Open the **Allow list** tab
2. Switch it on
3. Press **Add** and type an address or range, e.g. `203.0.113.4` or
   `203.0.113.0/24`
4. Give it a label so you know what it is later
5. **Your own address is shown at the top.** Make sure it is covered.
6. Tick the box confirming you understand the lockout risk
7. Press **Save**

You must re-tick that box every time you save. That is deliberate.

**Break glass.** If you need to let someone in from anywhere temporarily, press
**Arm break-glass access**, give a reason, and the allow list is suspended for
**two hours**. It is not a way back in if you are already locked out — that
needs support.

**Blocking instead.** The Block list works the other way: those addresses are
refused, everyone else is fine. An empty block list is perfectly normal.

---

## The setup guide

**Where:** Admin ▸ Company ▸ Company & Locations, at the top

A checklist that appears while your account is still being set up. It tracks
five steps and ticks them off as you complete them.

| Step | What it wants | Ticked when |
|---|---|---|
| **Company details** | Your name and address, used on bills and when buying numbers | Your company has an address |
| **Locations** | Each place you work from. Sets the clock and the address for everyone there | At least one location has an address **and** a time zone |
| **People** | Everyone who needs a phone. Each one uses a licence | At least one person exists |
| **Numbers** | The numbers customers dial, pointed at the right person or menu | At least one number is in use |
| **Call handling** | What happens when nobody answers, and outside working hours | Company rules exist |

Each step shows where you have got to — "3 locations ready", "8 of 10 licences
used", "No numbers yet".

Press a step to jump straight to the screen that fixes it. Press the arrow to
collapse the guide, or the cross to hide it for good.

> The last step ticks once company rules exist. That means there is something to
> check, not that every number is correct — use **Call Coverage** to prove that.

---

## Reading a location's card

**Where:** Admin ▸ Company ▸ Company & Locations, then click a location

A panel opens showing, in this order:

1. **Readiness** — green if complete, amber with a list of what is missing and
   what each gap costs you
2. **People here** — the headcount. If it is zero you are told where to assign
   people.
3. **Numbers here** — every number belonging to this site, with who holds it
4. **Address** — street, city, state, country, postal code
5. **Time zone** — *"Opening and closing times for people here are read on this
   clock."*
6. **Outbound caller ID** — one of:

| Setting | What callers see |
|---|---|
| **Main** | The company's main number |
| **Custom** | A name you type, up to 15 characters |
| **Blank** | Nothing |

7. **Not available yet** — three things the system does not store per location:
   an emergency address, a main line number, and opening hours per site

---

# Part 3 — People

**Where:** Admin ▸ People ▸ People, or Directory ▸ People

## Inviting people

1. Press **Invite person**
2. Choose the **Location** for everybody in this batch
3. Fill in a row per person — first name, last name, email, phone, extension,
   role. Press **Add another** for more. **Up to 10 at a time.**
4. Press **Next**
5. Choose how they get in:

| Choice | What happens |
|---|---|
| **Send them an invite link** *(recommended)* | They get an email and choose their own password. The link works 3 days. |
| One password for everyone | You set one password for the whole batch |
| A password each | You set each person's password |

6. Press **Submit**

**About extensions.** Leave one blank and it is generated for you. If you type
one, it must be **exactly four digits** and must not clash with an emergency
number anywhere in the world — you will be told which country if it does.

**About roles.** The role box fills in with the safest role by default. It will
**never** pick an administrator for you. Choose deliberately if you want
something wider. A caution appears next to roles that can spend money or see
other people's work.

**Duplicates are caught twice** — once against everyone already here, and once
within the batch you are typing. If an email belongs to a different company
entirely, you are told that rather than just "already exists".

## The people list

Nine columns: Person, Role, Status, Groups, Location, Numbers, ACD skills,
Presence, Contact.

**Filters:** Groups, Location, Presence, and a search box.

**Status** means:

| Status | Meaning |
|---|---|
| **Pending** | Invited, has not signed in yet |
| **Active** | Can sign in and use their phone |
| **Suspended** | Sign-in blocked and their phone cannot register |
| **Removed** | Gone, but restorable for 72 hours |

**Row actions:** Favourite, Call, Message, Video, Edit, Activity, Change role,
Suspend, Remove caller ID, Remove, Assign caller ID.

**Export.** The button tells you the truth about what it will give you: **Export
all 41** when it really is everyone, or **Export 50 on this page** when a filter
or a second page means it is not.

## Editing one person

Press **Edit** on their row. Four tabs.

### Basic Information
Name, job title (30 characters maximum — the database is strict), photo,
location, extension, role.

### Settings & Permissions
Their own time zone, opening hours, recording, transcription and display number.
Anything the company has locked appears greyed with a note saying where it is
set.

### Media
Their four greeting slots.

### Call Rules
The important one.

| Section | What it does |
|---|---|
| **Forward all calls** | Send everything somewhere else. Checked before their phone rings. |
| **Incoming calls** | Which devices ring, and for how long |
| **If nobody answers** | Voicemail, another extension, an outside number, or hang up |
| **Outside opening hours** | Same choices, for closed hours |
| **Outgoing calls** | Their default caller ID, fax ID and text ID |

> **What works today:** forward-all, do-not-disturb, ring time, what happens
> after ringing (for voicemail, extension and hang up), and default caller ID.
> Which devices ring and in what order is saved but not yet used.

## Suspending and removing

**Suspend** blocks sign-in and stops their phone registering. Calls to their
extension go to voicemail. Reversible — press **Reactivate**.

**Remove** is the destructive one, and the system warns you properly. Before it
happens you are told:

- if they are the **only agent** left on a queue
- if a **menu key** points at their extension
- if a **number forwards** to them
- if they are the **last person** in a group
- if they **hold a number** — which stays on the account and stays on the bill

Only two things actually block you: removing the last administrator, and
removing an administrator at all (change their role first). Everything else is
your decision.

**To restore someone:** open the **Removed** tab within 72 hours and press
**Restore**. They come back with their extension, email and role.

> **Restore does not bring back call routing.** A number that forwarded to them,
> a menu key, a queue seat — those were removed from other people's records and
> there is no copy. You will need to set them again.

## Roles

**Where:** Admin ▸ People ▸ Roles

A role decides what someone sees and can open.

**To create one:**

1. Press **Add role**
2. Give it a **name** and a **description** (both required)
3. Choose a starting point:

| Starting point | What it switches on |
|---|---|
| Full access | Everything your plan includes |
| People admin | People, numbers, settings |
| Reports and monitoring | Reports and live monitoring |
| Call flow builder | AI tools and the phone system |
| **Nothing — start empty** *(the default)* | Nothing |

4. Work through the permission tree. **Tick "view" in a section first** — the
   rest of that section stays greyed out until someone can see it at all.
5. Press **Save**

You will be asked to confirm, and told how many people are affected: *"Everyone
on {role} sees the change the next time they open the app — that is 12 people.
Nobody is told."*

**Built-in roles cannot be edited** — they are shared by every company on the
platform. To make your own version, press **Duplicate** and edit the copy.

**To put people on a role:** press **Assign people**, tick them, press **Save**.

**Setting the role new people start on:** Admin ▸ People ▸ Roles, then the
**Default permissions** step in the strip at the top. Pick a role and save. The
same page offers six recommended role shapes and shows you exactly what each
would add and remove before you apply it.

---

## Admin scope — limiting an administrator to their own patch

**Where:** Admin ▸ People ▸ Admin scope

By default an administrator can act on the whole company. This screen narrows
that to chosen locations or groups.

1. Find the person. Only people whose role is a manager or group administrator
   are listed — the account owner is always company-wide and is not shown.
2. Press **Set scope**
3. Choose the reach:

| Reach | Meaning |
|---|---|
| **Whole company** | No limit |
| **Chosen locations** | Only people and settings at those sites |
| **Chosen groups** | Only those teams |

4. Tick the locations or groups
5. Press **Save**

The screen tells you how many people that actually covers — for example *"7 of
41 people. 3 have no location set and are left out."* Watch for that second
sentence; people with no location assigned fall outside every scope.

If you tick every location you have, you are told to choose **Whole company**
instead, so the scope stays true when you open your next office.

> The scope is recorded and reported on, but not yet enforced. Every
> administrator still reaches the whole company today.

## Access control, capability matrix and default permissions

These three pages are reached from the strip at the top of the Roles page, not
from the sidebar.

| Page | What it is for |
|---|---|
| **How access works** | A plain explanation of the three layers — your plan, the role, and how far it reaches |
| **Roles** | The role list |
| **Default permissions** | Which role new people start on, plus six recommended role shapes |
| **Reference table** | Every permission and which role tier should hold it |

**To set the role new people start on:** open **Default permissions**, pick a
role from the dropdown at the top, press **Save**.

**To use a recommended role shape:** scroll to the six cards. Each compares your
current role of that tier against the recommendation and tells you exactly what
would change — for example *"Your 'MANAGER' role grants 43 things this would
take away and is missing 2."* Expand it to see each one and why. Press **Create
role** to make a second, tighter role beside the existing one. It never
overwrites what you have.

# Part 4 — Numbers

**Where:** Admin ▸ Numbers

Six views of the same list:

| Tab | What is in it |
|---|---|
| **All numbers** | Everything you own |
| **Numbers in use** | Assigned or routed |
| **Numbers by line** | Grouped by the queue, menu or group they ring |
| **Unused numbers** | Owned, unassigned, no forwarding |
| **Released numbers** | Numbers that have left the account |
| **Call Coverage** | Which numbers would drop a call |

## Buying a number

1. Press **Add number**
2. Fill in:
   - **Name** — what you will call it
   - **Location** — which site it belongs to
   - **Fax number?** — Yes or No
   - **Country**
   - **Number type** — Local, Mobile or Toll Free
   - **State** and **Area code** (only for the US, Canada and UK)
3. A table of prefixes appears. **Click the circle** next to one.
4. Available numbers appear. **Tick** the one you want.
5. Press **Next**

**If the prefix says "Is Registration: Yes"**, two extra steps appear:

**Create Identity** — who owns the number. Personal or Business. For a business
you need company name, registration number, VAT number, website and a
representative's details. Upload proof documents (PDF, JPG or PNG, **5 MB
each**).

**Create Address** — the service address, with its own proof documents.

6. **Checkout** shows the prorated cost for the rest of your billing period.
7. Enter your card and press **Pay**.

> **Two things to expect:** only the first ten available numbers are shown, and
> you can buy one at a time.

## Assigning a number to a person

1. Find the number in **All numbers**
2. Press the **Assign Number** icon
3. Search for the person, select them, press **Submit**

To undo: press **Remove Assignment**.

## Deciding where a number sends calls

Press **Set Forwarding** (or **Update Forwarding** if it already has some). A
wide panel opens with four tabs.

**DID Info** — the name and site. You can also load a saved template here.

**Settings & Permissions** — this number's own time zone, opening hours,
recording and caller ID rules.

**Call Handling** — the important tab. Choose one destination:

| Choice | What happens |
|---|---|
| **Send to Voicemail** | Straight to a mailbox |
| **Play an Announcement** | Plays a recording |
| **Forward to Extension** | Rings one person |
| **Forward to External Number** | Rings an outside number |
| **Forward to IVR** | Opens a menu |
| **Forward to Call Queue** | Joins a queue |
| **Forward to Group** | Rings a team |
| **Forward to AI** | An AI receptionist answers |
| **Hangup** | Ends the call |

**Media** — the welcome message and hold music for this number.

Press **Submit**.

> **What connects today:** extension, voicemail, menu, queue, announcement and
> hang up. **Group and AI are saved and shown correctly but the call is
> dropped.** The Numbers by line screen marks those lines "Calls not connected
> yet".

## Naming a number

Press the **Edit Label** pencil. Up to 30 characters. Press **Save**.

Two things to know:

- **You cannot label a number that has no call handling.** Point it somewhere
  first.
- **Removing forwarding or releasing the number clears the label.**

The label appears on these admin screens only — not on the softphone, not in
call history.

## Giving a number back

Press **Release Number**.

You must remove the assignment and the forwarding first; the button tells you so
and stays disabled until you do.

The confirmation is blunt, and it means it:

> Give this number back to the carrier? Billing for it stops and it will no
> longer reach you. It may then be issued to somebody else, so you cannot get it
> back. To stop it taking calls but keep the number, use **Remove forwarding**
> instead.

If the carrier refuses, you are told clearly that the number has **not** been
given back.

## Call Coverage — checking nobody gets silence

**Where:** Admin ▸ Numbers ▸ Call Coverage

This is the screen that answers *"would a caller actually get through?"* Run it
after any big change.

Three tabs.

**Numbers.** Each number is graded:

| Grade | Meaning |
|---|---|
| **Covered** | Every call reaches a destination, and voicemail catches the rest |
| **Partial** | Works, but something is missing |
| **Gap** | Calls are dropped in silence |

Where it can be fixed safely, press **Apply standard**. You are shown exactly
what will happen first:

```
Inbound call → Ring extension 1042 · Ana → No answer or rejected → Voicemail
```

Rows marked **"Needs a decision"** are left alone on purpose — a queue or a menu
needs a mailbox you choose, not one guessed for you.

**Extensions.** The same check for people. Press **Call rules** to fix one. This
is deliberately one at a time.

**Voicemail greetings.** Shows who has no personal greeting. Type your company
name the way it should be **spoken** (write "My Country Mobile", not
"MyCountryMobile"), then press **Generate all missing**. It writes a greeting,
reads it aloud, and attaches it to each person.

> Run one person first and check their name, role and settings are intact before
> doing everybody.

---

## Numbers by line — checking what rings where

**Where:** Admin ▸ Numbers ▸ Numbers by line

The other number screens answer *"what is this number set to?"*. This one
answers *"which numbers ring my sales queue?"*

Numbers are grouped by the queue, menu, group or AI receptionist they ring
during opening hours. Each group shows:

- The line name and a type pill — **Queue**, **Menu**, **Department** or **AI
  receptionist**
- How many numbers ring it
- The numbers themselves, with the first marked **Primary**

**"Primary" just means first in the list.** There is no primary flag to set.

At the bottom: *"N numbers ring a person, or nothing at all, so they are not on a
shared line."*

You can rename a number from here without going back to the main list.

> A number whose *closed-hours* branch points at a queue is not counted in that
> queue's group. It belongs to whatever answers it during the day.

---

## Identities and addresses

**Where:** Admin ▸ Numbers ▸ Identities & addresses

Some countries will not sell you a number unless they know who will use it.
These records are created while buying such a number; this page is where you
review and edit them afterwards.

Three tabs.

### Identities
Who owns the number. Columns: Name, Type, Phone Number, Address count, Proofs
count.

**To edit one:** press the pencil. You can change the company or personal
details and add proof documents. Press **Update**.

**To delete one:** press the bin. Records marked as primary cannot be edited or
deleted.

### Addresses
The service address for an identity. Columns: Country/Region, City, Postal Code,
Address, Proofs, Description.

> Addresses can only be **created** inside the buy-a-number flow. This tab edits
> and deletes them.

### Verifications
Numbers waiting on regulatory approval, with a status and time remaining.

> This tab is unfinished. The list shows, but View opens nothing and Delete does
> not work.

# Part 5 — Deciding how calls are answered

Three tools. Pick the right one:

| Use | When |
|---|---|
| **Group** | A small team who all answer the same calls |
| **Call queue** | Callers should wait in line for the next free agent |
| **IVR menu** | Callers should choose — "press 1 for sales" |

## Groups

**Where:** Admin ▸ Phone System ▸ Groups

1. Press **Create group**
2. **Group information** — name, location, description, extension, **ring time
   per person** in seconds, and what happens **if no one answers**
3. **Settings & Permissions** — hours and recording for this group
4. **Add people** — tick members, and use the radio button to pick a **manager**
5. **Ring Strategy** — how calls are shared:

| Strategy | What it does |
|---|---|
| Ring all | Everyone's phone rings at once |
| Linear | One at a time, in the order you drag them into |
| Round robin | Takes turns |
| Longest idle | Whoever has waited longest |
| Random | At random |

6. **Media** — welcome message and hold music
7. Press **Submit**

> A number pointed at a group is stored correctly but **the call is dropped**.
> Until that is connected, point numbers at a queue or a person instead.

## Call queues

**Where:** Admin ▸ Phone System ▸ Call Queues

Six tabs. This is the most detailed screen in the system, so take it in order.

### Tab 1 — Basic information

**Name.** Type "Sales Team". It is saved and reported as **"Inbound - Sales
Team"**; the prefix is added for you and shown greyed in the box. You have 40
characters.

**Location** — sets the clock and the hours this queue follows.

**Numbers that ring this queue.** Press **Add numbers**, tick the ones you want.
Each candidate shows where it currently answers, in plain words — "a person", "a
menu", "another queue" — and warns you if you are about to move it.

> You can do this while creating the queue. The numbers show an amber **"On
> save"** pill and are attached the moment you press Submit.

**Internal extension** — the short number a colleague uses to push a call in.
Not something a customer can dial. Fixed once the queue exists.

**How long a caller waits:**

| Setting | Range | Meaning |
|---|---|---|
| Most callers allowed to wait | 1–500 | How many can be in the line |
| Longest anyone waits | 10–18,000 seconds | Then the failover happens |
| **Hold callers when no one is on duty** | on/off | Off sends callers away the moment the last agent leaves |
| Failover | | Where they go when the wait runs out |

### Tab 2 — Settings & Permissions
Hours, recording and number display for this queue.

### Tab 3 — After a call

| Setting | Notes |
|---|---|
| **Wrap-up time** | Seconds an agent gets after a call before the next one |
| **Wrap-up rule** | Optional / Required / Required with a timer / Required and forced closed / Only when the agent asks |
| **Call script** | What the agent reads. Pick a script written for queues. |
| **How agents label a call** | Switch on the dispositions that make sense here. A shorter list gets picked more honestly. |

### Tab 4 — Add members

Tick people, and use the **Manager** radio to choose who runs it. Only people at
the queue's location are listed.

A strip above the table shows who is on the queue right now, with the manager
first, tagged **"runs it"**.

### Tab 5 — Ring strategy

| Strategy | What it does |
|---|---|
| **Ring All** | Everyone at once |
| **Longest Idle Agent** | Whoever has been free longest |
| **Round Robin** | Takes turns |
| **Top Down** | Always starts at the top of the list |
| Agent With Least Talk Time | *Do not use — see below* |
| **Agent With Fewest Calls** | Spreads work by call count |
| **Random** | At random |

> **Avoid "Agent With Least Talk Time".** Nothing records how long anyone has
> talked, so everyone reads as zero and it behaves exactly like Top Down. Use
> **Longest Idle Agent** or **Agent With Fewest Calls** instead — both have the
> figures they need.

Choosing **Top Down** lets you drag members into the order you want.

**Ring time per member** is set in the table.

Below are settings marked **Coming soon** — widening the ring, sending callers
back to who they spoke to last, service level targets, position announcements
and callbacks. You can set them, but nothing acts on them yet.

### Tab 6 — Media

| Slot | When it plays |
|---|---|
| Business hour | The welcome, during opening hours |
| On hold music | While waiting |
| Ring tone | Instead of normal ringing |
| Waiting | While in the queue |
| Repeating message | Every so often while waiting — you set the gap, minimum 30 seconds |
| After hour | Outside opening hours *(appears only if you set weekly hours)* |

Press **Submit**.

## IVR menus

**Where:** Admin ▸ Phone System ▸ IVR Menus

A menu greets the caller and lets them choose.

1. Press **Create IVR**
2. **Basic Information** — name, site, extension, description
3. **Settings & Permissions** — hours and recording
4. **Media** — three recordings:
   - **Menu IVR** — the options themselves. Always on; you must pick one.
   - **Welcome** — played before the options
   - **Invalid** — played when they press something that is not set up
5. **Key Presses** — the heart of it:
   - Press **Add a key**
   - Choose the digit (1–9, then 0)
   - Choose **Then** — where it goes
   - Choose **Where** — the actual destination
   - Repeat, up to ten keys

**Also on this tab:**

- **They press nothing** — what happens after the menu has played three times
  with no key pressed
- **They press a key that is not set up** — after three tries
- **The # and \* keys** — "Go back to the previous menu" or "Play this menu
  again"

6. Press **Submit**

**Warnings appear as you build.** The editor checks for:

- the same key used twice
- a key that sends the caller back to this menu
- two menus that lead to each other in a loop
- a menu where every key leads to another menu and nothing reaches a person

These are advice — they do not stop you saving.

**Changing a live menu.** Callers hear changes the moment you save. If you
change one, a banner appears next time you open it: *"This menu was changed on
{date} by {name}"*, with **Go back to the previous version**. You get one step
back.

> **Today, menus play but key presses do not connect.** Only Hang up works. The
> editor is correct; the switch behind it is not finished.

## Recordings and greetings

**Where:** Admin ▸ Phone System ▸ Media Files

All your audio in one place, in three libraries: **Greetings**, **Prompts** and
**Voicemail**.

**To add one,** press **Add** and choose a tab:

**Choose File** — drag a file in, or click to browse. Accepts MP3, WAV, M4A, OGG
and others.

**Record** — press **Start Recording**, speak, press **Stop Recording**. Play it
back, and press **Record Again** if you want another go.

**Text to Speech** — the quickest way:

1. Choose a **language** — English (US), English (UK), Hindi, Spanish or Arabic
2. Choose a **voice** — you can preview each one
3. Type your words, up to 500 characters
4. Press **Text to Speech** to hear it

Then give it a **Name** and a **Type**, and press **Upload**.

> Changing the language, voice or text clears the audio and you must make it
> again. That is deliberate — it stops you saving a recording that does not
> match what is on screen.

**To rename:** press the pencil. **To delete:** press the bin. Standard
recordings that came with the system cannot be renamed or deleted.

---

## Shared line

**Where:** Admin ▸ Phone System — reached by typing
`/admin-settings/phone/shared-line`

A shared line links one or more groups to a single number, so every group on it
can take calls from that number at the same time.

It uses exactly the same editor as Groups — five tabs, same fields. The only
difference is the description at the top.

---

# Part 6 — Making and taking calls

## The phone console

**Where:** Activity ▸ Phone

Three columns.

```
┌──────────────┬─────────────────────┬──────────────┐
│  Your calls  │      The call       │ Information  │
│   (history)  │   (dial / active)   │   (panel)    │
└──────────────┴─────────────────────┴──────────────┘
```

### Left — your calls

- A **date picker** at the top, starting on Today
- Three tabs: **Calls**, **Recordings**, **Voicemails**
- Four filters: **All**, **Inbound**, **Outbound**, **Missed**
- A **search box** over names, numbers and topics
- **Load more** at the bottom, fifty at a time

Each row shows who, when, how long, and tags such as **Missed**, **Recorded** or
**Live now**.

> **To call someone back, press the phone button on their row.** Clicking the
> name only opens the record. This is on purpose — brushing past a name used to
> dial it.

### Middle — making a call

1. Check **Calling as** at the top. That is the number they will see. Change it
   if you need to.
2. Type a number, or start typing a name — contacts and colleagues appear as you
   type.
3. Press **Call**, or press Enter.

The keypad below works too, and so does your physical keyboard.

The **Ready state** card underneath tells you whether your phone is registered,
your extension, your caller ID, and any error. **If a call will not connect,
look here first.**

### While you are on a call

Eleven buttons:

| Button | What it does |
|---|---|
| **Mute** | They cannot hear you |
| **Hold** | They hear hold music |
| **Transfer** | Send the call to someone else |
| **Add** | Bring another person in |
| **Merge** | Join two of your calls together *(needs two calls)* |
| **Keypad** | Type digits during the call |
| **Record** | Start or stop recording |
| **Transcribe** | Start writing the call out as text |
| **Speaker** | Mute your own speaker |
| **Script** | Show the script for this queue or campaign |
| **Members** | Who is on the conference |

> **"Speaker" mutes your own listening only.** It does not switch which
> loudspeaker is used. There is no microphone or speaker chooser for phone calls
> — the browser uses whatever is set as your computer's default.

### Transferring a call

Press **Transfer**, then choose:

| Button | What happens |
|---|---|
| **Transfer now** | Hands the call straight over. You drop out immediately. |
| **Ask first** | Puts the caller on hold and rings the other person so you can explain. Complete it when you are ready. |

Search for an extension, or type an outside number.

### Right — the information panel

Six tabs: **Copilot**, **Summary**, **Transcript**, **Notes**, **History**,
**Contact**.

It switches by itself sensibly: to **Copilot** when a call arrives, and to
**Summary** when it ends.

> **Some panels show example content behind a small "Placeholder" chip.** Where
> you see that chip, the figures are illustrative, not this customer's real
> data. Real data is unmarked.

### After a call ends — wrap-up

For queue and campaign calls the console holds you on a wrap-up screen so you
can label the call. A ring shows the time you have left.

Depending on how the queue is set up, you may be able to skip it, or you may
have to choose a label first. Press **Close wrap-up** when you are done.

## The floating phone

If you are on any other page, a small phone floats over it. Drag it anywhere.

Three sizes:

| Size | What you get |
|---|---|
| **Micro** | A thin strip — answer, hang up, mute, hold |
| **Mini** | The full keypad |
| **Maxi** | The keypad plus a side panel |

The **maxi** side panel has six tabs: Call History, Transcript, Notes, AI
Assist, Contact Info and Dispositions.

> **The Record button on the floating phone does not work.** Use the phone
> console at Activity ▸ Phone to record a call.

## Setting your own availability

Press your avatar, top right. Choose **Available**, **Busy** or **Do not
disturb**.

You can also change it from your own row on the People list — only your own row
offers it.

## Watching calls as a supervisor

**Where:** Performance, or the Monitoring pages

Five screens: **All Calls**, **All Extensions**, **Groups**, **Call Queue** and
**Campaign**. They update live.

On each row you may see: **Listen** (hear without being heard), **Whisper**
(only the agent hears you), **Barge** (join the call), **Intercept** (take it
over) and **Hangup**.

The buttons are only offered when the call is connected, when you are not on the
call yourself, and when both ends are not external.

> **These do not work today.** The switch has no support for them, so pressing
> one places an ordinary outbound call that will not connect you to anything.
> Do not use them until you are told they are ready.

---

## The Recordings and Voicemails tabs on the phone

**Where:** Activity ▸ Phone, the left-hand column

Three tabs sit above the call list.

| Tab | What it lists |
|---|---|
| **Calls** | Everything |
| **Recordings** | Only calls that were recorded |
| **Voicemails** | Messages people left you |

**Recordings only appears if your plan includes it.**

The direction filters — All, Inbound, Outbound, Missed — apply to Calls and
Recordings. They are hidden on Voicemails, because a voicemail has no direction.

---

## The information panel on a call

**Where:** Activity ▸ Phone, the right-hand column

Six tabs. It changes tab by itself at sensible moments, but you can click any of
them at any time.

### Copilot
Live help while you are talking.

- **Sentiment, talk ratio and a checklist** appear once the call connects
- The **live transcript** builds as people speak
- **Suggestion cards** appear when something is worth knowing — no contact
  record, the customer is on hold, wording that suggests they might leave
- **"Say this next"** offers a line you could use
- **Ask Copilot** at the bottom lets you type a question about the call

> Ask Copilot is not connected yet. If you type a question it will say it is not
> ready.

### Summary
Appears when the call ends — what the call was about, what happened, what was
agreed and any actions.

> This is example content behind a "Placeholder" chip. It is a preview of the
> layout, not a summary of your call.

### Transcript
The call written out, speaker by speaker. Press **Start** to begin transcribing
if it did not start on its own.

> Use the **Transcribe** button in the middle column rather than the one on this
> tab. The one here does not reach the switch.

### Notes
Type a note against this call and press send. Notes are kept against the
contact, so you and your colleagues see them next time.

### History
Every previous call with this person, newest first. Click one to see its detail.

### Contact
The person's record — name, company, number, and the details you hold. You can
edit it here without leaving the call.

Rows marked **Not connected** are where a CRM or billing system would appear
once one is linked.

---

## Handling more than one call

### Putting a second call on
While on a call, press **Add**. The first caller goes on hold automatically.
Dial the second person as normal.

You now have two calls. A strip appears showing both, with a coloured dot each:

| Dot | Meaning |
|---|---|
| Amber | Ringing |
| Red | On hold |
| Green | Talking |

Click a chip to switch between them. The other goes on hold.

### Joining two calls together
With two calls up, press **Merge**. Both callers can now hear each other and
you.

**Merge is greyed out until you have two calls.** Hover it and the tooltip says
so.

### Seeing who is on a conference
Press **Members**. You get a list, and you can hang up on any one of them
without ending the whole call.

### Bringing someone into an existing call
Press **Add**, search for the colleague, and they are dialled into the same
conference.

---

## Wrap-up, explained

After a queue or campaign call, the console holds you on a wrap-up screen. What
you can do there depends on how the queue was set up.

| Rule | What you can do |
|---|---|
| **Optional** | Label the call if you want, or press Close |
| **Required — no time limit** | You must choose a label. There is no countdown. |
| **Required, then moves on** | A countdown runs. When it ends the call closes itself. |
| **Required, and forced closed** | Same, but you cannot leave early |
| **Only when the agent asks** | No wrap-up unless you ask for one |

A ring shows the time left. If a rule requires a label, the Close button will
tell you: *"Choose how the call went before you finish."*

**To label the call:** open the **Dispositions** tab, pick one, add a note if you
want, and save.

**To book a follow-up:** press **Schedule Callback** and pick a time — Custom, 15
minutes, 30, 45, 1 hour, 2 hours or 3 hours.

> A callback booked here becomes a **task in your calendar**, and a reminder card
> pops up when it is due. It does not go back into the queue or campaign.

---

## The side panel on the floating phone

Switch the floating phone to its largest size and a panel appears beside the
keypad, with six tabs.

| Tab | What it gives you | When it appears |
|---|---|---|
| **Call History** | Every previous call with this number | Always |
| **Transcript** | The call written out live | Needs transcription on your plan |
| **Notes** | Type a note against this call | Not on internal calls |
| **AI Assist** | Ask a question about the call | Needs AI on your plan |
| **Contact Info** | The full contact record, editable | Always |
| **Dispositions** | Label the call | Queue and campaign calls, once ended |

**Dispositions opens by itself** when a qualifying call ends, so you do not have
to go looking for it.

**If the queue or campaign has a call script**, it takes over part of the panel
so you can read it while you talk.

> The AI Assist tab cannot connect yet. It will show a header saying "Online"
> and then spin without answering.

---

# Part 7 — Messages

## Texting and faxing

**Where:** Activity ▸ Inbox

Two tabs: **Messages** (SMS and MMS) and **Fax**.

### Sending a text

1. Press **New message**
2. Choose the **From** number
3. Type the recipient's number, or start typing a name and pick a contact
4. Type your message
5. Press **Send**

**The counter under the box** reads something like `146 · 1/5`. That is
characters used and how many message parts it will take. **Five parts is the
maximum** — the box stops you going past it.

Some characters cost more than others. Emoji and accented letters cut the limit
from 160 characters per part to 70, and you will see the count jump.

**To send a picture,** press the paperclip. Images, audio and video are
accepted.

**Delivery status** appears under each message you send: **Sending**, **Sent**
or **Delivered**. Anything else shows as a red warning with the reason.

### Sending a fax

1. Switch to the **Fax** tab
2. Press **New fax**
3. Choose the **From** number
4. Type the destination
5. Drag in a **PDF** — PDF only, up to 10 MB
6. Press **Send**

> There is no cover page. A fax is one PDF.
>
> Inbound faxes do not appear on their own — **refresh the page** to see new
> ones.

## Team chat

**Where:** Activity ▸ Chat

Channels and direct messages down the left. Tabs for **All**, **Team**,
**Direct** and **Favourites**.

**To start a conversation:** press **+**, choose a person or create a team
channel.

**Writing a message.** The box supports **bold**, *italic*, underline, `code`,
and bulleted and numbered lists. Press Enter to send, Shift+Enter for a new
line.

**Mentioning someone:** type `@` and start their name.

**Attachments:** the paperclip, or drag files in. Up to five at a time.

**Also available:** voice notes, polls, emoji, and scheduling an event.

**On any message,** hover for: reply in a thread, react with an emoji, forward,
pin, edit (your own, within 10 minutes) and delete.

**On any conversation,** the ⋯ menu offers: mark as read, favourite, pin (up to
three), and mute.

**To search inside a conversation,** use the magnifier in the header. The
sidebar search only matches names.

### The writing helpers

Four AI tools in the message box:

| Button | What it does |
|---|---|
| **✨ AI Writing** | Rewrites your draft — Polish, Formalize, Elaborate, Shorten, or your own instruction |
| **Conversation insights** | Summarises the conversation, or answers a question about it |
| **Reply suggestions** | Offers replies you could send |
| *(automatic)* | Short suggestions above the box as you type |

**Nothing is ever sent for you.** Every one of these gives you text and you
decide. Press **Insert** to put it in the box.

> Rewriting drops bold and italic. Format afterwards, not before.

## Starting a call from a chat

In any conversation, press the call button in the header and choose **Voice** or
**Video**. The other person gets a ringing banner with **Accept** and
**Decline**, and it stops ringing after 30 seconds.

---

# Part 8 — Video meetings

**Where:** Activity ▸ Video

Five pages: **Upcoming**, **Ongoing**, **Invited**, **Past** and
**Recordings**.

## Starting a meeting now

Press **Start Meeting** on the banner. A new tab opens and you are in.

## Scheduling one

1. Press **Schedule**
2. Fill in:

| Field | Notes |
|---|---|
| Meeting topic | 2–50 characters |
| Country code | India or United States |
| Time zone | |
| Meeting date | Today or later |
| Start time | Hour and minute; past times are greyed out for today |
| Estimated duration | 15 / 30 / 45 / 60 / 90 / 120 / 150 / 180 minutes |
| Allow join before host | Let people in before you arrive |
| Need password | Then set one, 4–12 characters |

3. **Invite participants** — choose **Members** (colleagues) or **Others**
   (email addresses)
4. Press **Save**

## Joining

- **From the list** — press **Join** on the meeting card. It is greyed until the
  meeting starts.
- **With an ID** — press **Join**, type the meeting ID.
- **From a link** — click it.

## The green room

Before you go in you get a preview screen:

- Your camera preview on the left
- **Audio, Video and Speaker device** choosers on the right
- **Join with audio** or **Join with Video**

If a button is greyed, hover it — the tooltip says why (no microphone found,
permission blocked, and so on).

> **The three device choosers on this screen do not take effect.** The meeting
> uses your computer's default devices. Change them in your browser or operating
> system settings before joining.

## In the meeting

Along the bottom:

| Button | What it does |
|---|---|
| **Mic** | Mute and unmute. The small arrow lists devices. |
| **Camera** | Video on and off |
| **Screen Share** | Share your screen or one window |
| **Participants** | Who is here; the host can mute or remove people |
| **Chat** | Message inside the meeting |
| **Reaction** | Send an emoji |
| **Record** | Host only |
| **More** | Invite people, subtitles, presentation mode, whiteboard, backgrounds |
| **Leave** | Leave, or end for everyone if you are the host |

**Warnings before the end.** At five, four, three, two and one minute to go, you
are warned. At zero the meeting ends.

**Screen share and the whiteboard cannot both be on.** Only the person who
started the whiteboard can stop it.

## Recordings

**Where:** Activity ▸ Video ▸ Recordings

Three tabs: **All**, **My** and **Shared with me**.

Filter by **Videos only**, **Shared only** or **Large files only**. Sort by
date, size or name.

Per recording: **Play**, **Download**, **Share** (administrators of that meeting
only) and **Chat**.

## Your personal meeting link

**Where:** Admin ▸ My Account ▸ Video

Press **Generate** to get a permanent link you can put in your signature. Press
**Copy**.

---

## Video: the rest of it

### Ongoing meetings
Meetings happening right now. If you have already joined, you get **End
Meeting**; if not, **Join Now**.

An administrator ending a meeting is asked whether to end it for everyone.

### Invited meetings
Meetings you were invited to. **Join** lights up when the meeting starts.

> There is no accept or decline — an invitation is for information.

### Past meetings
Finished meetings. Per meeting you can open:

- **Info** — the details
- **Invited Members** and **Attendees** — who was asked and who actually came
- **Chat** — the messages sent during the meeting
- **View Recording** — if it was recorded
- **Feedback** — the star ratings and comments people left

**Deleting a past meeting deletes its recording too.** The confirmation says so.

### Sharing a recording
1. Activity ▸ Video ▸ Recordings
2. Find the recording
3. Press **Share** — you only see this if you were an administrator of that
   meeting
4. Tick the colleagues to share with
5. Press **Save**

They will find it under **Shared with me**.

### Leaving feedback
When a meeting ends you are shown a feedback screen: five stars and a comment
box. **You must write a comment** — a star rating on its own cannot be sent.

> The host does not see this screen.

---

# Part 9 — Outbound campaigns

**Where:** Activity ▸ Campaign

For calling a list of people — sales, collections, follow-ups.

## Getting your list in

1. Go to **Leads**
2. Press the **upload** icon
3. Your file must be **CSV or Excel** with these exact column headings:

```
firstName,lastName,email,phone
```

4. Optionally choose a **lead group**
5. Press **Upload**

> There is no column mapping. The headings must match exactly. Download the
> sample file and fill it in if you are unsure.

**To group leads:** on the **Lead Group** tab press **+**, name the group, tick
the contacts, press **Save**.

## Creating a campaign

Press **New campaign** and choose the dial mode at the top:

| Mode | How it works | Best for |
|---|---|---|
| **Preview** | The agent sees the record and presses call | Small teams, careful calls |
| **Progressive** | One call per free agent | A steady flow |
| **Predictive** | Dials ahead of your agents and corrects itself | Maximum efficiency |

**You cannot change the mode later.** Choose carefully.

Then five tabs:

**1. Basic Information** — name, location, **caller IDs** (numbers not assigned
to anyone), **lead groups**, description.

**2. Settings & Permissions** — the calling window:

- **Start and end date**
- **Weekly hours** — per day, with a **Full day** tick box
- **Holidays** — dates to skip
- Switches for recording, transcription and AI monitoring

**3. Campaign Settings:**

| Setting | Applies to | Notes |
|---|---|---|
| Preview time | Preview | 30–60 seconds to look at the record |
| Wrap-up time | All | Time after each call |
| Retry period | All | How long before trying again |
| Max attempts per record | All | 1–10 |
| **Line ceiling** | Predictive, Progressive | 0 means no limit, up to 500 |
| Calls per agent | Predictive | 1–15 |
| **Target abandon rate** | Predictive | Keep this where your regulations put it |
| Compliance abandon seconds | Predictive | 0–60 |
| Answering machine detection | Predictive | *Saved, not acted on yet* |
| **Agent dispositions** | All | Pick at least one |

**4. Agents** — tick who is on the campaign, and pick a call script.

**5. Media** — hold music.

Press **Submit**.

## Running a campaign

**As an administrator:** find it in the list and press **▶**. Press **⏸** to
pause.

**As an agent:**

1. Go to **My Campaigns**
2. Find a campaign that is **running**
3. Press **Join**
4. Allow microphone access when asked

Then:

- **Preview and Progressive** — a contact card appears. Press **Call** to dial,
  or **Skip** if skipping is allowed.
- **Predictive** — you are marked Available and calls come to you. Wait.

After each call, label it on the **Dispositions** tab.

**To stop:** press **Leave**. You cannot leave with a call in progress —
disposition it first.

## Watching a campaign

Open a campaign and press the monitor icon. Four tabs: **Live**, **Outcomes**,
**Agents** and **Configuration**.

> If the Live board stays empty for more than half a minute, the dialer service
> is not running the engine.

## Do-not-call

**Where:** Activity ▸ Campaign ▸ DNC

**To add one number:** press **+**, fill in name and phone, press **Save**.

**To add many:** press **Upload**, choose a CSV or Excel file.

Agents can also add the current caller to the list mid-call.

---

## Campaign extras

### Call scripts

**Where:** Activity ▸ Campaign ▸ Call Scripts

What an agent reads on a campaign or queue call.

1. Press **Add script**
2. Give it a **name**
3. Choose the **dial method** it belongs to — Preview, Progressive, Predictive
   or **Queue**
4. Write the script in the editor. You can use bold, italic, lists and links.
5. Press **Save**

A script only appears in a campaign whose dial mode matches the one you chose
here. A script for queues is picked on the queue's **After a call** tab.

### Dispositions — how agents label a call

**Where:** Activity ▸ Campaign ▸ Dispositions

1. Press **Add disposition**
2. Enter a **name** (2–50 characters) — for example "Sale", "Callback",
   "Wrong number"
3. Enter a **description** (2–500 characters)
4. Press **Save**

They appear as switches on a campaign's **Campaign Settings** tab and on a
queue's **After a call** tab. Switch on only the ones that make sense for that
campaign or queue — a shorter list gets picked more honestly.

You can also add one without leaving the campaign wizard: press the **+** beside
the disposition list.

### Statistics

**Where:** Activity ▸ Campaign ▸ Statistics

1. Choose a **campaign type**
2. Choose a **campaign** by name
3. Optionally choose a **disposition** — this stays greyed out until you pick a
   campaign

Six cards appear: Total Contacts, Dialed, Pending, Connected, No Answers and
DNC. **Click any card** to filter the list underneath to just those calls.

### Disposition logs

Reached by typing `/campaign/disposition-logs`. Not in the sidebar.

Shows every labelled call: Lead Info, Execution Date, Call Status, Disposition
and how many attempts it took.

### Campaign call logs

Open a campaign and press the call-logs icon for every call that campaign made.

---

## Leads in detail

**Where:** Activity ▸ Campaign ▸ Leads

Two tabs: **Lead view** (every lead) and **Lead Group** (the lists you group
them into).

### Adding one lead by hand
Press **+** on the Lead view tab, fill in the details, press **Save**.

### Making a group
1. Switch to **Lead Group**
2. Press **+**
3. Give the group a **name**
4. Two tabs let you pick from **contacts** and from **leads**. Tick what you
   want — the two selections merge into one group.
5. Press **Save**

### Adding leads to an existing group
Tick rows on the **Lead view** tab, then use the group action.

### Seeing what happened to a lead
Click a lead to open its activity — every call, note and disposition against
that person.

### Exporting
Press the export icon. You must choose a **group** — there is no whole-book
export — and a **format**, CSV or Excel.

---

## Calls that answer themselves

On a **predictive** campaign, calls are answered for you three seconds after
they arrive, so you are not pressing Accept all day.

This happens when the campaign has **auto answering** switched on, or when the
call itself asks for it.

You will hear the caller before you have had a chance to read the screen. The
contact card is already there when you look.

# Part 10 — Reports

**Where:** Performance ▸ Reports

Nine reports down the left:

| Report | What it shows |
|---|---|
| **Call History** | Every call. The one to start with. |
| Local Call List | Internal calls |
| Outbound | Calls you made |
| Inbound | Calls you received |
| Voicemail | Messages left |
| Call Volume | A day-by-hour heat grid of when you are busy |
| Activity | One person's timeline |
| Agent Reports | Per-person totals |
| SMS Log | Texts sent and received |

## Using Call History

**Date range** at the top: Today, Yesterday, Last 7 Days, Last 30 Days, This
Month, Last Month, or your own dates. It starts on **Last 7 Days**.

**Five tabs** with live counts: Total, Answered, Outgoing, Missed, Voicemails.
Click one to filter.

**Filters** — press the filter icon for Direction, Contact Name, Phone and
Status.

**Columns:** Date, From, DID, To, Status, Duration, Wait Time, Charge, Action.

**Per row you can:** play the recording, view the transcript, see an AI recap,
call back, or send a text.

**Calls that came in together** show a count. Click to expand the individual
legs.

> **Export gives you the page you are looking at**, not the whole result. Set
> the page size to 200 first if you need more.

## The live boards

**Where:** Performance

Fourteen views down the left. The most useful:

| View | What it is for |
|---|---|
| **Queues** | Who is waiting, how long, service level |
| **Agents** | Who is on a call, who is free |
| **Live** | Every call happening right now |
| **Wallboard** | A big dark screen for the wall — press Escape to exit |
| **Reports** | The report builder |

The eight figures at the top mix live and historic on purpose, and the page says
which is which: Waiting, Longest wait, Service level, On queue and Occupancy are
**right now**; Answered, Abandon rate and Average handle time cover **the date
range you chose**.

## Building a report

**Where:** Performance ▸ Reports view

Choose from the dropdown — it reads **"All reports (16 of 24)"**. Greyed entries
say **"— no data source"** and explain why in the list.

Available reports include: queue summary, hourly intervals, daily trend, abandon
insights, per-number performance, cost summary, agent summary, direction
summary, repeat callers and campaign performance.

Press **Export CSV** for the one on screen.

---

## Reports, screen by screen

All under **Performance ▸ Reports**.

Every report shares the same date picker: **Today, Yesterday, Last 7 Days, Last
30 Days, This Month, Last Month** or your own dates.

### Call History
The main one. Covered in Part 10.

### Local Call List
Internal calls only — extension to extension. Columns: Date, From, To, Status,
Duration, Wait Time, Charge, Action.

> This page has **no date filter and no export**. Only search and refresh.

### Outbound
Calls your people made. Same columns as Call History. Filters: Direction,
Contact Name, Status.

### Inbound
Calls you received. Five cards across the top: Total Calls, Answered, Missed,
Voicemails, Total Duration. Filters: Contact Name and Status.

### Voicemail
Every message left. Columns: Date, From, DID, To, Status, Duration, Charge,
Action.

**To listen:** press the play button on the row. The message opens in a small
player.

### Call Volume
Not a list — a grid of days across and hours down. Darker squares mean busier.
Use it to see when you need more people on the phones.

> This one has no date filter. It shows a fixed recent period.

### Activity
One person's timeline for a day. Choose the person, the date, an hour range and
a type — **All**, **Call** or **Session** — then press **Submit**.

Each event shows the device, IP address, browser and operating system on hover.

### Agent Reports
Per-person totals. Columns: Name, Total Calls, Outgoing, Answered, Time on
Calls, Incoming, Incoming Answered, Time on Incoming Calls.

Search by first name.

> The two "time" columns are labelled mm:ss but show plain minutes.

### SMS Log
Every text. Columns: Date/Time, From, Via DID, To, Direction, Status, Message
Type, Cost.

Filters: Direction and Contact Name. **Export CSV** gives you the page on
screen.

---

## Listening to recordings

Recordings appear in three places:

| Where | What you get |
|---|---|
| Performance ▸ Reports ▸ **Call History** | Play button on any recorded row |
| Activity ▸ Phone ▸ **Recordings** tab | Just the recorded calls |
| Performance ▸ Reports ▸ **Voicemail** | Voicemail messages |

Press play and the recording opens in a small window. Press **Download** to
save it.

**If the play button is greyed out**, one of two things is true: there is no
recording for that call, or your role is not allowed to listen. Admin ▸ Company
▸ Company Rules ▸ **Policies** controls who may hear what — own calls only, or
everything.

---

# Part 11 — Billing

**Where:** Admin ▸ Billing *(administrators only)*

Ten pages:

| Page | What it answers |
|---|---|
| **Summary** | What is my plan, what did I spend, when am I billed |
| **Usage** | What have we used against our allowances |
| **Plan** | Change plan, buy seats, buy storage |
| **Licences & resources** | What we bought and who holds it |
| **Credit & payment** | Top up, manage cards |
| **Invoices** | Past charges |
| **Statement** | Everything charged and used this period |
| **Modules & access** | Why a feature is missing |
| **Add-ons** | What else is available |
| **Cost centres** | Labels for reporting |

## Adding credit

Credit pays for calls to destinations not in your plan, texts above your
allowance, picture messages, AI minutes and fax pages. **It does not pay for
seats or your monthly plan fee.**

1. Admin ▸ Billing ▸ Credit & payment
2. Choose an amount: $20, $50, $100, $150 or $200
3. Pick a saved card or add a new one
4. Press **Pay**

**To top up automatically:** switch on **Auto top-up**, choose the balance that
triggers it and how much to add.

**To be warned instead:** switch on **Low balance alert** and set the amount.

## Adding or removing seats

1. Admin ▸ Billing ▸ Plan ▸ **Licences**
2. Press **Buy licences**, choose how many
3. You are shown the prorated cost for the rest of this period before you pay

**To remove seats:** press **Revoke**. They stop at the end of the cycle.

## Changing plan

1. Admin ▸ Billing ▸ Plan
2. Press **Change plan**
3. Choose the plan and billing period
4. Choose **now** or **at the next cycle** *(now is offered only when the
   billing period is unchanged)*
5. Pay

## Invoices

Admin ▸ Billing ▸ Invoices. Click a row to expand it — tax is itemised per seat,
taken from the record saved at the time of the charge.

**Export CSV** gives you Date, Invoice number, Net, Tax, Total, Description,
Paid with and Status.

> There is no PDF invoice yet.


**Admin ▸ Billing.** Every screen here is admin-only, on purpose: who is allowed
to look at the company's money is a separate question from who is allowed to use
the phone system.

The menu:

| Screen | Answers |
|---|---|
| **Summary** | What am I paying, and when |
| **Usage** | What does my plan include, how much have I used, where did the money go |
| **Plan** | The plan itself, and changing it |
| **Licences & resources** | Seats, numbers, storage and AI — bought, assigned and spare |
| **Credit & payment** | Balance, top-ups, auto top-up, saved cards |
| **Invoices** | Every charge, with its tax broken out |
| **Statement** | The running ledger |
| **Modules & access** | Which parts of the product this account can use |
| **Add-ons** | Extras on top of your plan |
| **Cost centres** | Reporting labels |

Five of these are covered in depth below, plus **Licences & resources**.

---

## Usage

**Admin ▸ Billing ▸ Usage** — *"What your plan includes against what has been
used, and where the charges went."*

Open this when a bill went up and you want to know why. It answers the question in
two halves: what your plan already covers, and what was charged on top.

At the top right: a date picker, and an **Export CSV** button.

### Card 1 — This period

The period's one big number, in the top right of the card. Below it:

| Row | What it means |
|---|---|
| **Charged** | What these calls added to your bill |
| **Calls** | Everything placed or received, charged or included |
| **Talk time** | Connected time only — ringing and unanswered calls are not counted |
| **Out and in** | Outbound calls (usually where the charges are) against inbound |

The note under the heading: *"Charged calls only. Calls covered by your plan's
allowance appear in the counts below but add nothing to this figure."* These
totals cover every call in the period and match your invoice.

### Card 2 — What your plan includes (the allowance table)

**This is the part people misread, so read this bit carefully.**

The table has six columns:

| Column | What it shows |
|---|---|
| **Service** | What is being measured, with a thin usage bar underneath |
| **Included** | How much your plan gives you this cycle |
| **Used** | How much you have used |
| **Over** | How much you have gone past the allowance |
| **Rate** | What each extra unit costs |
| **Cost** | What the excess has cost so far |

The rows:

| Service | Notes shown on the row |
|---|---|
| **Voice minutes** | Either *"Domestic calling is unlimited on your plan, so these minutes cost nothing however many you use. Calls to other countries are charged per minute at the rate for the country dialled."* or *"Calls to destinations your plan covers. Anything beyond the allowance is charged per minute…"* |
| **Text messages** | Counted against your plan's SMS allowance |
| **Toll-free minutes** | *"Your plan carries a separate toll-free allowance, but it is not reported back to this screen yet."* |
| **AI voice minutes** | *"The allowance is on your plan. Minutes used are not counted back to this screen yet."* |
| **AI agent replies** | *"The allowance is on your plan. Replies used are not counted back to this screen yet."* |
| **Picture messages** | *"Not metered on this screen yet."* |
| **Call transcription** | *"Not metered on this screen yet."* |

**Why some cells say "Not available yet" rather than $0.00.** A zero on a billing
screen reads as *"you owe nothing for this"*, and people plan around it. Where a
figure genuinely is not reported back to this screen, it says so instead of
guessing. Trust the words, not a blank.

**The bar colours:** grey while you are comfortably inside the allowance, amber as
you approach it, red once you are over.

**Unlimited allowances** show **Unlimited** rather than a huge number, **None** in
the Over column, a dash for the rate, and **Included** for the cost — because
there is nothing past unlimited to price.

### ⚠ Why the date picker does not change the allowance table

The date picker at the top changes the **This period** card and the **Where the
charges went** breakdowns. It does **not** change the allowance table, and the
card says so: *"These counters run for the whole billing cycle and are not
affected by the period chosen above."*

The reason is simple. Your allowance is a running total for the whole billing
cycle — 400 of your 500 included minutes used so far this cycle. There is no
meaningful way to re-count an allowance for an arbitrary fortnight. Rather than
have the picker appear to filter a table it cannot filter, the screen leaves it
alone and tells you.

So: to check *"am I about to run out of minutes"*, read the allowance table and
ignore the dates. To check *"what did we spend in the first two weeks of the
month"*, set the dates and read the top and bottom cards.

**Full rate list** in the top right of this card jumps to the Destinations screen
(section 3.2).

### Card 3 — Where the charges went

The same period split three ways. **Hide breakdown** / **Show breakdown**
collapses it.

| Section | What it ranks |
|---|---|
| **Who spent it** | By person |
| **Where it went** | By destination |
| **Out against in** | By direction |

Each table shows **Spent**, **Calls**, **Talk time** and **Share** (percentage of
the total). Only the top eight are listed in the first two.

If the period holds more calls than can be read at once you see a note saying the
breakdown covers the most recent *n* of *m* calls, and that the totals above are
unaffected. Choose a shorter period to break down all of it.

### Card 4 — The calls themselves

A link to **Call history**, for when a single figure needs explaining. This page
groups charges; the call history lists them one by one.

### Exporting

**Export CSV** downloads a file called **usage-[from]-to-[to].csv** with columns
**Group**, **Type**, **Spent**, **Calls**, **Talk time (seconds)** — covering all
three breakdowns.

---

## Statement

**Admin ▸ Billing ▸ Statement** — the statement of account. The description reads
*"Everything charged and consumed so far in this plan period, which ends [date]."*

Open this when you want the running ledger: everything charged and everything
consumed, in one place. **Summary** says what you bought; **Invoices** lists what
you paid; this screen is the one that puts both together.

### The four figures across the top

| Figure | What it counts |
|---|---|
| **Charged to date** | Only payments that actually completed, with the count of completed payments underneath |
| **Pending** | Still processing. Highlighted amber when there is any. Not yet taken, and may still fail |
| **Failed** | Needs another attempt. Highlighted red when there is any |
| **Wallet balance** | Your available credit |

**Pending is deliberately kept separate from Charged.** A payment that has not
completed has not been taken, and folding it in would overstate what you have
paid.

### The plan card

Shows your plan name, the price per month (or per whatever period you are on),
and whether it is discounted or a trial. On the right, **Period ends** with the
date and how many days remain.

Below that, three meters:

| Meter | What it shows |
|---|---|
| **Call minutes** | Used against included |
| **SMS** | Used against included |
| **Licences** | Seats in use against your seat cap |

Each meter shows a percentage and turns warm, then hot, as it approaches the
limit. Where a meter cannot show a bar it says why in words: *"Unlimited [unit] on
this plan — there is nothing to count down"*, *"Not bundled on this plan — charged
as used"*, or *"Not available yet — this figure did not come back with your
plan"*. A seat cap of nought means no cap, not no seats.

### The transactions table

The twelve most recent charges, newest first:

| Column | What it shows |
|---|---|
| **Date** | When it was raised |
| **Invoice** | The invoice number |
| **Description** | What it was for |
| **Method** | How it was paid |
| **Status** | Green for completed, red for failed, amber for anything in between |
| **Amount** | The total including tax |

When there is nothing: *"No charges on this account yet."*

**If the page cannot load** it says *"Your statement could not be loaded"* rather
than showing zeroes — because a screen full of zeroes would tell you that you had
been charged nothing and had no allowances, and both would be untrue. Reload; if
it persists, the **Invoices** screen lists the same charges.

---

## Modules & access

**Admin ▸ Billing ▸ Modules & access** — *"Which parts of the product this account
can use, and why anything missing is missing."*

Open this when somebody says *"I can't find the Campaigns menu"*. Whole areas of
the product are hidden when a plan does not include them, and hidden means
genuinely gone — you cannot reach them by typing the address either. This screen
explains, module by module, why.

Two different things can hide a module, and they are fixed in different places:

- **Not on your plan** — it was never bought or provisioned. Fixing it is a change
  to your plan.
- **Your role cannot see it** — it is on the plan, but your role has no permission
  to view it. Fixing it is a change in **Admin ▸ Users ▸ Roles**.

### The filters

- **Only show what is unavailable** — a tick box that hides everything working.
- On the right, a counter: **[n] of [m] unavailable**, green when nothing is
  missing, red when something is.

### The table

| Column | What it shows |
|---|---|
| **Module** | The friendly name, with its internal key underneath |
| **Where it appears** | Where in the app to look for it |
| **On your plan** | **Included**, **Switched off**, or **Not provisioned** |
| **Your role can see it** | **Yes** or **No** |
| **In the menu?** | **Shown** or **Hidden** — the bottom line |
| **What to do** | The fix, in a sentence |

Rows with problems sort to the top, because that is why you opened the page.

### The modules and where each one lives

| Module | Where it appears |
|---|---|
| Campaigns & auto-dialer | Campaign in the top menu |
| Chat & messaging | Inbox |
| Users & account settings | Admin ▸ Users |
| Phone system | Admin ▸ Phone System |
| Numbers | Admin ▸ Numbers |
| Reports | Reports in the top menu |
| Live monitoring | Performance |
| Meetings & video | Meetings |
| Integrations | Admin ▸ Integration |
| AI tools | Admin ▸ AI Tools |
| Compliance | Admin ▸ Compliance |
| Billing | Admin ▸ Billing |

### What the answers mean

- **Included + Yes + Shown** — working. Nothing to do.
- **Switched off** — *"On the plan but switched off. The menu and every route
  beneath it stay hidden until it is turned on."*
- **Not provisioned** — *"Not on this account at all — the plan does not mention
  it. It has to be provisioned before the menu can appear."*
- **Your role cannot see it** — *"On the plan, but this role has no view
  permission. Fix it in Admin ▸ Users ▸ Roles."* This one you can fix yourself.

**In the menu?** is the column that matters. If it says **Hidden**, that module
will not appear anywhere in the app, whatever the other columns say.

*Turning a module on is a change to your plan, not a setting on this screen. If a
module you are paying for says Not provisioned, contact your account manager.*

---

## Add-ons

**Admin ▸ Billing ▸ Add-ons** — *"Extras you can have on top of your plan, and
which ones you already have."*

### Read this first

An add-on here is **a licence bought per seat, not a switch on this page**. It is
bought the same way your plan is and changes what a person's line can do. Adding
one changes your bill. The first card on the screen says exactly this:
*"An add-on is a licence, not a switch."*

The top card also gives you the count — *"3 of 12 are on your plan already"* — or,
if your plan could not be read, says so plainly rather than showing every card as
"not included".

*Add-ons cannot be bought from this screen. There is no purchase button anywhere
on the page. To add or remove one, speak to your account manager; it takes effect
as licences on your plan.*

### Reading a card

Each add-on is one card. In the top right, a coloured badge:

| Badge | Meaning |
|---|---|
| **On your plan** (green) | You already have it |
| **Not on your plan** (grey) | You do not |
| **Not available yet** (amber) | Your plan could not be read for this one, or there is no flag for it. Do not read this as "you do not have it" |

Inside each card:

- **What it saves you** — what you stop paying for or stop doing by hand.
- **How it is charged** — per seat, per number, or per company. Where a price is
  known it is shown as *$x a month*; where it is not, it says **Not available
  yet** rather than showing an invented figure.
- **What that includes** — the monthly allowance, and what each unit costs beyond
  it. Unused ones do not carry over.
- **How it works** — a link on some cards that expands into more detail. Click
  **Hide detail** to collapse it.

### The add-ons

| Add-on | What it gives you | How it is charged |
|---|---|---|
| **Global unlimited calling** | 8,000 international minutes a month instead of paying per minute. Past 8,000 calls carry on at your usual per-country rate rather than being blocked | Per seat, monthly — **$20** (then $0.02 a minute) |
| **Extra and toll-free numbers** | More numbers than your plan includes, including toll-free | Per number, monthly |
| **AI assistance** | Live transcription, call summaries and the AI receptionist | Per seat, monthly |
| **AI voice** | An AI voice answering and speaking to callers | Per seat, monthly |
| **Quality scoring and coaching** | Score calls automatically, measure caller satisfaction, prompt agents while they talk | Per seat, monthly, for the people being scored |
| **Live monitoring** | Listen to a live call, whisper to the agent, or join it | Per seat, monthly, for supervisors |
| **Advanced call handling** | Route by skill, offer callers a call back instead of holding, give agents wrap-up time | Per seat, monthly, for the people answering |
| **Outbound campaigns** | Work through a list of numbers automatically | Per seat, monthly |
| **Advanced reporting** | Deeper reporting on calls, queues and people | Per company, monthly |
| **Messaging channels** | Handle social and messaging conversations beside your calls | Per seat, monthly |
| **Internet fax** | Send and receive faxes without a machine or a separate line | Per number, monthly |
| **Video meetings** | Meetings with screen sharing, from the same app as the phone | Per seat, monthly |

The card also carries a shortcut: **Destinations and rates**, for when what you
actually wanted was the price of a call abroad rather than an add-on.

---

## Cost centres

**Admin ▸ Billing ▸ Cost centres** — *"Labels your finance team can report
spending against — a department, a project, a client."*

### Read this first

**A cost centre changes nothing about what you are charged.** Not the invoice
total, not the tax, not who is billed. It is a label for reporting. The card says
so and it is worth repeating to anyone who asks: *"Cost centres are labels for
reporting. They do not change what is charged, invoice totals, or taxes."*

*Marked "coming soon": codes are saved against your company, but nothing splits
spending by them yet — no report or invoice uses them. Set them up now and they
are ready when it arrives.*

### Creating one

1. Click **Add a cost centre**. A new blank row appears.
2. Fill in three fields:

   | Field | Rule |
   |---|---|
   | **Code** | Required. What your finance system matches on. Letters, numbers, hyphens and underscores only, up to 20 characters. Forced to upper case as you type — anything else is stripped out |
   | **Name** | Required. What a human reads. *"The code alone means nothing to anybody reading the report"* |
   | **Your ledger's reference** | Optional. How your own accounting system refers to it |

3. Repeat for each centre.
4. Click **Save cost centres**. The button is greyed out until you have changed
   something and everything is valid.

**Code rules in practice.** Type `Sales & Marketing` and you get `SALESMARKETING`
— the space and the ampersand are removed. Use `SALES`, `SUPPORT`, `R-AND-D`,
`PROJ_2026`. Two centres cannot share a code: *"[CODE] is already in use. Two
centres with one code cannot be told apart on a report."*

**Start with the departments that already appear on your budget.** The whole point
is that the two systems agree, so copy the codes your finance team already uses
rather than inventing new ones.

### Archiving rather than deleting

There is no delete. Each row has an **Archive** button, which becomes **Restore**.
An archived row reads *"Archived. Old reports still show it, but it cannot be used
for new spending."*

This is deliberate. A centre that appears on last quarter's report has to stay
readable — deleting it would silently rewrite what was already reported.

### Allocation splits and the 100% rule

An allocation is how one person's or one licence's spending is divided between
centres — 70% to Sales, 30% to Support. Three rules govern them:

1. **A split must total exactly 100%.** If it adds to 90 you are told *"This adds
   up to 90%. The remaining 10% would not be accounted for anywhere."* If it adds
   to 110: *"This adds up to 110%, which is 10% more than the spend. Take 10% off
   somewhere."* Percentages are whole numbers — no fractions of a percent.
2. **At most ten parts.** *"Split between at most 10. Past that the report stops
   being readable."*
3. **No duplicates and no zeroes.** A code listed twice is refused — *"add the two
   shares together into one line"*. A line set to 0% is refused — remove the line
   instead.

Assigning to an archived centre is allowed but warned about: *"[CODE] is archived.
Old reports still show it, but it is probably not where you want new spend
going."*

Having no split at all is perfectly fine — it means "use whatever applies above
this".

### How a split is decided

The second card on the screen explains the order. The most specific one wins:

| Order | Level | When it applies |
|---|---|---|
| **1st** | **A person's own split** | Beats everything else. Use it for somebody whose work genuinely spans two budgets |
| **2nd** | **The split on their licence** | Applies when the person has none of their own |
| **3rd** | **The split on their location** | The fallback. Setting one here covers everybody at that location in one go |
| — | **Nothing set anywhere** | The spend is reported as unallocated. That is a real answer, not a fault — it shows what has not been budgeted for yet |

**If the page fails to load** it says *"Your cost centres could not be loaded"* and
warns *"Do not add them again yet"* — saving from an empty screen would replace
the cost centres already on your company. Reload instead.

---

## Licences & resources

**Admin ▸ Billing ▸ Licences & resources** — *"What this account holds — seats,
numbers, storage and AI usage — and who is using them."*

Four tabs across the top: **Licences**, **Numbers**, **Storage**, **AI**.

### Tab 1 — Licences

Who holds a seat, and how many you are paying for that nobody is using.

**The most important thing on this tab:** a seat is something you buy, not
something a user owns. Deleting a user in **Users** frees their seat but keeps it
on your bill — you have to remove the seat here as well. Seat removals take effect
on your next billing date; the current period is never refunded.

If you have unused seats, an amber warning appears: *"You are paying for [n] seats
that nobody is using — $x per month."* It lists them with their purchase dates,
each with a **Remove from bill** link, plus a button to **Remove [n] unused seats
from next bill** in one go. Removals can be undone any time before the billing
date.

Two buttons at the bottom:

- **Buy seats** — opens a counter; set the number and pay.
- **Remove seats** — reduces your seat count from the next bill.

Neither is offered on a trial account, and both refuse if you already have a plan
change pending: *"You cannot upgrade your plan as you have pending plan
request."*

### Tab 2 — Numbers

Every number on the plan and what each one costs.

| Column | What it shows |
|---|---|
| **DID Number** | The number, with its country flag |
| **Duration** | Purchase date to renewal date |
| **DID Cost ($)** | The monthly cost, with a badge: **Free**, **Paid**, or **Unknown** |

**Unknown** means no cost figure came back — it does not mean the number is free.

### Tab 3 — Storage

A doughnut chart with the percentage used in the middle, turning red past 90%.
Under it, **x GB of y GB used** and a progress bar, then six figures:

| Figure | What it is |
|---|---|
| **Objects** | How many files are stored |
| **Size (GB)** / **Size (MB)** | How much space they take |
| **Extra** | Extra storage you have bought |
| **Plan Free** | What your plan includes |
| **Total Allowed** | The two added together |

### Buying extra storage

The **Need more space?** box appears at the bottom. *(It is not shown on a trial
account.)*

1. Read the price: *"Add extra storage to your plan for $x per GB."*
2. Use the **−** and **+** buttons, or type a number, to choose how many **GB**
   you want. The minimum is 1.
3. Click **Buy Now $x**.
4. The console works out the pro-rata cost for the rest of your billing period,
   then opens **Complete Purchase**. It states what you are buying and shows
   *"Prorated cost for remaining [n] days: $x"* — you pay only for the days left
   in the current period, then the full amount from the next one.
5. Pay with a saved card or a new one. Your bank may ask you to confirm.
6. On success: *"Storage purchased successfully, Storage will be updated in few
   minutes."* The figures refresh shortly after — do not buy again if the number
   has not moved immediately.

*If your plan has no per-GB price set, the box reads "The price per GB is not
available yet, so extra storage cannot be bought here. Speak to your account
manager." and the button is disabled.*

### Tab 4 — AI

What each AI agent has cost.

| Column | What it shows |
|---|---|
| **Agent Name** | The agent, with a red **Deleted** badge if it has been removed |
| **Type** | Which channel it works on |
| **Total USD** | Cost to five decimal places — AI usage is genuinely priced in fractions of a cent |
| **Used Minutes** | Voice minutes consumed |
| **Used Messages** | Messages handled |

A dash rather than $0.00000 means no figure came back for that agent, not that it
was free.

**If your plan details cannot be loaded**, all four tabs are replaced with *"Your
plan details could not be loaded"* — rather than showing an account with no seats,
no allowances and nothing on the bill, which would look cancelled.

## When your plan expires

If your plan lapses you are sent to a renewal screen the moment you sign in, and
you cannot go anywhere else until it is sorted.

The screen shows your plan name, its status, and your last bill.

Press **Renew** (or **Upgrade** if you are on a trial). Choose a saved card or
add a new one, and pay.

**Every way out of this screen signs you out.** That includes pressing Back and
refreshing the page. After a successful payment you are asked to sign in again.
That is expected.

---

## The plan banner

A bar appears along the bottom of the screen when something needs attention:

| Colour | Why |
|---|---|
| **Amber** | A payment has not gone through |
| **Brand colour** | You are on a trial, or your plan expires within three days |

Drag it out of the way if it is covering something. Press it to open the plan
screen.

---


# Part 12 — Your own settings

**Where:** Admin ▸ My Account

Six pages.

## Profile
Your name, job title (30 characters), photo, pronouns and interface language.
Location, extension, phone and email are shown but set by an administrator.

## Preferences
Your own time zone, opening hours, recording and display number. Anything the
company has locked is greyed with a note saying where it is set.

## My Phone
The same Call Rules as on your person record — forward all calls, which devices
ring, what happens if nobody answers, and your default caller ID.

## Notifications
Per event — voicemail, missed calls, texts — choose which channels tell you.
Turning every channel off shows an amber **"You will not be told"** pill so it is
not a silent mistake.

> Voicemail and missed-call alerts are not being sent at the moment. Text alerts
> have never been sent.

## Greetings
Your four personal recordings: welcome, voicemail, ring tone and hold music.

> **Callers hear your voicemail greeting today.** The other three are saved and
> waiting.

## Security & Privacy

- **Change password** — signs you out everywhere, including this device. Your
  phone app will need the new password too.
- **Trusted devices** — the computers that skip the sign-in code. Revoke any you
  do not recognise.
- **Sessions** — everywhere you are signed in. Sign out one, all, or all except
  this one.

---

## Your own recordings

**Where:** Admin ▸ My Account ▸ Greetings

Four slots:

| Slot | When callers hear it |
|---|---|
| **Welcome message** | As soon as your phone answers |
| **Voicemail message** | Before they leave a message |
| **Ring tone** | Instead of normal ringing while they wait |
| **On-hold music** | While you have them on hold |

To set one:

1. Switch the slot on
2. Pick a recording from the dropdown
3. Press **Save**

Turning a slot on picks the standard recording for you. To use your own, press
**Add a recording** inside the dropdown and record or upload one there and then
— you do not need to leave the page.

> **Only the voicemail greeting is played to callers today.** The other three are
> saved and waiting. The screen says so underneath.

---

## Trusted devices and sessions

**Where:** Admin ▸ My Account ▸ Security & Privacy

### Two-step sign-in
Shows whether your company requires a code by email.

### Trusted devices
Every computer that has been allowed to skip the sign-in code. Each row shows
whether it is trusted, its IP address, the browser, when it was first and last
seen, and when the trust expires.

**Press Revoke** on anything you do not recognise. That device will need a code
next time.

**Revoke all** clears the lot.

### Sessions
Everywhere you are currently signed in.

| Button | What it does |
|---|---|
| **Sign out** | Ends that one session |
| **Sign out all** | Ends every session including this one |
| **Sign out others** | Ends every session except this one |

You only ever see your own sessions here, whatever your role.

### Changing your password
Press **Change password**. Two things happen that surprise people:

- **You are signed out everywhere, including this device.**
- **Your phone app needs the new password too.**

---

# Part 13 — Directory and contacts

This manual tells you how to use the screens. Every word in **bold** is a real label you will see
on screen.

---

## Directory

The Directory is where you look people up. It has seven views. They all live at the same
address and change with the `view` part of the web address:

| View | Web address | What it lists |
| --- | --- | --- |
| **People** | `/directory?view=people` | Everyone inside your organisation |
| **Groups** | `/directory?view=groups` | Teams that answer calls together |
| **Roles** | `/directory?view=roles` | What people are allowed to see and open |
| **Locations** | `/directory?view=locations` | Your offices and sites |
| **External Contacts** | `/directory?view=external` | People outside your organisation |
| **Favourites** | `/directory?view=favourites` | The people you star |
| **Blocked** | `/directory?view=blocked` | Numbers you have blocked |

If you leave the `view` part off, you get **People**.

Every view is laid out the same way: a title, a short description, a row of filter chips, then a
table.

---

## The People view

> This is the same list as **Admin ▸ People** (Part 3), in a console layout.
**People** is the staff list. The heading says "Everyone in the organisation, with live presence,
skills and one-click contact."

### Columns

| Column | What it shows |
| --- | --- |
| **Person** | Photo, name, job title and e-mail |
| **Role** | The friendly role name. If the role only covers part of the company, the area is added after a dot, e.g. "Location admin · Delhi" |
| **Status** | The account state: **Pending**, **Active**, **Suspended** or **Removed**. Hover for a sentence saying what that state blocks |
| **Groups** | The teams the person is in |
| **Location** | The site name, with the city and country underneath |
| **Numbers** | The extension, with the outside caller ID underneath |
| **ACD skills** | The call queues the person takes calls for |
| **Presence** | Live state: **Available**, **On Call**, **Ringing**, **On Hold**, **Busy**, **Do Not Disturb** or **Offline** |
| **Contact** | The row buttons (see below) |

### What each Status means

| Status | Meaning |
| --- | --- |
| **Pending** | Invited, has not signed in yet. Cannot sign in until they accept the invitation |
| **Active** | Can sign in and use their phone |
| **Suspended** | Login blocked and phone blocked. Calls to their extension go to voicemail or to the number's closed-hours destination |
| **Removed** | Removed. Can be restored for 72 hours |

If the Status column shows a dash, the state has not loaded yet.

### Filters

Four filter chips sit above the table.

1. **Groups** — narrows to one team. Only teams on the page you are looking at are listed.
2. **Location** — narrows to one site. Every site is listed, even ones with nobody on this page.
3. **Presence** — narrows to one live state. Choose **Any** to clear it.
4. **Search people** — type a name, an e-mail or an extension.

On the right the bar shows **Showing 1–50 of 240** and **N available on this page**.

**Search** and **Location** are handled by the server, so they look through everybody.
**Groups** and **Presence** only narrow the fifty rows currently on screen.

The list is 50 people at a time. Use **Previous** and **Next** at the bottom. The bar there reads
**Page 2 of 5**.

### The two tabs above the table

- **People** — the current staff list.
- **Removed** — people removed in the last 72 hours. See "Bringing someone back" below.

### Buttons at the top right

- **Groups** — jumps to the Groups view.
- **Export …** — downloads a spreadsheet. The button label tells you exactly what you will get:
  **Export all 40** when the file really is everybody, or **Export 50 on this page** when it is
  only the page you are looking at. Filters count: what you see is what you get.
- **Invite person** — opens the invite form. Hidden on trial accounts and for anyone without the
  add permission.

### What you can do from a row

Hover the buttons for a tooltip; each one names the person.

| Button | What it does |
| --- | --- |
| ☆ Star | Adds or removes the person from **Favourites** |
| Phone | Calls their extension. Greyed out if they have no extension |
| Speech bubble | Opens a chat with them |
| Video camera | Starts a video call with them straight away |
| Sliders | Opens **Edit \<name\>** — the full person form |
| Clock | Opens that person's activity timeline (administrators only) |
| Shield | **Change \<name\>'s role** |
| Pause | **Suspend \<name\>** |
| Play | **Reactivate \<name\>** (shows instead of Pause when they are already suspended) |
| Cross | **Remove \<name\>'s caller ID** |
| Bin | **Remove \<name\>** |
| Voicemail icon | **Assign a caller ID to \<name\>** |

Which buttons appear depends on your role. You never see Suspend or Remove on your own row, or on
the account owner's row.

### Setting your own availability

On your own row only, the **Presence** cell has a dropdown next to the live state.

| Option | Meaning |
| --- | --- |
| **Available** | Ready to take calls |
| **Busy** | Shows colleagues you are busy |
| **DND** | Do not disturb |

Note: this tells colleagues what you are doing. It does not stop your phone ringing yet.

### Suspending someone

1. Click the **pause** button on their row.
2. Read the confirmation. It says they are signed out everywhere at once and cannot sign in until
   you reactivate them.
3. Click **Suspend**.

To undo it, click the **play** button on their row and then **Reactivate**.

### Removing someone

1. Click the **bin** button on their row.
2. The dialog checks what still points at that person first — a queue they are the last agent on, a
   menu key, a number forwarded to their extension. Read it.
3. Click **Remove them**.

The **Remove them** button is switched off in one case only: when removing them would leave you
with no administrator.

### Bringing someone back

1. Click the **Removed** tab.
2. The table lists **Person**, **Role**, **Extension**, **Removed** (when), **Restore within**
   (how long you have left) and **Action**.
3. Click **Restore** on their row, then **Restore** again to confirm.

They get their extension, e-mail, role and a licence back. Call routing that used to point at them
is **not** put back — set that up again yourself.

After 72 hours the record is gone for good and the person has to be added from scratch.

### Adding a person

1. Click **Invite person**.
2. The **Invite people** panel slides in from the right.
3. Fill it in and save.

---

## The Groups view

> These are the same teams as **Admin ▸ Phone System ▸ Groups** (Part 5).
A group is a team that answers calls together. The description reads: "Teams that answer calls
together. Each group has an extension, a manager and the people in it."

### Columns

| Column | What it shows |
| --- | --- |
| **Group** | The group's name and avatar |
| **Manager** | Who runs it |
| **People** | How many people are in it |
| **Extension** | The number that rings the whole group |
| **Open** | An **Open** button that takes you to the group's own page |

### Filters

- **Search groups** — matches the name, the extension or the manager's name.
- On the right: **N groups**.

### Adding a group

1. Click **New group** (top right).
2. The **Create group** panel opens.
3. Fill in the form and save.

The button only appears if your role can add groups.

---

## The Roles view

> Creating and editing roles is covered fully in Part 3.
A role decides what a person can see and open. The description reads: "What each person sees in
this app — and how many people hold each role."

Under the description there is a standing note: a role decides what a person can see and open
**in this app**. The server itself only checks whether someone is the **Account owner**.

### Columns

| Column | What it shows |
| --- | --- |
| **Role** | The role name, with its description underneath |
| **Type** | **Built in · owner**, **Built in**, or **Custom** |
| **People** | How many people hold it |
| **Actions** | The row buttons |

### Row buttons

| Button | What it does |
| --- | --- |
| People icon | **Assign people to \<role\>** |
| Eye | **See what \<role\> can do** — opens a built-in role read-only |
| Copy | **Make my own copy of \<role\>** — opens a new role pre-filled from that one |
| Sliders | **Edit \<role\>** — custom roles only |
| Bin | **Delete \<role\>** — custom roles only |

The owner role shows the words **Cannot be changed** instead of buttons.

### Making a new role

- From scratch: click **New role** at the top right.
- From an existing one: click the **copy** button on its row. The panel opens titled
  **New role (from …)** and the name is pre-filled as "\<role\> (copy)". Change what you want and
  save.

Built-in roles belong to the platform and are shared by every company, so they can be read and
copied but never edited.

### Deleting a role

Click the **bin**, then **Delete**. People holding it will need another role.

---

## The Locations view

> Adding and editing locations is covered fully in Part 2.
A location is a place your organisation works from. The description reads: "The sites your
organisation operates from — address, timezone and who works there."

### Columns

| Column | What it shows |
| --- | --- |
| **Location** | The name, with a **Default** tag on the main site, and the postal code underneath |
| **Address** | Street address |
| **City / State** | |
| **Country** | |
| **Timezone** | |
| **People** | How many people are assigned there |
| **Actions** | Edit and Delete |

### Filters

- **Country** — pick one country or **All**.
- **Search locations** — matches name, city, state, country or address.
- On the right: **12 of 14**.

### Looking at one location

Click anywhere on the row. A panel opens on the right showing **Address**, **City**, **State**,
**Country**, **Postal code**, **Timezone** and **People**. Click **Edit** to change it, or
**Close**.

### Adding a location

1. Click **New location**.
2. The **New location** panel opens with a step-by-step form.
3. Fill it in and save.

### Deleting a location

Click the **bin** on the row, then **Delete**. People and numbers assigned there will need moving.

The default location has no bin button — it anchors your numbers and users and cannot be removed.

If your role cannot view locations, the page says "You do not have permission to view locations."

---

## External Contacts

**External Contacts** is the contact book: people outside your organisation. It is the same screen
as **Contacts**, so the whole of section 2 below applies to it.

---

## Favourites

**Favourites** is your own pinned list. It puts colleagues and outside contacts in one table:
"The people you reach most, colleagues and outside contacts together, one click from here."

### How you add someone

There is no Add button here. You star people elsewhere:

1. Go to **People** (for a colleague) or **External Contacts** (for an outside contact).
2. Click the ☆ on their row.

They appear here straight away. To remove one, click the filled ★ on its row here, or the ☆ where
you starred it.

### Important: favourites are stored in this browser only

Your favourites live in the browser you are using. They do not reach the server. That means:

- They do not follow you to another computer, another browser, or your phone.
- Nobody else on your team sees them.
- Clearing your browser data clears them.

### Columns

| Column | What it shows |
| --- | --- |
| **Name** | Photo and name |
| **Type** | **Colleague** or **External** |
| **Team / Company** | The team for a colleague, the company for a contact |
| **Role** | Job title |
| **Reach on** | The extension for a colleague, the phone number for a contact. The word underneath says which |
| **Email** | |
| **Status** | Live presence for colleagues. A dash for contacts |
| **Contact via** | The row buttons |

### Filters

- **Show** — **All**, **Colleagues** or **External**.
- **Search favourites**.
- On the right: **7 favourites**.

### Row buttons

| Button | What it does |
| --- | --- |
| Phone | Calls the extension or the number |
| Speech bubble | Opens the SMS composer with that number |
| Send | **WhatsApp \<name\>** — external contacts only, and only if they have a WhatsApp number |
| Clock | Opens their activity |
| ★ | Removes them from favourites |

If somebody you starred is missing from the list, they are simply not in the page of records the
screen loaded. They are not un-starred, so they will come back.

---

## Blocked

**Blocked Numbers** is the list of numbers you have stopped hearing from, plus a form to block a
new one.

**Read this first.** The card at the top says **Coming soon**. Blocking today records the decision
against the contact and nothing more. Nothing in the call path reads it yet, so a blocked number
can still ring through. Only the fact of the block is kept — not which channels it covers, not what
the caller hears, and not whether it applies to a shared line.

### Blocking a number

1. Type the number in **Number**. Format does not matter — `+44 20 7946 0000` and `442079460000`
   are treated as the same caller.
2. Choose **What to stop**:

   | Option | Meaning |
   | --- | --- |
   | **Calls, faxes and messages** | Everything (the default) |
   | **Calls and faxes** | Calls only — faxes come over the same line |
   | **Messages** | Text messages only |

3. Choose **What the caller gets**:

   | Option | What the caller experiences |
   | --- | --- |
   | **Send to voicemail** | Calls go straight to voicemail. You still see the conversation in your inbox and in recent calls (the default) |
   | **Mark as spam** | Voicemail as above, and calls and messages are filed under spam instead of your inbox |
   | **Block everything** | Your number reads as out of service to that caller. Nothing reaches you |

4. Choose **Whose line**: **My line** (the default) or **A shared line**. A shared line has to be
   blocked for everyone who answers it.
5. As soon as you type a number, a plain-English summary of your choices appears, along with any
   problems and a line listing anything that will not actually be saved.
6. Click **Block this number**.

Rules that will stop you:

- The number must already be saved as a contact. If it is not, a **Save as a contact** button
  appears next to the block button — click it to create one.
- Emergency numbers (999, 911, 112 and the like) cannot be blocked.
- Short codes of six digits or fewer cannot be blocked.

### The blocked list

| Column | What it shows |
| --- | --- |
| **Contact** | Name and photo |
| **Number** | |
| **Email** | |
| **Blocked** | A red **Blocked** tag |
| **Action** | An **Unblock** button |

**Search blocked numbers** filters by name, number or e-mail. On the right: **4 blocked**.

To unblock, click **Unblock** on the row. The contact goes back to the **Standard** tag everywhere
in the app.

---

## Contacts

**Contacts** are people outside your organisation. The page reads: "People outside the
organisation — who they work for, how to reach them, and every channel you can use."

There are two tabs:

- **Contact view** — the list of contacts.
- **Contact Group** — the list of contact groups.

The top-right button changes with the tab: **Add Contact** on the first, **Add Group** on the
second.

## The contacts table

| Column | What it shows |
| --- | --- |
| (tick box) | Select rows for bulk delete |
| **Created Date** | e.g. "Mar 4, 2026" |
| **Name** | Photo, name, and the e-mail underneath |
| **Phone** | The number with its country flag, plus small icons for any outside system the contact came from |
| **Groups** | Up to five group initials as circles. Click the **+3** circle to list them all |
| **Assign Group** | A **Change Group** button |
| **Tag** | **Standard**, **VIP**, **DNC** or **Blocked** — click it to change |
| **Updated By** | Who last changed the record |
| **Action** | The row menu |

Click anywhere else on the row to open the contact panel (section 2.6).

### Searching and filtering

Along the toolbar:

- **Search** — matches contacts.
- **Group** — pick one group. Clearable.
- **Tag** — **Standard**, **VIP**, **Blocked** or **DNC**. Clearable.

### The row menu (the ⋯ button)

| Item | What it does |
| --- | --- |
| **View** | Opens the contact's own page with its call history |
| **Notes** | Opens **Contact Notes (\<name\>)** |
| **Message** | Opens the SMS composer with that number |
| **WhatsApp** | Opens **Send WhatsApp Message** |
| **Call** | Calls the number |
| **Add to VIP** / **Remove from VIP** | Changes the tag |
| **Add to DNC** / **Remove from DNC** | Changes the tag |
| **Block** / **Unblock** | Changes the tag |
| **Edit** | Opens the edit form |
| **Delete** | Deletes the contact |

Every tag change asks you to confirm first.

### Deleting several at once

1. Tick the box on each row you want (or the box in the header to take the whole page).
2. A red bar appears saying **3 contacts selected**.
3. Click **Delete Selected**, then confirm. This cannot be undone.

---

## Creating a contact

1. Click **Add Contact**. The **Add Contact** panel slides in.
2. Fill in the fields. Only **First Name**, **Last Name** and **Phone Number** are required.
3. Click **Submit**.

### Every field

**Photo** — click the round avatar at the top to pick an image file. Hover it and click the red
cross to remove it.

| Field | Notes |
| --- | --- |
| **First Name** | Required. Up to 50 characters |
| **Last Name** | Required. Up to 50 characters |
| **Email** | Optional. Must look like an e-mail. Up to 50 characters |
| **Phone Number** | Required. Between 10 and 15 digits. Pick the country from the flag dropdown |
| **Gender** | **Male** or **Female** |
| **Birth Date** | A date picker. Cannot be in the future |
| **Company** | Up to 50 characters |
| **Webpage** | Must be a valid web address |
| **Title** | Their job title |
| **Twitter ID** | |
| **Facebook ID** | |
| **Linkedin ID** | |
| **WhatsApp number** | e.g. `+1 256 808 1010` |
| **Instagram handle** | e.g. `@acme` |
| **Telegram handle** | e.g. `@acme` |

**Address Information**

| Field | Notes |
| --- | --- |
| **Street** | |
| **City** | |
| **State** | |
| **ZIP Code** | Checked against the country you picked. Pick the country first |
| **Country** | Pick from the list |

**Select Group** — choose which group this contact belongs to. When you are editing a contact you
can pick several. Contacts that came in from an outside system do not show this field.

A **Notes** box is not currently part of this form. Use **Notes** from the row menu instead.

Buttons at the bottom: **Cancel** and **Submit**.

---

## Editing a contact

Either:

- Open the row menu (⋯) and choose **Edit**, or
- Click the row to open the panel, then click **Edit contact**.

The panel is titled **Update Contact (\<first\> \<last\>)** and holds the same fields as above.
Change what you need and click **Submit**.

---

## Importing contacts from a file

1. Click the **upload** button in the toolbar (tooltip: **Upload Contacts**).
2. The **Upload Contact** box opens.
3. **Group** — pick which group the imported contacts join. Optional.
4. **Country** — optional. If you pick one, a yellow note appears reminding you to add the country
   prefix, and two choices appear:

   | Choice | What it does |
   | --- | --- |
   | **Validate country code only** | Rejects numbers that are not from that country (the default) |
   | **Auto-convert all numbers to selected country** | Rewrites every number to that country |

5. Click **Upload File** and pick your file. Accepted: **.csv**, **.xlsx**, **.xls**.
6. Click **Save**.

### The column headings your file needs

The first row of the file must be exactly:

```
firstName,lastName,email,phone
```

An example row:

```
Naveen,Kumar,naveen.kumar@example.com,17589219833
```

Write phone numbers with the country code and no spaces or symbols.

If you are not sure, click **Sample File** at the bottom right of the box. It downloads
`sampleCSVFIle.csv` with the headings already in place — fill that in and upload it.

The upload runs in the background. You get a message saying the upload has started, and the
processing summary follows.

---

## Importing from Google

1. Click **Sync With Google** in the toolbar.
2. A Google sign-in window opens. Sign in and allow read access to your Google contacts.
3. The import runs. It brings across each person's **name**, **phone** and **e-mail**.
4. A message tells you what happened — how many were added and how many were already there.

You can run it again safely. Contacts you already have are matched and not duplicated, so re-syncing
does not create a second copy of everybody.

---

## Exporting contacts

1. Click the **download** button in the toolbar (tooltip: **Export Contacts**). It only appears on
   the **Contact view** tab.
2. The **Export Contacts** box opens.
3. **Select Group** — required. Pick which group to export.
4. **Select Format** — **CSV** or **Excel (XLSX)**. CSV is the default.
5. Click **Export**. The file downloads.

Both fields are required — the **Export** button stays switched off until you have picked a group
and a format.

---

## Putting contacts in groups

There are three ways.

**One contact, from the table**

1. Click **Change Group** in that row's **Assign Group** column.
2. **Assign Groups** appears with a tick box for each group. Tick and untick as you like.
3. Click **Save**, then confirm.

Contacts created by the system show a greyed-out **Change Group** that cannot be used.

**One contact, from the form**

Use the **Select Group** box at the bottom of the contact form. When editing, you can pick more
than one.

**A whole file at once**

Pick a **Group** in the **Upload Contact** box before you upload (section 2.4).

**Making a group**

1. Switch to the **Contact Group** tab.
2. Click **Add Group**.
3. Fill in the form.

The **Contact Group** table lists **Date**, **Group Name**, **Created By** and **Action**. Click a
group to see the contacts inside it.

---

## The contact panel and its tabs

Click any row in the contacts table (not on a button) and a panel slides in from the right, titled
with the contact's name.

At the top: their photo, their name, their job title or company, and their tag — **Blocked**,
**DNC**, **VIP** or **Standard**.

Then the stored details, one per line:

- **Phone** (with country flag)
- **Email**
- **Company**
- **Website**
- One line for every social handle stored. Where we know the site — Instagram, Telegram, Twitter,
  Facebook, LinkedIn — the handle is a link you can click.

### Labels

Underneath is a **Labels** section — your own words for this contact.

1. Type in the **Add a label** box. It suggests labels already in use, so the same idea does not end
   up spelled three ways.
2. Click **Add**.
3. To remove one, click the small × on the label.

If a label cannot be added, a short line under the box says why.

**Labels are stored in this browser only.** As the panel itself says: they do not reach the contact
record, so they will not follow you to another device or appear for anyone else on your team.

### The four action buttons

| Button | What it does |
| --- | --- |
| **Call** | Dials the number |
| **SMS** | Opens the SMS composer |
| **WhatsApp** | Opens **Send WhatsApp message** |
| **Activity** | Opens the contact's activity page |

At the bottom: **Close** and **Edit contact**.

---

## Contact activity

Reached from **Activity** in the contact panel, or **View** in the row menu.

The page is split in two:

- **Left — Contact Details.** The full contact form, ready to edit. Changes save straight from
  here.
- **Right — the call history** for that number.

The bar across the top shows their photo, name and number, with two round buttons on the right:
a green **Call** button and a **SMS** button. Both are greyed out when there is no number.

The back arrow at the far left returns you to where you came from.

If you arrived here from **Save as a contact** on the Blocked screen, the number is already filled
in for you — complete the rest and save.

---

## Person activity timeline

This is the hour-by-hour record of what one person did.

## Opening it

- **From the Directory:** go to **People** and click the **clock** button on somebody's row
  (administrators only).
- **For yourself:** click the **+** in the top bar and then the **Activity** icon.

The page is headed **Activity**. Under the toolbar it always tells you which clock it is using:
**Timezone - America/Denver** (or whichever timezone your account is set to).

## The filters

Four controls sit across the top.

**1. The date dropdown**

| Option | Covers |
| --- | --- |
| **Today** | Today (the default) |
| **Yesterday** | Yesterday |
| **Last 7 Days** | The last seven days |
| **Last 30 Days** | The last thirty days |
| **This Month** | The current calendar month |
| **Last Month** | The previous calendar month |
| **Date Range** | Two dates you pick yourself |

**2. The two time boxes**

Two time pickers with a dash between them: the start hour and the end hour of the day you want to
look at. They move in one-hour steps. The start defaults to midnight, the end to the next whole
hour from now. The end can never be earlier than the start.

**3. The type dropdown** (**Select Type**)

| Option | Shows |
| --- | --- |
| **All** | Everything (the default) |
| **Call** | Only call started and call ended |
| **Session** | Only signed in and signed out |

**4. The buttons**

- **Submit** — applies the filters and loads the timeline.
- **Back** — returns to the previous page.

Nothing changes until you click **Submit**.

## Reading the timeline

Each day you asked for is a strip you can fold open and shut. The most recent day (or today) is
open when the page loads; click a day's header to open or close it.

Inside a day there is one line per hour, with the hour on the left. The numbers across the top —
0, 5, 10, 15 … 55 — are minutes past the hour, so an icon's position along the line tells you
roughly when it happened.

Where nothing happened, the line is red and carries a small **No action** box.

### The icons

| Icon | Meaning |
| --- | --- |
| Green globe | **Online** — signed in |
| Red globe | **Offline** — signed out |
| Inbound arrow | **Inbound** — an incoming call |
| Green outbound arrow | **Outbound** — an outgoing call |
| Red cancel | **Missed** |
| Red handset down | **Call End** |
| People | **DEPARTMENT** — the call went to a group |
| Grid | **EXTENSION** — the call went to a person |
| Voicemail | **VOICEMAIL** |
| Queue | **QUEUE** |
| Speaker | **ANNOUNCEMENT** |
| Phone | **IVR** — the call went to a menu |

Things that start something (call started, signed in) sit above the line. Things that end something
sit below it.

### The tooltips

Hover any icon and a black box appears. It always shows:

- What happened — **Online**, **Offline**, **Call Start**, **Call End**, **Inbound**, **Outbound**,
  or where the call was sent (**QUEUE**, **IVR**, **VOICEMAIL** and so on).
- **Time** — the exact minute, e.g. "02:47 PM".

For sign-in and sign-out events it also shows:

- **Device**
- **IP**
- **Browser**
- **OS**

---

## Calendar

The Calendar holds two different things:

- **Events** — meetings, with a video room, participants and a length.
- **Tasks** — something to do at a time, that can be assigned to people and ticked off.

They are created from the same box but on different tabs, and they behave differently.

## The two views

**Calendar view** (`/calendar?view=calendar`) — the month grid, with a small calendar and a
**Today Events** list down the left.

**Tasks List View** (`/calendar?view=task-list`) — a table of tasks only.

To move between them:

- Click **Tasks List View** (the wide button on the left panel) to go to the list.
- Click the **back arrow** next to **Task Listing** to return to the calendar.

### The left panel

- **Month** and **Year** buttons — click either to jump to a different month or year. **Change
  Year** switches the picker between months and years.
- **←** and **→** — the previous and next month.
- A small month grid — click any date to move the big calendar there.
- **Tasks List View** — switches views.
- **Today Events** — everything happening today, with a count. Click one to open it.
  Reads "No events for today." when there is nothing.

### The calendar toolbar

- The view dropdown: **Daily**, **Weekly**, **Month**, and a **Show weekends** tick box.
- **Today** — jumps back to today.
- **<** and **>** — a step back or forward.
- The date range you are looking at is written beside them.
- Tick boxes to filter by **ALL**, **EVENT** or **TASK**.

## Creating an event

1. Click an empty slot on the calendar (or **Add Task** and switch tabs).
2. The box opens with two tabs at the top: **Event** and **Task**. Stay on **Event**.
3. Fill in the fields (below).
4. Click **Schedule Meeting**.

When you are editing, only one tab shows and the button reads **Update Meeting**.

### Event fields

| Field | Notes |
| --- | --- |
| Timezone bar | The grey bar at the top shows the timezone and country in use. Click **Change** to pick a different one |
| **Meeting Topic** | Required. 2 to 50 characters. No leading or trailing spaces |
| **Meeting Date** | A date picker. Today or later |
| **Start Time** | Two dropdowns — **Hours** and **Mins**. Times already past today are greyed out |
| **Estimated Duration** | Pick one chip: **15 min**, **30 min**, **45 min**, **1 hr**, **1:30 hr**, **2 hr**, **2:30 hr**, **3 hr** |
| **Allow join meeting before host** | A switch. On means people can join before you arrive |
| **Need Password to join meeting** | A switch. Turning it on shows a password box: 4 to 12 characters, required once the switch is on |
| **Reminder** | A switch. The small print reads "Notify before 5 min" |
| **Reminder Mode** | Only shows when **Reminder** is on. Pick one or both: **Email**, **Notification**. At least one is required |
| **Description** | Free text, up to 500 characters |

### Inviting people to an event

1. Click **Invite Participants**.
2. Choose **Invite Members** (people in your organisation) or **Invite Others** (anyone else, by
   e-mail).
3. Pick or type who you want, and confirm.

Everyone you add is listed under **Participants** with a green tick. Click the red × next to
someone to drop them, or **Remove All** to clear the list.

## Creating a task

1. Click **Add Task** (on the Tasks List View), or open the box and choose the **Task** tab.
2. Fill in the fields.
3. Click **Create Task**.
4. A confirmation asks "Are you sure you want to create this task?" — click **Create Task** again.

When you are editing, the button reads **Update Task**.

### Task fields

Tasks use a shorter form. There is no duration, no password, no join-before-host and no video room.

| Field | Notes |
| --- | --- |
| Timezone bar | Same as for events; **Change** to switch |
| **Task Topic** | Required. 2 to 50 characters |
| **Task Date** | A date picker. Today or later |
| **Start Time** | **Hours** and **Mins** |
| **Reminder** | A switch. "Notify before 5 min" |
| **Reminder Mode** | **Email**, **Notification**, or both. Only when Reminder is on |
| **Description** | Up to 500 characters |

### Assigning people to a task

1. Click **Assign users** (top right inside the form).
2. Pick the people you want.
3. Confirm.

They are listed under **Users**, each with a green tick. Click the red × to drop one, or
**Remove All** to clear them.

You can also assign from the task list: if the **Assigned to** column shows an **Assign** chip,
click it.

## The task list

The table lists tasks only.

| Column | What it shows |
| --- | --- |
| **Category** | **TASK** or **EVENT** |
| **Scheduled At** | The date and time with the timezone. If it is due later today, a countdown appears reading e.g. "Due in 1h 20m 5s" |
| **Created By** | Who made it |
| **Source** | Where it came from — **Meeting**, or the feature that created it |
| **Assigned to** | Up to four people's initials. Hover for a name. **+2** for the rest. An **Assign** chip when nobody is assigned yet |
| **Status** | **Completed**, **Overdue** (past its time and not done) or **Scheduled** |
| **Call** | A round phone button when the task has a contact number. Greyed out when the task is complete, or when you are already on a call |
| **Actions** | The row menu |

Tasks that are not complete are highlighted.

### The row menu

| Item | When it appears | What it does |
| --- | --- | --- |
| **View Details** | Always | Opens the details popup |
| **Make Call** | The task has a number and is not complete | Dials the contact |
| **Join Meet** | Video meetings | Opens the meeting in a new tab |
| **Mark as Completed** | Tasks that are not complete | Ticks it off |
| **Mark as Uncompleted** | Tasks already complete | Puts it back to pending |
| **Reschedule** | Only for tasks you created, that are not complete | Reopens the form |
| **Delete** | Only for tasks you created | Deletes it, after a confirmation |

### List and grid

Two small buttons at the top right switch how tasks are laid out:

- **List view** — the table above.
- **Grid view** — the same tasks as cards, three across. Click a card to open its details. The
  cards carry the same **Mark as Completed** / **Mark as Uncompleted** action.

### Filtering the task list

Click the **funnel** button to show the filters.

- **Created On:** — **From** and **To** dates, on when the task was created.
- **Schedule Date:** — **From** and **To** dates, on when the task is due.
- **Reset** — appears once you have set any of them, and clears all four.

## Connecting Google Calendar or Outlook

Two buttons sit at the top right of the calendar.

**To connect:**

1. Click **Sync with Google** or **Sync with Outlook**.
2. You are sent to that provider's sign-in page.
3. Sign in and allow access. You come back to the calendar.

**To disconnect:**

Once connected, the same button reads **Disconnect Google** or **Disconnect Outlook**. Click it and
confirm.

While either is working the button reads **Loading...** and both are switched off.

---

## Callback reminder cards

## What makes one appear

A card slides up in the bottom right corner of the screen, wherever you are in the app, when:

- a **task** is scheduled for today,
- its time has arrived, and
- it is not marked complete.

The card shows for ten minutes after the task was due. A short sound plays when a new one arrives.

Up to three cards are stacked at once, newest in front. Only the front one can be clicked.

## What is on the card

- The heading is **Callback Reminder** when the task has a phone number, and **Task Reminder** when
  it does not. Underneath: "Scheduled time has arrived".
- The contact's name and number, or the task's name.
- The description, or "Scheduled Callback" / "Scheduled Task".
- A red **Due now** tag.

## The buttons

| Button | When it shows | What it does |
| --- | --- | --- |
| **Call Now** | The task has a phone number | Dials the number **and** marks the task complete, then closes the card |
| **Complete Task** | The task has no phone number | Marks the task complete and closes the card |
| **×** (top right) | Always | Closes the card without changing anything |

A card you close with **×** does not come back in this session. The task is untouched — it is still
in your task list, still not complete.

---

## The top bar

The bar across the top of every page.

## Your company's mark

Far left: your company's logo (or the first letter of your company name), your site name, and your
company name underneath. Click it to go to the Dashboard.

## Global search

The box in the middle says **Search here...**.

**To open it from anywhere:** press **Ctrl K** (**⌘K** on a Mac). The shortcut is printed inside
the box. **Esc** closes it.

**What it searches — two things at once:**

1. **RESULTS** — real records from your account: campaigns, queues, groups, IVR menus, meetings,
   people, plans, cards and leads. Each result carries a small badge saying what kind of thing it
   is. Type at least two letters. Up to three come back.
2. **PAGES** — screens in the app, by name: Dashboard, Phone, Chat, Video Meetings, Contacts,
   Groups, Admin Settings, People, Roles, All Numbers, IVR Menus, Call Queue, Billing, Invoices,
   Campaign, Leads, Call History, Call Recording, Voicemail, SMS Logs, Monitoring, Calendar,
   My Campaigns, and the rest.

**To use a result:** click it, or use ↑ and ↓ then **Enter**.

The box holds up to 50 characters. It says **Searching…** while it works and **No results found**
when there is nothing.

## The quick-links button

On a wide screen the extra destinations hide behind a **+** button. Click it and five buttons fan
out along a curve. Click **+** again, click anywhere else, or press **Esc** to close them.

On a narrow screen there is no fan-out — open the header menu (the ☰ button) and they are all
listed.

| Icon | Tooltip | Goes to |
| --- | --- | --- |
| List | **Tasks** | The calendar's task list. Carries a badge with the number of unread tasks (**9+** above nine) |
| Calendar | **Calendar** | The calendar |
| Headphones | **My Campaigns** | Your campaigns. Only if your plan includes campaigns |
| Activity | **Activity** | Your own activity timeline |
| Monitor | **Monitoring** | Live call monitoring. Only if your role can view it |

## The notifications bell

Click the bell to open the notifications panel on the right. A badge on the bell shows how many are
unread (**9+** above nine).

At the top of the panel: the name of the filter you are on, a **Mark all as read** link, and a
**funnel** button.

**The filters** (click the funnel):

| Filter | Shows |
| --- | --- |
| **All** | Everything |
| **SMS** | Text messages |
| **Voicemails** | Voicemails, personal and group |
| **Missed Calls** | Missed calls |
| **Call Back Schedules** | Scheduled callbacks from campaigns |
| **Event & Tasks** | Event and task reminders |
| **Meetings & Invites** | Meeting invitations, changes, cancellations and reminders |
| **Payments** | Payment events |
| **Group** | New groups |
| **Call Queue** | New call queues |
| **Campaign** | New campaigns |

Each notification shows an icon for its kind, the message, and how long ago it arrived. Unread ones
are bright; read ones are faded.

**Reading one:** click it. It is marked as read.

**Mark all as read:** click the link at the top. The panel closes and a message confirms it.

Some notifications carry an extra button:

- A green **phone** button on a callback whose time has arrived — click it to place the call.
- A **video** button on an event that is happening right now.
- A **Join Now** button on a meeting invitation for a meeting that is running and that you have not
  joined.

When there is nothing: **No Notification(s) Found!**

## The wallet chip

To the right you will see a wallet icon with your balance next to it, e.g. **$42.50**. The tooltip
reads **Add Funds**.

Click it to go to the top-up page. The figure updates on its own when your balance changes.

The chip only appears if your role can view billing.

## The avatar menu

Click your photo and name at the far right. A panel drops down.

**At the top** — your photo, then four lines: your name, your e-mail, your extension and your phone
number.

**Your availability** — under those, a coloured dot and your current state (**online**, **busy** or
**DND**). Click it and a small menu opens to the left:

| Option | What it says it does |
| --- | --- |
| **Online** | Ready to call |
| **Busy** | Shows colleagues you are busy. Your phone still rings, from inside and outside |
| **Do not disturb** | Shows colleagues you are busy. It does not stop your phone ringing yet |

Click one to set it. Presence tells colleagues what you are doing; it does not change how calls
reach you.

**The links below:**

| Link | What it does |
| --- | --- |
| **My Profile** | Opens your profile page |
| **Change Password** | Opens the change-password box |
| **Add Funds** | Opens the top-up page. Only if your role can view billing |
| **Sign out** | Signs you out of this device |

The app version number sits at the bottom right of the panel.

### If your session ends

A box appears saying **Session Terminated** — "Your session has been terminated or has expired.
Please click Okay to log in again." Click **Okay** to go back to the sign-in page. This happens when
somebody signs you out remotely, or your session expires.

---

## The Admin Hub

**Admin** is the landing page for everything you administer. Instead of opening one section at a
time, every screen you can reach is listed on one page.

## The header

- The word **Admin**, then the heading **Everything you administer**.
- A line underneath telling you the size of it: "34 screens across 11 areas. Only what your role can
  reach is listed."
- A **Search admin** box on the right.

You only ever see screens your role can open. If a section has nothing you can reach, the whole
section is left out.

## The two tabs

**All** — every screen, grouped into cards by area: **Company**, **My Account**, **People**,
**Numbers**, **Phone System**, **AI Tools**, **Integration**, **Social Media Channels**,
**SMS/Calling Rates**, **Billing**, **10DLC Compliance** and so on. Each card lists its screens as
links. Click one to open it.

**Recently used (N)** — the last screens you opened, most recent first.

## Searching

Type in **Search admin**. Cards and links narrow as you type; it matches both the screen name and
the area name. If nothing matches you get: Nothing matches "…".

## The Recently used list

- Shows the last **eight** screens you opened, newest first.
- Each entry shows the screen name with its area next to it, e.g. "Call Queues · Phone System".
- Opening a detail page (editing one person, say) counts as having used the screen it sits under.
- The number in the tab is the number actually listed, so it never promises more than you can see.
- If you lose access to a screen, it quietly drops off the list.
- **Clear** — appears next to the tab when the list has anything in it. Click to empty it.
- Empty list: "Screens you open will show up here."

**The Recently used list is stored in this browser only.** It does not follow you to another device
and nobody else sees it.


---

---

# Part 14 — Integrations, compliance and rates


Written for the person who runs the phone system for their company. No technical
knowledge assumed. On-screen labels are shown **in bold**.

---

## Integrations

**Where it is:** the **Integration** menu. You can reach it two ways — from
**Admin ▸ Integration** in the admin menu, or from the **Integration** page,
which has its own left-hand menu:

| Menu item | What it is for |
|---|---|
| **CRM** | Connect the customer system your team already works in |
| **Data & Reporting ▸ Zapier** | Ready-made recipes that link the console to Google and CRM tools |
| **Data & Reporting ▸ General settings** | Your API key and client secret |
| **Data & Reporting ▸ Manage Webhook** | Addresses the console can post events to |

If you do not see **Integration** at all, your plan does not include it. Check
**Billing ▸ Modules & access** (section 5.3) to confirm.

---

## The CRM grid

Open **Integration ▸ CRM**. The page header reads *"Connect the system your team
already works in, so calls, contacts and activity flow both ways."*

You see one card per system. Each card has a logo, a name, a one-line
description, and either a **Connect** link or a switch showing it is already on.

### The systems offered

| System | Card description | Can you connect it today? |
|---|---|---|
| **HubSpot** | Enable the flow of contact and activity. | Yes |
| **Zoho** | Connect with Zoho CRM to sync contacts and automate communication flows. | Yes |
| **Pipedrive** | Get your Pipedrive CRM and other insights. | Yes |
| **SalesForce** | Enhance CRM functionality and improve overall business telephony operations. | Yes |
| **Zendesk** | Integrate Zendesk to manage customer support tickets and communication seamlessly. | No — shows **Coming Soon** |
| **Microsoft 365** | Connect with Microsoft 365 to sync contacts and streamline your productivity workflows. | No — shows **Coming Soon** |
| **MS Teams** | Enhance collaboration by integrating MS Teams for unified communication and team management. | Yes |
| **Monday** | Integrate Monday.com to streamline your workflows and manage customer interactions efficiently. | Yes, but in two steps — see 1.3 |

A card marked **Coming Soon** does nothing when you click it. That is expected.

---

## Connecting a system (the sign-in flow)

This is the normal path, and it is the same for HubSpot, Zoho, Pipedrive,
SalesForce and MS Teams.

1. Find the card for the system you want.
2. Click **Connect** (the small link with the arrow at the bottom of the card).
3. A new browser tab opens on that company's own sign-in page — HubSpot's, Zoho's,
   and so on. This is deliberate. You are signing in to *them*, not to us, so we
   never see the password.
4. Sign in with an account that has permission to read and write contacts.
5. That company shows you a permission screen listing what the console will be
   allowed to do. Click their **Allow** / **Approve** / **Grant access** button.
6. Their page sends you back to the console. Do not close the tab while it is
   redirecting — the return trip is what hands over the access.
7. The card now shows a switch turned on, a **⋮** (three dots) menu in the top
   right corner, and a small tip that reads **Tip: Manage settings from the menu**.

**If it does not work.** If you cancel or refuse on their permission screen, you
come back to the same page with nothing connected and no error. Just click
**Connect** again. Pop-up blockers are the other common cause — the sign-in page
opens in a new tab, so allow pop-ups for this site.

**The switch on a connected card is a status light, not a control.** It shows
that the system is connected. Turning the connection off is done with **Delete**
in the **⋮** menu (see 1.5), not with the switch.

---

## Monday is different — it needs an app installed first

Monday.com will not accept the connection until its app is installed in your
Monday account. So clicking **Connect** on the Monday card opens a small window
titled **Monday Integration Setup** with two numbered steps rather than going
straight to sign-in.

1. Click **Connect** on the **Monday** card.
2. The **Monday Integration Setup** window appears. It lists:
   - **1 — Install Monday App**: *Click the install button to install the app.*
   - **2 — Authorize Connection**: *After installing, click connect to sync
     contacts and call logs.*
3. Click **Step 1: Install App**. Monday's app listing opens in a new tab.
   Install the app into your Monday workspace, then come back to the console.
4. Click **Step 2: Connect**. The window closes and the normal sign-in flow from
   1.2 runs — Monday asks you to approve, then sends you back.

Do them in order. Step 2 on its own will fail, because Monday has nothing to
approve until the app is installed.

---

## The CRM configuration screen

Once a system is connected you can decide what actually flows between it and the
console.

1. On the connected card, click the **⋮** menu.
2. Choose **Manage**.
3. A panel slides in from the right titled **Configurations**.

At the top of the panel you see the logo, the system's name, the line
*"Integrate [name] for efficient customer relationship management."*, and
**Connected Account:** followed by the email address the connection was made
with. That address tells you *whose* account the data is flowing through — worth
checking before anyone leaves the company.

Below that are the switches.

### The switches

| Switch | What it does when on |
|---|---|
| **Create New Contacts** | Adds new contacts to the address book in [your CRM]. Somebody you talk to here who is not in the CRM gets added there. |
| **Contacts 2-Way Sync** | Contacts added and uploaded in the console synchronise to the CRM and the other way round. Use this when you want one shared address book rather than two. |
| **Sync Calls** | Logs outgoing answered and unanswered calls against the contact in the CRM, so the call appears on their timeline. |

Each switch is independent — turning one on does not require the others.

4. Set the switches how you want them.
5. Click **Submit**. You get the message *"Configuration updated successfully"*
   and the panel closes.
6. **Cancel** closes the panel and throws away the changes.

**A word of warning on Contacts 2-Way Sync.** Two-way means exactly that. A
contact deleted or renamed on one side will change on the other. If your CRM is
the master record for your sales team, agree that with them before turning it on.

---

## Disconnecting a system

1. On the connected card, click the **⋮** menu.
2. Choose **Delete**.
3. A confirmation box asks *"Are you sure, you want to delete this record?"*
4. Click **Confirm** to disconnect, or **Cancel** to leave it alone.

The card goes back to showing **Connect**. Nothing already written into your CRM
is removed — disconnecting only stops future syncing. To reconnect, run the
sign-in flow again from 1.2.

---

## Zapier

**Integration ▸ Data & Reporting ▸ Zapier.** The header reads *"Send console
events into Zapier so they can trigger workflows in your other tools."*

Zapier is a separate service that joins apps together. This page does not build
the connection for you — it hands you ready-made recipes ("Zaps") that are
already half-built, so you only have to sign in and switch them on.

### The four tools on this page

| Card | What it is for |
|---|---|
| **Google Contacts** | Sync your Google Contacts with the console to manage your customer list and call or message straight from your contact book. |
| **Google Sheets** | Import contacts from a Google Sheet and track all incoming and outgoing SMS with your customers. |
| **Pipedrive** | Sync contacts and log SMS activity between Pipedrive and the console. |
| **HubSpot** | Automatically import contacts and record SMS/MMS history in HubSpot. |

### Using a pre-built template

1. Click **Connect** on the card for the tool you want.
2. A window opens listing the ready-made Zaps for that tool. Each row shows the
   two logos side by side, a description, the direction of travel, and a
   **Use this Zap** button.
3. Click **Use this Zap**. Zapier opens in a new tab with the recipe already set
   up as a draft.
4. Sign in to Zapier (a free account is enough for the simple ones).
5. Zapier asks you to connect both apps. When it asks for the console's details,
   go to **General settings** (1.7) and copy the **API Key**.
6. Turn the Zap on in Zapier. It runs from Zapier's side from then on.

### The Zaps available

**Google Contacts**
| Zap | Direction |
|---|---|
| Create contacts in the console added to Google Contacts | Console → Google Contacts |
| Create new contacts in Google Contacts added to the console | Google Contacts → Console |
| Trigger SMS sending from new Google Contact | Google Contacts → Console (Send SMS) |

**Google Sheets**
| Zap | Direction |
|---|---|
| Create new contacts in the console added to Google Sheets | Console → Google Sheets |
| Create rows in Google Sheets for new contacts added to the console | Google Sheets → Console |
| Trigger SMS sending from new Google Sheet row | Google Sheets → Console (Send SMS) |

**Pipedrive**
| Zap | Direction |
|---|---|
| Create contacts in the console added to Pipedrive | Console → Pipedrive |
| Create new contacts in Pipedrive added to the console | Pipedrive → Console |
| Send SMS from new contact added in Pipedrive | Pipedrive → Console (Send SMS) |

**HubSpot**
| Zap | Direction |
|---|---|
| Create contacts in the console added to HubSpot | Console → HubSpot |
| Create new contacts in HubSpot added to the console | HubSpot → Console |
| Send SMS from new contact added in HubSpot | HubSpot → Console (Send SMS) |

Close the window with the **✕** in the top right when you are done.

**Note.** If you have already connected HubSpot or Pipedrive on the **CRM** page,
you do not need the Zapier version as well. The CRM connection is the direct one;
Zapier is the route for Google Sheets and Google Contacts, which have no CRM card.

---

## General settings — your API key and client secret

**Integration ▸ Data & Reporting ▸ General settings.** The header reads *"How
call and message data is shared with the systems you have connected."*

One box, titled **App Credentials**, with the note *"Use these to access the
zapier platform. Keep them private and secure."* It holds two values.

| Field | What it is | When you need it |
|---|---|---|
| **API Key** | Your account's own identifier. Described on screen as *"Use the API Key to connect your app with zapier."* | When Zapier (or any other tool) asks you to identify this account |
| **Client Secret** | Described as *"Use the client secret to get an access token when using OAuth."* | When a tool signs in on your behalf rather than using a plain key |

Both are hidden behind dots until you reveal them.

1. Click **Show** to reveal a value. The button changes to **Hide**.
2. Click **Copy** to put it on your clipboard. The button briefly shows **Copied**
   and a message says *"Copied successfully!"*
3. Paste it into whatever asked for it.
4. Click **Hide** when you are done, especially if you are sharing your screen.

**Treat these like a password.** Anyone with them can act as your account. They
cannot be regenerated from this screen — if one is ever exposed, contact your
account manager.

*Note: the **Client Secret** shown here is a fixed platform value, not one issued
per account. The **API Key** is the value that identifies your company.*

---

## Manage Webhook

**Integration ▸ Data & Reporting ▸ Manage Webhook.** The header reads *"Endpoints
the console posts to when calls, messages or contacts change."*

A webhook is an address you own. When something happens here — a call ends, a
message arrives, a contact changes — the console sends a message to that address
so your own system can react immediately, without having to keep asking.

**The screen.** A search box (**Search webhooks**), a **New webhook** button, and
a table with three columns:

| Column | What it shows |
|---|---|
| **Created Date** | When the webhook was added |
| **Type** | Which system it belongs to |
| **Path** | The address events are sent to |

When empty it reads *"No webhook found — Create a webhook to enable real-time
data integration with Zapier."*

**To add one:**

1. Click **New webhook**. A box titled **Add Webhook path** opens.
2. Choose a **Type** from the dropdown:

   | Type |
   |---|
   | Google Contacts |
   | Google Sheets |
   | Pipedrive |
   | Monday |
   | HubSpot |
   | Zendesk |
   | Microsoft 365 |
   | MS Teams |

3. Enter the **Path** — the address events should be sent to. Both fields are
   required; leaving either blank shows *"Type is required"* or
   *"Path is required"*.
4. Click **Submit**, or **Cancel** to abandon it.

*This screen is not yet wired to the service that stores webhooks, so the table
stays empty and a saved path is not kept. Set your webhooks up through Zapier for
now.*

---

## 10DLC Compliance

## What 10DLC is, and why you have to do it

If you send text messages to customers in the United States from an ordinary
10-digit phone number — the sort of number a person would call you on — American
mobile networks require you to register who you are and what you intend to text
about, before they will carry your messages. "10DLC" is simply their name for
that: 10-Digit Long Code. Registration has two parts. A **brand** is your
business identity: legal name, tax number, address, who to contact. A **campaign**
is what you intend to send: appointment reminders, delivery notifications,
marketing, and so on. Both are checked by an American industry body (**The
Campaign Registry**, which is what "TCR" means on these screens) and then by each
mobile network. Until both exist and are approved, your texts to US mobiles will
be filtered, throttled or blocked outright, and you will usually not be told why.
Registration is not optional and it is not instant — allow days, not minutes,
and expect to pay a fee per campaign.

**Where it is:** **Admin ▸ 10DLC Compliance**, which has three screens —
**Brands**, **SMS Campaigns** and **Reseller**. All three are admin-only and are
not available on a trial account.

**Do them in this order:** Brand first. Campaign second (it asks you which brand
it belongs to). Reseller only if you resell to your own customers.

---

## The Brands screen

**Admin ▸ 10DLC Compliance ▸ Brands.** The header reads *"The business identities
you register with carriers before sending A2P text messages in the US."*

Along the top: a **Search** box and a **Create 10DLC Brand** button.

### The columns

| Column | What it shows |
|---|---|
| **Brand Name** | The trading name you registered (the DBA or brand name) |
| **Brand ID** | The reference the registry gave it. Quote this in any support ticket |
| **Registration On** | The date you submitted it |
| **Entity Type** | The legal form you chose — see the table in 2.3 |
| **Country** | Country of registration |
| **Identity Status** | How far identity checking has got. A dash means nothing has come back yet |
| **TCR Status** | The registry's own verdict on the brand |
| **Action** | A red bin icon to delete the brand |

**On statuses.** These are reported back from the registry, not set by you. A
brand that has just been submitted will show nothing under **Identity Status** for
a while — that is normal, not a fault. A brand must reach a good standing before
campaigns beneath it will be accepted. Refresh the page rather than resubmitting.

**Deleting a brand.** Click the bin icon. A confirmation asks *"Are you sure, you
want to delete this record?"* Click **Confirm**. Deleting a brand you have live
campaigns under will stop those campaigns working, so delete campaigns first.

When the list is empty it reads *"No brands found — Create a 10DLC brand to begin
compliance registration."*

---

## Creating a brand, step by step

Click **Create 10DLC Brand**. A wide panel opens from the right with three tabs
across the top:

1. **Brand Details**
2. **Brand Relationship**
3. **Contact Details**

At the bottom: **Cancel**, **Prev**, **Next** (which becomes **Submit** on the
last tab). You cannot move forward until the current tab is valid — clicking
**Next** with something missing simply highlights the problem. You can always go
backwards.

**Get your paperwork out first.** You will need your legal company name exactly
as registered, your EIN, and your registered address. Details that do not match
official records are the single most common reason a registration fails.

---

### Tab 1 — Brand Details

**Legal Company Name** — your registered legal name. Required. Up to 255
characters. Typing here also fills in the brand name below, which you can then
change.

**DBA or Brand Name** — the name customers know you by. Required. Up to 255
characters. If you trade under your legal name, put the same thing in both.

**What type of legal form is the organization?** — required. This choice changes
which of the later fields you have to fill in, so choose carefully.

| Option | Who it is for |
|---|---|
| **PRIVATE_PROFIT** | A normal privately-owned company. Most customers pick this |
| **PUBLIC_PROFIT** | A company listed on a stock exchange |
| **NON_PROFIT** | A registered charity or non-profit |
| **GOVERNMENT** | A government body. **US organisations only** — choosing this with any other country is refused |
| **SOLE_PROPRIETOR** | One person trading in their own name, with no company |

**Country of Registration** — required. Only **United States** is offered.
Choosing it also fills in the EIN issuing country.

**Tax Number/ID/EIN** — your Employer Identification Number. Required for every
type **except Sole Proprietor**, where the field disappears. Between 9 and 21
characters. Enter digits only, no dashes.

**Tax Number/ID/EIN Issuing Country** — filled in as **United States** for you.
Hidden for Sole Proprietor.

**DUNS OR GIIN OR LEI Number** — optional. If your business already holds one of
these international identifiers, picking it here strengthens your registration.

| Option | What it is |
|---|---|
| **DUNS** | Dun & Bradstreet number |
| **GIIN** | Global Intermediary Identification Number |
| **LEI** | Legal Entity Identifier |

If you choose one, the field below it (labelled with your choice, e.g. **DUNS
Number**) becomes required, up to 50 characters. Leave the dropdown alone if you
have none.

**Address/Street** — required, up to 255 characters.
**City** — required, up to 100 characters.
**State** — required. A dropdown of all US states, plus the District of Columbia,
Puerto Rico, Guam, American Samoa, the Virgin Islands, the Northern Marianas, and
the three Armed Forces addresses (Armed forces - America, Armed forces - Europe,
Armed forces - Pacific).
**ZIP code** — required, up to 10 characters.
**Country** — filled in for you and cannot be edited.

**Website/Online Presence** — normally optional. **Required if you chose
PUBLIC_PROFIT**, where the label gains an asterisk. Up to 255 characters.

**Stock Exchange** — greyed out unless you chose **PUBLIC_PROFIT**, and required
if you did. The list:

| | | | |
|---|---|---|---|
| NONE | NASDAQ | NYSE | AMEX |
| AMX | ASX | B3 | BME |
| BSE | FRA | ICEX | JPX |
| JSE | KRX | LON | NSE |
| OMX | SEHK | SGX | SSE |
| STO | SWX | SZSE | TSX |
| TWSE | VSE | OTHER | |

**Stock Symbol** — greyed out unless you chose **PUBLIC_PROFIT**, required if you
did. Up to 10 characters. Your ticker, e.g. `ACME`.

**Vertical Type** — required for every type **except Sole Proprietor**, where it
is hidden. This is the industry you operate in, and networks use it to judge what
sort of messages are reasonable from you. The full list:

| Option |
|---|
| Professional Services |
| Real Estate |
| Healthcare and Life Sciences |
| HR, Staffing or Recruitment |
| Energy and Utilities |
| Entertainment |
| Retail and Consumer Products |
| Transportation or Logistics |
| Agriculture |
| Insurance |
| Postal and Delivery |
| Education |
| Hospitality and Travel |
| Financial Services |
| Political |
| Gambling and Lottery |
| Legal |
| Construction, Materials, and Trade Services |
| Non-profit Organization |
| Manufacturing |
| Government Services and Agencies |
| Information Technology Services |
| Media and Communication |

**Reference ID** — your own reference for this brand, up to 50 characters.
Optional for most types, **required for Sole Proprietor**.

**Only if you chose SOLE_PROPRIETOR**, three more fields appear:

- **First Name** — required, up to 100 characters.
- **Last Name** — required, up to 100 characters.
- **Mobile Phone (Required for OTP)** — required, up to 20 characters, entered
  with a country selector defaulting to the US. This must be a real mobile you can
  answer: a one-time code is texted to it to prove the person exists. A landline
  or a shared office number will not work.

Click **Next**.

---

### Tab 2 — Brand Relationship

One question: how established is your relationship with the company providing
your messaging. Pick the card that describes you and it becomes highlighted. The
default is **Basic Accounts**.

| Card | Description on screen |
|---|---|
| **Basic Accounts** | no business history with the CSP |
| **Small Accounts** | for some business history with the CSP |
| **Medium Accounts** | with good standing with the CSP and solid business history |
| **Large Accounts** | with a dedicated account manager, highly trusted |
| **Key Accounts** | with strategic value and dedicated account team |

Be honest here. This is a declaration, and claiming a tier you do not hold does
not get your messages through any faster.

**If you chose SOLE_PROPRIETOR**, this tab shows only the line *"Brand
Relationship is not required for Sole Proprietor entities."* Click **Next**.

---

### Tab 3 — Contact Details

**Support Contact Details**

- **Support Email Address** — required. A valid email address, up to 100
  characters. This is where a customer or a network goes with a question about
  your messages.
- **Support Phone Number** — required, up to 20 characters, with a country
  selector defaulting to the US.

**Business Contact Details** — this section appears **only if you chose
PUBLIC_PROFIT**.

- **Business Email Address** — required, up to 255 characters, and it has strict
  rules. The screen states them: *"Common distribution addresses (like
  sales@company.com) and personal/free email addresses are not allowed."*

  In practice that means:
  - **Rejected as a shared mailbox** if the address starts with sales@, info@,
    support@, contact@, help@, service@, admin@, webmaster@, noreply@, no-reply@
    or postmaster@.
  - **Rejected as a personal address** if it ends in gmail.com, yahoo.com,
    hotmail.com, outlook.com, aol.com, icloud.com, mail.com, protonmail.com,
    yandex.com, zoho.com or yopmail.com.

  Use a named person at your own company domain — `jane.smith@yourcompany.com`.

Click **Submit**. You get a success message and the panel closes. Your new brand
appears in the list, and its statuses will fill in over the following hours.

---

## The Campaigns screen

**Admin ▸ 10DLC Compliance ▸ SMS Campaigns.** The header reads *"What each
registered brand is allowed to text about, and the numbers attached to it."*

Along the top: a **Search** box, a filter dropdown, and a **Create 10DLC
Campaign** button.

### The columns

| Column | What it shows |
|---|---|
| **Campaign ID** | The registry's reference for this campaign |
| **BRAND ID** | Which brand it sits under |
| **BRAND NAME** | That brand's name |
| **USE-CASE** | What you registered to send |
| **REGISTERED ON** | The date submitted |
| **UPSTREAM CNP** | The connectivity partner carrying the messages |
| **RESELLER NAME** | The reseller, if there is one |
| **TCR STATUS** | The registry's verdict. Shows *Active* if nothing has come back yet |
| **Action** | A red bin icon to delete the campaign |

**Deleting a campaign.** Click the bin icon and confirm. Note that the fee you
paid to create it is not refunded.

When empty it reads *"No campaigns found — Create campaign to see data here."*

---

## Creating a campaign, step by step

**Before you start: this costs money.** $20 is taken from your wallet when you
submit, it is non-refundable, and there is a three-month minimum commitment.
Have the brand approved and your message wording ready before you begin.

Click **Create 10DLC Campaign**. A wide panel opens with four tabs:

1. **Campaign Use Case**
2. **Carrier Terms Preview**
3. **Campaign Details**
4. **Payment and Confirmation**

**Cancel**, **Prev** and **Next** sit at the bottom; **Next** becomes **Submit**
on the last tab. You may click back to an earlier tab freely, but you can only go
forward when the current tab is complete.

---

### Step 1 — Campaign Use Case

**Brand** — required. Choose which of your registered brands this campaign
belongs to. Nothing below can be selected until you have. If the list is empty,
go and create a brand first (2.3).

Then choose one use case. They are shown in two columns:

- **Standard Campaign Type** — the everyday ones: reminders, notifications,
  marketing and so on.
- **Special Campaign Type** — the restricted ones, which get more scrutiny from
  the networks.

Each column is a table with two headings, **Use Case** and **TCR Monthly Fee**,
and every option is priced at **$20**. Click the radio button beside the one you
want. You can pick only one — a campaign covers one purpose. If you need to send
two different kinds of message, register two campaigns.

*The exact list of use cases is supplied by the registry and can change, so it is
not reproduced here. Pick the one that most honestly describes what you will
send; describing marketing as notifications is the fastest way to have a campaign
rejected or suspended later.*

Click **Next**.

---

### Step 2 — Carrier Terms Preview

The header reads *"The below list shows campaign qualification results and terms
for each MNO."* ("MNO" means Mobile Network Operator — the mobile networks
themselves.) A small window appears first, warning that *"The terms displayed in
this page may be subject to change at the sole discretion of the MNO"*. Click
**OK**.

You now see one row per network. Every network is ticked for you by default. Each
row shows a tick box with the network's name, and six results:

| Heading | What it means |
|---|---|
| **Qualify** | Whether this network will accept the use case you chose |
| **MNO Review** | Whether that network will review the campaign by hand before allowing it |
| **TPM Scope** | Whether a sending-rate limit applies |
| **SMS TPM** | Whether a text-per-minute limit applies |
| **MMS TPM** | Whether a picture-message-per-minute limit applies |
| **Message Class** | Whether the network assigns a message class to this campaign |

**What to do here:** read it, and untick any network you do not want to register
with. At least one must stay ticked — otherwise you see *"At least one is
required"*. In almost every case you should leave them all ticked; unticking a
network means your messages will not reach its customers.

*The terms shown are a general preview for the use case you picked, not a
per-brand assessment. Treat them as guidance.*

Click **Next**.

---

### Step 3 — Campaign Details

This is where you describe, in writing, what you will send. Networks read this.
Vague answers get rejected.

**Content Details**

- **Use Case** — filled in from step 1 and cannot be edited here.
- **Campaign Reference ID** — required. Your own reference, up to 50 characters.
- **Campaign Description** — required. **At least 40 characters**, at most 4096.
  Say plainly what the campaign is for. *"Appointment reminders sent to patients
  who have booked with our clinic, confirming date, time and location."*
- **Call-to-Action/Message Flow Workflow** — required. **At least 40 characters**,
  at most 4096. This is the one people get wrong. Describe *how a person ends up
  on your list* — where they gave you their number and how they agreed to be
  texted. *"Customers tick a consent box on the booking form at
  example.com/book, which states that they will receive appointment reminders by
  text."* No consent story, no campaign.
- **Sample Messages** — required. **At least 20 characters**, at most 1024. Paste
  a real example of a message you will send. Include your brand name and an
  opt-out line — *"Acme Clinic: your appointment is Tue 9 Sep at 10:15. Reply
  STOP to opt out."*

**Other Responsible Parties**

The note on screen reads: *"For Sole Proprietor campaigns, if your CNP is not
showing in the list, it means they are not enabled to receive Sole Proprietor
campaigns. Please reach out to your CNP for more details."*

- **Connectivity Partner** — required. The company carrying your messages to the
  networks. Choose from the list.
- **Reseller** — required. The list always contains two fixed entries plus any
  resellers you have created:

  | Option | When to pick it |
  |---|---|
  | **No Reseller** | You are registering for your own business. Most people pick this |
  | **Add New Reseller** | Opens the **Reseller Details** box straight away, so you can create one without leaving the wizard (see 2.7) |
  | *(your own resellers)* | Listed by company name |

Click **Next**.

---

### Step 4 — Payment and Confirmation

The screen states the terms in full:

> All campaigns have a 3 month minimum commitment. This means that we bill
> monthly, for a minimum of 3 months. At the end of the initial 3 month period,
> campaigns renew on a month-to-month basis.
>
> You will initially be charged up to $20 once you've submitted your application.
> This is non-refundable.

Below that, a small table:

| Item | Price |
|---|---|
| Application fee | $20.00 upfront one-off |

1. Tick **I agree with the payment terms above.** You cannot submit without it —
   leaving it unticked shows *"You must agree to payment terms"*.
2. Click **Submit**.
3. A final confirmation asks: *"Are you sure you want to proceed with creating
   the campaign? The amount $20 will be deducted from your wallet?"*
4. Click **Confirm**.

The money comes out of your wallet balance, not a card, so make sure there is
credit in it first — see **Billing ▸ Credit & payment**. The campaign appears in
the list, and its **TCR STATUS** updates as the registry and the networks work
through it. Approval commonly takes a few days.

---

## What to do while you wait

Nothing on these screens speeds up approval. Refresh the list once a day. If a
brand or campaign is rejected, the fault is almost always one of: a legal name
that does not match the EIN record, a message flow that does not explain consent,
or a sample message with no opt-out instruction. Fix it and register again.

---

## The Reseller screen

**Admin ▸ 10DLC Compliance ▸ Reseller.** The header reads *"Reseller records used
when you register brands and campaigns on behalf of your own customers."*

You only need this if you sell messaging on to other businesses. If you are
registering for your own company, ignore this screen and choose **No Reseller**
in the campaign wizard.

### The columns

| Column | What it shows |
|---|---|
| **Legal Company Name** | The reseller's registered name |
| **Reseller ID** | The reference the registry gave it — this is what campaigns refer to |
| **Email Address** | Contact address |
| **Phone Number** | Contact number |
| **Action** | A red bin icon to delete the reseller |

When empty it reads *"No Reseller found — Create 10 DLC Resellers to see data
here."*

### Adding a reseller

1. Click **Create 10DLC Reseller**. A box titled **Reseller Details** opens.
   (The same box opens if you choose **Add New Reseller** inside the campaign
   wizard.)
2. Fill in three fields, all required:

   | Field | Rule |
   |---|---|
   | **Legal Company Name** | Required. The reseller's registered name |
   | **Email** | Required. Must be a valid email address |
   | **Mobile Phone** | Required, at least 6 digits, with a country selector defaulting to the US |

3. Click **Submit**, or **Cancel** to abandon.

The reseller now appears in the **Reseller** dropdown on the campaign wizard.

**Deleting a reseller.** Click the bin icon and confirm. Do not delete one that is
attached to a live campaign.

---

## SMS/Calling Rates

Two screens, under **Admin ▸ SMS/Calling Rates**. They answer different questions
and it is worth knowing which to open.

- **Rate Details** — "what does *this* number or *this* country cost?" One answer
  at a time. Use it before dialling something unfamiliar.
- **Destinations** — "what does *everything* cost?" The whole price list, which
  you can export. Use it for budgeting, or to send finance a price list.

---

## Rate Details

**Admin ▸ SMS/Calling Rates ▸ Rate Details.** The header reads **SMS/Calling
Rates › Outbound Rates**, with the line *"What each destination costs to call or
text, per minute or per message."*

When you open it, the screen has already looked up your own country and shown
those rates. You do not have to search to see something.

### Searching by country

1. In **Search By**, choose **Country**.
2. In the box beside it, pick a country from the list. Each entry has its flag
   beside it, so you can scan for it visually.
3. Click **Submit**.

### Searching by phone number

1. In **Search By**, choose **Phone**.
2. A phone box appears with a country flag selector. Type the number you want to
   check. The country code is set by the flag selector and cannot be typed over.
3. Click **Submit**.

Use this when you have a number in front of you and do not know which country it
belongs to — for example a number a customer left on a voicemail.

### Reading the results

Results appear as cards, one per rate. Each card shows the country's flag, the
country name, an icon and label for the kind of connection, and the price:

| Label on the card | What it is |
|---|---|
| **Toll-Free** (landline icon) | An inbound rate — what it costs you to *receive* a call on that kind of number |
| **Mobile** (mobile icon) | An outbound call to a mobile in that country |
| **Landline** (landline icon) | An outbound call to a landline in that country |
| **SMS** (envelope icon) | Sending a text message to that country |

The price is shown as **Rates: $x.xxxx** — per minute for calls, per message for
texts.

If nothing is found you see *"No matching records were found for the selected
country or phone number."* That means no price is published for that
destination, which usually means we do not sell calls there. It does not mean the
calls are free.

---

## Destinations

**Admin ▸ SMS/Calling Rates ▸ Destinations.** The header reads **Destinations and
rates** — *"Everywhere you can call, with its dialling code and what a call there
costs."*

This is the full list of every destination, roughly 250 of them, with its dialling
code. The list of destinations appears instantly. **The prices do not**, and that
is by design: the pricing service answers one country per request, so fetching all
of them takes hundreds of separate lookups. The page therefore loads prices in
small batches and tells you exactly which rows have a real price and which do not.

### The card heading

Under **The price list** you see either:

- *"250 destinations. 42 priced so far — prices are fetched one country at a
  time, so the rest load as you go."*, or
- *"All 250 destinations have been priced."* once everything is in.

### Finding a destination

Use the **Find a destination** box. The hint reads *"By country, by dialling code,
or by pasting a number you are about to call"*, and the example is
*"United Kingdom, 44, or +44 20 7183 8750"*. All three work — you can paste a
whole phone number and it will find the right country.

### The table

| Column | What it shows |
|---|---|
| **Destination** | Flag and country name |
| **Code** | Its international dialling code |
| **Outbound** | Cost per minute to call there |
| **Inbound** | Cost per minute to receive |
| **SMS** | Cost per message |
| *(last column)* | The row's state — see below |

### The four row states

This is the important part of the screen. A blank price could mean "free", so
every row says which of four things it actually is.

| State shown | What it means | What to do |
|---|---|---|
| *(blank — a price is shown)* | The price is real and has been fetched | Nothing |
| **Not loaded** with a **Load price** link | Nobody has asked for this one yet | Click **Load price** to fetch just that row |
| **Loading…** | It is being fetched right now | Wait a moment |
| **Not sold** | No price is published for that destination | Do not assume it is free. It means we do not sell calls there |
| **Failed** (in red) | The lookup did not come back | Click **Load price** again, or use **Load remaining prices** |

The note under the table repeats the key point: *"A price only appears once it
has been fetched. 'Not sold' means no price is published for that destination —
it is not the same as a price of nothing."*

### Loading prices in batches

1. Click **Load [n] remaining prices** at the top right. It fetches them eight at
   a time, filling the table in as it goes.
2. While it is running the button changes to **Stop**. Click **Stop** to halt it —
   it stops after the batch in progress, so you may see a few more rows arrive.
3. Restart it any time; it picks up where it left off and does not re-fetch rows
   you already have.
4. When everything is priced the button reads **All loaded** and is greyed out.

Leaving the page loses the prices you loaded — they are fetched fresh each time
you open the screen. If you want a lasting copy, export it.

### Exporting the price list

1. Click **Export CSV**.
2. A file called **destinations-and-rates.csv** downloads.

The file has seven columns: **Destination**, **Country code**, **Dialling code**,
**Outbound**, **Inbound**, **SMS**, **Status** — where Status reads *Priced*,
*Not sold*, *Could not load* or *Not loaded*.

**Load the prices first.** The export writes out whatever is on screen, so
exporting before loading gives you a file of empty prices all marked *Not loaded*.
The usual sequence is: click **Load remaining prices**, wait for it to finish,
then click **Export CSV**.

---

## Templates

Templates save you from setting the same thing up over and over. There are two
kinds, and they are unrelated:

- **User Settings templates** — a saved bundle of a person's settings, applied
  when you create or edit someone.
- **Call Handling templates** — a saved set of routing rules, applied to a phone
  number.

Both live under **/admin-settings/templates/** and both are admin-only.

---

## User Settings templates

**Admin ▸ Templates ▸ User Settings.** The header reads **Templates › User
Settings** — *"Saved bundles of user settings you can apply when creating or
editing someone."*

### What they are for

When you add a new person you would otherwise have to set their time zone,
opening hours, recording rules, caller ID and greetings by hand, and get them all
right. A template holds those answers once. Adding a salesperson? Apply the
"Sales" template and the whole set is filled in.

### The screen

A **Search** box, an **Add User Settings Template** button, and a table:

| Column | What it shows |
|---|---|
| **Name** | The template name. Click it to open and edit |
| **Created** | When it was made |
| **Updated** | When it was last changed |
| **Actions** | A pencil to edit and a red bin to delete |

When empty: *"No user settings templates found."*

---

### ⚠ The "Company Default" row — do not treat it as a template

One row in this list is called **Company Default** and carries a small badge
reading **Company record**. It is *not* a template. It is where your company's own
settings live — your phone rules, emergency address, holidays and policies.

The screen protects you from this. Clicking the name does **not** open the
template editor; it takes you to **Admin ▸ Company ▸ Company Rules**. Its
**Actions** column shows no pencil and no bin, only a link reading **Open company
settings**.

**Never try to work around this.** Editing that row as though it were a template
would overwrite your company-wide rules while you believed you were editing a
template, and deleting it would wipe every company-wide setting you have. Leave it
alone and change company settings on the company screen where they belong.

---

### Creating a User Settings template

1. Click **Add User Settings Template**. A wide panel opens with two tabs:
   **Settings & Permissions** and **Greetings**.
2. Fill in the first tab, click **Next**, fill in the second, click **Submit**.
   **Prev** goes back; **Cancel** abandons the lot.

#### Tab 1 — Settings & Permissions

**Name** — required. Give it a name people will recognise: "Sales", "Support",
"Warehouse".

Then a series of cards. Most cards have a **Change** button that opens a small
window, and — importantly — two switches of their own:

| Switch | What it means |
|---|---|
| **Give this to everyone** | On, this value is copied onto everyone the template applies to. Off, people keep whatever they have |
| **Lock it** | On, nobody can change it on their own phone. Off, a person may change it themselves |

Those two together let you say the thing admins most often mean — *everyone gets
this, and nobody may change it* — which one switch could never express.

**The cards:**

**Where this company works** — the country and clock everything else is measured
against: opening hours, holidays, and the times in reports. Click **Change** to
set it. If it is unset the row warns *"Not set yet. Nothing that depends on the
clock will behave predictably until it is."* Set this first.

**When you are open** — opening hours. Click **Change**. Either 24 hours a day
(*"Open 24 hours, every day. Nothing is ever treated as out of hours."*) or set
per weekday. Calls outside these hours go to the closed-hours destination set on
the number they dialled.

**Call recording** — click **Change** to open **Automatic & On Demand Call
Recording**, which has two halves:

  - **Automatic Call Recording** — switch it on and choose a **Recording
    Direction**:

    | Option | What is recorded |
    |---|---|
    | **All** | Every call, in and out |
    | **Incoming** | Calls coming in only |
    | **Outgoing** | Calls going out only |

    You can play the **Call Recording Announcement** the caller will hear.

  - **On-demand Call Recording** — lets people start and stop recording
    themselves from the phone keypad during a call. You can play the
    **Announcement on Start** and **Announcement on Stop**.

  Click **Submit** in that window to keep the choice.

**Transcription** *(only on plans that include it)* — **Write calls out as text**.
Applies to recorded calls. Turning it off also turns off call monitoring below.
*Marked "coming soon" — the choice is saved but nothing writes calls out as text
yet.*

**Call monitoring** *(only on plans that include it)* — **Look through
transcripts automatically**, to flag calls worth a supervisor's attention. Cannot
be turned on unless transcription is on above. *Also marked "coming soon".*

**The number people see** — click **Change** to open **Display Number**:

  - **Incoming number** — **Yes** or **No**: whether to show the number the
    caller is using to call you.
  - **Masking** — how to alter the number shown:

    | Option | What it does | What to type in the box below |
    |---|---|---|
    | **None** | Show the number as it is | (nothing — the box is hidden) |
    | **Strip** | Remove digits | A number from 2 to 5 |
    | **Replace** | Show something else entirely | A complete number or text, 3–15 characters |
    | **Prefix** | Add characters at the start | 2–5 letters or digits |
    | **End** | Add characters at the end | 2–5 letters or digits |

  - **If number is blocked or unknown, show my number instead** — a switch.

  Click **Submit** in that window. *Marked "coming soon" — this is saved but the
  call switch takes the outgoing number from each person's own record under
  **People**, so setting it here does not change what appears on calls yet.*

Click **Next**.

#### Tab 2 — Greetings

One card, **Recorded messages**: *"What a caller hears at each point. Each one is
off until you turn it on and choose a recording."*

Four rows, each with a switch:

| Row | What the caller hears |
|---|---|
| **Welcome message** | Played as soon as the call is answered, before it rings anybody |
| **On-hold music** | What the caller hears while they are holding *(not offered on the Starter plan)* |
| **Voicemail message** | What the caller hears before they leave a message |
| **Ringback tone** | What the caller hears instead of the usual ringing while they wait |

Turn a row on and two more things appear:

- **Which recording** — a picker. Upload a new file, or choose one already
  recorded. Each row lists only its own recordings, so a welcome message will not
  appear in the on-hold list. If you turn a row on you **must** choose a
  recording, or you cannot submit.
- **Give this to everyone** — on, this recording is copied onto everyone; off,
  people keep what they have.

*Note on the card: your choices are saved, but call routing does not play
recordings yet. Nothing is lost — whatever you set starts playing when it does.*

3. Click **Submit**. You see *"Template saved successfully!"*

### Editing and deleting

- **To edit:** click the template's name, or the pencil in **Actions**. The panel
  reopens titled **Update User Settings Template ([name])**. Change what you want
  and **Submit**.
- **To delete:** click the red bin. A box titled **Delete Confirmation** asks
  *"Are you sure, you want to delete this template?"* Confirm.

Deleting a template does not undo it on people it was already applied to — their
settings stay as they are.

### Applying a User Settings template to a person

Templates are applied when you create or edit somebody:

1. Go to **Admin ▸ People** and add or edit a person.
2. On the first step, find the **Provisioning** section — *"Apply a saved
   template to fill the remaining steps, or configure them yourself."*
3. Under **Use an existing template?** choose **Yes**.
4. Pick your template from the **Template** dropdown.
5. Carry on through the rest of the steps — they arrive already filled in, and
   you can still change anything before saving.

Choosing **No** means you set everything by hand.

---

## Call Handling templates

**Admin ▸ Templates ▸ Call Handling.** The header reads **Templates › Call
Handling** — *"Reusable call-routing rules you can apply to numbers, queues and
people."*

### What they are for

Every phone number needs to know what to do with a call: who to ring, how long
for, what to do out of hours, whether to record. If you have twenty numbers that
should all behave the same way, set the rules up once as a template and apply it.

### The screen

A search box (**Search Call Queue**), an **Add Call Handling Template** button,
and a table:

| Column | What it shows |
|---|---|
| **Name** | The template name. Click to open and edit |
| **Created** | When it was made |
| **Last Modified** | When it last changed |
| **Actions** | A pencil to edit and a red bin to delete |

When empty: *"No call handling templates found."*

### Creating one

1. Click **Add Call Handling Template**. A wide panel opens titled **Add Call
   Handling Template**, with three tabs:

   | Tab | What it covers |
   |---|---|
   | **Settings & Permissions** | The template's name, caller-ID conditions and general permissions |
   | **Call Handling** | The routing itself |
   | **Media** | The recordings played to callers |

2. On the first tab, type a **Template Name** at the top. This field only appears
   when you are building a template, which is how you know you are in the right
   place.
3. Set the conditions you want. **Allow Caller ID** lets you act differently on
   calls from a given country code or area code — tick it and add the codes.
4. Move to **Call Handling**. It has its own sub-tabs:

   | Sub-tab | What it sets |
   |---|---|
   | **Business Hours** | Where calls go during opening hours |
   | **Closed Hours** | Where calls go outside them. *Hidden if you set the line to be open 24 hours — there are no closed hours to configure* |
   | **Setting & Permission** | Recording and related rules for this routing |

5. Move to **Media** and choose the recordings a caller hears.
6. Click **Submit**.

### Editing and deleting

- **To edit:** click the name or the pencil. The panel reopens as **Update Call
  Handling Template**.
- **To delete:** click the red bin, then confirm *"Are you sure, you want to
  delete this template?"*

### Applying a Call Handling template to a number

1. Go to **Admin ▸ Numbers ▸ All numbers**.
2. Find the number and click **Set Forwarding** in its row. (If the number is
   already forwarded, its current destination is shown instead — click that to
   change it. If **Set Forwarding** is grey, the number is assigned to a person,
   or your role does not have permission.)
3. A panel opens titled **Update Forwarding**, starting on the **DID Info** tab.
   It shows the number's **Name**, **Site**, **Location**, **Number type**, and
   for local numbers its **State/Province** and **Area Code**.
4. Tick **Choose Template**.
5. A dropdown appears beside it. Pick your template by name.
6. The remaining tabs fill in with the template's rules. Look through them and
   change anything that should differ for this number.
7. Work through to the end and save.

Applying a template copies its rules onto the number. Changing the template
afterwards does not change numbers you already applied it to — reapply it to
those.

---

---

# Part 15 — AI receptionists, chat agents and Captain


This part of the manual covers everything under **AI Tools** in the left menu, plus the **Captain** menu.

You do not need any technical knowledge. Every step below is something you click or type on screen.

---

## Where everything lives

In the left-hand menu there are two AI menus.

**AI Tools** (the main one):

| Menu item | What it is for |
|---|---|
| **AI Receptionists** | AI that answers your phone calls. |
| **Chat Agents** | AI that answers chats on your website. |
| **Playground** | A safe place to test any agent before customers see it. |
| **Sessions** | The history of every AI call and every AI chat. |
| **Settings** | Which agent answers on Facebook, WhatsApp, Telegram, Instagram, phone calls and website chat. |

**Knowledge Base** is where you store the facts your agents answer from. You reach it from the AI Tools area (the **Knowledge Base** screen, with the **Add Knowledge Base** button).

**Domain** is a screen that lists the websites your chat agents are allowed to use. It is **hidden from the menu**. If you need it, type the address in your browser: `/admin-settings/knowledge/domain`.

**Captain** is a separate menu with its own chatbot system: **Playground, Assistants, Documents, FAQs, Scenarios, Actions, Inboxes, Settings**.

> One important idea before you start. An **AI Receptionist** talks on the phone. A **Chat Agent** types in a chat window on your website. They are built the same way, but they are not the same thing, and they do not share a phone number.

---

## AI Receptionists

### What you see when you open the screen

Go to **AI Tools → AI Receptionists**.

At the top you get five summary boxes:

- **Total receptionists** (with "All live" or "3 live" underneath)
- **Calls handled (7d)**
- **Resolution rate**
- **Avg call duration**
- **Overall sentiment** (a face and a score, or "Not analyzed")

Below that there is a search box (**Search receptionists by name...**), an **All** / **Live** filter, and two buttons at the top right: **Analytics** and **Create New Receptionist**.

The table has these columns:

| Column | Meaning |
|---|---|
| **AI Receptionist Name** | The name you gave it. |
| **Status** | **Live**, **Paused** or **Draft**. Click it to switch between Live and Paused. |
| **Caller Id** | The phone number this receptionist answers on. Says **Assign Caller Id** if there is none yet. |
| **Sentiment** | How happy callers sounded, e.g. "positive · 72". Shows **Not analyzed** if there are no calls yet. |
| **Last Updated** | Date and time of the last change. |
| **Actions** | Four round buttons: **Test call**, **Edit Prompt**, **Edit**, **Delete**. |

### Creating a receptionist — the seven steps

Click **Create New Receptionist**. A step bar appears across the top:

**1. Basics → 2. Voice & Persona → 3. Greeting & Hours → 4. Website → 5. Pick pages → 6. Review → 7. Advanced Settings**

You can click any step in that bar to jump back. If you try to leave the page half-way, a box appears: **"Leave the wizard?"** with **Stay** and **Discard & leave**.

---

#### Step 1 — Basics

Heading: *"What kind of receptionist do you need?"*

**Identity** panel:

1. **Receptionist name \*** — type a name, for example `Reception Desk Assistant`. Letters, numbers and spaces only. Maximum **70 characters**; a counter under the box tells you how many you have used.
2. **Company / Brand \*** — your business name, for example `Example Business`. The AI says this out loud to callers.
3. **Use case** — a dropdown of ready-made templates. Picking one **fills in the opening line and the system prompt for you**. Leave it as **Select a template** if you want to write everything yourself.
4. **Short description (internal only)** — a note for your own team. Callers never hear it.

**Site** panel:

5. **Select the site this agent belongs to.** Pick your office/location from the dropdown. The site's timezone is used for schedules and reports. Your head office is marked **(Main Site)**.

**System prompt** panel:

6. **System prompt** — the master instructions. This is the single most important box on the screen. Tell the AI *who it is*, *what it does*, and one or two hard rules. The screen's own advice: short prompts work better than long ones.

Click **Continue - Pick a voice**.

---

#### Step 2 — Voice & Persona

Heading: *"Voice & persona"*.

Every voice automatically answers in the caller's own language, so there is no language setting to worry about here. The banner says **Auto-Multilingual**.

Filters at the top right:

- Gender: **All**, **Female**, **Male**
- Accent: **Multilingual**, **English (US)**, **Hindi (IN)**, **Spanish (ES)**

There is also a search box: **Search by name, accent, or style...**

Below is a grid of voice cards. Each card shows the voice name, whether it is female or male, the accent, a few style tags and a short description.

1. Click the round **▶** button on a card to hear a sample.
2. Click the card (or its **Select** button) to choose it. The chosen card turns purple and the button says **Selected**.

The standard voices are:

| Voice | Gender |
|---|---|
| Alloy | Female |
| Ash | Male |
| Ballad | Male |
| Coral | Female |
| Echo | Male |
| Sage | Female |
| Shimmer | Female |
| Verse | Male |

Click **Continue - Greeting & Hours**.

---

#### Step 3 — Greeting & Hours

Heading: *"Opening line & business hours"*.

**Opening line** — the first thing the caller hears. Type it yourself, or click one of the four ready-made styles underneath:

- **Friendly greeting**
- **Professional intro**
- **Quick triage**
- **Holiday message**

Clicking one replaces the text in the box. You can then edit it.

**Business hours (optional)** — these are the hours your **human** agents are online. During those hours the AI can transfer a caller to a person.

1. Click **Set business hours**.
2. Choose 24 hours or a weekly schedule and save.
3. The current setting is shown next to the button, e.g. `24 Hours` or the schedule name, or **Not configured**.

A blue note explains: outside those hours, the receptionist tells callers you are closed and offers to book a callback with the assigned manager. You do not have to set that up separately.

**Business hours behavior** — what should happen during business hours.

4. Turn the switch **ON** to let the AI forward calls to a person.
5. The **Forward Type** and the destination are shown. Click **Edit** to change them. A box called **Edit Forwarding Destination** opens with these choices:

| Forward Type | What happens |
|---|---|
| **Ring My Device** | Rings your own phone/app. |
| **Send to Voicemail** | Takes a message. |
| **Play an Announcement** | Plays a recorded message. |
| **Forward to Extension** | Rings one person's extension. |
| **Forward to External Number** | Rings an outside phone number. |
| **Forward to IVR** | Sends the caller into a phone menu. |
| **Forward to Call Queue** | Puts the caller in a queue for the next free agent. |
| **Forward to Group** | Rings a department/group. |
| **Hangup** | Ends the call. |

6. Press **Save** in that box.

**Manager Configuration** — who owns callbacks.

7. Turn the switch **ON** to let the AI offer callers a callback. If you leave it **OFF**, the manager picker is locked and the AI only takes voicemails.
8. **Manager who owns callbacks & escalations** — choose a person. Start typing to search; the list loads more as you scroll.

That manager receives the caller's name, phone number, preferred callback time and a snippet of the transcript for every callback.

Click **Continue - Knowledge**.

---

#### Step 4 — Website (teaching the receptionist)

Heading: *"Knowledge — your website"*.

You have two routes here.

**Route A — reuse knowledge you already have.**

1. Under **Pick a knowledge base**, search with **Search knowledge bases...**
2. Click any row to select it. Each row is tagged **Chat** or **Voice** so you can see where it came from.

**Route B — scan a website.**

1. Click **Start** at the top.
2. Type your address in **https://yourcompany.com** and press Enter, or click **Continue to Pick pages**.
3. A progress box appears: *Scanning your website...* with four stages — **Fetching pages → Reading content → Grouping by type → Picking the best pages**.
4. When it finishes it tells you how many pages it found.

If you have no website, click **I'll add pages manually** and go straight to the next step.

---

#### Step 5 — Pick pages

The pages found are grouped into folders such as **Pricing & Plans**, **Features & Services**, **Help & Contact**, **Company Info**, **Blog**, **Legal & Trust**, **Developers & Integrations**, **Industries & Use Cases**.

1. Click a folder heading to open it.
2. Tick the pages you want the receptionist to learn. Sensible ones are already ticked.
3. To add a page that was not found, paste it in the **https://yourcompany.com/page** box and click **Add**. It appears as a chip you can remove with the **×**.

**Add content** (below the page list) — this is where you type facts by hand.

4. Type or paste anything: opening hours, prices, address, refund policy, support contacts. Write it in plain English, one topic per paragraph. A word counter runs underneath.
5. Click **Add this content**. It appears in a list; remove it with the **×**.

Tip shown on screen: include exact numbers, dates and policies, so the receptionist answers precisely instead of guessing.

> Note: the drag-and-drop PDF box on this step is currently switched off. To use a PDF, upload it first on the **Knowledge Base** screen (see section 3), then come back and pick it under **Or pick an existing one**.

Click **Continue to Review**.

---

#### Step 6 — Review

Heading: *"Review knowledge"*, then *"Here's what your receptionist will know"*.

Four counters at the top: **Sources**, **Documents**, **FAQs**, **Training** (roughly 3 minutes).

Two tabs: **Documents** and **FAQs**, each with a count.

1. Use the search box (**Search documents…** / **Search FAQs…**) to find an item.
2. Click **Add document** or **Add FAQ** to write one yourself. You get a **Paste text** option with a title and a body.
3. On any card, click the **⋮** menu for:
   - **📄 View Source Document** — see where the answer came from
   - **✎ Edit** — change the wording
   - **⎘ Duplicate** — make a copy
   - **🗑 Delete** — remove it

While the AI is still working you will see **Generating summary...** or **Generating FAQs...**. Wait for that to finish before moving on.

Click **Continue to Advanced Settings**.

---

#### Step 7 — Advanced Settings

Heading: *"Advanced settings"*.

**Enable Call Monitoring** and **Enable Transcripts** — shown at the top. These are switched on for you and cannot be changed here; every call is transcribed for compliance and quality.

**Data Collection**

1. The main switch turns caller-detail collection on or off. Off means the AI only records the caller's phone number.
2. Tick the details you want. For each ticked detail choose **Mandatory** or **Optional**:

| Field | Notes |
|---|---|
| **Name** | 🔒 Always asked. Cannot be turned off. |
| **Phone** | 🔒 Always asked. Cannot be turned off. |
| **Email** | Optional to include. |
| **Date of Birth** | Optional to include. |
| **Address** | Optional to include. |

**Mandatory** means the AI keeps politely re-asking until the caller answers. **Optional** means it asks once and moves on.

**Push to CRM**

3. Turn on to create a contact in your CRM automatically, with the full transcript attached. You must have data collection on first.
4. Choose the CRM from the dropdown. Only CRMs you have actually connected appear (for example **HubSpot**, **Monday**). If you have none, it says **No connected CRM available**.

**Routing** — the same human-handoff switch and manager picker as step 3, repeated here for convenience.

**Timing settings**

| Setting | What it does | Limits |
|---|---|---|
| **Max Session Duration** | Ends the call automatically after this long. | 1 to 1800 seconds (30 minutes) |
| **Idle Reminder** | How long to wait in silence before the AI nudges the caller. | 1 to 1800 seconds |
| **Idle Reminder Retry** | How many nudges before hanging up. | 1 to 30 |

Click **Create Receptionist** (or **Update Receptionist** if you are editing).

---

### Giving the receptionist a phone number

A receptionist does nothing until a number points at it.

1. On the **AI Receptionists** list, find your receptionist.
2. In the **Caller Id** column, click **Assign Caller Id**. (When you are inside a receptionist, click **+ Assign Caller Id** in the header instead.)
3. The **Assign Caller ID** box opens. Search with **Search numbers...** (digits only).
4. Each number in the list is labelled: **Free** / **Paid**, **Assigned to User**, **Assigned to this Receptionist**, or **Forwarded**.
5. Click **Assign** next to the number you want.
   - If the number already belongs to a person, a confirmation appears: **Re-assign Caller ID?** Click **Yes, Re-assign**.
   - If the number is already forwarding somewhere, use **Remove Forwarding** first.
6. Click **Done**.

If you have no spare numbers, click **Add Additional Number** — it takes you to the buy-a-number screen.

### Testing a receptionist

1. On the list, click the **Test call** button in the **Actions** column.
2. A call widget opens in the corner of the page and dials your receptionist. Talk to it through your computer's microphone.

You can also use the **Playground** (section 4), which is the better place for longer testing because those sessions do not count towards your analytics.

### Editing without going through the wizard

Click the **Edit** button on a row. You get a workspace with tabs instead of steps:

**Overview · Basics · Voice & Persona · Greeting & Hours · Knowledge Base · Review · Advanced Settings**

The header shows the name, **Live** or **Deleted**, the brand, the assigned caller ID, calls this week, resolution rate and sentiment, plus an **Update Agent** button.

To change only the instructions, use the **Edit Prompt** button on the list instead. It opens a box called **System Prompt** with one large text area. Click **Update**.

### The Analytics screen

Click **Analytics** at the top of the AI Receptionists list.

**Controls at the top**

- Date range: **Today**, **Yesterday**, **Last 7 days**, **Last 30 days**, **Last 90 days**
- Receptionist: **All receptionists**, or one of them
- **Export CSV** — downloads the numbers as a spreadsheet
- **PDF Report** — builds a PDF of the page
- **Back to list**

**The six headline numbers**

- **Total calls**
- **Resolution rate**
- **Avg call duration**
- **Live transfers** (a lower number is better here)
- **CSAT (post-call)**
- **Overall sentiment**

**The panels below**

| Panel | What it shows |
|---|---|
| **Per-receptionist breakdown** | How each receptionist is doing. Pick one above to drill in. |
| **Call volume** | Daily bars of inbound calls. Click a day for an hour-by-hour view. |
| **Call outcomes** | Where calls ended up over 7 days. |
| **Sentiment trend** | Caller sentiment score (0–100) at the end of the call. |
| **Talk-to-listen ratio** | The AI should talk 35–55% of the time. Higher means the caller cannot get a word in. |
| **Top conversation topics** | What callers ask about most. |
| **Per-receptionist performance** | Table: Receptionist, Calls, Res%, Sent. |
| **Peak call hours** | Which hours are busiest. Darker bars mean more calls. |
| **Unanswered caller questions** | Questions the AI could not answer. Pick a receptionist, then answer each one so it learns. |

---

## Chat Agents

Go to **AI Tools → Chat Agents**.

### The list screen

Buttons top right: **Analytics** and **Create New AI Chatbot Agent**. Below them, a search box (**Search agents by name...**) and an **All** / **Live** filter with counts.

Five summary boxes: **Total agents**, **Conversations (period)**, **Resolution rate**, **Avg confidence**, **Overall sentiment**.

The table columns are **Agent**, **Status** (Live / Paused, click to change), **Conversations**, **Resolution**, **Sentiment**, **Last updated**, **Actions**.

The **Actions** buttons are:

| Button | What it does |
|---|---|
| **Play** | Opens the agent in the Playground for testing. |
| **Configure** | Opens the widget designer and the embed code. |
| **Edit agent** | Opens the full wizard to change any setting. |
| **Edit prompt** | Opens just the **System Prompt** box. |
| **Delete** | Removes the agent. |

### Creating a chat agent — the six steps

Click **Create New AI Chatbot Agent**. The step bar shows:

**1. Identity & Behavior → 2. Website → 3. Pick pages → 4. Review → 5. Handoff → 6. Advanced Settings**

---

#### Step 1 — Identity & Behavior

Heading: *"Who is the bot, what does it sound like, what should it talk about?"*

| Field | What to enter |
|---|---|
| **Bot name \*** | For example `Aria`. Letters, numbers and spaces. Max **70 characters** with a counter. |
| **Company / Brand \*** | Your business name, e.g. `Example Business`. |
| **Primary language** | **English**, **Spanish** or **Hindi**. |
| **Role / use case** | A template. Picking one auto-fills the welcome message and system prompt. |
| **Select the site this agent belongs to** | Your office/location. Sets the timezone used for schedules and reports. |

**Welcome message** — the first thing every visitor sees when they open the chat window. Type your own, or click one of the ready-made styles: **Friendly greeting**, **Professional intro**, **Quick triage**, **Promo / offer**. Any greetings you have saved before appear as **Custom 1**, **Custom 2** and so on.

**System prompt** — the master instruction. Tell the bot who it is and what rules to follow.

If you are editing an existing agent, there is also a **Manage custom FAQs** button that jumps you straight to the Review step.

Click **Continue**.

---

#### Step 2 — Website

Exactly the same as the receptionist's Website step:

1. Either pick an existing knowledge base from the list (search with **Search knowledge bases...**), or
2. Click **Start**, type your address in **https://yourcompany.com** and click **Continue to Pick pages**.
3. Or click **I'll add pages manually**.

---

#### Step 3 — Pick pages

Same as the receptionist:

1. Open each category and tick the pages to use.
2. Add extra pages one at a time in the **https://yourcompany.com/page** box, then **Add**.
3. Type facts by hand in the **Add content** box and click **Add this content**.

Click **Continue to Review**.

---

#### Step 4 — Review

Counters: **Sources**, **Documents**, **FAQs**, **Training (~3 min)**.

Two tabs, **Documents** and **FAQs**. Search, add, and use the **⋮** menu on each card to **View Source Document**, **Edit**, **Duplicate** or **Delete**.

This is the step to use if you want to correct something the AI misread from your website.

Click **Continue to Advanced Settings** (this takes you to Handoff first).

---

#### Step 5 — Handoff

Heading: *"Handoff & availability"* — *"When the bot can't help, when is your team available, and where should the conversation go?"*

**Business hours**

1. Click **Set business hours** and set when your human agents are online to take a chat.
2. Outside those hours the bot tells visitors you are closed and offers a callback with the assigned manager.

**Business hours behavior**

3. Turn the switch **ON** to let the bot transfer a live chat to a person.
4. **Forward type** is fixed and read-only: **Forward to Chat Queue**. Chat agents only hand off to a chat queue. If you need phone forwarding, use an AI Receptionist instead.
5. **Chat queue** — choose which queue from the dropdown (**Select a queue...**).

**Manager Configuration**

6. Turn the callback switch **ON** to let the bot offer to book a callback.
7. **Manager who owns callbacks & escalations** — pick the person. They receive the visitor's name, email, preferred callback time and the chat transcript.

Click **Continue to Advanced Settings**.

---

#### Step 6 — Advanced Settings

**Data Collection** — what the bot politely asks visitors for.

| Field | Notes |
|---|---|
| **Name** | Always asked, always Mandatory. |
| **Phone** | Always asked, always Mandatory. |
| **Email** | Tick to include, then choose Mandatory or Optional. |
| **DOB** | Tick to include, then choose Mandatory or Optional. |
| **Address** | Tick to include, then choose Mandatory or Optional. |

**Mandatory** = the bot keeps politely re-asking. **Optional** = it asks once and moves on if the visitor skips.

**Push to CRM** — turn on to create a contact automatically with the chat transcript attached. Choose a connected CRM from the dropdown. Data collection must be on first.

**Advanced behavior**

| Setting | What it does | Limits |
|---|---|---|
| **Max Session Duration** | Ends the chat after this much total time. | 1 to 1800 seconds |
| **Idle Reminder** | How long to wait in silence before the bot nudges the visitor. | 1 to 1800 seconds |
| **Idle Reminder Retry** | How many nudges before closing the chat. | 1 to 30 |

Save to finish.

### Editing a chat agent later

Click **Edit agent**. You get tabs instead of steps:

**Overview · Identity & Behavior · Knowledge Base · Review · Handoff · Advanced Settings**

The **Overview** tab summarises **Documents**, **FAQs**, **Custom answers**, **Website sources** and **Uploaded docs**, with panels listing the actual FAQs and documents.

### Getting the chat widget onto your website

This is the **Configure** button on the agent's row. It is a two-step box: **Step 1 of 2 — Design**, then **Step 2 of 2 — Deploy**.

**Step 1 — Design**

1. Pick an **Accent preset** — six colour circles are offered, plus **Custom** (opens a colour picker) and **Reset**.
2. Fine-tune the six individual colours if you want:

| Colour field | What it paints |
|---|---|
| **Header** | The top bar of the chat window. |
| **Bubble** | The background of the bot's message bubbles. |
| **Bubble text** | The text inside those bubbles. |
| **Launcher** | The round chat button on your site. |
| **Send button** | The send arrow. |
| **Loader** | The typing/loading dots. |

3. Use the preview switch — **closed**, **open**, **chat** — to see how it will look.
4. Click **Save and continue**.

**Step 2 — Deploy**

5. Type the website the widget is allowed to appear on in the box marked **example.com**. This is required — the widget only renders on the domain you list here.
6. Click **Copy** to copy the snippet. It looks like this:

```
<script
  src="…"
  data-widget-mode="chat"
  data-widget-key="…"
  data-position="bottom-right"
  data-label="Need Help?"
  async
  type="text/javascript">
</script>
```

7. Paste it into your website's pages, just before the closing `</body>` tag. Your web developer or your website builder's "custom code / footer script" box is the right place.
8. Click **Finish**.

Once the snippet is on your site, the agent is live.

### The chat Analytics screen

Click **Analytics** on the Chat Agents list. Same date-range and agent filters as the receptionist analytics (**Today** to **Last 90 days**, **All agents**).

Six headline numbers: **Total conversations**, **Resolution rate**, **Avg confidence**, **Avg response time**, **Handoffs to human**, **CSAT score**.

Panels below:

| Panel | What it shows |
|---|---|
| **Conversation activity** | Volume over time; you can switch the line between **Volume**, **Resolved**, **Handoffs** and **Callbacks**. |
| **Conversations by hour** | Busiest times of day. |
| **Channels** | Where conversations came from. |
| **Per-agent breakdown** | Table: Agent, Conversations, Resolution, Avg response, Handoffs, Trend. |
| **Top user intents** | What visitors actually asked about, classified from transcripts. |
| **Top FAQs by usage** | Your most-triggered answers this week. |
| **Unanswered questions** | Questions the bot could not answer — your to-do list. |
| **Handoff funnel** | Where conversations end up. |
| **Conversation sentiment** | Positive / neutral / negative split. |
| **Languages detected** | What languages visitors wrote in. |
| **Top countries** | Where your visitors are. |
| **Cost & usage** | Total AI spend for the period. |

---

## Knowledge Base

The Knowledge Base is the library your agents answer from. One knowledge base can be attached to several agents.

### The list screen

You see a table with **Name**, **Agent**, **Created Date**, **Type** (PDF / TEXT / URL), **Data** (the actual files or links), and **Actions**.

- Click **Attached Agents** in the **Agent** column to see which agents use this knowledge base.
- The **Actions** column has **Edit** and **Delete**.
- **Delete** asks you to confirm. Once confirmed the knowledge base is gone.

Click **Add Knowledge Base** at the top right to add something new.

### The four ways to add knowledge

The **Add Knowledge Base** screen says: *"You can upload PDFs, create documents, or link web pages."* There are four cards.

---

**Card 1 — Upload PDF File**
*"Directly upload your file with the required information."*

1. Click the card.
2. Type a **Name**.
3. Choose your files. **PDF only.**
4. **Maximum 5 files.** **Maximum 10MB** each.
5. Save. When you edit later, the box shows an **Existing Files** list so you can see what is already in there.

---

**Card 2 — Blank Document**
*"Manually add the information to a blank document."*

1. Click the card.
2. Type a **Name**.
3. Type or paste into the **Content** box — the placeholder says *"Type or paste your content here..."*
4. Save.

Use this for things that are not written down anywhere: refund rules, out-of-hours policy, who to escalate to.

---

**Card 3 — Paste URL**
*"Scan information from URL link to document or website."*

1. Click the card.
2. Type a **Name**.
3. Paste a web address into the **https://example.com** box.
4. Add more rows if you need them. **You can add up to 5 URLs only** — the screen says so and will not let you add a sixth.
5. Save. The system reads those pages and turns them into answers.

---

**Card 4 — Attach Global Knowledge Base**
*"Connect predefined global knowledge sources to your agent."*

1. Click the card.
2. In **Select agent**, choose one or more agents. You must pick at least one.
3. Save. Those agents can now use the shared, company-wide knowledge.

> This fourth card is hidden when you arrive at this screen from inside the receptionist or chat-agent wizard. You will only see three cards in that case. Go to the Knowledge Base screen directly to get all four.

### Attaching knowledge to an agent

There are two directions:

**From the agent (the usual way).** In the wizard, on the **Website** step, choose **Or pick an existing one** and select the knowledge base from the list. Each entry is tagged **Chat** or **Voice** so you can tell where it came from.

**From the knowledge base.** Open the Knowledge Base list and click **Attached Agents** on the row to see and manage which agents are using it.

### Seeing and deleting knowledge

- To see what is inside: look at the **Data** column, which lists the URLs, the files or the text.
- To change it: click **Edit**. The right editor opens automatically depending on the type — text opens the blank-document box, URL opens the paste-URL box, PDF opens the upload box.
- To remove it: click **Delete** and confirm. You get a message: *"Knowledge Base deleted successfully!"*

---

## Playground — testing an agent

Go to **AI Tools → Playground**.

At the top: *"Test any AI Receptionist (voice) or Chat Agent in a safe sandbox. Sessions don't count toward analytics."* That last part matters — testing here will not spoil your reports.

Three counters: **Total Agents**, **Receptionists**, **AI Chatbots**.

**How to test**

1. On the left, choose the tab: **AI Receptionist** (voice) or **AI Chatbot** (chat).
2. Search with **Search agents...** if the list is long.
3. Click the agent you want. Each row shows the agent's name and whether it is a **Chat Agent** or a **Voice Agent**.
4. The middle panel loads the live session automatically:
   - For a **chat agent**, a chat window opens. Type and press Enter.
   - For a **receptionist**, a call starts. Speak into your microphone.
5. Pick a different agent on the left at any time to switch.

If you see *"Save the agent widget configuration first, then test it here"*, go to the agent's **Configure** button, save the widget settings once, then come back.

---

## Domain — allowing a website

This screen is **not in the left menu**. Reach it at `/admin-settings/knowledge/domain`.

It lists *"Domains your AI agents are allowed to read from when building answers."*

**Columns:** **Agent Name**, **Domain**, **Actions**.

**To add a domain**

1. Click the **Add** button at the top right.
2. **Agent** — pick the agent from the dropdown (**Select agent**).
3. **Domain** — type the address (**Enter domain**). It must be a valid web address.
4. Save.

**Actions on each row**

- **Widget** — opens **Code Preview**, showing the embed snippet for that agent and domain.
- **Delete** — removes the domain permission. Confirm when asked.

**The test-talk voice tester.** From this screen you can open a small voice tester. It shows a button saying **"Click here to call our AI assistant"**. Click it and speak — it places a live voice call to the agent through your browser, using the agent's own widget colours. Close the box to hang up. It is the quickest way to hear a voice agent without touching the phone system.

---

## Sessions — reading past AI conversations

Go to **AI Tools → Sessions**.

*"Every AI receptionist call & AI chatbot conversation — with transcripts, sentiment & outcomes."*

**Top controls**

- A date dropdown: **Today**, **Last 7 days**, **Last 30 days**, **All time**
- **Export CSV** — downloads everything you are currently looking at as `ai-sessions.csv`

**Seven summary boxes:** **Total sessions**, **Voice calls**, **Chat sessions**, **Avg duration**, **Resolution rate**, **Escalations / handoffs**, **Total cost**.

**Filtering**

1. Search box: **Search by contact, agent, intent or transcript...** — this searches inside the transcripts, so you can find "refund" or a customer's name.
2. Channel buttons: **All**, **Voice**, **Chat**.
3. Agent dropdown: **All agents**, or one.
4. Outcome dropdown: **All outcomes**, or one.

**The table columns:** **Channel**, **Agent**, **Contact**, **Started**, **Duration**, **Cost**, **Outcome**, **Sentiment**. A deleted agent is marked **Deleted**.

**Reading one conversation**

Click any row. A panel slides in from the side showing:

- **Session details**: **Channel** (📞 Voice or 💬 Chat), **Agent**, **Started**, **Duration**, **Cost**, **Outcome**, **Intent**, **Sentiment** (a graph plus a score out of 100), **CSAT** (stars out of 5)
- The **full transcript**, message by message

If there is nothing to show you will see **No transcript available.** or **Not analyzed** — that usually means the conversation was too short to score.

---

## AI Settings — putting agents on your channels

Go to **AI Tools → Settings**.

This screen answers one question: *which agent should reply where?*

There are two lists on the page.

### AI Bot

The AI **replies to the customer by itself**. Use this when you want the AI to handle the conversation.

Available channels here: **Facebook**, **WhatsApp**, **Telegram**, **Instagram**.

### AI Assistance

The AI **helps your human agent** rather than replying directly — it suggests answers to the person handling the conversation.

Available channels here: **Facebook**, **WhatsApp**, **Telegram**, **Instagram**, **On call**, **Chat Assistant**.

### How to assign

1. Find the channel row you want.
2. Click the **Select agent** dropdown next to it.
3. Choose one of your chat agents.
4. It saves immediately — you will see *"AI agent setting updated successfully"*. There is no Save button.
5. To remove an agent from a channel, click the small **×** in the dropdown to clear it.

> **Facebook, WhatsApp, Telegram and Instagram are the only channels that can run a full AI Bot.** **On call** and **Chat Assistant** appear under **AI Assistance** only — the AI helps the person, it does not take over.

> The **"Add your own AI Model"** area on this screen is not available yet. You cannot plug in your own OpenAI key here.

---

## Captain

Captain is a second, separate chatbot system with its own menu. It has its own assistants, its own documents and its own inboxes — it does not share them with the AI Tools agents above.

The menu is: **Playground · Assistants · Documents · FAQs · Scenarios · Actions · Inboxes · Settings**.

Most Captain screens have an **assistant switcher** at the top left. Whatever you do on the screen applies to the assistant selected there. Use it to **Switch between assistants**, and the small buttons beside it to **Add assistant** or **Manage assistants**.

### Playground

*"Test your assistant live before deploying it."*

1. Pick the assistant at the top.
2. Type in the **Type a message...** box and press Enter, or click **Send**.
3. The reply appears. Underneath a reply you may see:
   - little chips naming the **FAQs it used** — hover for the similarity score
   - a label **Handed off to a human agent** if the assistant gave up and passed the conversation on
4. **Typing...** means it is still thinking.

Use this before you put an assistant on a real inbox.

### Assistants

*"AI personas that power your Captain chatbot — instructions, guardrails, and behavior."*

Click **Add Assistant** to create one, or **Edit** on an existing one.

| Field | What it is for |
|---|---|
| **Name** | e.g. `Support Bot`. |
| **Description** | What does this assistant do? For your own reference. |
| **Instructions** | The main behaviour instructions. |
| **Product Name** | What you sell, e.g. `shoes, our SaaS platform`. |
| **Welcome message** | The first message the customer sees. |
| **Handoff message** | What it says when it passes the conversation to a person. |
| **Response guidelines (one per line)** | Style rules, e.g. `Keep replies under 3 sentences`. |
| **Guardrails (one per line)** | Hard limits, e.g. `Never share pricing without approval`. |

**Features** — four tick boxes:

- **Generate FAQs from resolved conversations**
- **Capture key details as memories from customer interactions**
- **Include source citations in responses**
- **Allow access to contact information**

Click **Save**. The built-in **default-assistant** cannot be deleted; your own ones can.

### Documents

*"A document in Captain serves as a knowledge resource for the assistant. By connecting your help center pages or guides, Captain can analyze the content and generate accurate FAQs for customer inquiries."*

**To add a document**

1. Click **Create a new document**.
2. **Document Type** — choose **URL** or **PDF File**.
3. If **URL**: paste the address (e.g. `https://example.com/help-article`), then choose **Pages to crawl**:

| Option | What it does |
|---|---|
| **Just this page** | Only the page you pasted. |
| **Up to 5 pages** | Also follows links on the same site, one level deep. |
| **Up to 10 pages** | As above, more pages. |
| **Up to 20 pages** | The largest crawl. |

Each linked page it finds becomes its own document. Pick a size that covers what you need — bigger sites need more pages.

4. If **PDF File**: choose the PDF from your computer.
5. Save. You will see *"The document has been successfully created."*, or a count if several were created.

**Document status** is shown on each row: **processing**, **ready** or **failed**. Wait for **ready** before relying on it.

**To edit a document**

1. Click the document.
2. Change the **Name**, and edit the **Content**. The content box says *"Extracted content will appear here — edit it to correct or trim what the assistant sees."* — trimming out menus, cookie banners and footers here makes answers much better.
3. Click **Save**.

**To turn a document into FAQs**, click the **Generate FAQs** button in the editor. The suggested FAQs appear for you to keep or discard.

### FAQs

The answers the assistant actually uses.

1. Search with **Search FAQs...**
2. Click the add button to create one, or **Edit** an existing one.
3. **Question** — e.g. `What are your business hours?`
4. **Answer** — e.g. `We're open Monday to Friday, 9am to 6pm.`
5. **Status** — **Approved** or **Draft**. Only approved FAQs are used by the assistant; keep anything you are unsure about as a draft.
6. Save.

If it says **No FAQs yet**, either write them by hand here or generate them from a document (section 8.3).

### Scenarios

This section is **coming soon**. The screen shows *"This section is coming soon."* There is nothing to configure yet.

### Actions

*"Integrate Actions to give Captain AI access to your business data across CRM, Finance & Accounting, HR & Recruiting, Sales, E-commerce, File Storage, Issue Tracking, and more. Captain can look up contacts, invoices, employees, orders, and more directly from your connected apps."*

An **action** lets the assistant fetch a real answer — a live order status, an invoice — instead of guessing from documents.

There are two tabs: **My actions** and **Create action**.

**My actions** lists what you already have — connected apps and your own custom actions. Search with **Search your actions...**, or filter by **All categories**. If it is empty you will see *"No connected actions yet — connect an app or add a custom tool from the Create action tab."*

**Connecting a ready-made app**

1. Go to **Create action**.
2. Under **Browse apps to connect**, search: *"Search apps — Gmail, Slack, GitHub, Notion..."*
3. Click the app and follow the sign-in that opens in a new browser tab.
4. Back on **My actions**, search the app's actions and switch on the ones you want. **Enable all** turns on the lot.

**Creating a custom action** (you will need help from whoever runs your systems)

1. **Title** — e.g. `Get Order Status`.
2. **Description (tells the AI when to use this)** — e.g. `Looks up an order's shipping status by order ID.` The AI reads this to decide when to call it, so write it clearly.
3. **Method** — **GET** or **POST**.
4. **Endpoint URL** — e.g. `https://api.example.com/orders/{{ params.order_id }}`.
5. **Request Body Template (JSON, optional)**.
6. **Response Template (optional)** — how to phrase the result, e.g. `Order status: {{ response.status }}, expected {{ response.eta }}`. Leave blank to pass the raw response to the model.
7. **Parameters the AI can fill in** — add each one with a name (`order_id`), a description and a type (**string**, **number**, **boolean**).
8. **Authentication**:

| Option | Extra fields |
|---|---|
| **None** | — |
| **Bearer token** | Token |
| **Basic auth** | Username, Password |
| **Custom header** | Header name, Header value |
| **API key header** | Header name, API key |

9. **Response data access** — optionally list the only fields the AI may see, e.g. `status, eta, tracking_number`.
10. **Operation type** — **read** or **write**. Only **read** actions can ever be exposed to customers; **write** actions stay staff-only, in the Playground, no matter what.
11. **Enabled** — off means the assistant can never call this action.
12. **Test this action** — fill in a sample value for each parameter and run it before you save.
13. Save.

**Security levels** on each action:

| Level | Meaning |
|---|---|
| **Open** | No verification — the bot calls it directly. |
| **Standard** | Requires the visitor's email on file first. |
| **Secure** | Requires an SMS one-time code. **Not wired up yet** — it needs an SMS provider, so do not rely on it. |
| **Off** | The action is not exposed to customers at all. |

### Inboxes

An **inbox** is a place conversations arrive — for example the chat widget on your website.

The screen lists your inboxes with a search box (**Search inboxes...**). Each row has small buttons: **Conversations**, **Configure** and **Delete**.

**Adding an inbox** — a four-step wizard:

**1. Choose Channel** → **2. Create Inbox** → **3. Add Agents** → **4. Voilà!**

1. **Choose Channel** — *"Choose the provider you want to integrate."* Pick **Website channel**.
2. **Create Inbox** — fill in:
   - **Website Name** (e.g. `Acme Inc`)
   - **Website Domain** (e.g. `acme.com`)
   - **Widget Color**
   - **Welcome Heading**
   - **Welcome Tagline**
   - **Enable channel greeting** — **Enabled** or **Disabled**. Enabled sends a greeting automatically when a customer starts a conversation.
   - **AI Assistant (optional)** — pick an assistant, or leave it as **No AI assistant — human agents only**.
3. **Add Agents** — search your team (**Search team members...**) and tick who should work this inbox.
4. **Voilà!** — you get the embed code with a **Copy** button. Paste it into your website.

**Reading conversations.** Click **Conversations** on an inbox row. You see the message thread, and you can type into **Reply as a human agent...** to answer personally.

**Configuring an inbox.** Click **Configure**. There are seven tabs:

| Tab | What you set there |
|---|---|
| **Settings** | Sender name, **Reply time** (**In a few minutes** / **In a few hours** / **In a day**), **Allowed Domains** (e.g. `example.com, www.example.com`), **Launcher Title (optional)** (e.g. `Chat with us`), **Bubble Position** (**Bottom left** / **Bottom right**), **Display type** (e.g. **Expanded bubble**), **Enable widget in mobile apps**, **Enable channel greeting**, **Allow messages after conversation resolved**, **Enable conversation continuity via email**, **Enable email collect box**. |
| **Collaborators** | Add or remove agents from this inbox. Leave it empty to allow every agent. |
| **Business Hours** | Turn on **Enable business availability for this inbox** and set the days and times. |
| **CSAT** | **Enable CSAT** to survey customers at the end of conversations. Leave the filter blank to send the survey on every resolved conversation. |
| **Pre Chat Form** | **Enable pre chat form** to capture visitor information before they start. Choose the **Pre chat form fields** and the **Message** shown with the form. |
| **Configuration** | **Identity Validation** — turn on **Require identity validation for all conversations** and use the **Secret Key**. Requests without a valid token are rejected. |
| **AI Assist Configure** | Choose the **AI Assistant** for this inbox and turn on **Enable automatic conversation assignment** if you want incoming conversations shared out among available agents automatically. |

Each tab has its own save. **Saved** and *"Reflects your last saved settings"* confirm it went through.

### Settings

This section is **coming soon**. The screen shows *"This section is coming soon."* Nothing to configure here yet.

---

## Quick reference — limits and things that are not finished

**Limits you will hit**

| Where | Limit |
|---|---|
| Receptionist name / Bot name | 70 characters; letters, numbers and spaces only |
| Paste URL knowledge base | 5 URLs maximum |
| Upload PDF knowledge base | 5 files maximum, 10MB each, PDF only |
| Max Session Duration | 1–1800 seconds (30 minutes) |
| Idle Reminder | 1–1800 seconds |
| Idle Reminder Retry | 1–30 |
| Captain document crawl | 1, 5, 10 or 20 pages |
| Search boxes on agent lists | 50 characters |

**Things that are not finished — do not spend time on them**

- **Captain → Scenarios** and **Captain → Settings**: both say *"This section is coming soon."*
- **Captain → Actions**, the **Secure** security level: needs an SMS provider and is not wired up.
- **AI Settings**, the **"Add your own AI Model"** area: not available.
- **The drag-and-drop PDF box inside the receptionist and chat-agent wizards** is switched off. Upload PDFs on the **Knowledge Base** screen instead, then pick them in the wizard under **Or pick an existing one**.
- **Domain** is hidden from the left menu; reach it at `/admin-settings/knowledge/domain`.
- On a **chat agent**, handoff can only go to a **chat queue** — the forward type is fixed. Use an AI Receptionist for anything that involves the phone.
- **Enable Call Monitoring** and **Enable Transcripts** on the receptionist's Advanced step are shown but locked on; you cannot switch them off there.

---

# Part 16 — Dashboards, monitoring and channels


This manual covers seven areas of the console:

1. Home dashboard
2. Performance (fourteen views)
3. The four board views (Live Wallboard, AI Wallboard, Call Queue, Video)
4. Monitoring (five screens)
5. Agent Chat
6. Connecting social channels (Facebook, Instagram, WhatsApp, Telegram)
7. Messenger — panels, pinned messages, threads, polls, forwarding and omni-channel chats

---

## Home dashboard

Home is your shift opener. It answers three questions: what is going wrong right now, how is your own day going, and who do I need to call. It always shows **today**. There is no date picker on Home — that lives on Performance.

Home refreshes itself. You do not need to reload the page.

## The hero (top of the page)

The top strip greets you by first name — **Good morning**, **Good afternoon** or **Good evening**, depending on the time of day.

Under the greeting is one line telling you two things:

- Which queues you are on. For example, "You are on queue for Sales, Support." If you cover more than three, it says "and 2 more". If you are on no queue at all, it says "You are not assigned to a queue right now — direct calls only."
- Whether anything is breaking. Either "3 things need your attention — they are at the top of the list below", or "Nothing is breaching right now."

On the right are two buttons:

| Button | What it does |
|---|---|
| **Performance** | Opens the Performance area |
| **New call** | Opens the phone |

**What to do:** read the second sentence. If it says nothing is breaching, skip straight to "Your day so far". If it names a number, go to the **Needs you now** panel.

## The eight KPI tiles

Eight tiles sit under the hero. They are the same eight figures Performance leads with.

| Tile | What the number means | The small print underneath |
|---|---|---|
| **Waiting now** | How many callers are sitting in a queue this second | "across 4 queues" — how many queues exist |
| **Longest wait** | A running clock for the caller who has waited longest | "within target" or "past the breach mark" (the mark is 2 minutes) |
| **Service level** | The share of calls answered inside the target | "target 80% in 20s" |
| **Answered today** | Calls answered so far today, all queues | "all queues" |
| **Abandon rate** | The share of today's calls where the caller hung up first | "of calls today", or "no calls in range" |
| **Avg handle time** | Average length of an answered call | — |
| **On queue** | How many agents are logged in and taking queue calls | "of 12 on the roster" |
| **Occupancy** | How busy the logged-in agents are | "target 75–85%" |

Colour tells you when to act. A tile turns red when:

- **Waiting now** goes above 5
- **Longest wait** goes past 2 minutes
- **Abandon rate** goes above 5%

**Service level** has a small bar under the number. The filled part is your current level; the tick mark on the bar is the 80% target. If the fill is short of the tick, you are behind.

A dash (**—**) means there is no data yet, not zero.

## Needs you now

This is a work list, not a chart. It only fills when something is actually wrong. Worst items sit at the top.

Four kinds of item can appear:

| Item | When it appears | Button |
|---|---|---|
| **[Queue] is breaching service level** | A queue is under 80% | **Open queues** |
| **Someone has been waiting 03:41** | The longest caller is past 2 minutes | **Watch live** |
| **Calls are queueing with no agents online** | Callers are waiting and nobody is logged in | **Open call** |
| **2 agents online but unavailable** | Callers are waiting while agents sit on Busy or Do Not Disturb | **Check** |

The header tag reads **all clear** in green, or **3 items** in red.

**What to do:**

1. Read the top item first — it is the worst one.
2. Read the detail line. It tells you the exact numbers (percentage, how many waiting, how many agents assigned).
3. Press the button on the right to jump to the screen where you can fix it.

When nothing is wrong you get a tick and the message: "Every queue is inside its service level and nobody is waiting past the breach mark."

## Your day so far

Your own numbers, for today only. The time in the corner shows when it was last read.

| Row | Meaning |
|---|---|
| **Calls handled** | Calls you answered today |
| **Average handle time** | Your average call length |
| **Time on calls** | Total minutes you spent talking |
| **Inbound** | Calls that came to you |
| **Outbound** | Calls you made |
| **Queues you cover** | How many queues you are a member of |
| **Station** | Green dot and **registered** means your phone is connected. A red dot and **not registered** means you cannot take or make calls |

**What to do:** check **Station** first every morning. A red dot means you are invisible to the queue — fix that before anything else.

If you have not taken a call yet today, this panel says "No agent report for your extension today."

## Since you logged off

An overnight catch-up.

The first box is the **Overnight summary**. It is marked **Copilot** and currently says **not connected** — no summary is written yet. The counts underneath are real.

| Row | Meaning |
|---|---|
| **Voicemails today** | Voicemails left today |
| **Missed calls today** | Missed calls today |
| **Callers still waiting** | People in a queue right now |

The **Open the call log** button takes you to the phone's call log so you can return the calls.

*Note: the missed-calls count reads the most recent 25 missed calls, so it stops at 25.*
*Note: the Overnight summary text is a placeholder until the summarising service is switched on.*

## Quick dial

Up to six colleagues, shown as tiles with their initials, name and extension. If they are logged in you also see "· online".

**To call someone:** click their tile. The call starts straight away — there is no confirmation step.

If nobody else has an extension yet, it says "No other extensions on the roster yet."

## Queues table

Every queue on one row, worst first (most people waiting at the top).

| Column | Meaning |
|---|---|
| **Queue** | Queue name |
| **Waiting** | Callers in this queue now |
| **Longest** | Running clock for the longest waiter in this queue |
| **On queue** | Available agents / total members, e.g. "3/8" |
| **Interacting** | Agents on a call for this queue right now |
| **SL** | Service level, as a coloured tag — green at 85% and up, neutral at 80–84%, red below 80% |
| **ASA** | Average speed of answer |
| **Abandon** | Abandon rate |

The **All queues** button opens Performance.

**What to do:** scan the **Waiting** and **SL** columns. A queue with people waiting and a red SL is where you move staff to.

## Agent status distribution

One wide bar showing how the whole team is split right now, then one row per state with a count and a percentage.

The states, in the order they are read:

**On Call**, **Ringing**, **On Hold**, **Available**, **Busy**, **Do Not Disturb**, **Offline**.

Only states somebody is actually in are shown. Offline is drawn in grey; everything else in the accent colour.

**What to do:** if **Available** is near zero while the Queues table shows people waiting, you are short-staffed this minute.

## Agents table

The roster. Busiest people first: on a call, then ringing, then whoever has handled the most.

| Column | Meaning |
|---|---|
| **Agent** | Name and extension |
| **Queue** | The queue or campaign of their current call ("--" if not on one) |
| **State** | One of the seven states above, as a coloured pill |
| **Time in state** | Running clock since the current call started |
| **Handled** | Calls handled today |
| **AHT** | Their average handle time |

The **All agents** button opens Performance.

## Interactions table

Live calls only — what is on the wire this second. Longest-running first, so the call most likely to need a supervisor is at the top. The count of calls in progress sits in the panel header.

| Column | Meaning |
|---|---|
| **Time** | When the call started (HH:mm) |
| **Customer** | Caller name if known |
| **Number** | Their number |
| **Queue** | Which queue it came through ("—" if none) |
| **Agent** | Who has it, or **Unassigned** |
| **Duration** | Running clock |
| **State** | waiting, ringing, answered, on hold, and so on |

**What to do:** a row that reads **Unassigned** with a long duration is a caller nobody has picked up. Go to Monitoring or Performance ▸ Live to act on it.

When nothing is live: "Nothing on the wire right now."

---

## Performance

Performance is the reporting and live-supervision area. It has **fourteen views**, listed down the narrow rail on the left. The rail is only 80 pixels wide, so the labels are short.

The open view is stored in the web address (`?view=…`), so you can bookmark a view or send someone a link to it.

## The toolbar at the top

The toolbar runs across the top of every view.

On the left:

- **The date filter** — a dropdown with: **Today**, **Yesterday**, **Last 7 Days**, **Last 30 Days**, **This Month**, **Last Month**, **Date Range** (pick your own two dates). It opens on **Today**.
- **Division: All** and **Media: All** — two grey chips.

*Note: the Division and Media chips are fixed labels. They are not working filters yet.*

On the right:

- **Live — updates every 2s**, with a pulsing green dot
- **Wallboard** — opens the full-screen wallboard (see 2.13)
- **My dashboards** — jumps to the **Boards** view

## The eight KPI figures

A band of eight figures sits under the toolbar. It appears on the **Queues**, **Campaigns** and **Boards** views only, and it hides when you open a single queue.

Above the figures is a line that tells you which is which:

> "Waiting, Longest wait, Service level, On queue agents and Occupancy are live right now. Answered, Abandon rate and Avg handle time cover the selected date range."

So:

| Figure | Live now, or the date range? | Small print |
|---|---|---|
| **Waiting** | Live | "across 4 queues" |
| **Longest wait** | Live | "within target" / **breaching** in red |
| **Service level** | Live | "target 80% in 20s" |
| **Answered** | Date range | "of 214 calls" |
| **Abandon rate** | Date range | "12 missed" |
| **Avg handle time** | Date range | "per answered call" |
| **On queue agents** | Live | "of 12 active" |
| **Occupancy** | Live | "target 75–85%" |

**Service level** is colour-coded: green at 80% and up, amber at 60–79%, red below 60%. **Abandon rate** turns red above 5%.

**Important:** changing the date filter does *not* change the five live figures. If you pick "Last Month" and Waiting still says 3, that 3 is happening right now.

## Queues (rail label: **Queues**)

The main view. Opens by default.

Six summary cards across the top:

| Card | Meaning |
|---|---|
| **Busiest queue** | The queue with most calls in progress; outside busy hours it falls back to whoever handled most today |
| **Longest waiting** | A clock for the longest waiter anywhere, and which queue they are in |
| **Lowest SLA today** | The worst-performing queue; turns red below 60% |
| **Total members** | Distinct agents across all queues |
| **Available now** | Agents free to take a call (counted once, even if they sit on several queues) |
| **Total interacting** | Agents on a call right now |

Then the queue table:

| Column | Meaning |
|---|---|
| **Queue** | Name — click it to drill into the queue |
| **Media** | Always **Voice** |
| **Waiting** | Callers queued now |
| **Longest** | Clock for the longest waiter in this queue |
| **Members** | Agents assigned |
| **Interacting** | Agents on a call now |
| **Offered** | Calls that reached the queue in the date range |
| **Handled** | Calls answered in the range |
| **SL today** | Service level |
| **ASA** | Average speed of answer |
| **AHT** | Average handle time |
| **Abandon** | Abandon rate |

**To drill into one queue:** click the queue name. You get a breadcrumb (**Queues Activity › Sales**), eight cards for that queue alone (Waiting, Longest wait, Interacting, Members, Handled, Service level, ASA, Abandon), and a **Members — live status** table showing each agent as **On Call**, **Available** or **Offline**. Click **Queues Activity** in the breadcrumb to go back.

*Note: on very busy ranges a line appears saying Offered, Handled, ASA, AHT and Abandon were counted from the most recent 1,000 calls. Older calls in the range are not in those columns.*

**Useful for:** deciding where to move staff, and spotting a queue whose service level is slipping.

## Agents (rail label: **Agents**)

Eight cards, then the roster.

| Card | Meaning |
|---|---|
| **Online** | Logged in, out of the total |
| **Top performer** | Who has handled the most today |
| **On a call** | On a call right now, out of those online |
| **Zero activity** | Online but has handled nothing |
| **Avg AHT** | Team average handle time, weighted by calls |
| **In / out calls** | Incoming / outgoing totals |
| **No queue assigned** | Agents on no queue at all; turns amber if above zero |
| **Talk time today** | Everyone's talk time added together |

The table:

| Column | Meaning |
|---|---|
| **Agent Info** | Photo, name and extension |
| **Live Status** | ON CALL, RINGING, ON HOLD, AVAILABLE, BUSY, DO NOT DISTURB, OFFLINE |
| **Time in State** | Clock since the current call started |
| **Queue / Campaign** | What they are working on |
| **Caller ID** | The number on their current call |
| **Utilization** | A bar |
| **Daily Stats** | Calls and AHT for today |
| **Queues** | How many queues they belong to |

*Note: Utilization only ever reads 100% (on a call) or 0% (not on a call). It is not a real occupancy percentage.*

**Useful for:** spotting people who are logged in but not working, and people who belong to no queue.

## Calls (rail label: **Calls**)

Three cards — **Avg wait time**, **Avg call duration**, **Total call charge** — then the full call history table for the chosen date range, with all its own filters and search.

**Useful for:** finding one particular call, checking costs, and listening to recordings.

## Flows (rail label: **Flows**)

*Note: this rail item has no screen behind it yet. Clicking it shows the Queues view.* Use **Reports ▸ Flow Performance** instead for IVR flow figures.

## Boards (rail label: **Boards**)

A quick six-card overview. The eight KPI figures show above it.

| Card | Meaning |
|---|---|
| **Active Queues** | How many queues exist |
| **Active Campaigns** | Campaigns running, out of total |
| **Agents Online** | Logged in now |
| **Answered Today** | Answered calls today |
| **Avg Handle Time** | Today's average |
| **AI Containment** | The share the AI resolved without a person |

**Useful for:** a 10-second health check.

## Live (rail label: **Live**)

Live calls only, right now. The date filter does not apply.

Four cards:

| Card | Meaning |
|---|---|
| **Total live calls** | Active calls now |
| **By state** | The biggest state, with the full split underneath (Connected, Ringing, On Hold, Waiting, Trying, Started) |
| **Longest running** | Clock on the oldest live call |
| **By direction** | inbound / outbound |

Underneath is the **All Extensions** monitoring table, with the supervisor buttons (see section 4).

**Useful for:** watching the floor and jumping onto a call.

## Callbacks (rail label: **Callbacks**)

Five cards:

| Card | Meaning |
|---|---|
| **Scheduled tasks** | Callback tasks booked |
| **Overdue tasks** | Past their due time; red if above zero |
| **Tasks by source** | Where the tasks came from |
| **Voicemails today** | Count |
| **Voicemail time today** | Total length |

Then two tabs:

- **Scheduled tasks** — columns **Task**, **Created**, **Due**, **Status**
- **Queue voicemail** — columns **Left at**, **From**, **DID**, **Length**, **Action**

In the **Action** column: a play button (listen to the voicemail, if you have permission) and a green phone button (**Call back**), which dials the caller straight away.

**Useful for:** working through the promises you made to call people back.

## Campaigns (rail label: **Campaigns**)

Eight cards, then the full campaign list.

| Card | Meaning |
|---|---|
| **Total leads** | Leads assigned across all campaigns |
| **Answered leads** | Leads that answered |
| **Connect rate** | answered ÷ assigned |
| **No-answer rate** | Turns amber above 50% |
| **DNC skips** | Numbers skipped as Do Not Call |
| **Members assigned** | Agents on campaigns |
| **Top status** | The commonest campaign status, with the full split |
| **Top dial method** | The commonest dial method, with the split |

**Useful for:** telling at a glance whether your outbound lists are working.

## Speech (rail label: **Speech**)

Sentiment and topics for AI-handled calls and chats.

A note at the top explains the limit: these figures cover AI receptionist and chatbot calls. Sentiment for human-agent calls is not added up here — open a single call's **Call Intelligence** panel under **Calls** for that.

Three headline stats: **Avg sentiment**, **AI calls today**, **Top topic**.

Then eight more: **AI containment**, **Total AI chats**, **Transferred to agent**, **Handled by AI only**, **Avg AI call duration**, **Leads captured by AI**, **Voice vs text**, **Sentiment distribution**.

Two tables:

- **Topics** — columns **Topic**, **Volume** (a bar), **Interactions**, **Share**
- **Agent sentiment ranking** — columns **Agent**, **Interactions**, **Avg sentiment**, **% negative**

**Useful for:** seeing what customers keep calling about, and which conversations are going badly.

## Reports (rail label: **Reports**)

Four totals for the date range at the top: **Total offered**, **Total handled**, **Total abandoned**, **Abandon rate**.

The toolbar:

1. **All reports (16 of 24)** — opens the full catalogue as cards.
2. A dropdown listing every report, grouped.
3. The date range in use, with "(set by the date filter above)".
4. **Export CSV** — downloads the report you are looking at. It is greyed out when the report has no rows.

The catalogue:

| Group | Reports you can run | Reports with no data source |
|---|---|---|
| **Queues** | Queue Summary, Queue Interval (Hourly), Daily Trend, Abandon Insights, DNIS Performance, Cost Summary | — |
| **Agents** | Agent Summary, Agent Queue Detail | Agent Status Summary |
| **Interactions** | Direction Summary, Call Outcome Summary, Media Type Summary, Repeat Callers | Wrap-up by Queue |
| **Routing & IVR** | Flow Performance | Skills Performance, Language Performance |
| **Outbound** | Campaign Performance, Contact List Status | — |
| **Quality & WEM** | Sentiment & Topics | Evaluation Summary, Adherence Summary, Forecast vs Actual, Survey Results (CSAT) |

Reports with no data source appear with a padlock and a dashed border, and are not clickable. Hover one and it tells you exactly why it cannot be produced — that text is shown instead of made-up numbers.

**To run a report:**

1. Set the date filter at the top of the page.
2. Pick the report from the dropdown, or press **All reports** and click a card.
3. Read the table. A grey bottom row is the totals row.
4. Press **Export CSV** to download it.

At the bottom, **Open a full report page** gives buttons to the older full report screens: **Call History**, **Local Call List**, **Inbound**, **Outbound**, **Voicemail**, **SMS Log**, **Activity**, **Call Volume**, **Call Analytics**. Each opens in a large pop-up.

## Wallboard (rail label: **Wallboard**)

Two different things share this word. Be careful:

- **The rail item "Wallboard"** opens the **Live Wallboard** board inside the page (see section 3.1).
- **The "Wallboard" button in the toolbar** opens a full-screen, dark, room-facing wallboard for a screen on the wall.

### The full-screen wallboard

Press **Wallboard** in the top-right of Performance. The whole screen turns dark. The header reads **Contact centre wallboard**, with a pulsing **● LIVE** and a running clock.

Six large tiles: **Waiting**, **Longest wait**, **Service level**, **Answered today**, **Abandon rate**, **On queue agents**. They turn red when breaching and teal when comfortably inside target.

Then a table: **Queue**, **Waiting**, **Longest**, **Service level**, **Handled today**. The service-level figure is coloured: teal at 80%+, amber at 60–79%, red below 60%.

**To leave full screen:** press **Esc**, or click **Exit (Esc)** in the top-right corner.

While the wallboard is open the page behind it will not scroll.

## AI Wall (rail label: **AI Wall**)

Opens the AI Wallboard board — see section 3.2. Only shown if your plan includes AI.

## Queue (rail label: **Queue**)

Opens the Call Queue board — see section 3.3. Only shown if your plan includes queues.

## Video (rail label: **Video**)

Opens the Video dashboard — see section 3.4. Only shown if your plan includes video.

---

## The four board views

These four boards are also reachable from the Performance rail.

## Live Wallboard

The busiest screen in the product. It has a header with **Agent Performance Overview** and a **refresh** button (the circular arrow) that re-pulls the campaign statistics.

### The metric cards

Seventeen cards across the top.

| Card | Meaning | Clickable? |
|---|---|---|
| **Total Today** | All calls today | Yes — opens the call list |
| **Inbound** | Incoming calls | Yes — opens Answered Calls, filtered to Inbound |
| **Outbound** | Outgoing calls | Yes — opens Outgoing Calls |
| **Active Calls** | Agents on a call now | No |
| **Calls Waiting** | Ringing, connecting or waiting | No |
| **In IVR** | Callers inside a menu | No |
| **Abandoned** | Abandon percentage | No |
| **Missed** | Missed calls | Yes — opens Missed Calls |
| **Callbacks** | Callback tasks | Yes — opens the callback task list |
| **Service Level (n/20)** | Percentage answered within 20 seconds; the number in the label is how many made it | No |
| **Avg Speed Answer** | How long before answer | No |
| **Avg Handle Time** | Whole call, start to finish | No |
| **Avg Talk Time** | Talking only | No |
| **Avg Hold Time** | Time on hold | No |
| **Avg Wrap-up** | After-call work | No |
| **Max Wait Time** | Worst wait today | No |
| **Longest Active** | Longest call still running | No |

**To drill in:** click any of the five clickable cards. A large pop-up opens with the matching call list (or the callback task list), already filtered to today. Close it to go back.

### The live status strip

Eight small figures under the cards:

**Logged In**, **Available**, **On Call**, **Ringing**, **Wrap Up**, **On Hold**, **Offline**, **Occupancy**.

*Note: **Wrap Up** always shows 0 — after-call work is not tracked here yet.*

### Call Flow Funnel (Live)

Three bars showing where calls go: **Entered IVR** → **Queued** → **Assigned Agent**, each with a count and a percentage.

**Useful for:** seeing how many callers get lost in the menu before ever reaching a person.

### Queue Status

One row per queue with the queue name and a wait figure, plus the service level as a coloured bar — green at 80%+, amber at 60–79%, red below.

### Active Campaigns

One row per running campaign: **Dialed**, **Connected**, **Answered %**, **Failed**.

### Agent Real-time Roster and Controls

The main table. In its header you also get **Top: [name] (n)** and **Bottom: [name] (n)** — the best and worst agents by call count today.

| Column | Meaning |
|---|---|
| **Agent Info** | Name, extension, presence dot |
| **Live Status** | AVAILABLE (green), ON CALL (blue), RINGING (indigo), WRAP UP (amber), ON HOLD (red), OFFLINE (grey) |
| **Queue / Campaign** | What their call belongs to |
| **Caller ID** | The number on their call |
| **Utilization** | A percentage bar |
| Call path | The current context, with an **i** button for the Call Path popup |
| Actions | The supervisor buttons |

The table loads more agents as you scroll.

### The supervisor buttons

Five buttons appear on a row only when that agent is on a connected call, and only if your plan gives you the permission.

| Button | What it does |
|---|---|
| **Listen** | You hear the call. Nobody hears you. |
| **Whisper** | You speak to your agent only. The customer does not hear you. |
| **Barge** | You join as a third person. Everybody hears everybody. |
| **Intercept** | You take the call over from the agent. |
| **Hangup** | Ends the call. |

The buttons disappear (they show `---`) when the call is not connected, when you are already on a call, or when you have a monitoring session running. You can only run one monitoring action on one call at a time — try a second and you get a warning telling you to finish the first.

## AI Wallboard

Header: **Live AI Wallboard**, a red **LIVE** badge, and the line "Real-time sentiment, AI reception, and agent monitoring". A **Refresh** button sits on the right and spins while it re-reads.

### The six KPI cards

| Card | Meaning |
|---|---|
| **Avg Sentiment** | Average mood score across AI conversations |
| **AI Containment** | Share the AI finished on its own |
| **At Risk Calls** | Calls going badly. A pulsing red dot appears when this is above zero |
| **Active AI Calls** | AI calls in progress |
| **Total AI Calls** | AI calls today |
| **Total AI Chats** | AI chats today |

### The three charts

- **Sentiment** — a distribution across **Good**, **Neutral** and **Poor**
- **AI AHT** — how long AI calls last, in buckets: **0-2m**, **2-5m**, **5-10m**, **10-15m**, **>15m**
- **Most Common AI Intents** — what people are asking the bot about

### AI Receptionist Performance

Six figures: **Handled by AI only**, **Transferred to Agent**, **Transfer Percentage**, **Avg Duration**, **Leads Captured**, and a **Voice vs Text Interactions** split.

Alongside are three live counters: **Active AI Chats/Calls**, **Agent Escalations in Prog.**, **Failed AI Conversations**.

### Agent Sentiment Status

A card per agent. The panel header shows **Top:** and **Bottom:** performers by sentiment, plus **Idle >5m:** — a count of agents idle more than five minutes.

Each agent card carries:

- Name, extension, current state and call duration
- Three counters: **Total**, **Monitored**, **Average**
- A three-way split: **POS**, **NEU**, **NEG**, with counts and percentages
- Three risk counters: **Neg Calls (30m)**, **Escalations**, **Consecutive Neg**
- **Sentiment Trend (Last 5 Calls)** — a small line

**Useful for:** spotting an agent having a bad run before it turns into a complaint.

## Call Queue board

The simplest board. It shows the queues *you* belong to, as cards.

At the top is a **Search** box. Type a queue name to filter.

Each queue card shows:

- The queue name and its extension number
- A **Join** button (green) or a **Leave** button (red)
- **Manager** — their photo, name, role and email
- **Members** — up to five photos; a **+3** circle means more. Click any photo to open the full member list

**To start taking calls from a queue:** click **Join**. The button turns into **Leave**.

**To stop:** click **Leave**. You are put On Break for that queue.

**Important:** if you close or reload the browser while joined, the system automatically puts you On Break. You have to press **Join** again when you come back.

If you belong to no queue: "No call queue found. Call queues assigned to you will appear here."

## Video dashboard

Four action tiles across the top:

| Tile | What it does |
|---|---|
| **Start Instant Meeting** | Opens a video conference immediately |
| **Join a meeting** | Asks for a meeting code or link |
| **Schedule Meeting** | Opens the **Schedule New Meeting** drawer |
| **View Recordings** | Opens your cloud recordings |

**Start Instant Meeting** and **Schedule Meeting** only appear if you have permission to create meetings.

Below that:

- **Meeting volume summary** — a bar chart of meeting activity for the selected date, with the date shown as a pill on the right
- **Upcoming Meetings** — meetings you are hosting on that date
- **Invited Meetings** — meetings you have been invited to, with a status pill and an **Invited by:** tooltip

Each meeting row shows the date block, the meeting name, the timezone and start–end times, an **Invitees** count and (once the meeting has started or finished) an **Attendees** count. Click either number to see the list of people.

A green camera button appears while a meeting is live — click it to join. On your own upcoming meetings a **+** menu lets you invite members, invite outside people, edit or delete.

---

## Monitoring

Monitoring is for supervisors. It has five screens in the left sidebar:

**All Calls**, **All Extensions**, **Groups**, **Call Queue**, **Campaign**.

A screen your plan does not include shows a small padlock and cannot be opened.

## What the row colours mean

The colours are the same idea on every screen.

| Colour | Meaning |
|---|---|
| **Yellow** | Ringing, or waiting to be answered |
| **Green** | Connected, answered, or on hold |
| **No colour** | Nothing happening on that row |

On the Call Queue screen the **Waiting Callers** table is yellow throughout, because every row in it is someone waiting.

## The Call Path popup

Every monitoring table has a **Call Path** column. It shows the call's current place — the IVR menu, the queue, the extension.

Next to it is a small **i** button (tooltip: **View call path**). Click it and the **Call Path** popup opens. It shows:

- **Current context:** where the call is right now
- **CONTEXT PATH:** the whole journey, written as steps joined by arrows — for example `main-ivr -> sales-queue -> 1004`

If the platform did not record a path, it says "No context path available".

**Useful for:** answering "how did this caller end up here?" — especially when someone reaches the wrong department.

## The supervisor action buttons

The same five actions appear on every monitoring screen:

| Button | What it does | Star code |
|---|---|---|
| **Listen** | Silent monitoring — you hear both sides, nobody hears you | *87 |
| **Whisper** | Coach your agent; only they hear you | *86 |
| **Barge** | Join the call as a third party | *88 |
| **Intercept** | Take the call off your agent | *89 |
| **Hangup** | End the call | — |

Rules:

1. A button only appears if your plan and role allow that action.
2. Buttons only work on a connected call. Otherwise the cell shows `---`.
3. You can only run one action on one call at a time. If you try a second one, a warning tells you to finish the first.
4. You cannot use them while you are on your own call.

*Note: on the **Groups** and **Call Queue** screens the last two buttons both show the tooltip "Whisper", but they are actually **Intercept** and **Hangup**. Go by the icon, not the tooltip.*

## Monitoring: All Calls
Every live call on the system, one row each. Only ringing and answered calls are shown.

| Column | Meaning |
|---|---|
| **From** | Who is calling (or "Conference") |
| **DID** | The number they dialled |
| **Duration** | Running clock |
| **Status** | Connected, Ringing, On Hold, Trying, Started, Waiting |
| **Direction** | Incoming or Outgoing |
| **To** | Who is being called |
| **Call Path** | Current context, plus the **i** button |
| **Actions** | The five supervisor buttons |

When nothing is happening: "No active calls at the moment. Only ringing or answered calls are displayed here."

**Useful for:** the single view of everything happening on the phone system right now.

## Monitoring: All Extensions
One row per person, whether or not they are on a call.

A **Summary** button in the header shows or hides four cards:

| Card | Meaning |
|---|---|
| **Calls Waiting** | Callers in a queue |
| **Online Users** | People logged in |
| **Offline Users** | People not logged in |
| **Users On Call** | People talking |

The table:

| Column | Meaning |
|---|---|
| **Name** | Photo, name, extension; a green dot means online |
| **Contact** | Email |
| **DID** | Their outside number |
| **Duration** | Clock, if they are on a call |
| **Status** | Their call state |
| **Direction** | Incoming or outgoing |
| **Call Path** | Current context, plus the **i** button |
| **Actions** | The five supervisor buttons |

People on a call are sorted to the top.

**Useful for:** finding a specific person and coaching them.

## Monitoring: Groups
Departments, shown as expandable blocks. Click a department header to open it.

Collapsed, the header shows the department name and "8 members in department", plus a count badge. Open, it shows "3 live calls in this department".

Inside is a table:

| Column | Meaning |
|---|---|
| **Agent** | Name |
| **Contact** | Email |
| **DID** | Number |
| **Duration** | Clock |
| **Status** | Call state |
| **Direction** | Incoming or outgoing |
| **Call Path** | Current context, plus the **i** button |
| **Actions** | Barge, Listen, Whisper, Intercept, Hangup |

**Useful for:** watching one department instead of the whole company.

## Monitoring: Call Queue
Pick a queue from the **Select Queue** dropdown in the top-right. The chosen queue's name appears in the breadcrumb.

You then get two tables.

**Agents (n)** — who is on the queue:

| Column | Meaning |
|---|---|
| **Members** | Agent name and photo |
| **Contact** | Email |
| **DID** | Number |
| **Duration** | Clock |
| **Status** | Call state |
| **Direction** | Incoming or outgoing |
| **Call Path** | Current context, plus the **i** button |
| **Actions** | The five supervisor buttons |

Agents with a live call are sorted to the top. Rows are yellow (ringing/waiting) or green (connected/on hold).

**Waiting Callers (n)** — who is queued:

| Column | Meaning |
|---|---|
| **Name** | Caller name if known |
| **Phone** | Their number |
| **State** | Their state in the queue |
| **Waiting Time** | Running clock |
| **Call Path** | Current context, plus the **i** button |

Every row here is yellow.

**Useful for:** working one queue during a rush. Watch **Waiting Callers** and use **Barge** or **Intercept** if somebody has been waiting too long.

## Monitoring: Campaign
Exactly the same screen as Call Queue, but the dropdown says **Select Campaign** and the breadcrumb reads **Campaign**. Use it to watch an outbound dialling campaign instead of an inbound queue.

---

## Agent Chat

Agent Chat is the console for handling website-visitor chats that the AI bot passes to a human.

## How a chat reaches you

1. A visitor starts a chat on your website. The AI bot answers first.
2. The bot decides it cannot help, or the visitor asks for a person.
3. The chat becomes a **request** and is offered to agents.
4. A pop-up appears in the bottom-right corner of your screen, wherever you are in the console.

**The pop-up (Incoming Chat Request):**

- Blue header with a bot icon, the words **Incoming Chat Request** and "waiting for response"
- The visitor's name (or email or phone, or **Guest User**)
- Two buttons: **Decline** and **Accept**
- A small **×** in the corner to dismiss the pop-up

**What each button does:**

| Button | Result |
|---|---|
| **Accept** | You take the chat. It says "Accepting…", then "Chat request accepted!", and you are taken straight to that conversation in Agent Chat |
| **Decline** | The request is passed on. It leaves your pop-up |
| **×** (dismiss) | Hides the pop-up only. The request stays waiting. As the footer says: "Dismissing hides the popup — request remain accessible via the agent chat" |

**If you missed the pop-up:** go to Agent Chat, open the **Unassigned** tab, click the request, and press the big **Accept Request** button at the bottom of the conversation. The panel there reads: "This user was handed off by the AI bot and is waiting for assistance. Accept to start chatting."

**If nobody accepts:** after ten minutes the chat closes itself. The conversation then shows **Chat Auto-Closed (Timeout)** with the note: "No agent accepted this chat within the 10-minute SLA. The user was emailed the fallback contact details." If the visitor left first, it says **Chat Closed By User** instead.

## The four tabs

Down the left is your chat list, with four tabs. Each carries a count badge.

| Tab | What is in it | Colour |
|---|---|---|
| **Unassigned** | Requests waiting for an agent | Orange |
| **Active** | Chats you are handling now | Blue |
| **Missed** | Requests nobody took | Red |
| **Resolved** | Finished conversations | Green |

On the **Missed** and **Resolved** tabs a date dropdown appears: **Today**, **7 days**, **30 days**.

Above the list is a search box: "Search chats, users...".

**Badges on a list row:**

- **Response Overdue** (red) — on **Unassigned**, it means the visitor is still waiting for anyone. On **Active**, it means the visitor sent the last message and *you* have not replied.
- A **pin** icon means you pinned that conversation.
- A number bubble is unread messages.
- **Typing...** appears while the visitor is typing.

## The conversation pane

**The header** shows the visitor's photo, their name, the device they are on and **Started 2:14 PM**. A topic tag appears next to the name when the bot worked out what the chat is about.

Two buttons sit on the right:

| Button | What it does |
|---|---|
| **Profile** | Opens the visitor profile panel |
| **Resolve** | Closes the conversation as done |

*Note: a **Transfer** button exists in the design but is currently switched off.*

**The message area** shows the whole conversation, including what the AI bot said before you joined. Read it before you type anything — the visitor has already explained the problem once.

**The message box** at the bottom:

- Type in the box marked "Type a message..."
- **Enter** sends. **Shift+Enter** starts a new line
- The smiley button opens the emoji picker
- The sparkle button is **AI Assist** — it drafts a reply for you. If no AI agent is set up yet, clicking it shows **AI Assist Setup** with an **Open AI Settings** button
- The blue arrow sends

## The visitor profile panel

Press **Profile** in the header. On a wide screen it is a panel on the right; on a narrow screen it slides in.

At the top: the visitor's photo, name and a tag reading **Website Visitor**.

**Contact Profile:**

| Row | Note |
|---|---|
| Email | "Not provided" if unknown |
| Phone | A green phone button appears if a number is known — click it to call the visitor |
| Location | "Not provided" if unknown |

**Active Session** (only if the data exists):

| Row | Meaning |
|---|---|
| **Device** | What they are browsing on |
| **IP Address** | Their address |
| **Page** | The page they are on right now |

**Past Tickets:** earlier conversations, each with a label, a date and a status. If there are none: "No past tickets found."

*Note: if a ticket record is incomplete, the panel falls back to sample text like "#1234 - Resolved" and "Oct 12". Treat those as placeholders, not real tickets.*

## Resolving a chat

1. Finish helping the visitor.
2. Press **Resolve** at the top-right of the conversation.
3. The chat moves to the **Resolved** tab.

Once resolved, the message box is replaced by a green tick and the words "This conversation has been resolved." You cannot type into it any more.

**When to resolve:** when the visitor's problem is solved, or they have gone. Do not leave chats sitting in **Active** — they keep showing **Response Overdue** and make the queue look worse than it is.

---

## Connecting Facebook, Instagram, WhatsApp and Telegram

Go to **Admin Settings ▸ Social Media Channels**.

The page is headed **Social Media Channels**, with the line "The WhatsApp, Instagram, Facebook and Telegram accounts connected to this workspace."

You get one card per channel. Each card looks the same:

- Icon and name
- One line describing the channel
- A status strip — green **[Channel] is connected**, or yellow **Setup required**
- **Connect Account**, or once connected, **Manage Settings** and **Delete**
- An **Active** switch on the right (greyed out until the channel is connected)

Channels your plan does not include are simply not shown.

## The important difference

**Facebook, Instagram and WhatsApp** all connect through Meta. You do not type anything in — you press a button, a Meta login window opens, and you sign in and approve. You must be an **admin of the page or business account**.

**Telegram is different.** There is no login window. You create a bot yourself in the Telegram app and type its **username** and **token** into a form. This is the only channel that asks you for anything to copy and paste.

## Connect Facebook (Messenger)

Card title: **Facebook Comments & Messenger**.

1. Click **Connect Account** on the Facebook card.
2. The **Facebook Setup** dialog opens.
3. Click **Connect Facebook Page**. The button reads "Connecting..." while it works.
4. A new browser tab opens on Facebook. Sign in and approve the permissions.
5. You are returned to the **Meta Account Connect** page. It says "Finalizing Meta Integration..." — keep the page open.
6. When it finishes you see **Successfully Connected!** and the connected channel name.
7. Click **Go to Social Media Channels** to return.
8. The card now reads **Facebook is connected**. Turn the **Active** switch on.

**You must be the admin of the Facebook page.** The dialog says so.

*Note: the **Watch Tutorial** and **Chat with us** links in the dialog do not go anywhere yet.*

## Connect Instagram

1. Click **Connect Account** on the Instagram card.
2. The **Instagram Setup** dialog opens: "Connect your Instagram Business account and set up chat on your page."
3. Click the connect button. A Meta login tab opens.
4. Sign in, approve, and wait for **Successfully Connected!**
5. The card reads **Instagram is connected**. Turn the **Active** switch on.

Your Instagram account must be a **Business** account, linked to a Facebook page.

## Connect WhatsApp

1. Click **Connect Account** on the WhatsApp card.
2. The **WhatsApp Setup** dialog opens: "Create a WhatsApp Business Account with 360 dialog or Twilio and connect it."
3. Click **Add whatsapp account** (it reads "Adding..." while it works).
4. A Meta login tab opens. Sign in and approve.
5. Wait for **Successfully Connected!**
6. The card reads **WhatsApp is connected**. Turn the **Active** switch on.

Before you start, the **Integration Guideline** section in the dialog lists what you need:

- Admin access to the Facebook Business Manager account (with links to Meta's own help pages: **Go to admin access** and **Facebook business manager account**)
- An active phone number that can be verified by OTP or a phone call (link: **Phone number**)

*Note: the "How to set up a WhatsApp?" link in the dialog does not go anywhere yet.*

## Connect Telegram

This is the only one that needs a **bot token**.

**Step 1 — make the bot in Telegram:**

1. Open the Telegram app.
2. Search for **@BotFather** and open the chat.
3. Send `/newbot`.
4. Give the bot a display name, then a username (it must end in `bot`).
5. BotFather replies with a long token. Copy it.

**Step 2 — put it into the console:**

1. Click **Connect Account** on the Telegram card.
2. The **Telegram Setup** dialog opens with three numbered steps.
   - **1.** Open Telegram → Search **@BotFather**
   - **2. Enter Bot Username** — type the username you chose
   - **3. Enter Bot token** — paste the token
3. Click **Save**. You will see "Bot added successfully!"
4. The card reads **Telegram is connected**. Turn the **Active** switch on.

Both fields are required — you will get an error if either is empty.

**To change the token later:** click **Manage Settings**, edit the fields, and click **Update**.

## Turning a channel off, and deleting it

**The Active switch** turns a connected channel on and off without unlinking it. Use this to pause a channel temporarily.

**Delete** removes the connection completely. A confirmation box appears: "Are you sure you want to delete this channel? This action cannot be undone and will disconnect your integration." Press **Cancel** or **Delete**.

## Where connected channels show up

Once a channel is connected and **Active**, it appears in **Messenger**:

1. Open Messenger.
2. Click the **filter** button (funnel icon) at the top of the chat list.
3. The dropdown lists the built-in channels — **All Channels**, **Chat**, **Website** — followed by every connected social channel: **Whatsapp**, **Instagram**, **Facebook**, **Telegram**.
4. Pick one and the list shows only that channel's conversations.

A channel only appears in that dropdown if it is connected *and* your plan and role allow you to use it.

---

## Messenger

Messenger handles two very different things in one screen: internal chat with colleagues, and conversations with customers on WhatsApp, Telegram, Facebook and Instagram.

## Finding a conversation

At the top of the chat list:

- A **+** button — **Create New Chat** (one-to-one) or **Create New Team** (a group)
- A **filter** (funnel) button — pick the channel, as described in 6.7
- Four tabs: **All**, **Team**, **Direct**, **Favorites**
- A **Search...** box
- A dropdown: **All** or **Unread**

**Right-click (or use the row menu) on any conversation** for:

| Option | Effect |
|---|---|
| **Mark as read** | Clears the unread bubble |
| **Add to favorites** / **Remove from favorites** | Puts it on the **Favorites** tab |
| **Pin conversation** / **Unpin conversation** | Sticks it to the top of the list |
| **Mute conversation** / **Unmute conversation** | Stops notifications |

## The header buttons — the side panels

Along the top of an open conversation are buttons that open a panel down the right-hand side. Click the same button again to close the panel.

| Button | Tooltip | What opens |
|---|---|---|
| Document | **Files** | Every file shared in this conversation |
| Pin | **Pinned Messages** | The pinned-message list |
| Notebook | **Open Notes** | The Notes panel |
| Folder | **Open Folders** | The Folders panel |
| Eye | **Team Info** / **User Info** | The Info panel |
| Bin | **Delete Team** | Deletes the team (group admins only) |

### Notes

A private notepad attached to this conversation.

**To write a note:**

1. Click the notebook button, then the **+** (tooltip: **Add Note**).
2. A new note opens, titled **Untitled Note**. Click the title to rename it.
3. Type in the editor. It handles formatting.
4. Click **Create**. (On an existing note the button reads **Update**.)
5. **Cancel** throws the draft away.

Each saved note has a pencil (edit) and a bin (delete). Empty state: "No notes yet".

**Useful for:** keeping account details or a running summary next to the conversation rather than in your head.

### Folders

Shared file storage for the conversation.

1. Click the folder button.
2. Click **+** — the tooltip says **Add Folder** at the top level, **Add File** once you are inside a folder.
3. Give the folder a name, or pick the file to upload.
4. Click a folder to open it. Each row has a menu with **Remove**.

Empty states: "No folders yet" and, inside an empty folder, "No files".

### The Info panel

Click the eye button. For a group it is headed **Team Info**; for a one-to-one, **User Info**.

At the top you can edit the group's photo, its name (**Team name**) and its description (**Add a team description**) — pencil icons appear next to each. Under the name it says how many members there are, for example "Group - 8 members".

Five tabs run across the panel:

| Tab | What it lists |
|---|---|
| **Members** | Everyone in the conversation, with their online state. This tab only appears for groups |
| **Media** | Photos and videos shared in the chat |
| **Files** | Documents shared in the chat |
| **Links** | Every web address anyone posted |
| **Calls** | Calls made inside this conversation |

**Media** has three layouts, chosen by the small buttons on the right: **grid**, **list** and **table view**. Everything on all five tabs is grouped by month, so you can scroll back through time. Click a photo or video to open it full size.

**Useful for:** finding "that file Priya sent last month" without scrolling through the chat.

## Pinned messages

**To pin a message:** hover over it and click the **pin** button. The tooltip reads **Pin**; on an already-pinned message it reads **Unpin**.

A pinned message shows "Pinned by [name]" underneath it in the conversation.

**To see all pinned messages:** click the pin button in the header. The **Pinned Messages** panel opens. Click any entry to jump to that message in the conversation.

**Useful for:** the meeting link, the shift rota, the current escalation number — anything the team keeps asking for.

## Threads

A thread is a side conversation about one message, so a long discussion does not flood the main chat.

**To start one:** hover over a message and click **Reply in thread**.

The thread opens as a panel on the right. Reply there. Everything you write stays in the thread, not in the main conversation.

Close the panel with the close button.

**Useful for:** one question that needs ten replies.

## Polls

**To create a poll:**

1. In the message box, click the poll button (tooltip: **Create Poll**).
2. The **Create Poll** dialog opens.
3. Type your question in **Question** (up to 255 characters; a counter shows how many you have used).
4. Fill in the **Options**. Two are there to start. Each option can be up to 50 characters.
5. Click **Add Option** to add more, up to 12. The counter reads "3 / 12".
6. Click the bin next to an option to remove it (you cannot go below two).
7. Tick **Allow multiple answers** if people may choose more than one.
8. Click **Create Poll**, or **Cancel** to abandon it.

If two options are the same you get "Duplicate options are not allowed." and cannot submit.

**To vote:** click an option in the poll. Your choice is marked with a tick, and the bars fill in with each option's share.

Above the options the poll says **Select one** or **Select one or more**, and the total, e.g. "· 14 votes".

Click **View votes** to open **Poll Results** and see who voted for what.

## Forwarding a message

1. Hover over the message and click **Forward**.
2. The forward dialog opens with a search box: "Search users or teams...".
3. Switch between the **Users** and **Teams** tabs.
4. Pick who to send it to.
5. Send.

## The other message actions

Hover over any message to see them:

| Action | What it does |
|---|---|
| **React** | Add an emoji reaction |
| **Reply** | Quote it in the main conversation |
| **Reply in thread** | Start a thread |
| **Forward** | Send it elsewhere |
| **Select message** | Tick it, for acting on several at once |
| **Copy** | Copy the text |
| **Pin** / **Unpin** | Pin it to the conversation |
| **Create Task** | Turn the message into a scheduled task |
| **Edit** | Change your own message |
| **Delete** | Remove your own message |

## The message box

| Button | What it does |
|---|---|
| **Attach files** | Send a document or picture |
| **Emoji** | Emoji picker |
| **Record voice message** | Record and send audio |
| **Create Poll** | See 7.5 |
| **Events** / **Create Event** | Schedule a meeting from the chat |
| **AI Assist** | Draft a reply |
| **Search** | Search inside this conversation |
| **Summarize & ask AI** | Summarise the conversation |
| **Go to latest message** | Jump back to the bottom |

## How omni-channel conversations differ from internal chat

A WhatsApp, Telegram, Facebook or Instagram conversation looks similar but behaves differently, because you are talking to someone outside your company through somebody else's network.

| | Internal chat | WhatsApp | Telegram / Facebook / Instagram |
|---|---|---|---|
| Send any time | Yes | **No — 24-hour rule** | Yes |
| Message templates | No | Yes, required outside the window | No |
| Threads, polls, notes, folders | Yes | No | No |
| Attachments | Yes | Limited | Limited |
| Voice / video call from the chat | Yes | No | No |
| AI Assist | Yes | Yes | Yes |

### The WhatsApp 24-hour rule

This is WhatsApp's rule, not the console's, and it cannot be turned off.

**You may type a free message to a WhatsApp customer only if they have messaged you within the last 24 hours.**

When the window is open, the message box says "Write a message..." and works normally.

When the window has closed, the message box is **greyed out** and its placeholder reads:

> "Outbound messages are enabled only after an inbound message in the last 24 hours"

The clock restarts every time the customer sends you something.

### Message templates — how to reach a WhatsApp customer anyway

Outside the 24-hour window you must send a **template** — a message WhatsApp has approved in advance.

1. Open the **Send WhatsApp Message** drawer.
2. In **To**, choose or type the customer's number.
3. Choose the type:
   - **Template** — an approved message. This is the only option that works outside the 24-hour window.
   - **Custom Message** — free text. Only works inside the window.
4. If you chose **Template**, pick one from the **Select template** dropdown.
   - If the dropdown says **No templates available**, none have been approved for this number yet. Nothing you do in the console will change that — templates are approved by WhatsApp.
   - Until you pick one, the drawer shows **Please Select Template**.
5. Fill in any blanks the template has.
6. Send.

Once the customer replies to your template, the 24-hour window opens and you can chat freely again.

**Practical advice:** if a customer messaged you three days ago and you now need to reach them, do not waste time trying the message box. Go straight to a template.

### Telegram, Facebook and Instagram

These three have no time window. The message box always says "Write a message..." and always works, as long as the channel is connected and **Active**.

They are otherwise simpler than internal chat: no threads, no polls, no notes and no folders. They are a plain back-and-forth conversation with **AI Assist** available to help you draft replies.

# Part 17 — Settings that are not in the menu
## Two settings pages that are not in the menu

These two were taken out of the Company Rules tab strip, but the pages still
work and they are the **only** place to change what they control. Type the
address into your browser.

### Ringing and voicemail

Go to `/admin-settings/company/voicemail`

**How long phones ring.** Choose from 5, 10, 12, 15, 20, 25, 30, 40, 45 or 60
seconds. Each is labelled with roughly how many rings that is.

Two common answers:

| Setting | Suits |
|---|---|
| 30 seconds | A normal office — about six rings |
| 12 seconds | A contact centre, where the call should move on quickly |

Tick **Apply to new people** to give it to everyone you add from now on.

> This only fills in a ring time nobody has set. Somebody already on 45 seconds
> is left alone.

**Voicemail settings** below it:

- **Who may change voicemail settings** — locks the voicemail options on
  people's own screens
- **Email a copy of new voicemail** — switch on, then choose whether it goes to
  the person themselves or to a fixed address, and whether to attach the audio
- **Voicemail to text** — writes the message out

> The email is saved but not sent yet. Voicemail is recorded to disk and stops
> there.

**Ring time is only half the answer.** What happens *after* the ringing stops is
set per number, under Set Forwarding ▸ Business Hours. There is a link to Call
Coverage at the bottom of this page to check it.

### Calling permissions

Go to `/admin-settings/company/calling`

| Setting | Works? | What it does |
|---|---|---|
| **Only allow calls to the countries chosen below** | **Yes** | Refused by the switch itself, so a desk phone cannot get around it |
| Office or group number as caller ID | Not yet | People can currently choose only numbers assigned to them |
| Hide caller ID | Not yet | Your number still shows |
| **Transfer outside the company** | **Yes** | Off stops transfers to outside numbers |
| **Transfer to international numbers** | **Yes** | Off stops transfers abroad |
| **Transfer an outbound call externally** | **Yes** | Off stops people passing on a call they placed |
| **Menu key forwards to an outside number** | **Yes** | Off stops an outside number being set on a menu key |
| **…only to numbers in your own country** | **Yes** | Numbers abroad cannot be chosen for a menu key |

**To restrict which countries you can call:**

1. Switch on **Only allow calls to the countries chosen below**
2. Tick the countries you do business with
3. Press **Save**

**Your own country is always ticked and cannot be unticked.** With no list
chosen, every country is allowed.

This is the single most useful control on the page. Toll fraud almost always
means calls to countries you never trade with, and this stops them before they
reach the carrier.

---

# Part 18 — A worked example

Say you are setting up a 6-person company with a sales team and a support team.
Here is the whole job in order.

### 1. Company details *(5 minutes)*

Admin ▸ Company ▸ Company & Locations. Press **Edit** on the company card, check
the name and address, **Save**.

### 2. Your office *(5 minutes)*

Press **New location**. Name it "Head Office", put in the address, and — this is
the one people forget — **set the time zone**. Everything about opening hours is
judged on it.

### 3. Opening hours *(10 minutes)*

Admin ▸ Company ▸ Company Rules ▸ **When you are open**.

Choose **Weekly Schedule**. Switch on Monday to Friday, set 09:00 to 17:30,
leave the weekend off.

Under **Closed Hour Type** choose **Send to Voicemail**. That is your safety
net — nobody gets silence out of hours.

Turn **Give this to everyone** on so your people inherit it.

### 4. Your holidays *(5 minutes)*

Same screen, **Holidays** tab. Choose your country and next year, press **Add**.
Add any company-specific closures by hand. **Save**.

### 5. Your people *(10 minutes)*

Admin ▸ People ▸ **Invite person**. Choose Head Office as the location. Add six
rows — name, email, phone. Leave the extensions blank and they will be
generated.

Give five of them a normal user role and one a manager role. Leave the invite
method on **Send them an invite link**. **Submit**.

They get an email and choose their own passwords. The link lasts three days.

### 6. Your numbers *(15 minutes)*

Admin ▸ Numbers ▸ **Add number**. Buy two: one for sales, one for support.

Name them clearly — "Sales line", "Support line".

### 7. Your teams *(15 minutes)*

Admin ▸ Phone System ▸ **Call Queues** ▸ **Create**.

For sales:
- Name it "Sales" — it saves as "Inbound - Sales"
- Location: Head Office
- Press **Add numbers** and tick the sales number
- Most callers allowed to wait: 10. Longest anyone waits: 120 seconds.
- **Hold callers when no one is on duty**: on
- Failover: Send to Voicemail
- **Add members**: tick your three sales people, make one the manager
- **Ring strategy**: Longest Idle Agent, 20 seconds each
- **Media**: pick a welcome message and hold music
- **Submit**

Repeat for support.

### 8. Check it *(5 minutes)*

Admin ▸ Numbers ▸ **Call Coverage**.

Both numbers should read **Covered**. Anything amber or red, fix it here — the
screen tells you exactly what a caller would get.

### 9. Record your greetings *(15 minutes)*

Admin ▸ Phone System ▸ **Media Files** ▸ **Add** ▸ **Text to Speech**.

Choose your language and a voice, type your welcome message, press **Text to
Speech** to hear it, name it, **Upload**.

Go back to each queue's **Media** tab and select it.

### 10. Tell people how to sign in

They already have their invite email. Point them at:

- **Activity ▸ Phone** to make calls
- **Activity ▸ Chat** to talk to each other
- **Admin ▸ My Account ▸ My Phone** to set what happens when they miss a call

**Total: about an hour and a half.**

### What to do next week

- Add a menu (Admin ▸ Phone System ▸ IVR Menus) if callers should choose between
  sales and support on one number
- Turn on call recording (Company Rules ▸ Phone rules) — and set the
  announcement wording under Policies
- Look at Performance ▸ Reports ▸ Call History to see what is actually happening

# Part 19 — Quick answers

## "How do I…"

| I want to… | Go to |
|---|---|
| Add a colleague | Admin ▸ People ▸ **Invite person** |
| Buy a phone number | Admin ▸ Numbers ▸ **Add number** |
| Point a number at a person | Admin ▸ Numbers ▸ **Set Forwarding** ▸ Forward to Extension |
| Set opening hours | Admin ▸ Company ▸ Company Rules ▸ **When you are open** |
| Add a bank holiday | Admin ▸ Company ▸ Company Rules ▸ **Holidays** |
| Build a "press 1 for sales" menu | Admin ▸ Phone System ▸ **IVR Menus** |
| Make callers wait in line | Admin ▸ Phone System ▸ **Call Queues** |
| Record a greeting | Admin ▸ Phone System ▸ **Media Files** ▸ Add ▸ Text to Speech |
| Check nobody gets silence | Admin ▸ Numbers ▸ **Call Coverage** |
| Change what someone can see | Admin ▸ People ▸ **Roles** |
| Stop someone signing in | Admin ▸ People ▸ ⋯ ▸ **Suspend** |
| Send a text | Activity ▸ **Inbox** ▸ New message |
| Send a fax | Activity ▸ Inbox ▸ **Fax** tab |
| Start a meeting now | Activity ▸ Video ▸ **Start Meeting** |
| Call a list of people | Activity ▸ **Campaign** |
| See yesterday's calls | Performance ▸ Reports ▸ **Call History** |
| Put a board on the wall | Performance ▸ **Wallboard** |
| Add credit | Admin ▸ Billing ▸ **Credit & payment** |
| Buy another seat | Admin ▸ Billing ▸ Plan ▸ **Licences** |
| Find out why a feature is missing | Admin ▸ Billing ▸ **Modules & access** |
| Add a contact | Directory ▸ **External Contacts** ▸ Add |
| Import contacts from a spreadsheet | Directory ▸ External Contacts ▸ **Upload** |
| Book a task or a callback | The **Tasks** quick link in the top bar, or Calendar |
| Connect WhatsApp or Facebook | Admin ▸ **Social Media Channels** |
| Connect a CRM | Admin ▸ Integration ▸ **CRM** |
| Register for US texting (10DLC) | Admin ▸ 10DLC Compliance ▸ **Brands** |
| Build an AI receptionist | Admin ▸ AI Tools ▸ **AI Receptionists** |
| Put a chat widget on my website | Admin ▸ AI Tools ▸ **Chat Agents** ▸ Deploy |
| Teach an AI agent about my business | Admin ▸ AI Tools ▸ Knowledge base |
| Answer a website chat | Activity ▸ **Agent Chat** |
| See what a call cost | Admin ▸ SMS/Calling Rates ▸ **Rate Details** |
| Get the whole price list | Admin ▸ SMS/Calling Rates ▸ **Destinations** |
| Reuse settings across people | Admin ▸ Templates ▸ **User Settings** |
| Limit an admin to one office | Admin ▸ People ▸ **Admin scope** |
| Check what rings a queue | Admin ▸ Numbers ▸ **Numbers by line** |
| Restrict which countries we can call | Type `/admin-settings/company/calling` |
| Change how long phones ring | Type `/admin-settings/company/voicemail` |
| Stop being asked for a code | Tick **Skip the code on this device** when signing in |
| Restrict sign-in to the office | Admin ▸ Company ▸ Company Rules ▸ **Security** |

## When something goes wrong

| Problem | What to check |
|---|---|
| **Cannot make a call** | The **Ready state** card on the phone console. It shows whether your phone is registered. |
| **Caller hears silence** | Admin ▸ Numbers ▸ **Call Coverage**. It finds numbers with nowhere to go. |
| **Number rings nobody** | Its call handling may point at a **Group** or **AI receptionist** — neither connects yet. Point it at a queue or a person. |
| **Menu answers but keys do nothing** | Key presses are not connected yet. Only Hang up works. |
| **Signed out unexpectedly** | Your company's idle timeout. Admin ▸ Company Rules ▸ Security. |
| **Cannot sign in from home** | An IP allowlist may be on. Ask an administrator. |
| **Recording button does nothing** | Use Activity ▸ **Phone**, not the floating phone. |
| **A menu item has a padlock** | Admin ▸ Billing ▸ **Modules & access** explains which of the two reasons applies. |
| **Text will not send** | Check the message-part counter — five is the maximum. For US numbers, check your 10DLC brand is registered. |
| **Export is short** | Exports give you the current page. Set the page size to 200. |

## Things that are saved but not yet acting

So you do not spend an afternoon on them:

- Company greetings, and three of your four personal greetings (voicemail works)
- Numbers pointed at a **Group** or an **AI receptionist**
- **IVR key presses** — the menu plays, the keys do not route
- Transcription, AI call monitoring and display number
- Emergency address — written down, not routed
- Supervisor **Listen / Whisper / Barge / Intercept**
- Queue callbacks, position announcements and service-level targets
- Cost centres
- Data retention

---

*Handbook for the unified console. Every path and button label in this guide was
taken from the running screens on 4 September 2026.*
