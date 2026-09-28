/* Bounded front-door load test for api2 (Cloudflare -> nginx -> default-api).
 * No credentials: authenticated routes are hit with a forged token and must answer 401 fast;
 * the public organisation meta-data call (what every page load does) must answer 200.
 * Steps are fixed-rate with a concurrency cap. After each step the guard reads REAL users'
 * p95 and 5xx from the backend's access log for that window and aborts if they degrade. */
const https = require("https"); const { execFileSync } = require("child_process");
const agent = new https.Agent({ keepAlive: true, maxSockets: 64 });
const BASE = "api2.mycountrymobile.com";
const MIX = [
  { w: 5, path: "/api/profile/self", body: "{}", auth: true, want: 401 },
  { w: 2, path: "/api/call-queue/callbacks/list", body: "{}", auth: true, want: 401 },
  { w: 3, path: "/api/admin/organisation/get-meta-data", body: JSON.stringify({ domain: "https://unified.mycountrymobile.com" }), auth: false, want: 200 },
];
const STEPS = (process.env.STEPS || "5:60,10:60,14:60,20:30").split(",").map(s => { const [r, d] = s.split(":").map(Number); return { rps: r, secs: d }; });
const LIMITS = { realP95: Number(process.env.REAL_P95 || 0.55), testP95: 1.0, load: 6 };
const pick = (() => { const bag = MIX.flatMap(m => Array(m.w).fill(m)); let i = 0; return () => bag[i++ % bag.length]; })();
const one = (m) => new Promise((ok) => {
  const t0 = process.hrtime.bigint();
  const req = https.request({ host: BASE, path: m.path, method: "POST", agent, timeout: 15000,
    headers: Object.assign({ "Content-Type": "application/json", "Origin": "https://unified.mycountrymobile.com", "User-Agent": "mcm-loadtest/1 (bounded, owner-approved)" },
      m.auth ? { Authorization: "Bearer forged.loadtest." + "x".repeat(40) } : {}) },
    (res) => { res.resume(); res.on("end", () => ok({ code: res.statusCode, ms: Number(process.hrtime.bigint() - t0) / 1e6, m })); });
  req.on("timeout", () => req.destroy(new Error("timeout"))); req.on("error", () => ok({ code: 0, ms: Number(process.hrtime.bigint() - t0) / 1e6, m })); req.end(m.body);
});
const pct = (a, p) => a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))] : 0;
const guard = (fromIso, toIso) => {
  const script = `L=/var/log/nginx/api_access.log; F='${fromIso}'; T='${toIso}';
    awk -v f="$F" -v t="$T" '{ts=substr($4,2,20)} ts>=f && ts<=t' $L | awk -F'"' '$6 !~ /^(curl|python|node|mcm-loadtest)/' |
    awk '{ if ($9>=500) e++; n++; if (match($0,/rt=[0-9.]+/)) print substr($0,RSTART+3,RLENGTH-3) } END { print "N " n+0 " E " e+0 > "/dev/stderr" }' 2>/tmp/lt-meta | sort -n |
    awk '{a[NR]=$1} END{ if (NR) printf "%.3f", a[int(NR*.95)]; else printf "0" }'; echo; cat /tmp/lt-meta; cut -d' ' -f1 /proc/loadavg`;
  const out = execFileSync("ssh", ["-o", "BatchMode=yes", "mcm-backend-new", script], { encoding: "utf8", timeout: 30000, stdio: ["ignore", "pipe", "pipe"] }).trim().split("\n");
  const p95 = Number(out[0]); const [, n, , e] = (out[1] || "").split(" "); return { p95, n: Number(n), e: Number(e), load: Number(out[2]) };
};
const nginxTs = (d) => { const M = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"]; const p = (x) => String(x).padStart(2, "0");
  return `${p(d.getUTCDate())}/${M[d.getUTCMonth()]}/${d.getUTCFullYear()}:${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`; };
(async () => {
  console.log("step   rps  sent  ok   unexpected  429  err   p50ms  p95ms  p99ms | real users: calls p95s 5xx | load");
  for (const s of STEPS) {
    const start = new Date(); const results = []; let inflight = 0; const pending = [];
    const total = s.rps * s.secs; const gap = 1000 / s.rps;
    for (let i = 0; i < total; i++) {
      const due = start.getTime() + i * gap; const wait = due - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait));
      if (inflight >= 64) { results.push({ code: -1, ms: 0 }); continue; }
      inflight++; pending.push(one(pick()).then(r => { inflight--; results.push(r); }));
    }
    await Promise.all(pending);
    const end = new Date(); const lat = results.filter(r => r.code > 0).map(r => r.ms).sort((a, b) => a - b);
    const ok = results.filter(r => r.m && r.code === r.m.want).length, r429 = results.filter(r => r.code === 429).length;
    const err = results.filter(r => r.code <= 0 || r.code >= 500).length, unexp = results.length - ok - r429 - err;
    const g = guard(nginxTs(start), nginxTs(end));
    console.log(`${String(s.rps).padStart(4)}/s ${String(s.rps).padStart(4)} ${String(results.length).padStart(5)} ${String(ok).padStart(4)} ${String(unexp).padStart(10)} ${String(r429).padStart(4)} ${String(err).padStart(4)}  ${pct(lat,.5).toFixed(0).padStart(6)} ${pct(lat,.95).toFixed(0).padStart(6)} ${pct(lat,.99).toFixed(0).padStart(6)} | ${String(g.n).padStart(11)} ${g.p95.toFixed(3)} ${g.e} | ${g.load}`);
    const why = err ? "test saw 5xx/timeouts" : pct(lat, .95) > LIMITS.testP95 * 1000 ? "test p95 over 1s" : g.p95 > LIMITS.realP95 ? `real-user p95 ${g.p95}s over ${LIMITS.realP95}s` : g.load > LIMITS.load ? "host load over 6" : "";
    if (why) { console.log("ABORT: " + why); process.exit(3); }
  }
  console.log("done: all steps within limits"); process.exit(0);
})();
