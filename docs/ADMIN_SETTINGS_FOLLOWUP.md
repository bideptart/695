# Admin Settings — Follow-up (what's fixed, what's left)

Companion to `ADMIN_SETTINGS_BUILD_BRIEF.md`. This records what a fix pass on
**2026-09-06** actually landed, and what remains — with the reason each open
item was not done, so it isn't re-derived.

**State:** all changes below are in the working tree, **not committed**. Every
touched file passes `tsc -b` and `eslint`. The only build errors are pre-existing
in `src/pages/auto-dialer/campaign/*` and `src/pages/performance/index.tsx`
(other sessions' in-progress work — untouched here).

Footprint: 41 files changed (~678 insertions / ~498 deletions), 2 new modules.

---

## 1. Landed — do NOT redo these

### New shared modules
| File | Purpose |
|---|---|
| `src/hooks/use-user-details.ts` | `useUserDetails()` + `invalidateUserDetails()` — one cached `['userInfo']` query for all My Account screens (S-04). |
| `src/lib/role-list-cache.ts` | `invalidateRoleLists()` — busts all three role-list cache keys at once (B-11). |

### Bugs fixed
| ID | File(s) | One-line |
|---|---|---|
| B-01 | `company/company-rules-form.tsx`, `templates/.../settings/index.tsx` | Company Rules hides the dead "Name" field (`hideName` prop) and pins its value so it can't block Save. |
| B-02 | `company/index.tsx` | "Make main" trusts the write's own response / a successful write instead of a false "refused" past 200 locations. |
| B-03 | `lib/company-defaults.ts` | A mid-loop section-save failure now names which sections saved and which didn't (`error.partialSave`). No true rollback (needs backend). |
| B-04 | `settings/basic-info/call-setup-guide.tsx` | Assigned-DID list fetched once on the Profile page, not twice. |
| B-05 | `settings/basic-info/index.tsx` | Avatar upload accepts any 2xx (`res.ok`); S3's 204 no longer read as failure. |
| B-06 | `settings/notification/index.tsx` | Save invalidates the screen's own query (via `invalidateUserDetails`). |
| B-07 | `settings/security/index.tsx` | Device rows have a React `key`. |
| B-08 | `people/update-forwarding/index.tsx` | `setTabData?.()` — no more `TypeError` on every forwarding save from the People list. |
| B-09 | `people/update-forwarding/index.tsx` | `personal: … ?? true` (was `\|\| true`); dead `closed_hour_action` branch removed. |
| B-10 | `people/update-forwarding/index.tsx` | `onSubmit` shows a toast instead of throwing when `settings` didn't hydrate. |
| B-11 | `roles/*` (5 files) + new `role-list-cache.ts` | Every role mutation busts all 3 role-list keys → role pickers refresh app-wide. |
| B-13 | `lib/number-list-cache.ts` | `releasedNumbersList` added to `NUMBER_LIST_QUERY_KEYS` → Released tab refreshes after a release. |
| B-14 | `numbers/assign-did/index.tsx` | Spare-number picker: explicit `limit:200` + shared `inventoryNumbersList` key (so it refreshes after assign). |
| B-16 | `numbers/all-numbers/add-number-new/step-one.tsx` | Country list `limit:100 → 200`; `getDidPrefixes` given an explicit `limit:200` (was relying on an unknown server default). |
| B-19 | `numbers/number-list/index.tsx` | Distinct column ids (`assigned_to`, `forwarded_to`, `site`) — no more id collisions. |
| B-20 | `numbers/number-list/index.tsx` | Trial: "Add number" now explains why it's unavailable instead of a silent no-op. |
| B-21 | `phone-systems/call-queue/add-edit-call-queue/index.tsx` | `queueGreetingConfig` / `hydrateGreetingSlot` carry `uuid` + `is_default` through all 7 slots (mirrors IVR) — stock recordings survive reload. |
| B-22 | `phone-systems/call-queue/schema.ts` | `waiting` greeting rule gated on `enabled` — editing a pre-existing queue no longer has a dead Save. |
| B-23 | `components/common-greetings/index.tsx` | Row `key` is `${name}-${index}` — the weekly "After hour" row stops colliding with "Waiting". **Partial** — see §2. |
| B-24 | `phone-systems/ivr-menus/index.tsx`, `.../add-edit-ivr/index.tsx` | IVR list invalidation uses the right key (`fetchIvrList`) in the v5 form. |
| B-25 | `phone-systems/departments/new-department/index.tsx` | Both de-dupe spots use `dedupeMembers` (id → extension fallback) — a group no longer collapses to one member. |
| B-26 | `phone-systems/departments/new-department/add-members.tsx` | Manager eligibility uses `canManage` (`custom_role_data` first) — a custom-role MANAGER can be picked; also catches `SUPER-ADMIN`. |
| B-27 | `phone-systems/departments/new-department/add-members.tsx` | All three member handlers read `getValues('members')` at click time — no "screen holds one person" loss. |
| B-28 | `phone-systems/departments/new-department/selected-member-list.tsx` | Drag/reorder keys on `rowId` (id → extension fallback) everywhere. |
| B-29 | `phone-systems/ivr-menus/add-edit-ivr/index.tsx` | Submit is blocked (and the tab flagged, and a toast shown) when `useIvrMenuChecks` returns an `error`-level finding — a menu with a deleted target / loop / duplicate digit can't be saved. |

### Systemic / performance
| ID | Scope | What landed |
|---|---|---|
| S-01 | 12 call sites | `invalidateQueries(['x'], {exact:true})` (v4, whole-cache blast) → `{ queryKey: ['x'] }` (v5, targeted). Sites: `people/update-forwarding`, `people/add-users`, `people/role-change-modal`, `roles/index`, `roles/add-new-role`, `roles/default-permissions`, `roles/assign-users-modal`, `ivr-menus/index`, `ivr-menus/add-edit-ivr`, `call-queue/index`, `call-queue/add-edit-call-queue`, `settings/notification`. |
| S-04 | 5 My Account screens | `basic-info`, `general`, `phone`, `notification`, `greetings` all use `useUserDetails()` (`['userInfo']`, `staleTime: 60s`). Login pass drops from ~4 `/api/user/info` fetches to 1. |
| R-01 | `people/index.tsx` | `iamOnCall` + `pendingInviteByUuid` memoised; **the live cells (`AvailabilityCell`, `ActionsCell`) extracted into `memo()` components that read the socket feeds themselves**; `openDrawer` is `useCallback`; `columns` is `useMemo` with tick-free deps. A presence socket tick now re-renders only the two live cells per row, not the whole 200-row table. |
| I-03 | 8 files | ~13 shipped `console.log` / `console.info` removed. |
| I-04 | `add-number-new/index.tsx`, `Identities/index.tsx` | Two silent `catch { console.log }` now surface an error toast. (Other silent catches remain — see §2.) |

---

## 2. Open — and exactly what unblocks each

### Needs a backend endpoint (frontend can't finish)
| ID | What | What the API must provide |
|---|---|---|
| **S-02 / R-02** | Numbers → **By line** loads the whole estate (`fetchAllPages`, hard cap 5,000) and groups client-side. | A `numbers/by-line` endpoint returning rows already grouped by line, server-paginated. Interim: gate the walk behind an explicit "Load" button + paginate the rendered groups. |
| **S-02 / R-03** | **Call Coverage** does 3 full-list loads on open + O(users×greetings) each render. | A `coverage/summary` endpoint (per-number coverage state + a paged gap list). Interim as above + memoise the derived arrays. |
| **R-05** | Company → Locations: `limit:1000` list (axios clamps to 200 anyway) + **one `getUserList` per location** for headcount (N+1). | A "people count grouped by site" endpoint → one request. Interim: `IntersectionObserver`-gate each row's headcount query; memoise `counts` in `use-site-headcount.ts`. |
| **R-04** | Admin scope: `fetchAllPages(getUserList)` + sites + departments = ~5 serial requests before paint, only to show MANAGER/SUB-ADMIN rows. | `user/list?role=MANAGER,SUB-ADMIN` server filter. |
| **R-06** | Queue/group caller-ID & number pickers walk the whole number list. | Server-searched paged number endpoint for pickers; a per-queue number **count** for the list column. |
| **B-15** | Add-number wizard reserves DIDs on "Next" and never releases them on cancel/Back/unmount. | Confirm whether a **reservation-release endpoint** exists. If yes: call it on unmount/close/Back. If no: make "Next" idempotent for an unchanged selection and document the TTL reliance. |
| **B-17** | Non-fax order sends `did_type` as the whole `{label,value}` object and `did_city` as an NPANXX prefix label. | Confirm the accepted shape of `/api/didw/create-order` (the fax branch sends `'T'`/`'L'`). Then send `did_type: numberType.value` and a real city (or omit). |
| **B-23** (rest) | The weekly "After hour" greeting row writes to the **same** `media.waiting` field as "Waiting". | A separate `media.waiting_after_hours` slot server-side; then give it its own form path + payload key + schema entry. |
| **B-18** | For `needs_registration` numbers, the post-payment assign is fire-and-forget — "success" can show while assignment failed. | No new endpoint needed, but the flow needs reworking to await the assign and keep the modal open on failure. Frontend-only, medium; left for a focused pass because it touches the payment success path. |

### Needs a product decision
| ID | Question |
|---|---|
| **B-12** | Numbers → Identities → **Verifications** tab is dead (delete + "View" handlers commented out). Build it now, or hide it / label it "coming soon"? |
| **B-18** | (see above) — is "purchased but not yet assigned" an acceptable visible state, or must the buy flow roll back on assign failure? |

### Blocked only by another session holding the file
| ID | File held elsewhere |
|---|---|
| **S-01** (rest) | `src/services/api/index.tsx`, `src/hooks/common.ts` — the remaining v4 `invalidateQueries` sites and the `getRoleList`/`userRolesList` duplicate wrapper live near code another session is editing. Re-run `grep -rn "invalidateQueries(\['" src/` after that settles. |

### Deferred — needs its own task with a test plan
| ID | Why it's not a drive-by |
|---|---|
| **S-03** | `watch(v => setState(v))` on 5 screens copies the whole form into state per keystroke. The fix (feed yup `context` from `getValues()` at validate time, or a ref) **changes the validation path** — with `react-hooks/exhaustive-deps` turned off in this repo, a wrong move silently breaks Save. Needs per-screen form-validation testing. |
| **R-07** | Queue member/group picker cells each call `useWatch` → 200 rows re-render on one toggle. Same treatment as R-01 (build a `Set` once, memoise cells) but on the `add-members/` + `group-picker.tsx` files. |
| **R-08** | IVR "Forward to Group/Queue" target lists truncate (`useGetDepartment` sent with no limit; `useGetIVR` `limit:9999` silently clamped to 200). Needs real pagination or async-search selects, in `src/hooks/common.ts` (currently held elsewhere). |
| **A-01** | One `<WizardShell>` for the Queue / IVR / Department wizards (they hand-roll three different step-gating strategies). ~few hundred lines net removed; high regression surface. |
| **A-02** | Merge the two ~1,010-line `create-identity.tsx` copies (`add-number-new/` vs `add-number-2/`) into one component with a layout prop; delete `add-number-2/`. |
| **A-03** | One parser for `forward_call_actions` (`parseForwardActions` vs `parseActions`). |
| **A-04** | `useAccountSettingsForm` skeleton on top of `useUserDetails()` — collapses the repeated form/mutation boilerplate across the 6 My Account screens; adopt the `greetings/index.tsx` hydration guard (`keepDirtyValues`) everywhere. |
| **A-05** | Extract `update-forwarding/index.tsx`'s 316-line hydrate + 138-line payload builder into `lib/user-forwarding-record.ts` with unit tests. |
| **A-06** | Type the payload builders (add-number order, queue save, forwarding save) — the ~5,700 `: any` are why B-09/B-17/B-21-class shape bugs slip through. |

---

## 3. Retest checklist for what landed (run before committing)

- **People list**: open with 100+ rows, watch a presence tick — only the Availability/Actions cells should re-flash, not the whole table (React DevTools Profiler). All row actions (call, chat, assign, edit, delete, resend, remove-assignment) still work. Role click on a name still opens the role modal.
- **My Account**: click all 6 tabs on a fresh login → exactly one `/api/user/info` request. Save on each → the value persists after a hard reload and shows in the other tabs.
- **Call Queue**: set a greeting to a stock recording, save, reload → it's still there and plays. Open a queue created before this change, go to Greetings tab, Save → succeeds.
- **Groups**: build a department of 5, save, reopen → all 5 present. Make a custom-role MANAGER the manager → allowed. "Select all" then untick 3 rapidly → final list matches checkboxes.
- **IVR**: point a key at a queue, delete that queue, reopen the menu → Submit disabled, Key Presses tab flagged.
- **Roles**: create a role → it appears in the People role dropdown and Update Forwarding without a reload.
- **Numbers**: release a number → Released tab shows it immediately. Trial account → "Add number" shows the upgrade message.
