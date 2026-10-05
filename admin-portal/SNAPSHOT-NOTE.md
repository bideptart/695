# What this snapshot is, and is not

Commit `8dd5657` is a copy of the admin-portal working tree on 215 taken on
21 Sep 2026. It exists because the console deployed on `reliablesite`
(104.194.8.181, `/var/www/admin-unified/dist`, built 18 Sep 12:15 UTC) contains
screens that were never committed (Master OTP, Number Stock, dashboard rework).

**It is not proven identical to the live build.** A `vite build --mode unified`
of this snapshot gives entry bundle `index-D7D09aln.js`; live references
`index-BXc09kOr.js`. Six source files were modified after the live build time:

- src/components/Plans/schema.ts
- src/components/Plans/AddPlanDrawer.tsx
- src/components/CustomSelect/index.tsx
- src/components/TextInput/index.tsx
- src/Widgets/SideDrawer/index.tsx
- src/Widgets/Dialog/index.tsx

They belong to another agent's unfinished work. Any console deploy from a branch
based on this snapshot also ships those six edits; they need their own review.
