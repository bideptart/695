#!/usr/bin/env node
/* API guard truth: the env mode switch, the public plan narrowing, and the route wiring.
 *
 * Every guard is tested as a PAIR - the case that must be refused/narrowed AND the
 * case that must still pass untouched. A refusal on its own proves nothing; it
 * could just mean the endpoint is broken.
 *
 * The code under test is the real default-api source, lifted from
 * backend-patches/default-api/api-guard-truth/src-twin/ and compiled with esbuild.
 * That directory is a byte copy of the source commit carried in
 * api-guard-truth.bundle (base 97553ab, tip 531af18); README records the md5s.
 */
const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync, readFileSync, existsSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');

const root = resolve(__dirname, '..');
const twin = join(root, 'backend-patches/default-api/api-guard-truth/src-twin');
const esbuild = join(root, 'node_modules/.bin/esbuild');

let failures = 0;
let checks = 0;
const ok = (name, cond, detail) => {
    checks += 1;
    if (cond) {
        console.log(`  PASS  ${name}`);
    } else {
        failures += 1;
        console.log(`  FAIL  ${name}${detail ? ` -- ${detail}` : ''}`);
    }
};

const scratch = mkdtempSync(join(tmpdir(), 'api-guard-truth-'));
try {
    if (!existsSync(esbuild)) throw new Error(`esbuild not found at ${esbuild} (run npm install)`);

    const compile = (file) => {
        const out = join(scratch, `${file}.cjs`);
        execFileSync(esbuild, [
            join(twin, `${file}.ts`), '--bundle', '--platform=node', '--format=cjs',
            '--external:jsonwebtoken', '--external:express', `--outfile=${out}`,
        ], { stdio: 'pipe' });
        return require(out);
    };

    /* ---------------------------------------------------------------
     * 1. The env switch: report vs enforce, with BOTH values.
     * --------------------------------------------------------------- */
    console.log('\n1. ROUTE_PERMISSION_ENFORCE - the one switch');
    const { routeGuardModeFor, routeGuardMode, GUARD_AREAS } = compile('routeGuardMode');

    ok('four areas are declared', GUARD_AREAS.length === 4, `got ${JSON.stringify(GUARD_AREAS)}`);

    // DENIED-side default: unset must keep today's behaviour, which is report.
    ok('unset  -> report (today\'s behaviour on 181)', routeGuardModeFor('numbers', {}) === 'report');
    ok('empty  -> report', routeGuardModeFor('numbers', { ROUTE_PERMISSION_ENFORCE: '' }) === 'report');
    ok('spaces -> report', routeGuardModeFor('numbers', { ROUTE_PERMISSION_ENFORCE: '   ' }) === 'report');

    // ALLOWED-side: the switch actually turns enforcement on.
    ok('all    -> enforce (numbers)', routeGuardModeFor('numbers', { ROUTE_PERMISSION_ENFORCE: 'all' }) === 'enforce');
    ok('all    -> enforce (queues)', routeGuardModeFor('queues', { ROUTE_PERMISSION_ENFORCE: 'all' }) === 'enforce');

    // Per-area: the PAIR - the named area enforces, an unnamed one still reports.
    const perArea = { ROUTE_PERMISSION_ENFORCE: 'numbers,sites' };
    ok('numbers,sites -> numbers enforces', routeGuardModeFor('numbers', perArea) === 'enforce');
    ok('numbers,sites -> sites enforces', routeGuardModeFor('sites', perArea) === 'enforce');
    ok('numbers,sites -> contacts still reports (control)', routeGuardModeFor('contacts', perArea) === 'report');
    ok('numbers,sites -> queues still reports (control)', routeGuardModeFor('queues', perArea) === 'report');

    ok('whitespace and case are tolerated', routeGuardModeFor('sites', { ROUTE_PERMISSION_ENFORCE: ' NUMBERS , Sites ' }) === 'enforce');

    // A typo must not silently enforce everything, nor silently disable the area.
    ok('typo   -> that area reports, not enforce', routeGuardModeFor('numbers', { ROUTE_PERMISSION_ENFORCE: 'numberz' }) === 'report');

    /* ---------------------------------------------------------------
     * 1a. Defect A-5: the accepted values are explicit, and an operator who
     * sets a variable called ..._ENFORCE to "enforce" gets enforcement, not
     * silence. Anything unrecognised reports AND says so loudly.
     * --------------------------------------------------------------- */
    console.log('\n1a. A-5 - accepted values, and a loud warning for anything else');
    const { parseGuardSwitch, announceGuardSwitch, resetGuardSwitchAnnounce } = compile('routeGuardMode');

    ok('"enforce" now means enforce, not report',
        routeGuardModeFor('numbers', { ROUTE_PERMISSION_ENFORCE: 'enforce' }) === 'enforce',
        'this silently meant report before A-5');
    ok('"enforce" enforces every area',
        GUARD_AREAS.every((a) => routeGuardModeFor(a, { ROUTE_PERMISSION_ENFORCE: 'enforce' }) === 'enforce'));
    ok('"report" is accepted and means report',
        routeGuardModeFor('numbers', { ROUTE_PERMISSION_ENFORCE: 'report' }) === 'report');
    ok('"all" still means enforce', routeGuardModeFor('numbers', { ROUTE_PERMISSION_ENFORCE: 'all' }) === 'enforce');
    ok('"inherit" still defers', routeGuardModeFor('numbers', { ROUTE_PERMISSION_ENFORCE: 'inherit' }) === null);

    // the prefixed per-area form
    const pref = { ROUTE_PERMISSION_ENFORCE: 'enforce:numbers,sites' };
    ok('"enforce:numbers,sites" -> numbers enforces', routeGuardModeFor('numbers', pref) === 'enforce');
    ok('"enforce:numbers,sites" -> sites enforces', routeGuardModeFor('sites', pref) === 'enforce');
    ok('"enforce:numbers,sites" -> contacts reports (control)', routeGuardModeFor('contacts', pref) === 'report');

    // a bad value reports AND is reported
    for (const bad of ['numberz', 'yes please', 'TRUE', '0', 'enforce:nope']) {
        const parsed = parseGuardSwitch(bad);
        ok(`"${bad}" is flagged as not understood`, !!parsed.problem, JSON.stringify(parsed));
        ok(`"${bad}" still resolves to report everywhere`,
            GUARD_AREAS.every((a) => routeGuardModeFor(a, { ROUTE_PERMISSION_ENFORCE: bad }) === 'report'));
    }
    for (const good of ['', 'report', 'enforce', 'all', 'inherit', 'numbers', 'numbers,sites', 'enforce:queues']) {
        ok(`"${good}" is accepted without a warning`, !parseGuardSwitch(good).problem);
    }

    // the start-up line
    const said = [];
    resetGuardSwitchAnnounce();
    announceGuardSwitch({ ROUTE_PERMISSION_ENFORCE: 'enforce:queues' }, (m) => said.push(m));
    ok('start-up logs the resolved mode', said.some((m) => m.includes('queues=enforce') && m.includes('numbers=report')),
        JSON.stringify(said));
    ok('start-up says it only once', (() => {
        const before = said.length;
        announceGuardSwitch({ ROUTE_PERMISSION_ENFORCE: 'enforce:queues' }, (m) => said.push(m));
        return said.length === before;
    })());
    const shouted = [];
    resetGuardSwitchAnnounce();
    announceGuardSwitch({ ROUTE_PERMISSION_ENFORCE: 'numberz' }, (m) => shouted.push(m));
    ok('an unrecognised value produces a WARNING line', shouted.some((m) => m.includes('WARNING')),
        JSON.stringify(shouted));

    /* ---------------------------------------------------------------
     * 1b. Defect A-2: the key-shape bridge.
     * --------------------------------------------------------------- */
    console.log('\n1b. A-2 - the guard tolerates both key shapes');
    const { alternateKeyShape, announceShapeFallback, resetShapeFallbackLog } = compile('permissionKeyShape');

    ok('new numbers shape -> old', alternateKeyShape('virtual_numbers.action.buy')
        === 'virtual_numbers.access.VIRTUAL_NUMBER.action.buy');
    ok('old numbers shape -> new', alternateKeyShape('virtual_numbers.access.VIRTUAL_NUMBER.action.buy')
        === 'virtual_numbers.action.buy');
    ok('new queue shape -> old', alternateKeyShape('phone_system_action.action.add')
        === 'phone_system_action.access.QUEUE.action.add');
    ok('old queue shape -> new', alternateKeyShape('phone_system_action.access.QUEUE.action.add')
        === 'phone_system_action.action.add');
    ok('an unrelated key has no alternate', alternateKeyShape('contact.action.add') === null);
    ok('the area gate itself has no alternate', alternateKeyShape('phone_system_action.access.QUEUE') === null);
    ok('empty input is safe', alternateKeyShape('') === null && alternateKeyShape(undefined) === null);
    ok('round trip is stable', alternateKeyShape(alternateKeyShape('virtual_numbers.action.release'))
        === 'virtual_numbers.action.release');

    const lines = [];
    resetShapeFallbackLog();
    const first = announceShapeFallback('virtual_numbers.action.buy',
        'virtual_numbers.access.VIRTUAL_NUMBER.action.buy', 'system_role', (m) => lines.push(m));
    const second = announceShapeFallback('virtual_numbers.action.buy',
        'virtual_numbers.access.VIRTUAL_NUMBER.action.buy', 'system_role', (m) => lines.push(m));
    ok('a shape fallback is announced once', first === true && second === false && lines.length === 1);
    ok('the announcement names both shapes and the source',
        lines[0].includes('virtual_numbers.action.buy')
        && lines[0].includes('VIRTUAL_NUMBER')
        && lines[0].includes('system_role'));

    // inherit hands the decision back to PERMISSION_ENFORCE by saying nothing.
    ok('inherit -> null (defer to PERMISSION_ENFORCE)', routeGuardModeFor('numbers', { ROUTE_PERMISSION_ENFORCE: 'inherit' }) === null);
    ok('inherit -> options carry NO mode key', !('mode' in routeGuardMode('numbers', { ROUTE_PERMISSION_ENFORCE: 'inherit' })));
    ok('default -> options carry mode=report', routeGuardMode('numbers', {}).mode === 'report');
    ok('all     -> options carry mode=enforce', routeGuardMode('numbers', { ROUTE_PERMISSION_ENFORCE: 'all' }).mode === 'enforce');

    /* ---------------------------------------------------------------
     * 2. RequirePermission precedence, the reason report wins today.
     * The live guard on 181 reads: options.mode || envDefault(PERMISSION_ENFORCE).
     * --------------------------------------------------------------- */
    console.log('\n2. Precedence - why PERMISSION_ENFORCE=enforce does not reach these routes');
    const liveDefault = (raw) => (String(raw ?? '').trim().toLowerCase() === 'report' ? 'report' : 'enforce');
    const effective = (options, env) => options.mode || liveDefault(env.PERMISSION_ENFORCE);

    const live181 = { PERMISSION_ENFORCE: 'enforce' };
    ok('today: hard-coded report beats PERMISSION_ENFORCE=enforce',
        effective({ mode: 'report' }, live181) === 'report');
    ok('after: switch set to all -> the same route enforces',
        effective(routeGuardMode('numbers', { ROUTE_PERMISSION_ENFORCE: 'all' }), live181) === 'enforce');
    ok('after: switch left unset -> unchanged, still report',
        effective(routeGuardMode('numbers', {}), live181) === 'report');
    ok('inherit -> picks up PERMISSION_ENFORCE=enforce',
        effective(routeGuardMode('numbers', { ROUTE_PERMISSION_ENFORCE: 'inherit' }), live181) === 'enforce');
    // CONTROL: a route that never passed a mode has always enforced on 181.
    ok('CONTROL: a guard with no mode option already enforces on 181',
        effective({}, live181) === 'enforce');

    /* ---------------------------------------------------------------
     * 3. The public plan list: narrowed for a stranger, untouched for a session.
     * --------------------------------------------------------------- */
    console.log('\n3. GET /api/plan/list - narrowed, not gated');
    const { PublicPlanFields, PUBLIC_PLAN_HIDDEN_FIELDS, stripPlanPayload } = compile('PublicPlanFields');

    // A row shaped like the real one read from 181 on 21 Sep 2026.
    const planRow = () => ({
        uuid: 'plan-uuid', plan_name: 'Starter', cost: 19, tier: 'STARTER', description: 'x',
        features: [], is_popular: false, show_on_pricing: true, licenses: 1, credits: 0,
        inbound_ratecard_uuid: 'rc-in', outbound_ratecard_uuid: 'rc-out', sms_rate_card_uuid: 'rc-sms',
        mms_rate_card_uuid: 'rc-mms', fax_rate_card_uuid: 'rc-fax', fax_countries: ['US'],
        sms_countries: ['US'], free_outbound_fax: 0, free_outbound_mms: 0, number_of_agents: 3,
        tollfree_did_count: 1, tollfree_rates: { a: 1 },
    });
    const envelope = () => ({ success: true, data: { message: 'ok', result: { page: 1, limit: 10, total: 7, totalPages: 1, rows: [planRow(), planRow()] } } });

    const runMiddleware = (signedIn) => {
        let sent = null;
        const req = { headers: {} };
        const res = { json: (body) => { sent = body; return body; } };
        PublicPlanFields({ isSignedIn: () => signedIn })(req, res, () => {});
        res.json(envelope());
        return sent;
    };

    // DENIED side: no session -> the internal fields are gone.
    const anon = runMiddleware(false);
    const anonRow = anon.data.result.rows[0];
    ok('anonymous: 12 fields are hidden', PUBLIC_PLAN_HIDDEN_FIELDS.length === 12, `got ${PUBLIC_PLAN_HIDDEN_FIELDS.length}`);
    for (const f of PUBLIC_PLAN_HIDDEN_FIELDS) {
        ok(`anonymous: ${f} removed`, !(f in anonRow));
    }
    // CONTROL on the same response: the pricing page's own fields survive.
    for (const f of ['uuid', 'plan_name', 'cost', 'tier', 'description', 'features', 'is_popular', 'licenses']) {
        ok(`anonymous CONTROL: ${f} kept`, f in anonRow, 'the pricing page needs this');
    }
    ok('anonymous: every row is narrowed, not just the first', !('sms_rate_card_uuid' in anon.data.result.rows[1]));
    ok('anonymous: the envelope is intact', anon.success === true && anon.data.result.total === 7);

    // ALLOWED side: a real session gets byte-identical output.
    const signed = runMiddleware(true);
    ok('signed in: response is unchanged', JSON.stringify(signed) === JSON.stringify(envelope()));
    ok('signed in: rate-card ids still present (the billing screen reads them)', 'sms_rate_card_uuid' in signed.data.result.rows[0]);

    // The stripper must not damage odd shapes.
    ok('stripper: null survives', stripPlanPayload(null) === null);
    ok('stripper: a bare array is narrowed', !('tollfree_rates' in stripPlanPayload([planRow()])[0]));
    ok('stripper: a string is returned as-is', stripPlanPayload('hello') === 'hello');

    /* ---------------------------------------------------------------
     * 3a. Defect A-9: the company-settings save must not refuse a non-admin
     * who holds the section's OWN permission key. The permission decides for
     * the three keyed sections; the admin role decides for the other 23.
     * The live guard shape is reproduced from the dist patcher's own text.
     * --------------------------------------------------------------- */
    console.log('\n3a. A-9 - admin role OR the section\'s own permission key');
    const SECTION_KEYS = {
        campaign_timers: 'campaign.timers.manage',
        break_reasons: 'breaks.reasons.manage',
        duty_policy: 'duty.lock',
    };
    // byte-for-byte the predicate the patcher inserts
    const adminUnlessSectionKeyed = (isAdmin) => (req) => {
        const section = String((req.body || {}).section || '').trim();
        if (SECTION_KEYS[section]) return 'section-guard-decides';
        return isAdmin ? 'allowed' : 'refused-not-admin';
    };

    const agentSaves = (section) => adminUnlessSectionKeyed(false)({ body: { section } });
    const adminSaves = (section) => adminUnlessSectionKeyed(true)({ body: { section } });

    // DENIED half: a non-admin cannot touch a section that has no key of its own.
    for (const s of ['company_ring_time', 'company_calling_permissions', 'voicemail_pin', 'recording']) {
        ok(`non-admin saving ${s} is refused by role`, agentSaves(s) === 'refused-not-admin');
    }
    // ALLOWED half: the same non-admin reaches the section guard for a keyed section,
    // so an AGENT-parent custom role granted breaks.reasons.manage is NOT refused by name.
    for (const s of Object.keys(SECTION_KEYS)) {
        ok(`non-admin saving ${s} is left to the permission key`, agentSaves(s) === 'section-guard-decides',
            'A-9: two such custom roles exist today (0 users), and the Roles screen promises them this');
    }
    // CONTROL: an admin is never worse off.
    for (const s of ['company_ring_time', 'campaign_timers']) {
        ok(`CONTROL admin saving ${s} is not refused by role`, adminSaves(s) !== 'refused-not-admin');
    }
    // CONTROL: a missing or odd body is treated as "no section", so admin is required.
    ok('CONTROL empty body requires admin', adminUnlessSectionKeyed(false)({}) === 'refused-not-admin');
    ok('CONTROL unknown section requires admin', agentSaves('not_a_section') === 'refused-not-admin');

    /* ---------------------------------------------------------------
     * 4. Route wiring, asserted against the real router source.
     * --------------------------------------------------------------- */
    console.log('\n4. Route wiring in the real router source');
    const src = (f) => readFileSync(join(twin, `${f}.ts`), 'utf8');

    const didW = src('didWRoute');
    ok('didw /list now carries auth', /didRoute\.post\("\/list",\s*auth,/.test(didW));
    ok('didw /order now carries auth', /didRoute\.post\("\/order",\s*auth,/.test(didW));
    ok('didw /reservation/general now carries auth', /didRoute\.post\("\/reservation\/general",\s*auth,/.test(didW));
    ok('didw /reservation/quantity now carries auth', /didRoute\.post\("\/reservation\/quantity",\s*auth,/.test(didW));
    // CONTROL: a route that already had auth is untouched, so the regex is not matching everything.
    ok('CONTROL: didw /create-order still has auth', /didRoute\.post\("\/create-order",\s*auth,/.test(didW));
    // CONTROL: the sign-up catalogue routes are deliberately still open.
    ok('CONTROL: didw /country-list deliberately still open', /didRoute\.get\("\/country-list",\s*catchErrors/.test(didW));

    const plan = src('planRoute');
    ok('plan /list is public (no auth) and narrowed', /planRoute\.get\("\/list",\s*PublicPlanFields\(\),/.test(plan));
    ok('plan /list did NOT gain auth', !/planRoute\.get\("\/list",\s*auth/.test(plan));
    ok('CONTROL: plan /change/request still has auth', /planRoute\.post\("\/change\/request",\s*auth,/.test(plan));

    for (const [file, area] of [['didRoute', 'numbers'], ['contactRoute', 'contacts'], ['siteRoute', 'sites'], ['callQueueRoute', 'queues']]) {
        const text = src(file);
        ok(`${file}: mode comes from the switch, not a literal`, text.includes(`routeGuardMode("${area}")`));
        ok(`${file}: no hard-coded report literal left`, !/mode:\s*"report"\s*as const/.test(text));
    }
} catch (error) {
    failures += 1;
    console.error(`\nHARNESS ERROR: ${error.message}`);
} finally {
    rmSync(scratch, { recursive: true, force: true });
}

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures) {
    console.error(`api-guard-truth: ${failures} FAILED`);
    process.exit(1);
}
console.log('api-guard-truth: all guards proved as allowed/denied pairs');
