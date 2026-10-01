/* Behaviour test for the session-keyed AppRateLimit, on a throwaway port.
 *   node test_rate_limit.js <dist containing the PATCHED middlewares/RateLimit.js> <default-api dir>
 * Uses default-api's own express + express-rate-limit. trust proxy = 1, as app.js sets it. */
const path = require("path"); const http = require("http");
const [dist, appDir] = process.argv.slice(2);
const express = require(require.resolve("express", { paths: [appDir] }));
process.env.JWT_SECRET = "test-only-secret-" + process.pid;   // a throwaway secret; never the real one
const jwt = require(require.resolve("jsonwebtoken", { paths: [appDir] }));
const RL = require(path.resolve(dist, "middlewares/RateLimit.js"));
const sign = (sub, opts) => "Bearer " + jwt.sign({ uuid: sub }, process.env.JWT_SECRET, opts || { expiresIn: "1h" });
let pass = 0, fail = 0;
const t = (n, c, x) => { c ? pass++ : fail++; console.log(`  ${c ? "PASS" : "FAIL"}  ${n}${!c && x !== undefined ? "  -> " + JSON.stringify(x) : ""}`); };
const app = express(); app.set("trust proxy", 1);
app.post("/api/app", RL.AppRateLimit, (q, s) => s.json({ ok: 1 }));
app.post("/api/login", RL.RateLimit, (q, s) => s.json({ ok: 1 }));
const srv = app.listen(0, "127.0.0.1", async () => {
  const port = srv.address().port;
  const hit = (p, h) => new Promise((ok) => { const r = http.request({ host: "127.0.0.1", port, path: p, method: "POST", headers: h }, (res) => { res.resume(); res.on("end", () => ok(res.statusCode)); }); r.end(); });
  const burst = async (n, p, h) => { const c = {}; for (let i = 0; i < n; i++) { const s = await hit(p, h); c[s] = (c[s] || 0) + 1; } return c; };
  const tokA = sign("user-a"), tokB = sign("user-b");
  const office = "49.249.205.58";

  console.log("--- signed-in callers are counted per session ---");
  let c = await burst(900, "/api/app", { Authorization: tokA, "X-Forwarded-For": office });
  t("900 requests in a minute from one session: all allowed (was 140)", c[200] === 900, c);
  t("the 901st from that session is refused", (await hit("/api/app", { Authorization: tokA, "X-Forwarded-For": office })) === 429);
  t("a colleague in the SAME office (same IP) is not affected", (await hit("/api/app", { Authorization: tokB, "X-Forwarded-For": office })) === 200);

  console.log("--- anonymous callers still counted per address ---");
  c = await burst(900, "/api/app", { "X-Forwarded-For": "203.0.113.9" });
  t("900 anonymous from one address allowed, the 901st refused", c[200] === 900 && (await hit("/api/app", { "X-Forwarded-For": "203.0.113.9" })) === 429, c);
  t("another address is independent", (await hit("/api/app", { "X-Forwarded-For": "203.0.113.10" })) === 200);
  t("a short/fake Authorization header does not buy a new bucket", (await hit("/api/app", { Authorization: "Bearer a.b.c", "X-Forwarded-For": "203.0.113.9" })) === 429);
  c = await burst(900, "/api/app", { "X-Forwarded-For": "2001:db8:1:ff00::1" });
  t("IPv6: another address in the same /56 shares the bucket", (await hit("/api/app", { "X-Forwarded-For": "2001:db8:1:ff00::2" })) === 429, c);

  console.log("--- forged, expired and wrongly-signed tokens earn no bucket of their own ---");
  c = {}; for (let i = 0; i < 1000; i++) { const s = await hit("/api/app", { Authorization: "Bearer forged." + i + "x".repeat(40) + ".sig", "X-Forwarded-For": "203.0.113.77" }); c[s] = (c[s] || 0) + 1; }
  t("1000 requests from one address, a new forged token each: capped at 900 (the bypass is closed)", c[200] === 900 && c[429] === 100, c);
  const expired = sign("user-x", { expiresIn: -10 });
  c = await burst(900, "/api/app", { Authorization: sign("user-c"), "X-Forwarded-For": "203.0.113.88" });
  t("an expired token is counted by address", (await hit("/api/app", { Authorization: expired, "X-Forwarded-For": "203.0.113.89" })) === 200);
  c = await burst(900, "/api/app", { Authorization: expired, "X-Forwarded-For": "203.0.113.89" });
  t("  ...so it shares that address's bucket (901st refused)", (await hit("/api/app", { "X-Forwarded-For": "203.0.113.89" })) === 429, c);
  const wrong = "Bearer " + jwt.sign({ uuid: "user-y" }, "some-other-secret");
  c = await burst(900, "/api/app", { Authorization: wrong, "X-Forwarded-For": "203.0.113.90" });
  t("a token signed with another secret is counted by address", (await hit("/api/app", { "X-Forwarded-For": "203.0.113.90" })) === 429, c);

  console.log("--- strict sign-in limiter unchanged: 10/min per address, whatever the token ---");
  c = await burst(10, "/api/login", { Authorization: tokA, "X-Forwarded-For": "198.51.100.20" });
  const s11 = await hit("/api/login", { Authorization: tokB, "X-Forwarded-For": "198.51.100.20" });
  t("10 sign-in attempts allowed, the 11th refused even with a different token", c[200] === 10 && s11 === 429, { c, s11 });

  console.log(`\n${pass} passed, ${fail} failed`); srv.close(); process.exit(fail ? 1 : 0);
});
