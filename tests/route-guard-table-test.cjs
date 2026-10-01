#!/usr/bin/env node
/* The table in the status document must be the one the facts generate.
 *
 * Defect A-1: the first table was built by a line-level grep, which read the
 * `mode:"report"` belonging to ScopeListFilter on userRoute.js:38 as if it
 * belonged to RequirePermission, and recorded the busiest route on the box as
 * "cannot refuse anyone" when it enforces. The facts are now parsed at argument
 * level into live-dist-routes.json and the table is rendered from them, so the
 * document can no longer drift from the measurement.
 */
const { readFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { renderTable, loadFacts, BEGIN, END } = require('./route-guard-table.cjs');

const root = resolve(__dirname, '..');
const DOC = join(root, 'docs/PERMISSION-ENFORCEMENT-STATUS-2026-09-21.md');

let failures = 0;
let checks = 0;
const ok = (name, cond, detail) => {
    checks += 1;
    if (cond) console.log(`  PASS  ${name}`);
    else { failures += 1; console.log(`  FAIL  ${name}${detail ? ` -- ${detail}` : ''}`); }
};

try {
    const facts = loadFacts();
    const doc = readFileSync(DOC, 'utf8');

    console.log('\n1. The document carries the generated table');
    const a = doc.indexOf(BEGIN);
    const b = doc.indexOf(END);
    ok('BEGIN marker present', a !== -1);
    ok('END marker present', b !== -1);
    ok('markers in order', a !== -1 && b > a);

    if (a !== -1 && b > a) {
        const inDoc = doc.slice(a, b + END.length).trim();
        const generated = renderTable(facts).trim();
        ok('the committed table equals the generated table', inDoc === generated,
            'regenerate it: node -e "..." > table, or re-run the parser');
        if (inDoc !== generated) {
            const dl = inDoc.split('\n');
            const gl = generated.split('\n');
            for (let i = 0; i < Math.max(dl.length, gl.length); i += 1) {
                if (dl[i] !== gl[i]) {
                    console.log(`        first difference at line ${i + 1}`);
                    console.log(`        doc: ${dl[i]}`);
                    console.log(`        gen: ${gl[i]}`);
                    break;
                }
            }
        }
    }

    console.log('\n2. The facts are internally consistent');
    const rows = facts.rows;
    ok('row count matches the header count', rows.length === facts._counts.rows,
        `${rows.length} vs ${facts._counts.rows}`);
    ok('report + enforce = rows',
        facts._counts.report + facts._counts.enforce === facts._counts.rows);
    ok('every row has at least one key', rows.every((r) => r.keys && r.keys.length));
    ok('every row has a mounted prefix', rows.every((r) => !r.prefix.includes('not mounted')));

    console.log('\n3. Defect A-1 specifically');
    const userList = rows.find((r) => r.path === '/list' && r.file === 'userRoute.js');
    ok('POST /api/user/list is in the table', !!userList);
    ok('POST /api/user/list is recorded as ENFORCE, not report',
        userList && userList.mode === 'enforce',
        'this is the route the line-grep got wrong; it is the busiest on the box');
    ok('the line-grep trap is recorded in the facts',
        (facts._line_grep_traps || []).some((t) => t.includes('userRoute.js')));

    console.log('\n4. Defect A-4 - TenantRouter is covered');
    const tenant = rows.filter((r) => r.file.includes('TenantRouter'));
    ok('TenantRouter rows present', tenant.length > 0, `got ${tenant.length}`);
    ok('tenantReportSchedules is covered',
        rows.some((r) => r.file.includes('tenantReportSchedules')));
    ok('reports.action.call appears in the table',
        rows.some((r) => r.keys.includes('reports.action.call')));
    ok('tenantUserTemplate bare-identifier key resolved',
        rows.some((r) => r.file.includes('tenantUserTemplate')
            && r.keys.includes('phone_system_action.action.edit')),
        'the key is a const identifier, not a literal');

    console.log('\n5. Controls - the checker can tell a wrong table from a right one');
    const mutated = { ...facts, rows: facts.rows.map((r, i) => (i === 0 ? { ...r, mode: 'report' } : r)) };
    ok('CONTROL a mutated fact set renders a different table',
        renderTable(mutated) !== renderTable(facts));
    ok('CONTROL rendering is stable across two calls',
        renderTable(facts) === renderTable(facts));
} catch (error) {
    failures += 1;
    console.error(`\nHARNESS ERROR: ${error.message}`);
}

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures) {
    console.error(`route-guard-table: ${failures} FAILED`);
    process.exit(1);
}
console.log('route-guard-table: the document matches the measurement');
