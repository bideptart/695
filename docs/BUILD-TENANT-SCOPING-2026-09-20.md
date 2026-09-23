
---

## The two blocking database questions — ANSWERED 20 Sep 06:30 UTC

Both read from **181 (`104.194.8.181`, `reliablesite`)**, `mycountrymobile_db`.

### Q1. Sites with a NULL `company_uuid` — would any become unreachable under TS-1?

**No. Zero.**

```
SELECT COUNT(*) FROM sites WHERE company_uuid IS NULL AND deleted_at IS NULL;  -> 0
CONTROL: SELECT COUNT(*) FROM sites WHERE deleted_at IS NULL;                  -> 98
```

98 live offices, every one carrying a company. **TS-1 orphans nothing.** Blocker cleared.

### Q2. Does any non-admin role hold the SITE edit permission?

**Yes — all three of them, and this changes the shape of TS-1b.**

| Role | `…account_setting.access.SITE.action.edit` |
|---|---|
| ADMIN | `true` |
| AGENT | **`true`** |
| MANAGER | **`true`** |
| SUB-ADMIN | **`true`** |

**The first attempt at this query was wrong and is recorded rather than deleted.** It read
`$.account_setting.access.SITE.action.edit` and returned NULL for all four roles — which
looks like a clean "nobody has it". It was not: the real path carries a `plan_features`
wrapper, and **the negative control returned NULL too**, so the query could not tell
"nobody has it" from "wrong path". It proved nothing.

Re-run with both controls:

- **Positive control** — `$.plan_features.chat.action.edit` resolves non-NULL for all four
  roles, so the extraction works.
- **Negative control** — `$.plan_features.zzznosuch.action.edit` → NULL, so the query
  still discriminates.

Only with both does the `true` above mean anything.

### What this does to the recommendation

**TS-1 (tenant scoping) is unblocked** — nothing is orphaned, and it closes a
cross-tenant write hole.

**TS-1b (adding `RequireAdminRole`) is confirmed as a separate owner decision, and a
bigger one than it looked.** It does not tighten a permission almost nobody holds; it
removes one that **every predefined role holds today, AGENT included**. That is squarely
`BUILD-SCOPE.md` §4a item 4 — a change to who may do what — and it needs the owner, not
an engineer.
