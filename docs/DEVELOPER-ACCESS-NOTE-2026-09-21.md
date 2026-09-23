# Note for the developer

**21 September 2026**

---

Welcome. This note says what you are getting, what you are not getting yet, and where to start.
It is short on purpose — the detail is all in one document, linked at the bottom.

## What the job is

Three areas of our phone platform: **Company, People, and a person's own account settings.** Get
them to the point where every screen either works or honestly says it does not — and where somebody
has *proved* it, not just written it.

## What you have access to

| | What it is | What you can do |
|---|---|---|
| **GitHub — `mycountrymobile-web`** | The main code. The website, the patch scripts, and every document | Create branches, push, open pull requests. **Not** push straight to `main` |
| **Server 215** *(134.119.214.215)* | Where the code lives and gets built. Sign in as `ucaas` | Read, edit, build, commit, push |
| **Server 181** *(104.194.8.181)* | The backend and the live call switch. This is where things get installed | **Read only to begin with.** See below |
| **Google Drive** | The plans and specifications | Read and comment |

## What you do not have yet, and why

**Permission to install on 181.** Not because of trust — because of order. Twenty-eight branches of
finished work are waiting to be reviewed, and installing anything before that review is how this
project has hurt itself before. **Once you have been through the first review round with us, you get
it.** Until then, tell us what to install and we will run it together.

**A few other things are deliberately out of scope,** so you do not spend time on them:

- **The platform side** — the separate application that we use to manage all our customers. Different
  division, different repository. Nothing you build touches it.
- **Five other code locations on GitHub** with similar names. Nobody has established what they are
  for. **Do not push to them.**
- **Two other servers** you may find references to. They belong to a different product of ours.
  Leave them alone.

## Three things you need to know about this setup

1. **There is no `sudo` on 215.** If something is blocked by file permissions, tell us and we run one
   command. Do not work around it.
2. **Some files are currently owned by the wrong user** and will refuse to save. That is being fixed
   before you start. If you hit it, stop and tell us.
3. **Always commit by file name.** Never "add everything". Work was lost that way once already.

## Where to start

Read this one document — everything is in it:

**Developer handover pack — the customer account**

It has twelve sections. Read them in this order:

1. **Section 11, "How this gets done"** — read this *first*, before any code. It explains why the
   first job is not writing features.
2. **Section 1, the story** — ten moments in a customer's life. It is the fastest way to understand
   what we are building and why.
3. **Section 8, the register** — every function, and what state it is in.
4. **Section 10** — each item with the exact test that proves it finished.

## Four rules we hold ourselves to

- **Push to a named branch as soon as you have anything worth not losing.** Saving is not releasing.
  Back up first, test after.
- **Commit, push, merge and deploy are four different things.** Only deploy reaches anybody. Say
  which one you mean.
- **Nobody confirms their own work.** A second person retests it, against the real system, before it
  counts.
- **If something does not work, say so.** A half-fix reported as done costs us far more than a
  half-fix reported as a half-fix. You will never get grief for an honest "not yet".

## Questions

Anything at all, ask. Especially if something in the document turns out to be wrong — it was written
from evidence, but some of that evidence is second-hand and it says so where it is.

---

*Credentials are sent separately, not in this note.*
