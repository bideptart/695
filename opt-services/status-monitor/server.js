"use strict";

const express = require("express");
const session = require("express-session");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const https = require("https");
const http = require("http");
const { spawn } = require("child_process");

const PORT = process.env.PORT || 4610;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const DASHBOARD_PASSWORD = process.env.STATUS_MONITOR_PASSWORD;
const MONITOR_KEY = process.env.MONITOR_KEY_PATH || "/root/.ssh/monitor_key";
const REMOTE_CHECK_SCRIPT = path.join(__dirname, "remote-check.py");

if (!DASHBOARD_PASSWORD) {
  console.error("STATUS_MONITOR_PASSWORD is not set — refusing to start with no password.");
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Fleet definition
// ---------------------------------------------------------------------------
const ENVIRONMENTS = [
  {
    key: "unified",
    label: "Unified (Production)",
    frontend: "https://unified.mycountrymobile.com",
    api: "https://api2.mycountrymobile.com",
    ssh: null, // this box
    envFile: "/var/www/prod/default-api/.env",
    hasMongo: true,
  },
  {
    key: "ucaas-india",
    label: "UCaaS India",
    frontend: "https://app.ucaas.in",
    api: "https://api.ucaas.in",
    ssh: { host: "185.100.212.46" },
    hasMongo: true,
  },
  {
    key: "695-clone",
    label: "695 Clone",
    frontend: "https://695.mycountrymobile.com",
    api: "https://695api.mycountrymobile.com",
    ssh: { host: "45.58.113.194" },
    hasMongo: true,
  },
  {
    key: "acepeak",
    label: "Acepeak",
    frontend: "https://ucaas.acepeak.com",
    api: "https://api2.acepeak.com",
    ssh: { host: "206.221.176.179" },
    hasMongo: true,
  },
];

const EXPECTED_PM2_APPS = [
  "default-api",
  "tenant-api",
  "campaign-api",
  "chat-api",
  "contact-api",
  "crm-integration-api",
  "media-api",
  "notification-api",
  "security-api",
  "sms-api",
  "socket-api",
  "socket-presence-api",
  "video-api",
];

// ---------------------------------------------------------------------------
// Low-level checks
// ---------------------------------------------------------------------------

/** GET a URL, treat ANY response (even 4xx/5xx) as "server reachable". */
function httpCheck(url, timeoutMs = 6000) {
  return new Promise((resolve) => {
    const started = Date.now();
    let settled = false;
    const client = url.startsWith("https") ? https : http;
    const req = client.get(
      url,
      { timeout: timeoutMs, headers: { "User-Agent": "mcm-status-monitor/1.0" } },
      (res) => {
        res.resume(); // drain
        if (settled) return;
        settled = true;
        resolve({ ok: true, statusCode: res.statusCode, ms: Date.now() - started });
      }
    );
    req.on("timeout", () => {
      if (settled) return;
      settled = true;
      req.destroy();
      resolve({ ok: false, error: "timeout", ms: Date.now() - started });
    });
    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      resolve({ ok: false, error: err.code || err.message, ms: Date.now() - started });
    });
  });
}

/** Run a shell command with a hard timeout, resolve with {ok, stdout, error}. */
function run(cmd, args, timeoutMs = 12000) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve({ ok: false, stdout: out, error: "timeout" });
    }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, stdout: out, stderr: err, code });
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ ok: false, stdout: out, error: e.message });
    });
  });
}

/** Run remote-check.py locally, or over ssh with the monitor key. */
async function runFleetCheck(env) {
  let res;
  if (!env.ssh) {
    res = await run("python3", [REMOTE_CHECK_SCRIPT], 10000);
  } else {
    const script = fs.readFileSync(REMOTE_CHECK_SCRIPT, "utf8");
    res = await runWithStdin(
      "ssh",
      [
        "-i",
        MONITOR_KEY,
        "-o",
        "ConnectTimeout=6",
        "-o",
        "StrictHostKeyChecking=accept-new",
        "-o",
        "BatchMode=yes",
        `root@${env.ssh.host}`,
        "python3 -",
      ],
      script,
      12000
    );
  }
  if (!res.ok && !res.stdout) {
    return { reachable: false, error: res.error || res.stderr || "ssh/exec failed" };
  }
  try {
    const parsed = JSON.parse(res.stdout.trim().split("\n").pop());
    return { reachable: true, ...parsed };
  } catch (e) {
    return { reachable: false, error: "bad JSON from remote check", raw: res.stdout.slice(0, 300) };
  }
}

function runWithStdin(cmd, args, input, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve({ ok: false, stdout: out, error: "timeout" });
    }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, stdout: out, stderr: err, code });
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ ok: false, stdout: out, error: e.message });
    });
    child.stdin.write(input);
    child.stdin.end();
  });
}

/** Parse simple KEY=VALUE .env files (no quoting gymnastics needed here). */
function parseEnvFile(text) {
  const out = {};
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const idx = t.indexOf("=");
    if (idx === -1) continue;
    const key = t.slice(0, idx).trim();
    let val = t.slice(idx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

/** Production's DB is the external DigitalOcean managed cluster — checked from
 * the .env credentials already on disk here, never transmitted anywhere. */
async function checkProductionManagedDb() {
  let env;
  try {
    env = parseEnvFile(fs.readFileSync("/var/www/prod/default-api/.env", "utf8"));
  } catch (e) {
    return { mysql: null, mongo: null, error: "could not read default-api/.env" };
  }

  const mysqlArgs = [
    "-h",
    env.DB_HOST,
    "-P",
    env.DB_PORT || "3306",
    "-u",
    env.DB_USER,
    `-p${env.DB_PASSWORD}`,
    "-N",
    "-e",
    "SELECT 1;",
  ];
  const mysqlRes = await run("mysql", mysqlArgs, 8000);
  const mysqlOk = mysqlRes.stdout.trim() === "1";

  let mongoOk = null;
  if (env.DB_CONNECTION_STR) {
    const mongoRes = await run(
      "mongosh",
      [env.DB_CONNECTION_STR, "--quiet", "--eval", "db.runCommand({ping:1}).ok"],
      8000
    );
    mongoOk = mongoRes.stdout.trim() === "1";
  }

  return { mysql: mysqlOk, mongo: mongoOk };
}

// ---------------------------------------------------------------------------
// Aggregate check for one environment
// ---------------------------------------------------------------------------
async function checkEnvironment(env) {
  const [frontend, api, fleet, prodDb] = await Promise.all([
    httpCheck(env.frontend),
    httpCheck(env.api),
    runFleetCheck(env),
    env.key === "unified" ? checkProductionManagedDb() : Promise.resolve(null),
  ]);

  const pm2List = fleet.pm2 || [];
  const pm2ByName = Object.fromEntries(pm2List.map((p) => [p.name, p]));
  const pm2Missing = EXPECTED_PM2_APPS.filter((name) => !pm2ByName[name]);
  const pm2NotOnline = pm2List.filter((p) => p.status !== "online");

  const db = env.key === "unified" ? prodDb : { mysql: fleet.mysql_local, mongo: env.hasMongo ? fleet.mongo_local : null };

  // Overall rollup
  const problems = [];
  if (!frontend.ok) problems.push("frontend unreachable");
  if (!api.ok) problems.push("api unreachable");
  if (!fleet.reachable) problems.push("ssh/health-check unreachable");
  if (fleet.reachable && pm2Missing.length) problems.push(`${pm2Missing.length} pm2 app(s) missing`);
  if (fleet.reachable && pm2NotOnline.length) problems.push(`${pm2NotOnline.length} pm2 app(s) not online`);
  if (db && db.mysql === false) problems.push("mysql unreachable");
  if (db && db.mongo === false) problems.push("mongo unreachable");

  const status = problems.length === 0 ? "ok" : frontend.ok && api.ok ? "degraded" : "down";

  return {
    key: env.key,
    label: env.label,
    status,
    problems,
    frontend: { url: env.frontend, ...frontend },
    api: { url: env.api, ...api },
    fleetReachable: fleet.reachable,
    fleetError: fleet.error,
    pm2: pm2List,
    pm2Missing,
    pm2NotOnline,
    db,
    docker: fleet.docker || [],
    ports: fleet.ports || null,
    checkedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
const app = express();
app.set("trust proxy", 1);
app.use(express.urlencoded({ extended: false }));
app.use(
  session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, secure: true, sameSite: "lax", maxAge: 12 * 60 * 60 * 1000 },
  })
);

function requireAuth(req, res, next) {
  if (req.session && req.session.authed) return next();
  return res.redirect("/login");
}

function timingSafeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

app.get("/login", (req, res) => {
  res.type("html").send(renderLogin(req.query.error === "1"));
});

app.post("/login", (req, res) => {
  const { password } = req.body;
  if (password && timingSafeEqual(password, DASHBOARD_PASSWORD)) {
    req.session.authed = true;
    return res.redirect("/");
  }
  return res.redirect("/login?error=1");
});

app.post("/logout", requireAuth, (req, res) => {
  req.session.destroy(() => res.redirect("/login"));
});

app.get("/", requireAuth, async (req, res) => {
  const startedAt = Date.now();
  const results = await Promise.all(ENVIRONMENTS.map(checkEnvironment));
  const tookMs = Date.now() - startedAt;
  res.type("html").send(renderDashboard(results, tookMs));
});

app.listen(PORT, "127.0.0.1", () => {
  console.log(`status-monitor listening on 127.0.0.1:${PORT}`);
});

// ---------------------------------------------------------------------------
// Rendering — plain server-rendered HTML, no client framework needed.
// ---------------------------------------------------------------------------
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

function renderLogin(showError) {
  return `<!doctype html>
<html data-theme="dark">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fleet Status — Sign in</title>
<style>${SHARED_CSS}</style>
</head>
<body>
  <div class="login-wrap">
    <form class="login-card" method="post" action="/login">
      <div class="eyebrow">MyCountryMobile</div>
      <h1>Fleet Status</h1>
      ${showError ? '<p class="login-error">Wrong password.</p>' : ""}
      <input type="password" name="password" placeholder="Password" autofocus required />
      <button type="submit">Sign in</button>
    </form>
  </div>
</body>
</html>`;
}

function statusPill(status) {
  const label = { ok: "OPERATIONAL", degraded: "DEGRADED", down: "DOWN" }[status] || status.toUpperCase();
  return `<span class="pill pill-${status}">${label}</span>`;
}

function boolPill(v, trueLabel = "OK", falseLabel = "FAIL", nullLabel = "N/A") {
  if (v === null || v === undefined) return `<span class="pill pill-na">${nullLabel}</span>`;
  return v
    ? `<span class="pill pill-ok">${trueLabel}</span>`
    : `<span class="pill pill-down">${falseLabel}</span>`;
}

function renderHttpRow(label, check) {
  const code = check.statusCode != null ? check.statusCode : "—";
  const ms = check.ms != null ? `${check.ms}ms` : "";
  const cls = check.ok ? "ok" : "down";
  return `<div class="row">
    <span class="row-label">${esc(label)}</span>
    <span class="row-url">${esc(check.url)}</span>
    <span class="pill pill-${cls}">${check.ok ? `HTTP ${code}` : esc(check.error || "unreachable")}</span>
    <span class="row-ms">${ms}</span>
  </div>`;
}

function renderPm2(env) {
  if (!env.fleetReachable) {
    return `<div class="muted">Could not reach this box to check PM2 (${esc(env.fleetError || "unknown error")}).</div>`;
  }
  if (!env.pm2 || !env.pm2.length) {
    return `<div class="muted">No PM2 processes reported.</div>`;
  }
  const rows = env.pm2
    .map((p) => {
      const ok = p.status === "online";
      return `<div class="pm2-chip ${ok ? "pm2-ok" : "pm2-bad"}" title="restarts: ${p.restarts}">${esc(p.name)}</div>`;
    })
    .join("");
  const missing = env.pm2Missing.length
    ? `<div class="muted" style="margin-top:6px;">Missing: ${env.pm2Missing.map(esc).join(", ")}</div>`
    : "";
  return `<div class="pm2-grid">${rows}</div>${missing}`;
}

function renderDocker(env) {
  if (!env.fleetReachable) return "";
  if (!env.docker || !env.docker.length) return `<div class="muted">No containers found.</div>`;
  return `<div class="docker-list">${env.docker
    .map((line) => {
      const [name, status] = line.split("|");
      const up = /up/i.test(status || "");
      return `<div class="row"><span class="row-label">${esc(name)}</span><span class="row-url">${esc(
        status
      )}</span><span class="pill pill-${up ? "ok" : "down"}">${up ? "UP" : "DOWN"}</span></div>`;
    })
    .join("")}</div>`;
}

function renderPorts(env) {
  if (!env.fleetReachable || !env.ports) return "";
  const labels = {
    sip_5060: "SIP 5060",
    sip_5061: "SIP TLS 5061",
    sip_ws_8080: "SIP WSS 8080",
    turn_3478: "TURN 3478",
  };
  return `<div class="port-grid">${Object.entries(env.ports)
    .map(([k, v]) => `<div class="port-chip">${esc(labels[k] || k)} ${boolPill(v, "open", "closed")}</div>`)
    .join("")}</div>`;
}

function renderEnvCard(env) {
  return `<section class="card">
    <header class="card-head">
      <div>
        <h2>${esc(env.label)}</h2>
        ${env.problems.length ? `<div class="problems">${env.problems.map(esc).join(" · ")}</div>` : ""}
      </div>
      ${statusPill(env.status)}
    </header>

    <div class="block">
      <div class="block-title">Reachability</div>
      ${renderHttpRow("Frontend", env.frontend)}
      ${renderHttpRow("API", env.api)}
    </div>

    <div class="block">
      <div class="block-title">Backend services (PM2)</div>
      ${renderPm2(env)}
    </div>

    <div class="block">
      <div class="block-title">Database</div>
      <div class="db-row">
        <span>MySQL</span>${boolPill(env.db ? env.db.mysql : null)}
        <span>MongoDB</span>${boolPill(env.db ? env.db.mongo : null)}
      </div>
    </div>

    <div class="block">
      <div class="block-title">Telephony</div>
      ${renderDocker(env)}
      ${renderPorts(env)}
    </div>
  </section>`;
}

function renderDashboard(results, tookMs) {
  const overallDown = results.filter((r) => r.status === "down").length;
  const overallDegraded = results.filter((r) => r.status === "degraded").length;
  const cards = results.map(renderEnvCard).join("\n");
  return `<!doctype html>
<html data-theme="dark">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="120">
<title>Fleet Status</title>
<style>${SHARED_CSS}</style>
</head>
<body>
  <div class="page">
    <header class="page-head">
      <div>
        <div class="eyebrow">MyCountryMobile · Live fleet health</div>
        <h1>Fleet Status</h1>
        <p class="lede">${results.length} environments checked in ${tookMs}ms. ${
    overallDown ? `${overallDown} down. ` : ""
  }${overallDegraded ? `${overallDegraded} degraded.` : overallDown ? "" : "All clear."}</p>
      </div>
      <div class="head-actions">
        <span class="muted">Checked ${new Date().toLocaleString()}</span>
        <form method="get" action="/"><button type="submit">Refresh</button></form>
        <form method="post" action="/logout"><button type="submit" class="btn-ghost">Sign out</button></form>
      </div>
    </header>
    <div class="grid">${cards}</div>
    <footer class="page-foot">Auto-refreshes every 2 minutes. Checks run live against each box on every load.</footer>
  </div>
</body>
</html>`;
}

const SHARED_CSS = `
:root{
  --bg:#0f1613; --surface:#161f1c; --surface-2:#1c2622; --ink:#e7efec; --muted:#8fa39f;
  --border:#28332f; --accent:#2fd0b6; --accent-ink:#08211c;
  --ok-fg:#8fe0b3; --ok-bg:#122b20; --down-fg:#f0a3a3; --down-bg:#301818;
  --degraded-fg:#f0c876; --degraded-bg:#2e2612; --na-fg:#94a19d; --na-bg:#1e2825;
}
*{box-sizing:border-box;}
body{margin:0;background:var(--bg);color:var(--ink);font-family:"IBM Plex Sans",ui-sans-serif,system-ui,sans-serif;}
.eyebrow{font-family:ui-monospace,monospace;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--accent);margin-bottom:6px;}
h1{margin:0 0 8px;font-size:28px;}
.lede{color:var(--muted);margin:0;font-size:14px;}
.muted{color:var(--muted);font-size:13px;}

.login-wrap{min-height:100vh;display:flex;align-items:center;justify-content:center;}
.login-card{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:32px;width:320px;display:flex;flex-direction:column;gap:12px;}
.login-card input{background:var(--surface-2);border:1px solid var(--border);border-radius:8px;padding:10px 12px;color:var(--ink);font-size:14px;}
.login-card button{background:var(--accent);color:var(--accent-ink);border:none;border-radius:8px;padding:10px 12px;font-weight:600;cursor:pointer;}
.login-error{color:var(--down-fg);font-size:13px;margin:0;}

.page{max-width:1200px;margin:0 auto;padding:clamp(20px,4vw,48px);}
.page-head{display:flex;justify-content:space-between;align-items:flex-end;flex-wrap:wrap;gap:16px;border-bottom:1px solid var(--border);padding-bottom:20px;margin-bottom:24px;}
.head-actions{display:flex;align-items:center;gap:12px;}
.head-actions form{display:inline;}
.head-actions button{background:var(--accent);color:var(--accent-ink);border:none;border-radius:8px;padding:8px 14px;font-weight:600;cursor:pointer;font-size:13px;}
.btn-ghost{background:transparent!important;color:var(--muted)!important;border:1px solid var(--border)!important;}

.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:18px;}
.card{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:20px;display:flex;flex-direction:column;gap:16px;}
.card-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;}
.card-head h2{margin:0;font-size:17px;}
.problems{color:var(--down-fg);font-size:12.5px;margin-top:4px;}

.pill{display:inline-block;font-family:ui-monospace,monospace;font-size:11px;font-weight:600;letter-spacing:.02em;border-radius:5px;padding:3px 8px;white-space:nowrap;}
.pill-ok{color:var(--ok-fg);background:var(--ok-bg);}
.pill-down{color:var(--down-fg);background:var(--down-bg);}
.pill-degraded{color:var(--degraded-fg);background:var(--degraded-bg);}
.pill-na{color:var(--na-fg);background:var(--na-bg);}

.block{border-top:1px solid var(--border);padding-top:12px;}
.block-title{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin-bottom:8px;}
.row{display:grid;grid-template-columns:80px 1fr auto auto;gap:10px;align-items:center;padding:4px 0;font-size:13px;}
.row-label{color:var(--muted);}
.row-url{font-family:ui-monospace,monospace;font-size:12px;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.row-ms{font-family:ui-monospace,monospace;font-size:11px;color:var(--muted);text-align:right;min-width:44px;}

.pm2-grid{display:flex;flex-wrap:wrap;gap:6px;}
.pm2-chip{font-family:ui-monospace,monospace;font-size:11px;border-radius:5px;padding:4px 8px;}
.pm2-ok{color:var(--ok-fg);background:var(--ok-bg);}
.pm2-bad{color:var(--down-fg);background:var(--down-bg);}

.db-row{display:flex;gap:10px;align-items:center;font-size:13px;}
.docker-list{display:flex;flex-direction:column;gap:4px;}
.port-grid{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;}
.port-chip{font-size:12px;display:flex;align-items:center;gap:6px;background:var(--surface-2);border:1px solid var(--border);border-radius:6px;padding:4px 8px;}
.page-foot{text-align:center;color:var(--muted);font-size:12px;margin-top:28px;}
`;
