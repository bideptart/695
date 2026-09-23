# The source of what is RUNNING — recovered from the deployed bundle

124 modules extracted on 21 Sep 2026 from
`181:/var/www/prod/campaign-api/dist/src/index.js` (built 20 Sep 06:40).
The bundle was built in development mode with webpack's `eval` devtool, so each
module's code survives verbatim, **comments included**. What does not survive
is TypeScript: these are the transpiled CommonJS modules, named by their
original `.ts` path.

**This tree is the reference for what production does.** The TypeScript mirror
in `mcm-repos/campaign-api` is far behind it: 93 of these modules differ from
the mirror's tip and 31 do not exist there at all (the whole workforce, skills
and agent-day subsystem, plus `dialer/jurisdictions.ts`, `LiveCallsWriter.ts`,
`previewEventGuard.ts`, `dispositionReads.ts`).

Until the mirror is reconciled, any change to campaign-api must be checked
against the module here for the file it touches, or a deploy from the mirror
will silently remove live behaviour.
