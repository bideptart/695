/* node test_metadata_limiter.js <patched dist> <live dist> — middleware chains of every organisation route, before vs after. */
const path = require("path"); const { execFileSync } = require("child_process");
const [pd, ld] = process.argv.slice(2); let pass = 0, fail = 0;
const t = (n, c, x) => { c ? pass++ : fail++; console.log(`  ${c ? "PASS" : "FAIL"}  ${n}${!c && x !== undefined ? "  -> " + JSON.stringify(x) : ""}`); };
const chains = (d) => JSON.parse(execFileSync(process.execPath, ["-e", `
  const RL=require(${JSON.stringify(path.resolve(d, "middlewares/RateLimit.js"))});
  const r=require(${JSON.stringify(path.resolve(d, "routers/Admin/organisationRoute.js"))}); const x=r.default||r;
  process.stdout.write(JSON.stringify(x.stack.filter(l=>l.route).map(l=>({k:Object.keys(l.route.methods).join(",")+" "+l.route.path,
    n:l.route.stack.length, strict:l.route.stack.some(s=>s.handle===RL.RateLimit)}))));process.exit(0)`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 60000 }));
const before = chains(ld), after = chains(pd);
const b = Object.fromEntries(before.map(r => [r.k, r])), a = Object.fromEntries(after.map(r => [r.k, r]));
t(`same ${before.length} routes before and after`, before.length === after.length && before.every(r => a[r.k]));
t("get-meta-data had the strict limiter before", b["post /get-meta-data"] && b["post /get-meta-data"].strict === true);
t("get-meta-data no longer has it, one middleware fewer", a["post /get-meta-data"].strict === false && a["post /get-meta-data"].n === b["post /get-meta-data"].n - 1);
const others = before.filter(r => r.k !== "post /get-meta-data");
t(`every other route's chain unchanged (${others.length})`, others.every(r => a[r.k].n === r.n && a[r.k].strict === r.strict), others.filter(r => a[r.k].n !== r.n || a[r.k].strict !== r.strict));
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
