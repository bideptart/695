# People rules, 9 Sep 2026 — built, tested, NOT yet on the box

Seven changes for default-api (source committed as `6d1d2f5`, `b7811db`, `8c46841` and the Supervisor commit on branch
`feat/people-roles-guards-snapshot-9sep`, worktree `/root/UCAAS/worktrees/default-api-guards-9sep`):

1. An invited person is **PENDING** until they accept the link, whatever password the admin
   typed; no role can be changed while PENDING ("This person has not accepted their invite
   yet. Roles can be changed once they have signed in."). Migration
   `20260909190000-invited-users-pending.js` moves the five already-invited rows to PENDING.
2. Changing **someone else's duty** asks the admin-scope question (same `PERMISSION_ENFORCE`
   mode and log line as the People routes).
3. A **group-scoped admin** owns membership and duty only: delete, restore, suspend,
   reactivate, role change and identity fields are refused.
4. **Reach is derived from the role.** A group admin reaches the groups they run (manager of the
   department); a location admin reaches their own location unless the owner has stored more; the
   owner reaches everything. Writing a location/company scope on a group admin, or a group scope on
   a location admin, is refused. Production today: 41 live group admins, 3 of them manage a group,
   none has a stored scope, so after this deploy most group admins reach nobody until the owner
   makes them manager of a group or changes their role. This is the industry-standard shape the
   owner asked for.
5. **Supervisor role.** A fifth built-in role (seeded per plan by migration
   `20260909200000-add-supervisor-system-role.js`): reach = the groups they belong to, not an
   admin, cannot change roles or scope or people; may change another person's duty only when
   the company switch `duty_policy.supervisor_may_change_duty` is on (off by default; the switch
   is already on the website under Company > Duty policy).
6. **Group admins who run no group become agents** (migration
   `20260909201000-group-admins-without-groups-become-agents.js`): live SUB-ADMINs with no saved
   scope who manage no department, per tenant; previous values kept in `role_migration_undo`;
   `down` restores exactly those rows. Expected: about 38 of 41.
7. **A custom role cannot grant more than the plan** (`clampTreeToPlan` on save; dropped paths
   are returned to the screen).

`tsc --noEmit` clean. `node people-rules.test.cjs` 44/44 (run it from the default-api root).
`UserController.dist.diff` is the full diff of the compiled controller against the running box:
39 lines, 7 hunks, all invite/role work.

## Why it is not deployed

The session's permission classifier refuses writes into `/var/www/prod/default-api` and
`pm2 restart`. The same block stopped the 3 Sep deploy. Either add a Bash permission rule for
`ssh mcm-new` writes to that path, or run the steps below by hand (about two minutes).

## Deploy by hand (on this machine)

```bash
S=/root/mycountrymobile-web/backend-patches/default-api/people-rules-9sep
STAMP=$(date +%Y%m%d-%H%M%S)
# 1. back up the eight files on the box
ssh mcm-new "cd /var/www/prod/default-api && mkdir -p /root/mcm-patches-09sep/people-rules-bak-$STAMP && tar czf /root/mcm-patches-09sep/people-rules-bak-$STAMP/before.tgz \$(cat) 2>/dev/null || true" < $S/files.txt
# 2. unpack the new files
ssh mcm-new "cd /var/www/prod/default-api && tar xzf -" < $S/people-rules-9sep.tgz
# 3. load-check every module before restarting (a bad require here means: do NOT restart)
ssh mcm-new 'cd /var/www/prod/default-api && node -e "for (const f of require(\"fs\").readFileSync(0,\"utf8\").trim().split(\"\\n\")) require(\"./\"+f); console.log(\"load-check ok\")"' < $S/files.txt
# 4. restart and confirm
ssh mcm-new "pm2 restart default-api --update-env && sleep 3 && pm2 list | grep default-api"
# 5. run the migrations (invited rows -> PENDING; Supervisor role seed; group admins without groups -> agents)
ssh mcm-new "cd /var/www/prod/default-api && npx sequelize-cli db:migrate 2>&1 | tail -5"
```

## Verify (read-only)

```bash
ssh mcm-new "ps -o lstart= -p \$(pgrep -f default-api/dist/app.js | head -1); ls -l --time-style=+%F_%T /var/www/prod/default-api/dist/helpers/roleGuard.js; grep -c PENDING_TARGET /var/www/prod/default-api/dist/helpers/roleGuard.js; grep -c GROUP_IDENTITY_KEYS /var/www/prod/default-api/dist/helpers/adminScope.js; grep -c AdminScopeService /var/www/prod/default-api/dist/middlewares/WorkdayPermissionGuard.js"
```
Expect: process start later than the file mtime, and counts 1 / 1 / 1 or more.

Then the People page shows the five invited people as **Invited** (the website side is
already live), and their admins can use **Resend invite**.

## After the deploy

- campaign-api re-decides `duty.others` on the role the gateway forwards; its live bundle and the
  `feat/queue-settings-and-tiers` source do not know the SUPERVISOR key yet, so a supervisor's duty
  change will be refused there until the same one-line mapping lands (MANAGER/SUB-ADMIN mapping is
  unchanged, so admins are unaffected).
- The seed logs, per plan, which report leaves it could set; read that log once.

## Retests with a control (need a second account or two phones)

- A group-scoped admin calls `POST /api/user/assign-role-bulk-users` on a member → 403 with
  the group-admin sentence; the owner does the same → 200.
- A group-scoped admin changes a colleague's duty outside their groups → 403 "You can change
  duty only for people at your locations or in your groups."; inside their group → 200.
- Change the role of an Invited person → 403 with the invite sentence; after the person
  accepts, → 200.

## Roll back

```bash
ssh mcm-new "cd /var/www/prod/default-api && tar xzf /root/mcm-patches-09sep/people-rules-bak-<STAMP>/before.tgz && pm2 restart default-api"
ssh mcm-new "cd /var/www/prod/default-api && npx sequelize-cli db:migrate:undo"   # only if the migration ran
```
