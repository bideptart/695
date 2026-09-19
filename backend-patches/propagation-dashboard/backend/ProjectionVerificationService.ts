import { createHmac, randomUUID } from "crypto";
import { readFileSync } from "fs";
import { parse } from "dotenv";
import axios from "axios";
import { QueryTypes } from "sequelize";
import { sequelize } from "../config/database";

const LIMIT = 25;
const TTL = 60_000;
const cache = new Map<string, { expires: number; promise: Promise<any> }>();
const fingerprint = (rows: any[]) => JSON.stringify(rows.map((r) => [r.uuid, Number(r.profile_version), r.first_name, r.last_name]));
const readUsers = (companyUuid: string): Promise<any[]> => sequelize.query(
    `select uuid, first_name, last_name, profile_version from users
      where company_uuid = ? and deleted_at is null order by id desc limit ${LIMIT}`,
    { replacements: [companyUuid], type: QueryTypes.SELECT },
);
const probe = async (key: "video" | "campaign", users: any[], companyUuid: string, secrets: Record<string, string>) => {
    const base = { system: key, evidence: "stored_identity_projection", runtime_verified: false };
    const secret = secrets[`IDENTITY_CONSUMER_SECRET_${key.toUpperCase()}`];
    if (!secret || secret.length < 16) return { ...base, state: "unavailable", reason: "Verification is not configured." };
    const requestId = randomUUID();
    const body = JSON.stringify({ request_id: requestId, tenant_id: companyUuid, requested_at: Date.now(), users: users.map((r) => ({ uuid: r.uuid, first_name: r.first_name || "", last_name: r.last_name || "", profile_version: Number(r.profile_version) })) });
    try {
        const response = await axios.post(`http://127.0.0.1:${key === "video" ? 3034 : 3031}/verify/identity-projections`, body, {
            timeout: 5000, maxRedirects: 0, maxContentLength: 8192, proxy: false,
            headers: { "content-type": "application/json", "x-unified-event-id": requestId, "x-unified-event-type": "identity.projections.verify.v1", "x-unified-delivery-consumer": key, "x-unified-signature": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}` },
        });
        const result = response.data;
        if (result?.request_id !== requestId || result.checked_users !== users.length || !["matched", "drift", "source_changed"].includes(result.state)) throw new Error("invalid response");
        for (const field of ["checked_references", "mismatched_references", "mismatched_profiles"]) if (!Number.isSafeInteger(result[field]) || result[field] < 0) throw new Error("invalid counts");
        if (result.mismatched_profiles > users.length || result.mismatched_references > result.checked_references || (result.state === "matched" && (result.mismatched_profiles || result.mismatched_references || result.source_changed))) throw new Error("inconsistent evidence");
        return { ...base, state: result.state, checked_at: new Date().toISOString(), checked_users: users.length, checked_references: result.checked_references, mismatched_profiles: result.mismatched_profiles, mismatched_references: result.mismatched_references };
    } catch {
        // Never return upstream bodies, database details, names, or credentials.
        return { ...base, state: "unavailable", reason: "Verification could not complete; no success is assumed." };
    }
};
const run = async (companyUuid: string) => {
    const [users, counts]: [any[], any[]] = await Promise.all([
        readUsers(companyUuid),
        sequelize.query("select count(*) total from users where company_uuid = ? and deleted_at is null", { replacements: [companyUuid], type: QueryTypes.SELECT }),
    ]);
    const total = Number(counts[0]?.total || 0);
    const base = { generated_at: new Date().toISOString(), scope: "user_names_and_profile_versions", sample_limit: LIMIT, total_users: total, sampled_users: users.length, unverified_users: Math.max(0, total - users.length), sample_order: "newest_users_first", cache_max_age_seconds: TTL / 1000, runtime_verified: false };
    if (!users.length) return { ...base, systems: ["video", "campaign"].map((system) => ({ system, state: "no_users", runtime_verified: false })) };
    let secrets: Record<string, string> = {};
    try { secrets = parse(readFileSync("/etc/unified/identity-outbox.env")); } catch { /* Explicit unavailable results below. */ }
    const systems = await Promise.all((["video", "campaign"] as const).map((key) => probe(key, users, companyUuid, secrets)));
    if (fingerprint(users) !== fingerprint(await readUsers(companyUuid))) {
        return { ...base, systems: systems.map((result) => ({ ...result, state: "source_changed", reason: "Central profiles changed during the check; refresh to verify the new values." })) };
    }
    return { ...base, systems };
};
export default class ProjectionVerificationService {
    static dashboard(companyUuid: string): Promise<any> {
        if (!/^[0-9a-f-]{36}$/i.test(companyUuid)) return Promise.resolve({ systems: [], runtime_verified: false, state: "unavailable" });
        const existing = cache.get(companyUuid);
        if (existing && existing.expires > Date.now()) return existing.promise;
        for (const [key, entry] of cache) if (entry.expires <= Date.now()) cache.delete(key);
        if (cache.size >= 100) return Promise.resolve({ systems: [], runtime_verified: false, state: "unavailable" });
        const promise = run(companyUuid).catch(() => ({ systems: [], runtime_verified: false, state: "unavailable" }));
        cache.set(companyUuid, { promise, expires: Date.now() + TTL });
        return promise;
    }
}
