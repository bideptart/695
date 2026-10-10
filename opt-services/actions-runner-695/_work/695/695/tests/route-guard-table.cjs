/* Renders the route x guard x mode table from the committed live-dist facts.
 *
 * Shared by the generator and by the test that asserts the committed document
 * still matches. One renderer, so the two can never drift.
 */
const { readFileSync } = require('node:fs');
const { join, resolve } = require('node:path');

const ROOT = resolve(__dirname, '..');
const FACTS = join(ROOT, 'backend-patches/default-api/api-guard-truth/live-dist-routes.json');

// Keys whose shape is absent from role_features/custom_roles and present only in
// roles.permission. The guard tolerates both shapes; this is a note, not a fault.
const OLD_SHAPE = [
    'virtual_numbers.access.VIRTUAL_NUMBER.action',
    'phone_system_action.access.QUEUE.action',
];

const BEGIN = '<!-- BEGIN ROUTE-GUARD-TABLE (generated; do not edit by hand) -->';
const END = '<!-- END ROUTE-GUARD-TABLE -->';

const renderTable = (facts) => {
    const rows = [...facts.rows].sort((a, b) =>
        a.file.localeCompare(b.file) || a.path.localeCompare(b.path) || a.method.localeCompare(b.method));

    const out = [];
    out.push(BEGIN);
    out.push('');
    out.push(`Rows: **${facts._counts.rows}** route x guard pairs — **${facts._counts.report}** report, ` +
             `**${facts._counts.enforce}** enforce — across **${facts._counts.files}** mounted router files.`);
    out.push('');
    out.push('| Router | Method | Route | auth | admin | Permission key | Mode today | Refuses today? |');
    out.push('|---|---|---|---|---|---|---|---|');
    for (const r of rows) {
        const keys = r.keys.map((k) => {
            const old = OLD_SHAPE.some((p) => k.startsWith(p));
            return '`' + k.replace(/\|/g, 'or') + '`' + (old ? ' *(old shape; tolerated)*' : '');
        }).join(' / ');
        const shared = r.shared_guard ? ' *(shared guard)*' : '';
        out.push(
            `| \`${r.file}\` | ${r.method} | \`${r.prefix}${r.path}\` | ` +
            `${r.auth ? 'yes' : '**NO**'} | ${r.admin ? 'yes' : '-'} | ${keys}${shared} | ` +
            `${r.mode} | ${r.mode === 'report' ? 'no - logs only' : 'YES'} |`);
    }
    out.push('');
    out.push(END);
    return out.join('\n');
};

const loadFacts = () => JSON.parse(readFileSync(FACTS, 'utf8'));

module.exports = { renderTable, loadFacts, BEGIN, END, FACTS };
