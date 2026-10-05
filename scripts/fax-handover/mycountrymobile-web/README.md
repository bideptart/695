# Bringing the fax module into mycountrymobile-web

Rehearsed on 5 Oct 2026 against 695's `main` (633f2265, the copy of
mycountrymobile-web's main taken on 1 Oct), which shares that history.

1. `fax-module-paths.txt` - 232 paths, copied whole from `fax/complete-build`
   with `git checkout <fax branch> --pathspec-from-file=...`:
   - the tenant portal's fax-only source and tests;
   - the SMS service fax module and every default-api patch, under
     `server/services-104/` (backend reference);
   - 8 back-office fax files under `admin-portal/`, for whoever keeps the
     back office;
   - the docs.
   It leaves out `backend-patches/fax-hardening` and
   `backend-patches/addon-catalogue`, which mycountrymobile-web already has.
   On the rehearsal: 217 new files, 9 older fax files replaced, 6 already identical.
2. `pdf-lib` 1.17.1 is added to `package.json`: the fax cover page needs it.
3. `fax-wiring-paths.txt` - 6 shared files whose fax parts the module calls:
   - the fax API calls in `src/services/api/index.tsx`, and their routes in
     `routes.tsx`;
   - `number-labels.ts` (`isFaxLine`, `withoutFaxLines`);
   - `addon-purchase.ts` (free-quote helpers);
   - `csv-download.ts` (`csvSafeCell`);
   - the number checkout's payment dialog, which stops calling the retired
     `buyFaxDidNumbers` / `didCompleteProcess`.
   They are three-way merged with `git apply --3way` from the diff
   `1a9e82e7..fax/complete-build`. That diff also carries some non-fax
   changes to these files, such as unused API functions. Review it.
4. The router is NOT merged: its diff brings non-fax routes such as Call Park.
   The only fax route is the optional hand-run test plan at
   `admin-settings/fax-test-run`. To keep it, add
   `const FaxTestRun = lazy(() => import('@/pages/admin-settings/fax-test-run'));`
   and the route block from `src/router/index.tsx` on the fax branch.

Result on the rehearsal: `tsc -b` 0 errors, `vite build` succeeded. On a newer
mycountrymobile-web the three-way merge may stop on conflicts in the six
files: resolve them, keeping both sides' functions.
