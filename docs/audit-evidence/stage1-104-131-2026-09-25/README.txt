Auditor's own checks for docs/AUDIT-STAGE1-SECURITY-104-131-2026-09-25.md. Run on 215. None contacts a host.

Scratch layout (S = any scratch directory):
  $S/myread/default-api-dist.tgz, $S/myread/MD5SUMS.read-on-host
      a read of 104.131.68.96 default-api (tar czf - dist package.json; md5sum over dist), same shape as
      backend-patches/live-bytes-104-131/20260925T1315Z-default-api/ (that directory works as-is)

  S=... bash identity.sh        re-cut output vs the original 181 patchers, on two copies
  S=... bash reads181.sh        every saved 181 read searched for the three markers, with controls
  S=... bash rollback-audit.sh  rollback variants the builder's suite does not run
  S=... bash rb-guard.sh        read guard alone: apply, rollback, whole tree vs the host md5 list

adv-test.cjs (real Express + Joi + tenant-api's CompanySettingsController) expects, under ADV_DIR:
  patched/dist   the read with all three patchers applied in order
  bare/dist      the read unpatched
  tenant/dist    from the host's /var/www/prod/tenant-api/dist: controllers/BaseController.js,
                 controllers/ResponseModel.js, controllers/CompanySettingsController.js,
                 constants/ApiErrors.js, helpers/companySettingsSections.js, helpers/companyRuleFlags.js
  ADV_NODE_MODULES   a node_modules with express 4.x and joi 17.x (default: a platform-api worktree on 215)

  ADV_DIR=... node adv-test.cjs      result of 25 Sep 13:40Z run: adv-run.txt (43 hold, 8 gaps, 0 unexpected)
