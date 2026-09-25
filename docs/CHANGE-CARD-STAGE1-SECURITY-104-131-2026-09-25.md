# Change Card — three security locks for the new live server

**25 September 2026. Prepared by Claude (security engineer), session 065d7f.**
**State: TESTED by the builder on a copy. NOT installed. Waiting for your yes.**

---

## What

Three locks that the old server had, put back on the new live server (104.131.68.96):

1. **"You can only sign out yourself."** Right now, anyone who is logged in can sign out any
   other person, even in another company, if they know that person's ID. After the fix, people
   can still sign out their own phones and browsers. An account owner can still sign out people
   in their own company. Nobody else can sign out other people.
2. **"You cannot promote yourself."** Right now, a person can quietly write "I am an admin" or
   "I can see the whole company" into their own saved preferences. After the fix, those few
   special entries are ignored when a person saves their own preferences. Everything else they
   save (ringtone, away status, calling choices and so on) still saves normally.
3. **"Only admins see the company's security settings."** Right now, any logged-in person can
   read the company's security page data: the allowed e-mail domains, the list of allowed IP
   addresses, and a scrambled copy of a secret key. After the fix, ordinary users only see the
   one item every page needs (how long before an idle screen logs out). Admins, managers and
   sub-admins still see everything.

## Why

When the backend moved to the new server this morning, these locks did not come with it. The new
server is a different copy of the software, so the old fixes could not simply be copied over.
They had to be re-fitted to the new server's files, and that is what was done here.

**One correction to what we believed.** We thought all three locks were on the old server. The
first two were. The third (the security-settings lock) was built but, as far as every saved copy
of the old server shows, never installed. So that one is new to live, not a restore.

## Where

- **Server:** the new live backend, 104.131.68.96. Only the main API program (default-api).
- **Files:** four existing files changed, two new files added. All listed in the package README.
- **Nothing else:** no database change, no settings change, no other program touched.

## Customer effect

- Most people will notice nothing.
- Nobody loses their normal settings. Nobody is logged out by the change itself.
- A manager or sub-admin who tried to sign out a colleague through the system directly would now
  be refused. The screen only offers that button to account owners anyway.
- Ordinary users stop receiving security data they never needed.

## Risk

**Low to medium.** The changes are small, but two of them sit in the login and profile code that
everyone uses. That is why each file was loaded and tested on a full copy of the new server's
software before anything goes live. Every change can be undone quickly. Undoing is also tested,
and it returns every file exactly as it was.

## Testing (done on server 215, on a copy — never on the live server)

- A fresh, checked copy of the new server's files was taken at 12:22 today. Nothing was changed
  on the live server.
- Before fixing, the tests proved each problem is really there on the new server's files.
- After fixing: 97 automated checks passed, 0 failed. Each lock refuses the bad request, and the
  normal request still works, in pairs.
- Every part of the program that loads at start-up (114 of them) was loaded with the fixes in, to
  be sure it starts. A fault was deliberately planted in each changed file, and the check caught
  every one.
- Undo was tested: all 488 files came back exactly as they were.
- For locks 1 and 2, the code is byte-for-byte the same code that ran on the old server.
- **Not yet done:** a real test on the live server with throw-away test accounts. That can only
  happen after you say yes.

## Saving

Saved on GitHub, on `main`, in `backend-patches/stage1-security-104-131/`. The checked copy of the
new server's files is in `backend-patches/live-bytes-104-131/20260925T1222Z-default-api/`.

## Release

**Ready to deploy, once you say yes.** It still needs the Auditor to check it independently.
It must not go on while another agent is installing something on the same server. Several
sessions changed this server today, so it must be checked again at the moment of installing.
If anything has moved, the scripts refuse by themselves and change nothing.

---

## Evidence (for the Auditor)

| Claim | Where to check |
|---|---|
| Fresh read, 488 files, md5 read on host = md5 here | `backend-patches/live-bytes-104-131/20260925T1222Z-default-api/READ.txt`, `MD5SUMS`, `MD5SUMS.read-on-host` |
| Holes open on these bytes; attacks refused and controls pass after | `node backend-patches/stage1-security-104-131/tests/s1-104-131-test.cjs` → 97 passed, 0 failed |
| Apply, `node --check`, module-load gate, rollback byte-identical | `bash backend-patches/stage1-security-104-131/prove-on-copy.sh` → all steps passed |
| Same code as 181 ran | README §3: re-cut output = original patcher output; inserted blocks = 181's 22 Sep 13:13 read |
| Read guard was never on 181 | README §2: absent from the 21 Sep 18:06/18:30 and 22 Sep 07:58/13:13 reads |
| Who else was patching the host | sign-up re-cut (12:07Z, `AuthController.js`, pins cut after it), SMS/RCS admin routes (12:20Z, other files), company-rules read (commit `60419b8c`, `AuthMiddleware.js`, other file) |

## Question for you

Would you like me to install these three locks on the new live server? If yes, I will first check
nobody else is installing, re-check the files, then install them one at a time in the order in the
README, and prove each one with throw-away test accounts. Or would you prefer the Auditor checks
them first?
