/* End-to-end on a COPY (run-copy-e2e.sh starts everything): the real sign-in
 * flow against two default-api copies that share one restored database -
 *   unpatched  today's live dist, copied       (the negative control)
 *   patched    the same copy + patch_dist.py
 * Prints booleans and counts only: no hash, token, code or address.
 *
 * env: DB_HOST DB_PASSWORD DB_NAME CRYPTO_SECRET ORIGIN APPS="name=url,name=url"
 */
"use strict";
const crypto = require("crypto");
const mysql = require("/app/node_modules/mysql2/promise");
const bcrypt = require("/app/node_modules/bcryptjs");

const ORIGIN = process.env.ORIGIN || "https://695.mycountrymobile.com";
const APPS = (process.env.APPS || "").split(",").filter(Boolean).map((pair) => {
    const at = pair.indexOf("=");
    return { name: pair.slice(0, at), url: pair.slice(at + 1) };
});
const BCRYPT = /\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}/g;
const RUN = crypto.randomBytes(3).toString("hex");
const PASSWORD = "Lo-" + crypto.randomBytes(12).toString("base64url") + "9!";

function decrypt(text) {
    const key = crypto.createHash("sha256").update(process.env.CRYPTO_SECRET).digest();
    const decipher = crypto.createDecipheriv("aes-256-cbc", key, key.subarray(0, 16));
    let b64 = String(text).replace(/_/g, "/").replace(/-/g, "+");
    const pad = 4 - (b64.length % 4);
    if (pad < 4) b64 += "=".repeat(pad);
    return decipher.update(b64, "base64", "utf8") + decipher.final("utf8");
}

/* Every `password` key and every bcrypt-looking value, with where it sits. */
function secretsIn(node, path = "$", out = []) {
    if (Array.isArray(node)) {
        node.forEach((item, i) => secretsIn(item, `${path}[${i}]`, out));
    } else if (node && typeof node === "object") {
        for (const [key, value] of Object.entries(node)) {
            const where = `${path}.${key}`;
            if (key === "password") out.push(where);
            else if (typeof value === "string" && value.match(BCRYPT)) out.push(where);
            secretsIn(value, where, out);
        }
    }
    return out;
}
const outsideSip = (paths) => paths.filter((p) => !/\.sip_credentials\.password$/.test(p));
function find(node, key) {
    if (Array.isArray(node)) { for (const item of node) { const f = find(item, key); if (f !== undefined) return f; } return undefined; }
    if (node && typeof node === "object") {
        if (Object.prototype.hasOwnProperty.call(node, key)) return node[key];
        for (const value of Object.values(node)) { const f = find(value, key); if (f !== undefined) return f; }
    }
    return undefined;
}

async function call(base, method, path, body, token, ip) {
    const headers = { "Content-Type": "application/json", Origin: ORIGIN, "X-Forwarded-For": ip || `10.77.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` };
    if (token) headers.Authorization = `Bearer ${token}`;
    const r = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { /* not json */ }
    return { status: r.status, json, text };
}

async function main() {
    const db = await mysql.createConnection({ host: process.env.DB_HOST, user: "root", password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
    const q = async (sql, args) => (await db.query(sql, args))[0];

    /* --- seed (the copy only) ---------------------------------------------------- */
    await q("DELETE FROM master_otp_settings").catch(() => {});
    const [site] = await q("SELECT uuid FROM website_settings WHERE domain = 'mycountrymobile.com' LIMIT 1");
    if (!site) throw new Error("the copy has no website_settings row for mycountrymobile.com");
    const companies = await q(
        "SELECT c.uuid, c.db_name FROM companies c JOIN plans p ON p.uuid = c.plan_uuid " +
        "WHERE c.website_uuid = ? AND c.plan_status = 'ACTIVE' AND p.cost IS NOT NULL AND c.deleted_at IS NULL AND c.db_name LIKE 'mcm\\_%' ORDER BY c.created_at LIMIT 2", [site.uuid]);
    if (companies.length < 2) throw new Error("the copy has fewer than two active companies on the 695 website");
    const [admin] = await q("SELECT uuid FROM roles WHERE name = 'ADMIN' LIMIT 1");
    const hash = bcrypt.hashSync(PASSWORD, 10);
    const people = [];
    for (const [i, co] of companies.entries()) {
        const uuid = crypto.randomUUID();
        const email = `loginotp-${RUN}-${i + 1}@example.com`;
        const extension = 7990 + i;
        const phone = `+12025550${String(100 + Math.floor(Math.random() * 800) + i)}`;
        await q("INSERT INTO users (uuid, company_uuid, first_name, last_name, email, phone, extension, caller_id, role, role_uuid, status, password, created_at, updated_at) " +
            "VALUES (?, ?, 'Loginotp', ?, ?, ?, ?, '', 'ADMIN', ?, 'ACTIVE', ?, NOW(), NOW())",
            [uuid, co.uuid, `Test${i + 1}`, email, phone, extension, admin ? admin.uuid : null, hash]);
        people.push({ uuid, email, extension, phone, company: co.uuid, db_name: co.db_name });
    }
    const [u1, u2] = people;
    /* u2's company is EXPIRED on the copy: /api/login hands its admin a PLAN_RENEW session. */
    await q("UPDATE companies SET plan_status = 'EXPIRED' WHERE uuid = ?", [u2.company]);

    const results = {};
    for (const app of APPS) {
        const r = {};
        const dev = `loginotp-${RUN}-${app.name}`;
        const ip = `10.88.${APPS.indexOf(app) + 1}.${Math.floor(Math.random() * 250)}`;

        /* 1. step 1: password only */
        const s1 = await call(app.url, "POST", "/api/login", { email: u1.email, password: PASSWORD, device_id: dev, device_type: "W" }, null, ip);
        r.step1_status = s1.status;
        r.msgs = {};
        const msg = (name, res) => { r.msgs[name] = String((res.json && (res.json.message || (res.json.data && res.json.data.message) || (res.json.error && res.json.error.message))) || "").replace(/[^ ]+@[^ ]+/g, "<email>").slice(0, 120); };
        msg("step1", s1);
        r.step1_has_token = Boolean(find(s1.json, "token"));
        r.step1_has_sip = find(s1.json, "sip_credentials") !== undefined;
        r.step1_secret_paths = secretsIn(s1.json).length;
        r.step1_bcrypt_in_text = BCRYPT.test(s1.text); BCRYPT.lastIndex = 0;
        r.step1_auth_kept = Boolean(find(s1.json, "auth") && find(s1.json, "auth").email === u1.email);

        /* 2. the code */
        const so = await call(app.url, "POST", "/api/send-otp", { email: u1.email, device_id: dev }, null, ip);
        r.send_otp_status = so.status;
        msg("send_otp", so);
        const bad = await call(app.url, "POST", "/api/verify-otp", { email: u1.email, device_id: dev, otp: "000000" }, null, ip);
        r.wrong_otp_status = bad.status;
        msg("wrong_otp", bad);
        r.wrong_otp_has_sip = find(bad.json, "sip_credentials") !== undefined;
        r.wrong_otp_has_token = Boolean(find(bad.json, "token"));
        r.wrong_otp_secret_paths = secretsIn(bad.json).length;
        const [row] = await q("SELECT otp FROM otp WHERE otp_receiver = ? AND device_id = ? ORDER BY id DESC LIMIT 1", [u1.email, dev]);
        let code = row ? decrypt(row.otp) : "";
        if (code === "000000") code = "";
        const good = await call(app.url, "POST", "/api/verify-otp", { email: u1.email, device_id: dev, otp: code }, null, ip);
        r.verify_status = good.status;
        const sip = find(good.json, "sip_credentials") || {};
        const token = find(good.json, "token");
        r.verify_has_token = Boolean(token);
        r.verify_has_sip = Boolean(sip && sip.extension !== undefined);
        r.verify_sip_extension_ok = String(sip.extension) === String(u1.extension);
        r.verify_sip_secret_ok = sip.password === hash;
        r.verify_sip_domain_ok = sip.domain === `${u1.db_name.replace("mcm_", "")}.mycountrymobile.com`;
        r.verify_sip_has_wss_turn = Boolean(sip.wss_url !== undefined && sip.turn_username !== undefined && sip.turn_password !== undefined);
        r.verify_secret_paths_outside_sip = outsideSip(secretsIn(good.json)).length;
        r.verify_auth_shape = Boolean(find(good.json, "auth") && find(good.json, "auth").uuid === u1.uuid);

        /* 3. user/info with that session */
        const info = token ? await call(app.url, "GET", "/api/user/info", null, token, ip) : { status: 0, json: null };
        const isip = find(info.json, "sip_credentials") || {};
        r.info_status = info.status;
        r.info_has_sip = Boolean(isip && isip.extension !== undefined);
        r.info_sip_secret_ok = isip.password === hash;
        r.info_secret_paths_outside_sip = outsideSip(secretsIn(info.json)).length;

        /* 4. a device that already passed the code: step 1 again */
        const again = await call(app.url, "POST", "/api/login", { email: u1.email, password: PASSWORD, device_id: dev, device_type: "W" }, null, ip);
        r.trusted_status = again.status;
        r.trusted_has_token = Boolean(find(again.json, "token"));
        r.trusted_has_sip = find(again.json, "sip_credentials") !== undefined;
        r.trusted_secret_paths_outside_sip = outsideSip(secretsIn(again.json)).length;

        /* 5. the retired routes */
        const crm = await call(app.url, "POST", "/api/login/crm", { email: u1.email, password: PASSWORD, device_id: dev + "-crm", device_type: "W" }, null, ip);
        r.crm_status = crm.status;
        r.crm_has_sip = find(crm.json, "sip_credentials") !== undefined;
        r.crm_has_token = Boolean(find(crm.json, "token"));
        const reg = await call(app.url, "POST", "/api/registeration", { phone: u1.phone }, null, ip);
        r.reg_status = reg.status;
        msg("reg", reg);
        r.reg_has_sip = find(reg.json, "sip_credentials") !== undefined;
        r.reg_secret_paths = secretsIn(reg.json).length;
        r.reg_has_token = Boolean(find(reg.json, "token"));

        /* 6. EXPIRED company admin: PLAN_RENEW session from step 1, then user/info */
        const exp = await call(app.url, "POST", "/api/login", { email: u2.email, password: PASSWORD, device_id: dev + "-exp", device_type: "W" }, null, ip);
        const rtoken = find(exp.json, "token");
        r.renew_login_status = exp.status;
        msg("renew_login", exp);
        r.renew_has_token = Boolean(rtoken);
        r.renew_login_has_sip = find(exp.json, "sip_credentials") !== undefined;
        const rinfo = rtoken ? await call(app.url, "GET", "/api/user/info", null, rtoken, ip) : { status: 0, json: null };
        r.renew_info_status = rinfo.status;
        r.renew_info_has_sip = find(rinfo.json, "sip_credentials") !== undefined;
        r.renew_info_secret_paths = secretsIn(rinfo.json).length;
        r.renew_info_has_account = Boolean(find(rinfo.json, "user_info"));

        /* 7. wrong password: still refused, nothing leaks */
        const wp = await call(app.url, "POST", "/api/login", { email: u1.email, password: PASSWORD + "x", device_id: dev + "-wp", device_type: "W" }, null, ip);
        r.wrong_pw_status = wp.status;
        r.wrong_pw_has_sip = find(wp.json, "sip_credentials") !== undefined;

        results[app.name] = r;
    }
    await db.end();
    process.stdout.write(JSON.stringify(results, null, 1) + "\n");
}

main().catch((error) => { console.error("E2E ERROR:", error && error.message); process.exit(2); });
