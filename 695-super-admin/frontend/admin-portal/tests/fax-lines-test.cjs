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
t('the pages used and what was charged are still said', m.detail === '12 pages used · 3 faxes · 12 pages charged · $0.084');
t('0 included pages is no allowance', F.usageMeter({ used: 5 }, 0).tone === 'none');
/* As the server sends it: remaining is null when no allowance is set. */
m = F.usageMeter({ used: 40, remaining: null, faxes: 9, charged_pages: 40, cost: 0.28 }, null);
t('no allowance and a null remaining is still "no allowance", with what was charged', m.tone === 'none' && m.percent === null && m.detail === '40 pages used · 9 faxes · 40 pages charged · $0.28');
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

console.log('  --- "could not be read" is not "none" ---');
/* The server keeps its nulls and names, in `unread`, the ones it could not read. */
let r;
l = F.licenceWords(null, 'live', true);
t('a licence that could not be read says so', l.words === 'Could not be read' && l.tone === 'unread');
t('not "No licence"', l.words !== 'No licence' && /not the same as none/.test(l.detail));
r = F.faxLineRow({ uuid: 'l', state: 'live', licence: null, used: 5, unread: ['licence'] }, 1000);
t('the row reads its own unread list for the licence', r.licence.words === 'Could not be read');
r = F.faxLineRow({ uuid: 'l', state: 'live', licence: null, used: 5 }, 1000);
t('without the list a null licence is "No licence", as before', r.licence.words === 'No licence');
r = F.faxLineRow({ uuid: 'l', state: 'live', licence: null, used: 5, unread: [] }, 1000);
t('an empty list names nothing', r.licence.words === 'No licence');
r = F.faxLineRow({ uuid: 'l', state: 'live', licence: { status: 'ACTIVE', unit_price: 12, ends_at: null }, used: 5, unread: ['licence'] }, 1000);
t('a licence that WAS sent is shown, whatever the list says', r.licence.words === '$12.00 · Active');
m = F.usageMeter({ used: null, unread: ['usage'] }, 1000);
t('usage that could not be read says so', m.text === 'Could not be read' && m.percent === null && /not a count of nought/.test(m.detail));
m = F.usageMeter({ used: null }, 1000);
t('without the list null usage is "Could not be asked", as before', m.text === 'Could not be asked');

let unreadList = F.readFaxLines({ total: 2, page: 1, limit: 25, included_pages: null, unread: ['included_pages'], rows: [
  { uuid: 'a', did_number: '16465550001', state: 'live', used: 340, remaining: null, faxes: 12, charged_pages: 0, cost: 0 },
  { uuid: 'b', did_number: '16465550002', state: 'live', used: null, remaining: null, faxes: null, charged_pages: null, cost: null },
] });
t('the list says its allowance could not be read', unreadList.includedPages === null && unreadList.includedUnread === true);
t('the sentence under the table says so', F.includedPagesWords(unreadList) === F.INCLUDED_NOT_READ_TEXT && /could not be read/.test(F.INCLUDED_NOT_READ_TEXT));
t('not "No allowance set"', F.includedPagesWords(unreadList) !== F.NO_ALLOWANCE_TEXT);
m = unreadList.rows[0].usage;
t('a line\'s meter says the allowance could not be read', m.text === 'Allowance could not be read' && m.text !== F.NO_ALLOWANCE_TEXT && m.percent === null);
t('and still says the pages it knows were used', m.detail === '340 pages used · 12 faxes');
t('a line whose usage is unknown still says that', unreadList.rows[1].usage.text === 'Could not be asked');
let asNow = F.readFaxLines({ total: 1, page: 1, limit: 25, included_pages: null, rows: [{ uuid: 'a', state: 'live', used: 340, charged_pages: 340, cost: 2.38 }] });
t('without the list a null allowance is "No allowance set", as before', asNow.includedUnread === false && F.includedPagesWords(asNow) === F.NO_ALLOWANCE_TEXT && asNow.rows[0].usage.text === F.NO_ALLOWANCE_TEXT);
asNow = F.readFaxLines({ total: 0, page: 1, limit: 25, included_pages: 1000, unread: ['included_pages'], rows: [] });
t('an allowance that WAS sent is shown, whatever the list says', asNow.includedUnread === false && /1,000 pages a month/.test(F.includedPagesWords(asNow)));
t('a list that is not a list of names is no list', F.readFaxLines({ included_pages: null, unread: 'included_pages', rows: [] }).includedUnread === false);

console.log('  --- a licence the plan includes ---');
l = F.licenceWords({ status: 'ACTIVE', unit_price: 12, ends_at: null, included: true }, 'live');
t('it says included with the plan, no charge', l.words === 'Included with the plan — no charge' && l.words === F.LICENCE_INCLUDED_TEXT);
t('the stored price is not printed as the price charged', !/\$/.test(l.words));
t('it is a note beside it, said to be not charged', l.detail === 'Active · list price $12.00, not charged');
l = F.licenceWords({ status: 'CANCELLED', unit_price: 12, ends_at: '2026-10-31', included: true }, 'live');
t('with when it ends', l.detail === 'Cancelled · ends on 31 Oct 2026 · list price $12.00, not charged' && l.tone === 'ending');
l = F.licenceWords({ status: 'ACTIVE', unit_price: null, included: true }, 'live');
t('and no price note when no price is stored', l.words === F.LICENCE_INCLUDED_TEXT && l.detail === 'Active');
l = F.licenceWords({ status: 'ACTIVE', unit_price: 12, ends_at: null, included: false }, 'live');
t('one that is not included shows its price, as before', l.words === '$12.00 · Active');
t('and so does one that does not say', F.licenceWords({ status: 'ACTIVE', unit_price: 12 }, 'live').words === '$12.00 · Active');
t('included sent as anything but true is not included', F.licenceWords({ status: 'ACTIVE', unit_price: 12, included: 'true' }, 'live').words === '$12.00 · Active');

console.log('  --- a released line\'s usage is up to its release ---');
m = F.usageMeter({ state: 'released', used: 120, remaining: 880, faxes: 20, charged_pages: 0, cost: 0 }, 1000);
t('the figure is labelled', m.text === '120 of 1,000 included pages used' && m.detail === 'up to its release · 20 faxes');
m = F.usageMeter({ state: 'gone', used: 1000, remaining: 0, faxes: 166, charged_pages: 40, cost: 0.28 }, 1000);
t('a gone line too, with what was charged', m.detail === 'up to its release · 166 faxes · 40 pages beyond the allowance · $0.28' && m.tone === 'full');
t('and is not warned about pages still to send - it sends none', m.warning === null);
m = F.usageMeter({ state: 'released', used: 900, remaining: 100 }, 1000);
t('nor told how many are left before pages are charged', m.warning === null && m.detail === 'up to its release');
m = F.usageMeter({ state: 'released', used: 12, charged_pages: 12, cost: 0.084 }, null);
t('with no allowance it is labelled too', m.text === F.NO_ALLOWANCE_TEXT && m.detail === 'up to its release · 12 pages used · 12 pages charged · $0.084');
m = F.usageMeter({ state: 'live', used: 900, remaining: 100, faxes: 3 }, 1000);
t('a live line is not labelled, and is warned as before', m.detail === '3 faxes' && /100 pages left/.test(m.warning));
t('a row with no state is not labelled', F.usageMeter({ used: 10, faxes: 1 }, 1000).detail === '1 fax');
t('days_left 0 still reads "due to go tonight"', F.lineStateWords({ state: 'released', days_left: 0 }).words === 'Released — due to go tonight');

console.log('  --- the whole of a line in sight: how the list is laid out ---');
/* By the width of the list's own box. At 1280 the box is about 952 px, at 1366 about 1038: five folded columns, nothing off the right edge. */
t('a laptop\'s box gets the folded table', F.faxLayoutFor(952) === 'folded' && F.faxLayoutFor(1038) === 'folded' && F.faxLayoutFor(1120) === 'folded');
t('eight columns only where all eight fit', F.faxLayoutFor(1600) === 'full' && F.faxLayoutFor(1583) === 'folded' && F.faxLayoutFor(F.FAX_FULL_FROM) === 'full');
t('a card for each line when the box is narrower than the folded table', F.faxLayoutFor(704) === 'cards' && F.faxLayoutFor(338) === 'cards' && F.faxLayoutFor(F.FAX_FOLDED_FROM - 1) === 'cards' && F.faxLayoutFor(F.FAX_FOLDED_FROM) === 'folded');
t('before the box is measured it is the folded table', F.faxLayoutFor(null) === 'folded' && F.faxLayoutFor(NaN) === 'folded');
{
  /* The table layouts' columns add up to no more than the box they are chosen for, so no column is cut off. */
  const panel = fs.readFileSync(path.join(__dirname, '..', 'src/components/FaxLines/FaxLinesPanel.tsx'), 'utf8');
  const widthsOf = (name) => {
    const from = panel.indexOf(`const ${name} = `);
    const body = panel.slice(from, panel.indexOf('\n];', from));
    const out = {};
    body.replace(/key: "(\w+)",[\s\S]*?width: (\d+)/g, (_, key, width) => { out[key] = Number(width); return ''; });
    return out;
  };
  const sum = (widths, without) => Object.keys(widths).filter((k) => k !== without).reduce((a, k) => a + widths[k], 0);
  const full = widthsOf('fullColumns');
  const folded = widthsOf('foldedColumns');
  t('the full table has eight columns', Object.keys(full).length === 8);
  t('and fits the box it is chosen for', sum(full) <= F.FAX_FULL_FROM - 2);
  /* Who first since 22-stock-fax: the company (and whose line it is) leads, then the number. */
  t('the folded table shows five columns with every company\'s lines', Object.keys(folded).filter((k) => k !== 'person').join() === 'company,number,usage,state,carrier');
  t('and fits the box it is chosen for', sum(folded, 'person') <= F.FAX_FOLDED_FROM - 2);
  t('on a company\'s own page whose line it is takes the company\'s place, and it fits too', sum(folded, 'company') <= F.FAX_FOLDED_FROM - 2);
  t('its last two columns are the state and the carrier', Object.keys(folded).slice(-2).join() === 'state,carrier');
}
s = F.lineStateWords({ state: 'released', released_at: '2026-09-21', release_on: '2026-10-21', days_left: 19 });
t('a narrow column says the state in fewer words', s.brief === 'Released · 19 days left' && s.words === 'Released, waiting — 19 days left');
t('due tonight stays due tonight', F.lineStateWords({ state: 'released', days_left: 0 }).brief === 'Released · due tonight');
t('days left not sent is still said', F.lineStateWords({ state: 'released' }).brief === 'Released · days left not sent');
t('live and gone are one word either way', F.lineStateWords({ state: 'live' }).brief === 'Live' && F.lineStateWords({ state: 'gone' }).brief === 'Gone');
t('the carrier\'s answer in a word', F.carrierWords({ listed: true, status: 'active', application: null }).brief === 'Listed' && F.carrierWords({ listed: false }).brief === 'Not listed' && F.carrierWords({ status: 'active' }).brief === 'Answered');
let u;
r = F.faxLineRow({ uuid: 'l', state: 'live', licence: { status: 'ACTIVE', unit_price: 12 }, used: 120, remaining: 880, faxes: 20 }, 1000);
u = F.underTheMeter(r);
t('under the meter of the folded table: the licence, then what else was counted', u.licence === '$12.00 · Active' && u.rest === '20 faxes' && u.alert === null);
t('a running licence is not coloured', u.alert === null && r.licence.tone === 'ok' && r.licence.alert === null);
r = F.faxLineRow({ uuid: 'l', state: 'live', licence: { status: 'ACTIVE', unit_price: 12, included: true }, used: null }, 1000);
u = F.underTheMeter(r);
t('with usage unknown it is the licence alone', u.licence === F.LICENCE_INCLUDED_TEXT && u.rest === null);
r = F.faxLineRow({ uuid: 'l', state: 'released', licence: null, used: 5, remaining: 995, faxes: 1 }, 1000);
u = F.underTheMeter(r);
t('a released line: no licence now, up to its release', u.licence === 'No licence now' && u.rest === 'up to its release · 1 fax' && u.alert === null);
t('a licence that could not be read is named as the licence on that line', F.underTheMeter(F.faxLineRow({ uuid: 'l', state: 'live', licence: null, unread: ['licence'], used: 1 }, 1000)).licence === 'Licence could not be read');

console.log('  --- a cancelled or ending licence is not missed on a laptop ---');
/* The defect: the folded line printed only the licence's first words - "Included with the plan — no charge",
   "$7.25 · Cancelled" - so that it was cancelled (for an included one) and the day it ends were nowhere on the
   line and not in its tooltip. The eight columns and the card said both. */
r = F.faxLineRow({ uuid: 'l', state: 'live', licence: { status: 'CANCELLED', unit_price: 7.25, ends_at: '2026-10-20', included: true }, used: 120, remaining: 0, faxes: 22, charged_pages: 11, cost: 0.66 }, 120);
u = F.underTheMeter(r);
t('an included licence that is cancelled says so on the line, and when it ends', u.licence === 'Cancelled, ends 20 Oct 2026 · included');
t('the alert comes first, so it is what stays if the line is cut', /^Cancelled, ends 20 Oct 2026/.test(u.licence));
t('it is coloured as ending', u.alert === 'ending' && r.licence.tone === 'ending' && r.licence.alert === 'Cancelled, ends 20 Oct 2026');
t('the tooltip has the whole of it', u.title === 'Licence: Included with the plan — no charge — Cancelled · ends on 20 Oct 2026 · list price $7.25, not charged');
t('and what was charged is on the first line', r.usage.line === '120 of 120 pages · 11 charged · $0.66');
t('the eight columns and the card still say it in full', r.licence.words === F.LICENCE_INCLUDED_TEXT && /Cancelled/.test(r.licence.detail) && /ends on 20 Oct 2026/.test(r.licence.detail));
r = F.faxLineRow({ uuid: 'l', state: 'live', licence: { status: 'CANCELLED', unit_price: 7.25, ends_at: '2026-10-20', included: false }, used: 5, remaining: 115 }, 120);
u = F.underTheMeter(r);
t('a paid one that is cancelled: when it ends, then its price', u.licence === 'Cancelled, ends 20 Oct 2026 · $7.25' && u.alert === 'ending');
t('and its tooltip', u.title === 'Licence: $7.25 · Cancelled — ends on 20 Oct 2026');
l = F.licenceWords({ status: 'CANCELLED', unit_price: 7.25, ends_at: null }, 'live');
t('cancelled with no end date sent says that', l.alert === 'Cancelled, end date not sent' && l.brief === 'Cancelled, end date not sent · $7.25' && l.tone === 'ending');
l = F.licenceWords({ status: 'ACTIVE', unit_price: 7.25, ends_at: '2026-10-20' }, 'live');
t('an active one with a day it ends on is ending too', l.alert === 'Ends 20 Oct 2026' && l.tone === 'ending' && l.brief === 'Ends 20 Oct 2026 · $7.25');
l = F.licenceWords({ status: 'ENDED', unit_price: 7.25, ends_at: '2026-08-31' }, 'live');
t('one that has ended is ended, not ending', l.alert === 'Ended 31 Aug 2026' && l.tone === 'ended' && l.brief === 'Ended 31 Aug 2026 · $7.25');
t('with no date', F.licenceWords({ status: 'ENDED', unit_price: 7.25 }, 'live').alert === 'Ended');
l = F.licenceWords({ status: 'CANCELLED', unit_price: null, ends_at: '2026-10-20' }, 'live');
t('a price that is not set is said on that line too', l.brief === 'Cancelled, ends 20 Oct 2026 · price not set');
t('no licence, none now and unread carry no alert', [F.licenceWords(null, 'live'), F.licenceWords(null, 'gone'), F.licenceWords(null, 'live', true)].every((x) => x.alert === null));
{
  const meter = fs.readFileSync(path.join(__dirname, '..', 'src/components/FaxLines/UsageMeter.tsx'), 'utf8');
  const panel = fs.readFileSync(path.join(__dirname, '..', 'src/components/FaxLines/FaxLinesPanel.tsx'), 'utf8');
  t('the folded line draws the alert as a coloured pill', /under\.alert \? \(/.test(meter) && /<Pill tone=\{ALERT_TONE\[under\.alert\]\}/.test(meter) && /ending: "amber", ended: "red"/.test(meter));
  t('and puts the whole licence in the tooltip', /under\?\.title/.test(meter));
  t('the eight columns and the card colour it too', (panel.match(/LICENCE_ALERT_TONE\[/g) || []).length >= 3);
}

console.log('  --- a line with no bar prints its pages ---');
/* With the allowance not set, or not read, there is no meter to read the pages from: on a laptop they were in the tooltip only. */
m = F.usageMeter({ state: 'live', used: 37, remaining: null, faxes: 9, charged_pages: 0, cost: 0 }, { includedPages: null, includedUnread: true });
t('allowance unread: the pages used are printed', m.figures === '37 pages used' && m.line === 'Allowance could not be read');
m = F.usageMeter({ state: 'live', used: 37, remaining: null, faxes: 9, charged_pages: 11, cost: 0.66 }, { includedPages: null, includedUnread: true });
t('with what was charged and its cost', m.figures === '37 pages used · 11 charged · $0.66');
m = F.usageMeter({ state: 'live', used: 40, remaining: null, faxes: 9, charged_pages: 40, cost: 0.28 }, null);
t('no allowance set: the same', m.figures === '40 pages used · 40 charged · $0.28' && m.line === F.NO_ALLOWANCE_TEXT);
m = F.usageMeter({ state: 'live', used: 40, remaining: null, charged_pages: 40, cost: null }, null);
t('a cost the server did not send is said to be missing, not left off', m.figures === '40 pages used · 40 charged · cost not sent');
m = F.usageMeter({ state: 'live', used: 1, remaining: null, charged_pages: 0 }, null);
t('one page is one page', m.figures === '1 page used');
m = F.usageMeter({ used: null }, null);
t('usage that is not known prints no figure', m.figures === null && m.line === 'Pages could not be asked' && m.text === 'Could not be asked');
t('in the folded cell it is named as the pages - the licence may be unread there too', F.usageMeter({ used: null, unread: ['usage'] }, 1000).line === 'Pages could not be read');
m = F.usageMeter({ used: 37, remaining: 83, faxes: 9, charged_pages: 0, cost: 0 }, 120);
t('with a bar the first line is the usual one and nothing more is printed', m.figures === null && m.line === '37 of 120 included pages used' && m.line === m.text);
m = F.usageMeter({ used: 120, remaining: 0, faxes: 22, charged_pages: 11, cost: 0.66 }, 120);
t('with a bar and pages charged beyond it, the first line says what was charged', m.line === '120 of 120 pages · 11 charged · $0.66' && m.text === '120 of 120 included pages used');
r = F.faxLineRow({ uuid: 'l', state: 'live', licence: { status: 'ACTIVE', unit_price: 12 }, used: 37, remaining: null, faxes: 9, charged_pages: 0 }, { includedPages: null, includedUnread: true });
t('and under it the licence stands alone, not cut by figures', F.underTheMeter(r).rest === null && F.underTheMeter(r).licence === '$12.00 · Active');

console.log('  --- one row, and the list ---');
const ANSWER = { success: true, data: { message: 'Success', result: {
  total: 63, page: 2, limit: 25, included_pages: 1000,
  rows: [
    { uuid: 'l-1', did_number: '16465552000', company_uuid: 'c-1', company_name: 'Okafor Freight', user_uuid: 'u-1', user_name: 'Amara Okafor', state: 'live', added_on: '2026-08-01', released_at: null, release_on: null, days_left: null, licence: { status: 'ACTIVE', unit_price: 12, ends_at: null }, used: 850, remaining: 150, faxes: 40, charged_pages: 0, cost: 0, carrier_id_known: true },
    { uuid: 'l-2', did_number: '+16465552001', company_uuid: 'c-1', company_name: 'Okafor Freight', user_uuid: null, user_name: null, state: 'released', added_on: '2026-08-02', released_at: '2026-09-21', release_on: '2026-10-21', days_left: 19, licence: null, used: null, remaining: null, faxes: null, charged_pages: null, cost: null, carrier_id_known: false },
  ] } } };
let list = F.readFaxLines(ANSWER);
t('the answer is read through its envelope', list && list.rows.length === 2 && list.total === 63 && list.page === 2 && list.limit === 25 && list.includedPages === 1000);
r = list.rows[0];
t('the number carries its plus', r.number === '+16465552000' && list.rows[1].number === '+16465552001');
t('whose it is', r.person === 'Amara Okafor' && r.assigned === true);
t('a line nobody holds says Nobody', list.rows[1].person === 'Nobody' && list.rows[1].assigned === false);
t('when it was added', r.addedOn === '1 Aug 2026');
t('the meter is worked out against the list\'s allowance', r.usage.tone === 'warn' && r.usage.percent === 85);
t('the second line could not be asked', list.rows[1].usage.text === 'Could not be asked');
t('carrier id known is read', r.carrierIdKnown === true && list.rows[1].carrierIdKnown === false);
t('and is not claimed when it was not sent', F.faxLineRow({ uuid: 'x' }, 1000).carrierIdKnown === null);
/* The server asks the carrier about a line by its NUMBER: a line with no carrier id can still be asked about. */
t('no carrier id is a note, not a reason the carrier cannot be asked', F.CARRIER_ID_NOT_KNOWN === 'No carrier id on record' && !/cannot be asked/.test(F.CARRIER_ID_NOT_KNOWN));
{
  const panel = fs.readFileSync(path.join(__dirname, '..', 'src/components/FaxLines/FaxLinesPanel.tsx'), 'utf8');
  const cell = panel.slice(panel.indexOf('const CarrierCell'), panel.indexOf('CarrierCell.displayName'));
  const beforeButton = cell.slice(0, cell.indexOf('Ask the carrier'));
  t('the Ask the carrier button is not behind the carrier id', cell.includes('Ask the carrier') && !/carrierIdKnown === false\) \{\s*return/.test(beforeButton) && !/if \(row\.carrierIdKnown/.test(beforeButton));
  t('and the note sits beside it', /carrierIdKnown === false \? \(/.test(cell) && cell.indexOf('CARRIER_ID_NOT_KNOWN') > cell.indexOf('Ask the carrier'));
}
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
t('and the row hands that exact id on as the company to narrow to', F.companyPinOf(r).uuid === ODD_CO && F.companyPinOf(r).name === 'Calder Valley Vets');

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
t('the screen asks only the list and the carrier', (routes.match(/URL:/g) || []).length === 2 && !/media|download|document/.test(routes.replace(/\/\*[\s\S]*?\*\//g, '')));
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

console.log('  --- one company\'s lines, without the company list ---');
/* admin/company/list answers with far more than names for every company on
   the platform. This screen does not ask it: a row of the fax lines answer
   names its company, and narrowing to it sends that id back to the same list. */
{
  const dir = path.join(__dirname, '..', 'src/components/FaxLines');
  const all = fs.readdirSync(dir).filter((f) => /\.(ts|tsx)$/.test(f)).map((f) => fs.readFileSync(path.join(dir, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, ''));
  t('the screen\'s source was found', all.length >= 5);
  t('no file of the screen names admin/company/list', !all.some((text) => /company\/list/.test(text)));
  t('nor any admin route but the two fax ones', all.every((text) => (text.match(/["\'`]admin\/[^"\'`]*/g) || []).every((url) => /^.admin\/fax\/lines(\/carrier)?$/.test(url))));
  t('control: the check finds the route when it is there', /company\/list/.test('URL: "admin/company/list"'));
  t('the reader no longer makes choices from a company list', typeof F.companyChoices === 'undefined');
}
let pin = F.companyPinOf(F.faxLineRow({ uuid: 'l-1', company_uuid: 'c-1', company_name: 'Okafor Freight' }, 1000));
t('a row names the company it can be narrowed to', pin.uuid === 'c-1' && pin.name === 'Okafor Freight');
t('and that is what the list is asked for again', F.faxLinesRequest({ companyUuid: pin.uuid, page: 1, limit: 25 }).company_uuid === 'c-1');
t('a row that does not carry its company\'s id offers nothing to narrow to', F.companyPinOf(F.faxLineRow({ uuid: 'l-2', company_name: 'No Id Ltd' }, 1000)) === null);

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
