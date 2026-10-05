/* Builds the fax test-run page from cases.mjs, page.css and page.js into ONE
 * self-contained HTML file.
 *
 *   node scripts/fax-test-run/build.mjs            # writes the page the portal serves
 *   node scripts/fax-test-run/build.mjs <file>     # writes it somewhere else
 *
 * The portal shows that file at /admin-settings/fax-test-run, to a signed-in
 * administrator, on the staging site (src/pages/admin-settings/fax-test-run).
 * The built file is committed, so the portal's build does not have to run
 * this; tests/fax-test-run-page-test.cjs fails if the two drift apart.
 *
 * What may go on the page: it is read by any administrator of any company on
 * the staging site, so no person's or customer's name, no key, no token, and
 * no full phone number - the platform's own test line is "the test fax line
 * (ending 9495)". No price, allowance or limit is printed as a fact either:
 * they are the provider's settings, and the tester reads them in PS-01.
 */
import { writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { groups, cases } from './cases.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = process.argv[2] || join(here, '..', '..', 'src', 'pages', 'admin-settings', 'fax-test-run', 'page.generated.html');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* **control**, [[screen text]], {{code}}, and bare https links. */
const fmt = (raw) => {
  const kept = [];
  const keep = (html) => `\u0001${kept.push(html) - 1}\u0001`;
  let s = esc(raw);
  s = s.replace(/\{\{([\s\S]+?)\}\}(?!\})/g, (_, c) => keep(`<code>${c}</code>`));
  s = s.replace(/https:\/\/[^\s<)]+/g, (u) => keep(`<a href="${u}" target="_blank" rel="noopener">${u.replace(/^https:\/\//, '')}</a>`));
  s = s.replace(/\[\[([\s\S]+?)\]\]/g, (_, q) => `<span class="q">“${q}”</span>`);
  s = s.replace(/\*\*([^*]+?)\*\*/g, (_, b) => `<b class="ui">${b}</b>`);
  return s.replace(/\u0001(\d+)\u0001/g, (_, i) => kept[Number(i)]);
};

const FLAG = {
  pay: { label: 'Real payment', title: 'Takes a real charge on a real card' },
  fax: { label: 'Needs outside fax', title: 'Needs a fax number outside the company' },
  op: { label: 'Operator', title: 'Needs server access, or the carrier or Stripe dashboard' },
  set: { label: 'Changes a setting for everyone', title: 'Changes a setting other companies share until it is put back' },
};

const ids = new Set();
for (const c of cases) {
  if (ids.has(c.id)) throw new Error(`duplicate id ${c.id}`);
  ids.add(c.id);
  if (!groups.some((g) => g.key === c.g)) throw new Error(`unknown group on ${c.id}`);
}

const chipsOf = (c) => {
  const out = [];
  if (c.smoke) out.push('<span class="chip smoke" title="One of the dozen cases in the short run">Smoke run</span>');
  for (const f of c.flags || []) out.push(`<span class="chip ${f}" title="${FLAG[f].title}">${FLAG[f].label}</span>`);
  if (c.opt) out.push('<span class="chip opt" title="May be left Not run; say why in the note">Optional</span>');
  return out.join('');
};

const stepHtml = (step) => {
  const [a, see, obs] = Array.isArray(step) ? step : [step];
  return `<li><div class="do">${fmt(a)}</div>${
    see
      ? `<div class="see${obs ? ' obs' : ''}"><span class="k">${obs ? 'Observe' : 'See'}</span><span>${fmt(see)}</span></div>`
      : ''
  }</li>`;
};

const RESULTS = [
  ['pass', 'Pass'],
  ['fail', 'Fail'],
  ['blocked', 'Blocked'],
  ['', 'Not run'],
];

const caseHtml = (c) => {
  const flagWords = [...(c.flags || []), c.smoke ? 'smoke' : '', c.opt ? 'opt' : ''].filter(Boolean).join(' ');
  return `
<details class="case" id="${c.id}" data-case="${c.id}" data-g="${c.g}" data-flags="${flagWords}" data-min="${c.est.toFixed(1)}" data-r="" open>
<summary><span class="srow">
<span class="cid">${c.id}</span>
<span class="ctitle">${esc(c.title)}</span>
<span class="chips">${chipsOf(c)}</span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> ${esc(c.as)} <span class="dot">·</span> <span class="k">About</span> ${c.min} min</p>
${c.needs ? `<p class="needs"><span class="k">Before this</span> ${fmt(c.needs)}</p>` : ''}
<ol class="steps">${c.steps.map(stepHtml).join('')}</ol>
${c.caution ? `<p class="caution"><span class="k">Take care</span> ${fmt(c.caution)}</p>` : ''}
<p class="expect"><span class="k">Expected result</span> ${fmt(c.expect)}</p>
<p class="why"><span class="k">Why it matters</span> ${fmt(c.why)}</p>
<fieldset class="result">
<legend>Result for ${c.id}</legend>
<div class="rrow">
<div class="seg">
${RESULTS.map(
  ([v, label]) =>
    `<label data-v="${v || 'none'}"><input type="radio" name="r-${c.id}" id="r-${c.id}-${v || 'none'}" value="${v}"${v === '' ? ' checked' : ''}><span>${label}</span></label>`,
).join('')}
</div>
<label class="note" for="n-${c.id}"><span class="k">Note</span>
<textarea id="n-${c.id}" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>`;
};

/* About 25 seconds a step, plus the waiting a case has. */
const WAIT = { 'SND-04': 2, 'SND-06': 4, 'SND-10': 2, 'MON-04': 1, 'MON-06': 4, 'RCV-01': 1, 'RCV-03': 1, 'RCV-07': 1, 'COV-01': 1, 'REG-01': 1, 'REG-02': 1, 'REG-04': 1, 'REG-06': 2, 'SIG-04': 3, 'TWO-02': 1, 'TWO-03': 1, 'TWO-07': 3, 'PS-07': 1, 'LIC-09': 1, 'NUM-11': 1, 'OUT-04': 2, 'OUT-05': 1, 'OUT-07': 1, 'OUT-09': 3, 'OUT-10': 2, 'CAL-06': 1, 'BO-03': 3, 'BO-04': 2 };
for (const c of cases) { c.est = c.steps.length * 0.4 + (WAIT[c.id] || 0); c.min = Math.max(1, Math.round(c.est)); }
const minutesOf = (list) => Math.round(list.reduce((n, c) => n + c.est, 0));
/* "three and a half hours", to the nearest half hour. */
const hoursOf = (list) => {
  const halves = Math.max(1, Math.round(minutesOf(list) / 30));
  const whole = Math.floor(halves / 2);
  const words = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  const count = words[whole] || String(whole);
  if (halves % 2 === 0) return `${count} ${whole === 1 ? 'hour' : 'hours'}`;
  return whole === 0 ? 'half an hour' : `${count} and a half hours`;
};
const handRun = cases.filter((c) => !c.opt && !(c.flags || []).includes('op'));
const smoke = cases.filter((c) => c.smoke);

const groupHtml = (g, i) => {
  const mine = cases.filter((c) => c.g === g.key);
  return `
<section class="group" id="g-${g.key}" data-group="${g.key}">
<details open>
<summary><div class="srow">
<span class="gnum">${String(i + 1).padStart(2, '0')}</span>
<h2>${esc(g.title)}</h2>
<span class="gmeta"><span>${mine.length} ${mine.length === 1 ? 'case' : 'cases'}</span><span>about ${minutesOf(mine)} min</span><span data-gtally>none recorded</span></span>
</div></summary>
<p class="gintro">${fmt(g.intro)}</p>
${g.warn ? `<p class="gwarn" role="note"><span class="k">Warning</span> ${fmt(g.warn)}</p>` : ''}
${mine.map(caseHtml).join('\n')}
</details>
</section>`;
};

const checklist = [
  `**Admin A**: an admin, who may buy and assign numbers, of the test company: the one that holds the test fax line (its number ends 9495). Use the login of the person that line belongs to if you can.`,
  `**User B**: an ordinary user of the same company whose role has no "buy numbers", no "assign number" and no "send fax", and who has no fax line yet.`,
  `**Back-office login** for https://admin-695.mycountrymobile.com that can edit **Add-ons**; for the Back office group, a super admin who can also open **Plans**, **Companies**, **Number Stock** and **Fax Lines**.`,
  `**A real card that does not ask for 3-D Secure.** It is charged up to three times: LIC-04, ADD-04 and REG-02 (and a fourth only if PRM-02 does not refuse as it should).`,
  `**An outside fax number** that can both send and receive: a real fax machine, or another provider's online fax number. Somebody has to be at it to send faxes in. Faxing between two numbers of the same company is refused by design.`,
  `**A number that is not a fax machine** (a mobile will do), to make a fax fail.`,
  `**Documents**: a PDF of 1 page, one of 3 pages, one of 7 pages or more, a .docx, and a PDF over 10 MB. Give the 3-page PDF a name you will recognise, with a capital letter and a space (for example Three Pages Test.pdf): SND-04 and SND-09 read it back. Optional: a password-protected PDF.`,
  `**Two browsers** (or one browser and a private window) so Admin A and User B stay signed in side by side, and a phone or a narrowed window for the phone group.`,
  `**User B's mailbox**, readable by you, for the e-mail in RCV-08.`,
  `**The provider's settings** (the price of a line, the one-off fee, the pages a line includes, the limits, the rate for a page) are not printed on this page: they are set in the back office and can change. PS-01 has you read them there and write them in the notebook.`,
  `**For the Operator cases**: somebody with a shell on the server and the carrier and Stripe dashboards.`,
  `**Optional**: a company on a trial (ADD-06), a second admin (TWO-03), an admin of a different company (REG-03), a company with no balance (MON-09), a company on a plan with no fax rate card (LIC-06), an outside fax machine you can switch off (TWO-07), an admin whose role may not buy numbers (HIS-04), a person whose seat has no included number left (CAL-05), a spreadsheet program (HIS-03, NUM-11), and a browser whose developer tools show its storage, its console and its network requests (the Sign-out group).`,
  `**Admin C** (optional, for the PRM group): an admin of the same company whose role holds Virtual Number → Buy and Assign Number, and neither Virtual Number → Release nor Billing → Change Plan. The account owner passes every check, so Admin C must not be the owner.`,
];

const known = [
  [`Payments that need 3-D Secure, and renewals, are not recorded here.`, `This site shares a Stripe account whose events go to another deployment. A card that succeeds at once is recorded in the same moment, which is why LIC-04 and ADD-04 work. A card that needs 3-D Secure can be charged without the licence ever appearing, and every renewal depends on the same events. Do not test with a 3-D Secure card.`],
  [`Shared lines.`, `Not built. A fax line belongs to one person; only that person sees its faxes and sends from it.`],
  [`An admin reading other people's faxes.`, `Not built, on purpose. The history shows each fax's line, direction, far end, status, pages and cost, and never the document, its file name or a preview. A fax is read only by the person whose line it is.`],
  [`The fax itself by e-mail.`, `Not built, on purpose. The e-mail says a fax arrived, from whom, on which line and how many pages; the document is neither attached nor linked.`],
  [`An automatic retry of a failed fax.`, `Not built. **Send again** is manual.`],
  [`Stopping part of a multi-licence purchase.`, `Not possible. **Stop** ends a whole purchase: licences bought together (a quantity of 3) stop together. To keep some of them, buy them one at a time.`],
  [`Lines above licences at the end of a period.`, `Not reconciled. If a company ends a period with more lines than licences, nothing takes a line away and nothing bills for it.`],
  [`A released call number is not yet handed back to the carrier.`, `The nightly job only reports, and keeps the row, until the owner has checked it and switched it on. A release takes the number off the account at once and Bring back works, but the server's sentence "…then given back to the carrier" is true of a fax line and not yet of a call number.`],
  [`A six-month plan renews at the plan's price as it stands.`, `The renewal job charges a company on a six-month cycle the plan's price of the day, not the price the company bought at; companies on the other cycles are charged what they bought at. The next bill on Billing (LIC-07) asks the same rule, so it shows what will be charged, not what was agreed. Kept as the job has always behaved.`],
  [`Not live yet on 2 October 2026.`, `The portal security changes (most of the Sign-out group, NUM-11, CAL-05, CAL-06), the patch that ages a released stock number before it may be sold again (OPS-16), the second round of the back office's API (BO-10) and the evening's back-office install (BO-08, BO-09). Each such case says "Not live yet" in its "Before this" line, and SET-04 says how to tell. A case that cannot be run for that reason is Not run, not Fail.`],
  [`The carrier's key was readable in a log.`, `The first real faxes wrote it in clear to a request log. It is masked now and rotating it at the carrier is recommended; nothing here tests that.`],
  [`The backend runs as patches to compiled files.`, `A rebuild of the server from older source loses the fax changes until the operator applies them again. If fax stops working after a server rebuild, that is the first thing to check.`],
];

/* Where each of the provider's settings is read. No figure: they are rows in
   the back office, and whatever was typed here would be wrong the day one of
   them is changed. */
const settings = [
  ['A line, a month', 'Price, per month'],
  ['One-off fee', 'One-off fee'],
  ['Pages included, each line each month', 'What it brings'],
  ['Most pages in one fax', 'What it brings'],
  ['Most licences a company may hold', 'Most a company may hold'],
  ['A page beyond the allowance', 'Plans: rate card'],
];

/* The ids are what the tester's saved notebook is keyed by: they stay as they
   are. The labels are the back-office form's own, as installed on 2 Oct 2026. */
const notebook = [
  ['nb-tester', 'Tester', 'text', ''],
  ['nb-date', 'Date (UTC)', 'text', ''],
  ['nb-build', 'Build tested (from SET-01)', 'text', ''],
  ['nb-price', 'Price, per month', 'text', ''],
  ['nb-fee', 'One-off fee', 'text', ''],
  ['nb-max', 'Most a company may hold', 'text', 'empty box = no limit'],
  ['nb-purch', 'Bought from the Add-ons page', 'text', 'Yes or No'],
  ['nb-plans', 'On each plan: plans with a choice of their own', 'text', 'none'],
  ['nb-l2', 'L2 (added in ADD-02)', 'text', ''],
  ['nb-l3', 'L3 (added in ADD-04)', 'text', ''],
  ['nb-balance', 'Balance at the start of MON-02', 'text', ''],
];

const css = readFileSync(join(here, 'page.css'), 'utf8');
const js = readFileSync(join(here, 'page.js'), 'utf8');

const index = cases.map((c) => ({ id: c.id, g: c.g, t: c.title }));

const html = `<title>695 Fax Test Run</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Sans+Condensed:wght@600&display=swap">
<style>
${css}
</style>

<div class="wrap">

<header class="mast">
<p class="txline" aria-hidden="true"><span>TX/RX REPORT</span><span>695.MYCOUNTRYMOBILE.COM</span><span>LIVE SINCE 02 OCT 2026</span><span>${cases.length} CASES</span></p>
<h1>Fax test run</h1>
<p class="lede">Manual test cases for fax, and for what came with it (call numbers, plans and add-ons, the next bill, signing out, the back office), on the live 695 site, to work through by hand. Record Pass, Fail or Blocked on each case as you go; <b class="ui">Copy results</b> turns what you recorded into a text report to paste back to the developer.</p>
</header>

<section class="first" aria-labelledby="first-h">
<h2 id="first-h">Read this first</h2>
<p class="money" role="note"><span class="k">Real money</span> This site takes payments on a LIVE Stripe account, and the owner has decided to keep it. Every card payment here is a real charge on a real card. The three cases that take one are marked <span class="chip pay">Real payment</span>: LIC-04, ADD-04 and REG-02. One optional case, PRM-02, is marked too: it takes a payment only if a refusal it expects does not happen. Use a card that does not ask for 3-D Secure; a payment that completes later is not recorded on this site yet.</p>
<div class="facts">
<div class="fact">
<h3>Where</h3>
<dl>
<dt>Portal</dt><dd><a href="https://695.mycountrymobile.com" target="_blank" rel="noopener">695.mycountrymobile.com</a></dd>
<dt>Back office</dt><dd><a href="https://admin-695.mycountrymobile.com" target="_blank" rel="noopener">admin-695.mycountrymobile.com</a></dd>
</dl>
</div>
<div class="fact">
<h3>The line that already exists</h3>
<p>The <span class="mono">test fax line</span> (its number ends 9495), belonging to one person in the test company (Numbers shows the number and who). Its licence was given at no charge, so the account starts at 1 held, 1 in use, 0 spare.</p>
</div>
<div class="fact">
<h3>The provider's settings</h3>
<table class="settings"><tbody>
${settings.map(([k, v]) => `<tr><th scope="row">${k}</th><td>${v}</td></tr>`).join('')}
</tbody></table>
<p>No figure is printed here: each is a setting the provider can change. On the right is the field it is read from, in the back office under Add-ons, the fax row, Edit. PS-01 has you write today's figures in the notebook.</p>
</div>
<div class="fact">
<h3>What you cannot do alone</h3>
<p>Sending needs a fax number <em>outside</em> the company, and receiving needs somebody outside to send one in. Those cases are marked <span class="chip fax">Needs outside fax</span>.</p>
<p>The carrier's signature check is enforcing, so a forged event is refused; the last group confirms it.</p>
<p>Round 3 is live: the server part since 2 October 2026, 14:31 UTC, and the portal since 15:34 UTC. The first real fax was sent on 2 October, and no fax has been received yet.</p>
<p>A case that needs something that is <b>not live yet</b> says so in its "Before this" line. SET-04 says how to tell, and such a case stays Not run until then.</p>
</div>
</div>

<div class="how">
<h3>How to read a case</h3>
<ul>
<li>Each numbered step is one action. <span class="k see-k">See</span> is what the screen should show after it.</li>
<li>Text in <span class="q">“quotation marks”</span> is what the screen says, word for word. A <b class="ui">bold</b> word is a button, a tab or a menu entry.</li>
<li><span class="k obs-k">Observe</span> marks a result whose exact wording is not fixed: do the step, check the behaviour described, and write what you actually saw in the note.</li>
<li>Inside a quotation, L2, L3, Admin A and User B stand for the real number or name, and … for anything else that varies.</li>
<li>No price, allowance or limit is printed here as a figure: they are the provider's settings and can change. A case says "the notebook's price" or "the allowance", and PS-01 has you write today's figures in the notebook.</li>
<li><b>Pass</b> means every step showed what it should. <b>Fail</b> means something did not. <b>Blocked</b> means the case could not be run because something was missing; it is never a pass. A case marked <span class="chip opt">Optional</span> may stay Not run; say why.</li>
<li>Run the cases in the order they appear: a case's number is its name, not its place in the run, so a number may stand out of sequence.</li>
<li>Run the groups in order: each one sets up what the next needs. The cases you run by hand take about ${hoursOf(handRun)} (${minutesOf(handRun)} minutes at a steady pace, waiting for faxes included); the Operator and Optional cases are extra. The ${smoke.length} cases marked <span class="chip smoke">Smoke run</span> are the short run, about ${minutesOf(smoke)} minutes, in the order they appear: choose Smoke run under Filters.</li>
</ul>
</div>
</section>

<section class="prep" aria-labelledby="prep-h">
<details open>
<summary><div class="srow"><h2 id="prep-h">Before you start</h2><span class="gmeta"><span data-cktally>0 of ${checklist.length} ready</span></span></div></summary>
<ul class="checks">
${checklist.map((t, i) => `<li><input type="checkbox" id="ck-${i + 1}"><label for="ck-${i + 1}">${fmt(t)}</label></li>`).join('\n')}
</ul>
</details>
</section>

<section class="prep" aria-labelledby="nb-h">
<details open>
<summary><div class="srow"><h2 id="nb-h">Notebook</h2><span class="gmeta"><span>settings to put back, and the numbers you add</span></span></div></summary>
<p class="gintro">PS-01 has you copy the back office's fax settings here before anything is changed. Nothing is filled in for you: these are the provider's settings, so type what you find. Everything here stays in this browser and goes into the report.</p>
<div class="nb">
${notebook.map(([id, label, , ph]) => `<label for="${id}"><span>${label}</span><input type="text" id="${id}" autocomplete="off"${ph ? ` placeholder="${esc(ph)}"` : ''}></label>`).join('\n')}
<label class="wide" for="nb-grants"><span>What it brings: the two fax figures</span><textarea id="nb-grants" rows="2" spellcheck="false" placeholder="Pages included per line, per month: …   Most pages in one fax: …   (or Not set)"></textarea></label>
</div>
</details>
</section>

<section class="prep" aria-labelledby="known-h">
<details open>
<summary><div class="srow"><h2 id="known-h">Known not to work yet, or not built</h2><span class="gmeta"><span>do not report these as failures</span></span></div></summary>
<dl class="known">
${known.map(([t, d]) => `<div><dt>${fmt(t)}</dt><dd>${fmt(d)}</dd></div>`).join('\n')}
</dl>
</details>
</section>

<div class="tally" id="tally" role="region" aria-label="Results so far">
<div class="counts" role="group" aria-label="Show cases by result">
<button type="button" data-rf="all" aria-pressed="true"><b data-n="all">${cases.length}</b><span>All</span></button>
<button type="button" data-rf="pass" aria-pressed="false"><b data-n="pass">0</b><span>Pass</span></button>
<button type="button" data-rf="fail" aria-pressed="false"><b data-n="fail">0</b><span>Fail</span></button>
<button type="button" data-rf="blocked" aria-pressed="false"><b data-n="blocked">0</b><span>Blocked</span></button>
<button type="button" data-rf="none" aria-pressed="false"><b data-n="none">${cases.length}</b><span>Not run</span></button>
</div>
<div class="bar" aria-hidden="true"><i data-bar="pass"></i><i data-bar="fail"></i><i data-bar="blocked"></i></div>
<div class="tally-actions">
<a href="#filters" class="tlink">Filters</a>
<button type="button" class="btn primary" id="copyBtn">Copy results</button>
</div>
<p class="restore" id="restoreWarn" hidden><span class="k">Not put back</span> The fax allowance may still be lowered for every company. Run <a href="#MON-10" data-goto="MON-10">MON-10, Put the allowance back</a>, before you stop.</p>
</div>

<div class="filters" id="filters">
<label for="f-group"><span>Group</span>
<select id="f-group">
<option value="">All groups</option>
${groups.map((g, i) => `<option value="${g.key}">${String(i + 1).padStart(2, '0')} ${esc(g.title)}</option>`).join('')}
</select></label>
<label for="f-flag"><span>Marked</span>
<select id="f-flag">
<option value="">Any</option>
<option value="smoke">Smoke run</option>
<option value="pay">Real payment</option>
<option value="fax">Needs outside fax</option>
<option value="op">Operator</option>
<option value="set">Changes a setting for everyone</option>
<option value="opt">Optional</option>
<option value="hand">Not operator, not optional</option>
</select></label>
<div class="fbtns">
<button type="button" class="btn" id="clearBtn">Show all</button>
<button type="button" class="btn" id="foldBtn" aria-pressed="false">Fold finished</button>
<button type="button" class="btn danger" id="resetBtn">Reset results</button>
</div>
<p class="fstate" id="fstate" aria-live="polite">Showing all ${cases.length} cases.</p>
<div class="confirm" id="resetConfirm" hidden role="group" aria-label="Confirm reset">
<p>Erase every result and note recorded in this browser? The notebook and the checklist are kept. This cannot be undone; copy the results first if you may need them.</p>
<button type="button" class="btn danger" id="resetYes">Erase results</button>
<button type="button" class="btn" id="resetNo">Keep them</button>
</div>
<p class="storage" id="storageNote" hidden>This browser is not saving anything for this page, so results last only until the page is closed. Copy the results before you leave.</p>
</div>

<main id="cases">
${groups.map(groupHtml).join('\n')}
<p class="empty" id="emptyNote" hidden>No case matches these filters. <button type="button" class="btn" id="emptyClear">Show all</button></p>
</main>

<section class="report" id="report" aria-labelledby="report-h">
<h2 id="report-h">Report</h2>
<p class="gintro"><b class="ui">Copy results</b> puts this text on the clipboard. If your browser refuses, press <b class="ui">Select the text</b> and copy it yourself.</p>
<div class="fbtns">
<button type="button" class="btn primary" id="copyBtn2">Copy results</button>
<button type="button" class="btn" id="selectBtn">Select the text</button>
<span class="copied" id="copied" role="status" aria-live="polite"></span>
</div>
<label class="sr" for="reportText">The report as text</label>
<textarea id="reportText" rows="14" readonly spellcheck="false"></textarea>
</section>

<footer class="foot">
<p>Built from the written plan for the fax work, rounds 1 to 3, and checked on 2 October 2026 against the screens' own wording: the portal's third round and its security branch, the server's own sentences, and the back office as installed that afternoon. Results and notes stay in this browser until you copy them.</p>
</footer>

</div>

<script>
const CASE_INDEX = ${JSON.stringify(index)};
${js}
</script>
`;

writeFileSync(OUT, html);

/* A summary for the report. */
const byGroup = groups.map((g, i) => {
  const mine = cases.filter((c) => c.g === g.key);
  return `${String(i + 1).padStart(2, '0')} ${g.title}: ${mine.length} cases, ${minutesOf(mine)} min`;
});
console.log(byGroup.join('\n'));
console.log(`total ${cases.length}; hand-run ${handRun.length} cases ${minutesOf(handRun)} min; smoke ${smoke.length} cases ${minutesOf(smoke)} min: ${smoke.map((c) => c.id).join(', ')}`);
console.log(`optional ${cases.filter((c) => c.opt).length}; operator ${cases.filter((c) => (c.flags || []).includes('op')).length}; pay ${cases.filter((c) => (c.flags || []).includes('pay')).map((c) => c.id)}; set ${cases.filter((c) => (c.flags || []).includes('set')).map((c) => c.id)}; fax ${cases.filter((c) => (c.flags || []).includes('fax')).map((c) => c.id)}`);
const loose = [];
for (const c of cases) c.steps.forEach((s, i) => { if (Array.isArray(s) && s[2]) loose.push(`${c.id} step ${i + 1}`); });
console.log(`observe steps (${loose.length}): ${loose.join('; ')}`);
console.log(`bytes ${Buffer.byteLength(html)}`);
