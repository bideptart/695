# How code reaches the live site

Agreed 29 September 2026. It applies to both repositories:
`bideptart/mycountrymobile-web` and `bideptart/mcm-backend`.

## The four steps

```
cg-feature-*  ->  develop  ->  staging  ->  main
   your work      everyone's    QA / UAT    production
                  work joined
```

| Branch | What it is | Who writes to it |
|---|---|---|
| `cg-feature-<name>` | One person, one piece of work | The person building it |
| `develop` | Where finished features meet | Pull request only |
| `staging` | The QA copy, closest to live | Pull request only |
| `main` | What production is built from | Pull request only |

Every step is a **pull request**. Nobody pushes straight to `develop`,
`staging` or `main` — not even to fix one line.

## Starting a piece of work

```
git fetch origin
git switch -c cg-feature-my-thing origin/develop
```

Branch from `develop`, never from `main`. Name it `cg-feature-…` so it is
obvious at a glance who owns it and where it is going.

When it is ready, push it and open a pull request **into `develop`**.

## THIS IS AN AGREEMENT, NOT A LOCK

**GitHub is not stopping anyone.** Both repositories are private on a free
personal account, and GitHub refuses branch protection there:

> "Upgrade to GitHub Pro or make this repository public to enable this feature."

Tested on both repositories on 29 September 2026, with the classic protection
API and the newer rulesets API. Both refused.

So, today:

- Everyone with write access **can** push straight to `main`, and **can**
  force-push it. A stale force-push already destroyed 7 commits on 28 September.
- No pull request is required by the system. Only by us.
- GitHub Actions cannot check it either — Actions has run no job since
  28 September because of a billing block.

The branches below the line are real and the flow works. The permission boxes
people draw around it do not exist yet. Do not tell anyone the branches are
protected: they are not.

To make it real, one of these has to happen:

1. Move both repositories into a GitHub **Organisation** on the **Team** plan.
   That gives protected branches, required reviews, and rules about who may
   push where — the diagram as drawn.
2. Or drop outside developers from **write** to **read**, and have them work
   from **forks**. Costs nothing, and it genuinely stops a direct push, because
   they no longer have one. Their branches then live in their fork, so you
   cannot watch work in progress.

## Until then

- Do not push to `main`, `staging` or `develop`. Open a pull request.
- Never force-push a shared branch. If a push is refused, fetch and rebase —
  `--force` there deletes other people's work.
- Keep one branch per piece of work, and delete it once merged.
