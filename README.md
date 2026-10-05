# Handover from 695 to mycountrymobile-web

This branch holds only two delivery folders. It has no history of its own and
is not an application.

| Folder | Goes to (bideptart/mycountrymobile-web) | What it is |
|---|---|---|
| `695-fax/` | branch `695-Fax-Build-Fixes` | the complete fax module: tenant-portal files, SMS-service module, main-API patches, back-office fax screen, docs - see `695-fax/README.md` |
| `695-super-admin/` | branch `695-Super-admin-Fixes-Improvements` | the complete back-office (super-admin) app and its admin-API patches - see `695-super-admin/README.md` |

Each folder is committed to its own branch on its own, as one commit that adds
only that folder. Nothing else in the target repository is changed; the
developers then implement from the folder by following its README.

To take a folder into a branch, from a clone of mycountrymobile-web:

    git remote add fax695 https://github.com/bideptart/695.git
    git fetch fax695 handover/mycountrymobile-web
    git switch <target branch>
    git checkout fax695/handover/mycountrymobile-web -- <folder>
    git commit -m "..."
    git push origin <target branch>

Built on 5 Oct 2026 from `bideptart/695`: the fax folder from
`fax/complete-build` 766f9862, and the super-admin folder from `admin-portal/`
at 803f8d5e (branch `feature/back-office`: round 2 and the foundations round,
verified; admin-695 still serves a5092ea5 until it is installed) plus the
admin-API patches from 766f9862. Super-admin folder refreshed on 5 Oct 2026.
