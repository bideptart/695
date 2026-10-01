#!/usr/bin/env node
/* Tests the exact text patch_conference_owner_domain_scope.py inserts, loaded
 * via --print-snippet so what's tested is exactly what would ship - same
 * discipline as tests/conf_member_controls.test.cjs from 22 Sep.
 *
 * The snippet is imperative code, not a standalone function, so it's wrapped
 * in a minimal async runner that supplies confId/uniqueId/data/member/fsServer
 * and a controllable fake ESLController, then checked for refuse (returns
 * false) vs proceed (falls through to the unchanged 'if (action === drop)'
 * line, which this harness turns into a sentinel return instead).
 */
const { execFileSync } = require("child_process");
const path = require("path");

const PATCH = path.join(__dirname, "patch_conference_owner_domain_scope.py");

function snippet() {
  return execFileSync("python3", [PATCH, "--print-snippet"], { encoding: "utf-8" });
}

function buildRunner(rawSnippet) {
  // Replace the trailing anchor line with a marker return so we can tell
  // "the tenant check passed and execution reached the original code" apart
  // from "the tenant check refused".
  const body = rawSnippet.replace(
    /if \(action === 'drop'\) \{\s*$/,
    "return 'PROCEEDED';",
  );
  const src = `
    return (async function (confId, uniqueId, action, data, member, ESLController) {
      ${body}
    });
  `;
  // eslint-disable-next-line no-new-func
  return new Function(src)();
}

async function main() {
  const raw = snippet();
  if (!raw.includes("MCM_CONF_OWNER_DOMAIN_SCOPE_V1")) {
    throw new Error("snippet missing its own marker - print-snippet broken");
  }
  const run = buildRunner(raw);

  const results = [];
  const check = async (name, expect, args) => {
    const ESLController = {
      api: async () => args.memberDomainReply,
    };
    const outcome = await run(
      "conf-1",
      "uuid-1",
      "mute",
      { domain: args.requesterDomain },
      {},
      ESLController,
    );
    const got = outcome === "PROCEEDED" ? "PROCEEDED" : "REFUSED";
    const ok = got === expect;
    results.push({ name, ok, expect, got });
  };

  await check("same domain, matching case -> proceeds", "PROCEEDED", {
    requesterDomain: "acme.mycountrymobile.com",
    memberDomainReply: "acme.mycountrymobile.com",
  });

  await check("same domain, different case -> proceeds", "PROCEEDED", {
    requesterDomain: "Acme.MyCountryMobile.com",
    memberDomainReply: "acme.mycountrymobile.com",
  });

  await check("different tenant -> refused (the actual hole)", "REFUSED", {
    requesterDomain: "acme.mycountrymobile.com",
    memberDomainReply: "othercompany.mycountrymobile.com",
  });

  await check("member domain unresolved (_undef_) -> refused, fails closed", "REFUSED", {
    requesterDomain: "acme.mycountrymobile.com",
    memberDomainReply: "_undef_",
  });

  await check("member domain unresolved (-ERR) -> refused, fails closed", "REFUSED", {
    requesterDomain: "acme.mycountrymobile.com",
    memberDomainReply: "-ERR no such channel",
  });

  await check("member domain empty -> refused, fails closed", "REFUSED", {
    requesterDomain: "acme.mycountrymobile.com",
    memberDomainReply: "",
  });

  await check("requester has no domain at all -> refused before any ESL call", "REFUSED", {
    requesterDomain: "",
    memberDomainReply: "acme.mycountrymobile.com",
  });

  const failed = results.filter((r) => !r.ok);
  for (const r of results) {
    console.log((r.ok ? "ok " : "FAIL") + " - " + r.name + (r.ok ? "" : ` (expected ${r.expect}, got ${r.got})`));
  }
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
