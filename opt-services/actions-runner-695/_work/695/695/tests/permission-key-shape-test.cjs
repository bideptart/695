#!/usr/bin/env node
/* Every permission key a router guard asks for must exist in at least one real role tree.
 *
 * This is the test that would have caught all 13 broken keys. A key whose dotted
 * path resolves to nothing in EVERY seeded tree can never be granted to anyone
 * except the account owner, who bypasses the tree. In report mode that is silent
 * log noise; the moment enforcement is switched on it locks everybody out.
 *
 * Keys are extracted from TWO independent places, and both must agree:
 *   1. backend-patches/default-api/api-guard-truth/src-twin/*.ts  - the source
 *   2. backend-patches/default-api/api-guard-truth/live-dist-keys.json - the keys
 *      read out of the compiled routers actually running on 181 on 21 Sep 2026
 *
 * Trees: tests/permission-trees-live-fixture.json, the 8 real seeded trees per
 * role read from role_features on 181. (Each role has 17 rows but 9 are NULL.)
 */
const { readFileSync, existsSync } = require('node:fs');
const { join, resolve } = require('node:path');

const root = resolve(__dirname, '..');
const twin = join(root, 'backend-patches/default-api/api-guard-truth/src-twin');
const distKeysFile = join(root, 'backend-patches/default-api/api-guard-truth/live-dist-keys.json');
const fixtureFile = join(root, 'tests/permission-trees-live-fixture.json');

let failures = 0;
let checks = 0;
const ok = (name, cond, detail) => {
    checks += 1;
    if (cond) console.log(`  PASS  ${name}`);
    else { failures += 1; console.log(`  FAIL  ${name}${detail ? ` -- ${detail}` : ''}`); }
};

/* ---- the reader, mirroring default-api helpers/permissionTree.js ---- */
const asObject = (v) => {
    if (typeof v === 'string') { try { return asObject(JSON.parse(v)); } catch { return {}; } }
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
};
const unwrapPlanFeatures = (src) => {
    let cur = asObject(src);
    for (let i = 0; i < 3 && 'plan_features' in cur; i += 1) cur = asObject(cur.plan_features);
    return cur;
};
const readPermission = (tree, key) => {
    const parts = String(key ?? '').split('.').map((p) => p.trim()).filter(Boolean);
    let cur = tree;
    for (const p of parts) {
        if (!cur || typeof cur !== 'object' || !(p in cur)) return undefined;
        cur = cur[p];
    }
    if (typeof cur === 'boolean') return cur;
    if (cur === 1 || cur === '1' || cur === 'true') return true;
    if (cur === 0 || cur === '0' || cur === 'false') return false;
    return undefined;
};

/* ---- key extraction ----
 * Only the FIRST argument of a RequirePermission call counts.
 * RequireInScope is deliberately NOT validated: PermissionGuard.ts says it is the
 * scope check alone, "for routes that have no tree key (restore, suspend,
 * reactivate)", so its key is a label, not a path into the tree. Validating it
 * would be a false positive - which is exactly what an earlier draft of this
 * test produced for account_setting.access.USER.action.restore.
 */
const firstArgument = (text, openParen) => {
    let depth = 0;
    for (let i = openParen; i < text.length; i += 1) {
        const ch = text[i];
        if ('([{'.includes(ch)) depth += 1;
        else if (')]}'.includes(ch)) { depth -= 1; if (depth === 0) return text.slice(openParen + 1, i); }
        else if (ch === ',' && depth === 1) return text.slice(openParen + 1, i);
    }
    return '';
};

const callArguments = (text, name) => {
    const out = [];
    let from = 0;
    for (;;) {
        const at = text.indexOf(name, from);
        if (at === -1) return out;
        // must be a call, and not a longer identifier ending in this name
        const before = text[at - 1] || ' ';
        const open = text.indexOf('(', at + name.length);
        if (!/[A-Za-z0-9_$]/.test(before) && open !== -1 && open - (at + name.length) <= 1) {
            out.push(firstArgument(text, open));
        }
        from = at + name.length;
    }
};

const extractKeys = (raw) => {
    // commented-out wiring is not wiring, same rule as the live-dist extractor
    const text = raw.replace(/\/\*[\s\S]*?\*\//g, '');
    const consts = {};
    for (const m of text.matchAll(/const\s+([A-Z_][A-Z0-9_]*)\s*=\s*"([^"]+)"\s*;/g)) {
        consts[m[1]] = m[2];
    }
    const keys = new Set();
    for (const arg of callArguments(text, 'RequirePermission')) {
        for (const m of arg.matchAll(/`([^`]+)`/g)) keys.add(m[1]);
        for (const m of arg.matchAll(/"([^"]+)"/g)) keys.add(m[1]);
    }
    const resolved = new Set();
    for (const raw of keys) {
        let k = raw;
        for (const [name, value] of Object.entries(consts)) {
            k = k.split('${' + name + '}').join(value);
        }
        if (k.includes('${') || !k.includes('.') || k.includes(' ')) continue;
        resolved.add(k);
    }
    return resolved;
};

try {
    const fixture = JSON.parse(readFileSync(fixtureFile, 'utf8'));
    const trees = fixture.trees.map((t) => ({
        role: t.role, source: t.source, tree: unwrapPlanFeatures(t.permission),
    }));
    const bySource = (s) => trees.filter((t) => t.source === s);

    console.log(`\nTrees: ${trees.length} across all three sources ` +
                `(${JSON.stringify(fixture._counts.by_source)})`);

    /* ---- controls FIRST: the test must be able to tell good from bad ---- */
    console.log('\n0. Controls - prove the reader distinguishes a real key from an invented one');
    const inSet = (set, key) => set.some(({ tree }) => readPermission(tree, key) !== undefined);
    const grantedIn = (set, key) => set.some(({ tree }) => readPermission(tree, key) === true);
    const knownSomewhere = (key) => inSet(trees, key);
    const grantedSomewhere = (key) => grantedIn(trees, key);

    ok('CONTROL a known-good key resolves (contact.action.add)', knownSomewhere('contact.action.add'));
    ok('CONTROL a known-good key is granted somewhere', grantedSomewhere('contact.action.add'));
    ok('CONTROL an invented key resolves nowhere', !knownSomewhere('zzz.not.a.real.key'));
    ok('CONTROL access.QUEUE itself IS a real leaf (the area gate)',
        knownSomewhere('phone_system_action.access.QUEUE'));

    /* A-2: neither shape is universal. This is the table the audit produced,
     * asserted here so a future data change cannot quietly invalidate the guard's
     * shape tolerance without the build going red. */
    console.log('\n0a. Both key shapes are real, in different tree sources (defect A-2)');
    const NEW_N = 'virtual_numbers.action.buy';
    const OLD_N = 'virtual_numbers.access.VIRTUAL_NUMBER.action.buy';
    const NEW_Q = 'phone_system_action.action.add';
    const OLD_Q = 'phone_system_action.access.QUEUE.action.add';

    for (const [src, label] of [['plan_role_feature', 'role_features'], ['custom_role', 'custom_roles']]) {
        const set = bySource(src);
        ok(`${label}: NEW numbers shape present`, inSet(set, NEW_N), `${set.length} trees`);
        ok(`${label}: OLD numbers shape absent`, !inSet(set, OLD_N));
        ok(`${label}: NEW queue shape present`, inSet(set, NEW_Q));
        ok(`${label}: OLD queue shape absent`, !inSet(set, OLD_Q));
    }
    const sys = bySource('system_role');
    ok(`roles.permission: ${sys.length} trees loaded`, sys.length === 4, `got ${sys.length}`);
    ok('roles.permission: OLD numbers shape present and TRUE', grantedIn(sys, OLD_N),
        'this is why a one-way key change would have refused these callers');
    ok('roles.permission: OLD queue shape present and TRUE', grantedIn(sys, OLD_Q));
    ok('roles.permission: NEW numbers shape ABSENT', !inSet(sys, NEW_N));
    ok('roles.permission: NEW queue shape ABSENT', !inSet(sys, NEW_Q));
    // all four roles, both shapes
    for (const role of ['ADMIN', 'AGENT', 'MANAGER', 'SUB-ADMIN']) {
        const one = sys.filter((t) => t.role === role);
        ok(`roles.permission[${role}]: old numbers true, new absent`,
            one.length === 1 && readPermission(one[0].tree, OLD_N) === true
                && readPermission(one[0].tree, NEW_N) === undefined);
    }

    /* The guard's bridge: every canonical key must be answerable by one shape or the other. */
    console.log('\n0b. The shape bridge covers every key in both families');
    const alternate = (key) => {
        for (const [mod, area] of [['virtual_numbers', 'VIRTUAL_NUMBER'], ['phone_system_action', 'QUEUE']]) {
            const short = `${mod}.action.`;
            const long = `${mod}.access.${area}.action.`;
            if (key.startsWith(short)) return long + key.slice(short.length);
            if (key.startsWith(long)) return short + key.slice(long.length);
        }
        return null;
    };
    ok('alternate() maps new numbers -> old', alternate(NEW_N) === OLD_N);
    ok('alternate() maps old numbers -> new', alternate(OLD_N) === NEW_N);
    ok('alternate() maps new queue -> old', alternate(NEW_Q) === OLD_Q);
    ok('alternate() leaves an unrelated key alone', alternate('contact.action.add') === null);
    for (const k of [NEW_N, NEW_Q]) {
        ok(`${k} is answerable via one shape or the other`,
            knownSomewhere(k) || knownSomewhere(alternate(k)));
    }

    /* ---- 1. the source twin ---- */
    console.log('\n1. Every guard key in the source twin must exist in some tree');
    const routers = ['didRoute', 'contactRoute', 'siteRoute', 'callQueueRoute', 'didWRoute', 'planRoute'];
    const srcKeys = new Map();
    for (const r of routers) {
        const p = join(twin, `${r}.ts`);
        if (!existsSync(p)) continue;
        for (const k of extractKeys(readFileSync(p, 'utf8'))) {
            if (!srcKeys.has(k)) srcKeys.set(k, []);
            srcKeys.get(k).push(`${r}.ts`);
        }
    }
    ok('source twin yielded keys at all', srcKeys.size > 0, `got ${srcKeys.size}`);
    console.log(`     ${srcKeys.size} distinct keys extracted from ${routers.length} routers`);
    // Tolerant rule: the key, or its other spelling, must resolve somewhere.
    const answerable = (key) => {
        const alt = alternate(key);
        return knownSomewhere(key) || (alt !== null && knownSomewhere(alt));
    };
    for (const [key, where] of [...srcKeys].sort()) {
        ok(`${key}  (${where.join(', ')})`, answerable(key),
            'neither this key nor its other shape resolves in ANY tree');
    }
    // and the canonical spelling in the routers must be the one the trees prefer
    for (const [key, where] of [...srcKeys].sort()) {
        const isOld = key.includes('.access.VIRTUAL_NUMBER.action.') || key.includes('.access.QUEUE.action.');
        ok(`${key} uses the canonical (tree/website) shape  (${where.join(', ')})`, !isOld,
            'routers should ask in the <module>.action.<verb> shape; the guard bridges the rest');
    }

    /* ---- 2. the live compiled bytes from 181 ---- */
    console.log('\n2. Every guard key in the LIVE dist on 181 must exist in some tree');
    if (!existsSync(distKeysFile)) {
        ok('live-dist-keys.json present', false, `missing ${distKeysFile}`);
    } else {
        const live = JSON.parse(readFileSync(distKeysFile, 'utf8'));
        const entries = Object.entries(live.keys);
        ok('live key list is not empty', entries.length > 0, `got ${entries.length}`);
        ok('live sweep covers TenantRouter (defect A-4)',
            entries.some(([, where]) => where.some((w) => w.includes('TenantRouter'))),
            'no TenantRouter file in the sweep');
        ok('live sweep includes reports.action.call (the key A-4 found missing)',
            entries.some(([k]) => k === 'reports.action.call'));
        console.log(`     ${entries.length} keys from the compiled routers on 181`);

        // Every live key must be answerable by one shape or the other.
        for (const [key, where] of entries.sort()) {
            ok(`${key}  (${where.join(', ')})`, answerable(key),
                'neither this key nor its other shape resolves in ANY tree');
        }
    }
} catch (error) {
    failures += 1;
    console.error(`\nHARNESS ERROR: ${error.message}`);
}

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures) {
    console.error(`permission-key-shape: ${failures} FAILED`);
    console.error('A key that resolves in no tree can never be granted to anyone but the');
    console.error('account owner. Fix the key to the shape the trees store.');
    process.exit(1);
}
console.log('permission-key-shape: every guard key exists in at least one real tree');
