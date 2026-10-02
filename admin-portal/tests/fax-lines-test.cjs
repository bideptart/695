/* A fax line as the back office says it: its state, its licence, the pages it
 * has used of the pages it includes, and what the carrier says.
 *
 * Two rules are pinned here. A usage the server could not ask for is said in
 * words and is never a nought. And nothing about a fax document - no file, no
 * file name, no content - can pass through this module to the screen.
 */
const fs = require('fs');
const path = require('path');
const F = require('./bundle-source.cjs')('src/components/FaxLines/faxLines.ts');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

console.log('  --- pages used of pages included ---');
let m = F.usageMeter({ used: 120, remaining: 880, faxes: 20, charged_pages: 0, cost: 0 }, 1000);
t('well inside the allowance is ok', m.tone === 'ok' && m.percent === 12);
t('it says used of included', m.text === '120 of 1,000 included pages used');
t('with no warning', m.warning === null);
t('and how many faxes', m.detail === '20 faxes');
m = F.usageMeter({ used: 799, remaining: 201 }, 1000);
t('just under four fifths does not warn', m.tone === 'ok' && m.warning === null);
m = F.usageMeter({ used: 800, remaining: 200 }, 1000);
t('four fifths warns', m.tone === 'warn' && m.percent === 80);
t('in the tenant\'s own sentence', m.warning === '200 pages left this month before pages are charged.');
m = F.usageMeter({ used: 999, remaining: 1 }, 1000);
t('one page left is one page', m.warning === '1 page left this month before pages are charged.');
m = F.usageMeter({ used: 1000, remaining: 0, faxes: 166, charged_pages: 40, cost: 0.28 }, 1000);
t('nothing left is full', m.tone === 'full' && m.percent === 100);
t('and says pages are now charged', m.warning === 'All included pages are used. Further pages this month are charged per page.');
t('with what was charged beyond it', m.detail === '166 faxes · 40 pages beyond the allowance · $0.28');
m = F.usageMeter({ used: 1400, remaining: 0 }, 1000);
t('more used than included is still 100 per cent of the bar', m.percent === 100 && m.text === '1,000 of 1,000 included pages used');
m = F.usageMeter({ used: 300, remaining: 0 }, 1000);
t('the server\'s remaining decides, not the subtraction', m.tone === 'full');
m = F.usageMeter({ used: 300 }, 1000);
t('with no remaining sent it is what included less used leaves', m.tone === 'ok' && m.percent === 30);
t('the warning line is four fifths', F.ALLOWANCE_WARN_AT === 0.8);

console.log('  --- usage that could not be asked is not a nought ---');
m = F.usageMeter({ used: null, remaining: null, faxes: null, charged_pages: null, cost: null }, 1000);
t('it says could not be asked', m.text === 'Could not be asked' && m.tone === 'unknown');
t('it draws no bar', m.percent === null);
t('it does not say 0', !/\b0\b/.test(m.text) && !/^0 of/.test(m.text));
t('and explains itself', /not a count of nought/.test(m.detail));
t('an absent used is the same', F.usageMeter({}, 1000).tone === 'unknown');
t('an empty string is the same', F.usageMeter({ used: '' }, 1000).tone === 'unknown');
t('nonsense is the same', F.usageMeter({ used: 'n/a' }, 1000).tone === 'unknown');
t('false is not a zero', F.usageMeter({ used: false }, 1000).tone === 'unknown');
m = F.usageMeter({ used: 0, remaining: 1000, faxes: 0, charged_pages: 0, cost: 0 }, 1000);
t('control: a genuine zero IS printed', m.text === '0 of 1,000 included pages used' && m.percent === 0 && m.tone === 'ok');

console.log('  --- no allowance set ---');
m = F.usageMeter({ used: 12, faxes: 3, charged_pages: 12, cost: 0.084 }, null);
t('it says so in the tenant\'s words', m.text === F.NO_ALLOWANCE_TEXT && m.tone === 'none');
t('and draws no bar', m.percent === null);
t('what was charged is still said', m.detail === '3 faxes · 12 pages charged · $0.084');
t('0 included pages is no allowance', F.usageMeter({ used: 5 }, 0).tone === 'none');
/* As the server sends it: remaining is null when no allowance is set. */
m = F.usageMeter({ used: 40, remaining: null, faxes: 9, charged_pages: 40, cost: 0.28 }, null);
t('no allowance and a null remaining is still "no allowance", with what was charged', m.tone === 'none' && m.percent === null && m.detail === '9 faxes · 40 pages charged · $0.28');
m = F.usageMeter({ used: 12, charged_pages: 12, cost: null }, null);
t('a cost that was not sent is said to be missing', /cost not sent/.test(m.detail) && !/\$0/.test(m.detail));
t('a line may carry its own allowance', F.usageMeter({ used: 250, included_pages: 500 }, 1000).text === '250 of 500 included pages used');

console.log('  --- live, released and waiting, gone ---');
let s = F.lineStateWords({ state: 'live' });
t('live', s.kind === 'live' && s.words === 'Live' && s.detail === null);
s = F.lineStateWords({ state: 'released', released_at: '2026-09-21', release_on: '2026-10-21', days_left: 19 });
t('released says the days left the server sent', s.kind === 'released' && s.words === 'Released, waiting — 19 days left');
t('and when it goes back to the carrier', s.detail === 'released 21 Sep 2026 · given back to the carrier on 21 Oct 2026');
t('one day is one day', F.lineStateWords({ state: 'released', days_left: 1 }).words.endsWith('1 day left'));
s = F.lineStateWords({ state: 'released', released_at: '2026-09-02T10:00:00.000Z', release_on: '2026-10-02', days_left: 0 });
t('no days left is "due to go tonight", not "0 days left"', s.words === 'Released — due to go tonight' && !/0 days/.test(s.words) && s.dueTonight === true);
t('and says what happens tonight', s.detail === 'released 2 Sep 2026 · the nightly job gives it back to the carrier tonight');
t('a line with days left is not due tonight', F.lineStateWords({ state: 'released', days_left: 3 }).dueTonight === false && F.lineStateWords({ state: 'live' }).dueTonight === false);
s = F.lineStateWords({ state: 'released', days_left: null });
t('days left not sent is said, not worked out', /days left not sent/.test(s.words) && !/\d/.test(s.words));
t('and no date is invented', s.detail === 'can still be brought back by the company');
s = F.lineStateWords({ state: 'gone', released_at: '2026-08-21', release_on: '2026-09-20' });
t('gone', s.kind === 'gone' && s.words === 'Gone' && s.detail === 'released 21 Aug 2026 · given back to the carrier 20 Sep 2026');
t('gone with no dates still says where it went', F.lineStateWords({ state: 'gone' }).detail === 'given back to the carrier');
s = F.lineStateWords({ state: 'paused' });
t('a state nobody named is printed as sent', s.kind === 'unknown' && s.words.includes('paused'));
t('no state says so', F.lineStateWords({}).words === 'State not sent');
t('the state filter offers the three words', F.FAX_LINE_STATES.map((x) => x.value).join() === ',live,released,gone');

console.log('  --- the licence behind a line ---');
let l = F.licenceWords({ status: 'ACTIVE', unit_price: 12, ends_at: null });
t('price and status', l.words === '$12.00 · Active' && l.detail === null && l.tone === 'ok');
l = F.licenceWords({ status: 'CANCELLED', unit_price: '12.0000', ends_at: '2026-10-31' });
t('a cancelled one says when it ends', l.words === '$12.00 · Cancelled' && l.detail === 'ends on 31 Oct 2026' && l.tone === 'ending');
t('an ended one says when it ended', F.licenceWords({ status: 'ENDED', unit_price: 12, ends_at: '2026-08-31' }).detail === 'ended 31 Aug 2026');
l = F.licenceWords({ status: 'ACTIVE', unit_price: null, ends_at: null });
t('a price that is not set is not $0.00', l.words === 'Price not set · Active');
t('a genuine price of nothing is printed', F.licenceWords({ status: 'ACTIVE', unit_price: 0 }).words === '$0.00 · Active');
l = F.licenceWords(null);
t('no licence says so', l.words === 'No licence' && l.tone === 'none');
t('a live line with none: the company holds none for it', /holds no fax licence/.test(F.licenceWords(null, 'live').detail));
/* The server names a licence for a live line only. */
l = F.licenceWords(null, 'released');
t('a released line has none behind it now - not "the company holds none"', l.words === 'None now' && /live line only/.test(l.detail) && !/holds no/.test(l.detail));
t('nor has one that is gone', F.licenceWords(null, 'gone').words === 'None now');
t('the row hands its state to the licence', F.faxLineRow({ uuid: 'x', state: 'gone', licence: null }, 1000).licence.words === 'None now' && F.faxLineRow({ uuid: 'x', state: 'live', licence: null }, 1000).licence.words === 'No licence');

console.log('  --- one row, and the list ---');
const ANSWER = { success: true, data: { message: 'Success', result: {
  total: 63, page: 2, limit: 25, included_pages: 1000,
  rows: [
    { uuid: 'l-1', did_number: '16465552000', company_uuid: 'c-1', company_name: 'Okafor Freight', user_uuid: 'u-1', user_name: 'Amara Okafor', state: 'live', added_on: '2026-08-01', released_at: null, release_on: null, days_left: null, licence: { status: 'ACTIVE', unit_price: 12, ends_at: null }, used: 850, remaining: 150, faxes: 40, charged_pages: 0, cost: 0, carrier_id_known: true },
    { uuid: 'l-2', did_number: '+16465552001', company_uuid: 'c-1', company_name: 'Okafor Freight', user_uuid: null, user_name: null, state: 'released', added_on: '2026-08-02', released_at: '2026-09-21', release_on: '2026-10-21', days_left: 19, licence: null, used: null, remaining: null, faxes: null, charged_pages: null, cost: null, carrier_id_known: false },
  ] } } };
let list = F.readFaxLines(ANSWER);
t('the answer is read through its envelope', list && list.rows.length === 2 && list.total === 63 && list.page === 2 && list.limit === 25 && list.includedPages === 1000);
let r = list.rows[0];
t('the number carries its plus', r.number === '+16465552000' && list.rows[1].number === '+16465552001');
t('whose it is', r.person === 'Amara Okafor' && r.assigned === true);
t('a line nobody holds says Nobody', list.rows[1].person === 'Nobody' && list.rows[1].assigned === false);
t('when it was added', r.addedOn === '1 Aug 2026');
t('the meter is worked out against the list\'s allowance', r.usage.tone === 'warn' && r.usage.percent === 85);
t('the second line could not be asked', list.rows[1].usage.text === 'Could not be asked');
t('carrier id known is read', r.carrierIdKnown === true && list.rows[1].carrierIdKnown === false);
t('and is not claimed when it was not sent', F.faxLineRow({ uuid: 'x' }, 1000).carrierIdKnown === null);
t('the bare object is read too', F.readFaxLines({ total: 0, rows: [] }).rows.length === 0);
t('and the company-ops envelope', F.readFaxLines({ success: true, message: 'OK', data: { total: 1, rows: [{ uuid: 'z' }] } }).rows.length === 1);
t('an answer with no rows is not a list', F.readFaxLines({ data: { message: 'x' } }) === null && F.readFaxLines(undefined) === null);
t('no total sent is no total', F.readFaxLines({ rows: [] }).total === null);
t('no allowance sent is no allowance', F.readFaxLines({ rows: [] }).includedPages === null);

console.log('  --- an id is an opaque key ---');
const ODD_LINE = 'FAXLINE0-zzzz-4xyz-9QRS-uvwxyzGHIJKL';
const ODD_CO = 'calderv0-VETS-4xyz-9qrs-uvwxyzGHIJKL';
r = F.faxLineRow({ uuid: ODD_LINE, did_number: '16465550000', company_uuid: ODD_CO, company_name: 'Calder Valley Vets', state: 'live', used: 1 }, 1000);
t('a line id of GUID shape with letters outside hex is kept exactly', r.uuid === ODD_LINE && r.key === ODD_LINE);
t('and the company id', r.company.uuid === ODD_CO);
t('the company filter sends the id back exactly', F.faxLinesRequest({ companyUuid: ODD_CO, page: 1, limit: 25 }).company_uuid === ODD_CO);
t('and the filter\'s choices carry it exactly', F.companyChoices({ rows: [{ uuid: ODD_CO, name: 'Calder Valley Vets' }] })[0].value === ODD_CO);

console.log('  --- nothing of a fax document reaches the screen ---');
/* An answer that carried more than it should. Every field name a document
   could arrive under, on a row and at the top. */
const LEAKY = { total: 1, page: 1, limit: 25, included_pages: 1000, document_url: 'https://x/secret.pdf', rows: [{
  uuid: 'l-9', did_number: '16465559999', company_uuid: 'c-1', company_name: 'Okafor Freight', state: 'live', used: 1,
  file_name: 'payroll-october.pdf', media_url: '/api/media/direct/c-1/fax/payroll-october.pdf', document: 'JVBERi0xLjQ=', content: 'CONFIDENTIAL', to_number: '12025550000', subject: 'Payroll', last_fax: { file: 'x.pdf' },
}] };
const flat = JSON.stringify(F.readFaxLines(LEAKY));
t('no file name', !/payroll-october/.test(flat));
t('no address of a file', !/media\/direct|secret\.pdf|x\.pdf/.test(flat));
t('no content', !/CONFIDENTIAL|JVBERi0/.test(flat));
t('no subject or recipient', !/Payroll|12025550000/.test(flat));
t('control: what should be there is', /16465559999/.test(flat) && /Okafor Freight/.test(flat));
/* And the source itself never names such a field to read. */
const source = fs.readFileSync(path.join(__dirname, '..', 'src/components/FaxLines/faxLines.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
t('the reader names no document field', !/row\.(file|file_name|filename|document|media|media_url|content|pages_file|url)\b/.test(source));
const routes = fs.readFileSync(path.join(__dirname, '..', 'src/components/FaxLines/route.ts'), 'utf8');
t('the screen asks only the list, the carrier and the company list', (routes.match(/URL:/g) || []).length === 3 && !/media|download|document/.test(routes.replace(/\/\*[\s\S]*?\*\//g, '')));
t('and has no assign, reassign or release route', !/assign|release|delete/i.test(routes.replace(/\/\*[\s\S]*?\*\//g, '')));

console.log('  --- what the list is asked for ---');
let q = F.faxLinesRequest({ page: 1, limit: 25 });
t('no filter sends only the page', Object.keys(q).join() === 'page,limit');
q = F.faxLinesRequest({ companyUuid: 'c-1', state: 'released', search: ' 6465 ', page: 2, limit: 50 });
t('filters go under the names the server reads', q.company_uuid === 'c-1' && q.state === 'released' && q.search === '6465' && q.page === 2 && q.limit === 50);
q = F.faxLinesRequest({ companyUuid: '', state: '', search: '   ', page: 1, limit: 25 });
t('empty filters are left out', !('company_uuid' in q) && !('state' in q) && !('search' in q));

console.log('  --- what the carrier says ---');
let c = F.carrierWords({ success: true, data: { message: 'ok', result: { listed: true, status: 'active', application: 'Fax application 695' } } });
t('listed', c.listed === true && c.headline === 'The carrier lists this number');
t('with its status and application', c.lines.join('|') === 'Status: active|Application: Fax application 695');
c = F.carrierWords({ listed: true, status: null, application: null });
t('a status the carrier did not give is said', c.lines.join('|') === 'Status: not given|Application: none named');
c = F.carrierWords({ listed: false, status: null, application: null });
t('not listed', c.listed === false && c.headline === 'The carrier does not list this number' && c.lines.length === 0);
c = F.carrierWords({ status: 'active' });
t('an answer that does not say listed does not claim it', c.listed === null && /without saying/.test(c.headline));
t('no answer is no answer', F.carrierWords({ data: { message: 'x' } }) === null && F.carrierWords(null) === null);

console.log('  --- the company filter ---');
let ch = F.companyChoices({ success: true, data: { message: 'ok', result: { rows: [{ uuid: 'b', name: 'Zed' }, { uuid: 'a', name: 'Alpha' }, { name: 'no id' }, { uuid: 'c' }], count: 4 } } });
t('companies by name, those without an id left out', ch.map((x) => x.label).join() === 'Alpha,c,Zed');
t('no list is no choices', F.companyChoices(null).length === 0);

console.log('  --- in step with the tenant\'s Billing ---');
const tenant = path.join(__dirname, '..', '..', 'src', 'lib', 'fax-billing.ts');
if (fs.existsSync(tenant)) {
  const text = fs.readFileSync(tenant, 'utf8');
  const at = /ALLOWANCE_WARN_AT\s*=\s*([0-9.]+)/.exec(text);
  t('the warning line is the tenant\'s', at && Number(at[1]) === F.ALLOWANCE_WARN_AT);
  t('the no-allowance sentence is the tenant\'s', text.includes(F.NO_ALLOWANCE_TEXT.replace('—', '\\u2014')) || text.includes(F.NO_ALLOWANCE_TEXT));
  t('the full sentence is the tenant\'s', text.includes('All included pages are used. Further pages this month are charged per page.'));
  t('the warning sentence is the tenant\'s', text.includes('left this month before pages are charged.'));
} else {
  console.log('    SKIP  the customer portal\'s source is not beside this one; its wording was not compared');
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
