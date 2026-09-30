# Start here

Seven documents run this project. Read them in this order.

| # | Document | What it answers |
|---|---|---|
| 1 | **[WORKING-AGREEMENT.md](WORKING-AGREEMENT.md)** | The rules. Binding on Claude, Codex and people equally |
| 2 | **[PLATFORM-MAP.md](PLATFORM-MAP.md)** | Which machine does what — and what we still don't know |
| 3 | **[DEVELOPMENT-PROCEDURE.md](DEVELOPMENT-PROCEDURE.md)** | How a change gets built and saved |
| 4 | **[DEPLOYMENT-PROCEDURE.md](DEPLOYMENT-PROCEDURE.md)** | How code reaches customers. The only step that affects real people |
| 5 | **[SECURITY-AND-TESTING-CHECKLIST.md](SECURITY-AND-TESTING-CHECKLIST.md)** | What must be proven before anything is CONFIRMED |
| 6 | **[BACKUP-AND-RECOVERY.md](BACKUP-AND-RECOVERY.md)** | What is backed up, what is not, what happens if a server dies |
| 7 | **[PROGRAM-BOARD.md](PROGRAM-BOARD.md)** | The live list of work, with its state and its evidence |

---

## The six words, in order

```
COMMIT → PUSH → PULL REQUEST → MERGE → DEPLOY → LIVE VERIFIED
 save    backup   ask review    accept   real     proven by
 local   on       nothing       into     people   the actual
         GitHub   accepted yet  main     affected site or call
```

**Only DEPLOY affects customers.** "Pushed to GitHub" is not tested and not live.

## The seven status words

`OPEN` → `CLAIMED` → `TESTED` → `CONFIRMED` → `MERGED` → `DEPLOYED` → `LIVE VERIFIED`

**A builder may never set CONFIRMED on their own work.**

## The three traps this project has actually fallen into

1. **A patch on disk is not a patch in the running process.** Compare file mtime
   to process start time.
2. **A deploy can succeed completely and change nothing** if it hit the wrong host.
3. **A zero from a search is not proof of absence** until the same search finds a
   control you know is there.

And the sentence that explains nearly every defect found on 18 Sep:

> *A claim true of one machine, one file, or one moment, read as true of all of
> them now.*
