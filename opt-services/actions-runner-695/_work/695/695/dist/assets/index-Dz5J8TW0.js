import{r6 as h,r as l,j as t}from"./index-DJj_OByC.js";const u=a=>{const s=String((a==null?void 0:a.environment)??"").trim().toLowerCase();return s!=="production"&&s!=="prod"&&s!=="main"},b=(a,s)=>["<!doctype html>",`<html lang="en" data-theme="${s==="dark"?"dark":"light"}">`,"<head>",'<meta charset="utf-8">','<meta name="viewport" content="width=device-width, initial-scale=1">','<meta name="robots" content="noindex, nofollow">','<meta name="referrer" content="no-referrer">',"<style>html{color-scheme:light}body{margin:0;font:14px system-ui,sans-serif}img{max-width:100%}[hidden]{display:none!important}</style>","</head>","<body>",a,"</body>","</html>"].join(`
`),v=`<title>695 Fax Test Run</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Sans+Condensed:wght@600&display=swap">
<style>
/* Layout: one column, read top to bottom like a fax journal. A briefing first,
   then a sticky tally, then fourteen numbered groups of cases in running order. */
:root {
  --paper: #f2f5f4;
  --surface: #ffffff;
  --surface-2: #e8edec;
  --ink: #17211f;
  --ink-2: #43524f;
  --ink-3: #66757a;
  --line: #cdd6d4;
  --accent: #0b5c6b;
  --accent-ink: #ffffff;
  --accent-soft: #dcecee;

  --pass: #1c7038; --pass-bg: #dff1e4;
  --fail: #b3261e; --fail-bg: #f9e1df;
  --blocked: #865500; --blocked-bg: #f8ebcb;
  --idle: #586664; --idle-bg: #e4e9e8;

  --pay: #a3154b; --pay-bg: #f9e0ea;
  --fax: #1b4fa8; --fax-bg: #e1e9f8;
  --op: #5a3e9b; --op-bg: #eae4f6;
  --set: #974600; --set-bg: #fbe7d3;

  --font-body: 'IBM Plex Sans', 'Segoe UI', system-ui, -apple-system, sans-serif;
  --font-head: 'IBM Plex Sans Condensed', 'IBM Plex Sans', 'Arial Narrow', system-ui, sans-serif;
  --font-mono: 'IBM Plex Mono', ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace;

  --fs-xs: 0.75rem;
  --fs-sm: 0.8125rem;
  --fs-base: 0.9375rem;
  --fs-md: 1.0625rem;
  --fs-lg: 1.375rem;
  --fs-xl: 2.125rem;
  --radius: 6px;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --paper: #0f1514; --surface: #171f1e; --surface-2: #212b29;
    --ink: #e7eeec; --ink-2: #b6c3c0; --ink-3: #8b9a97; --line: #303c3a;
    --accent: #62c4d4; --accent-ink: #06222a; --accent-soft: #15333a;
    --pass: #74d291; --pass-bg: #153222;
    --fail: #ff8f85; --fail-bg: #3b1a18;
    --blocked: #f0c264; --blocked-bg: #3a2c0e;
    --idle: #9caba8; --idle-bg: #232d2b;
    --pay: #ff93b8; --pay-bg: #3b1727;
    --fax: #90b6ff; --fax-bg: #172945;
    --op: #c3acff; --op-bg: #292046;
    --set: #ffb374; --set-bg: #3c2511;
    color-scheme: dark;
  }
}
:root[data-theme="dark"] {
  --paper: #0f1514; --surface: #171f1e; --surface-2: #212b29;
  --ink: #e7eeec; --ink-2: #b6c3c0; --ink-3: #8b9a97; --line: #303c3a;
  --accent: #62c4d4; --accent-ink: #06222a; --accent-soft: #15333a;
  --pass: #74d291; --pass-bg: #153222;
  --fail: #ff8f85; --fail-bg: #3b1a18;
  --blocked: #f0c264; --blocked-bg: #3a2c0e;
  --idle: #9caba8; --idle-bg: #232d2b;
  --pay: #ff93b8; --pay-bg: #3b1727;
  --fax: #90b6ff; --fax-bg: #172945;
  --op: #c3acff; --op-bg: #292046;
  --set: #ffb374; --set-bg: #3c2511;
  color-scheme: dark;
}

*, *::before, *::after { box-sizing: border-box; }
body {
  background: var(--paper);
  color: var(--ink);
  font-family: var(--font-body);
  font-size: var(--fs-base);
  line-height: 1.5;
  -webkit-text-size-adjust: 100%;
}
.wrap {
  max-width: 62rem;
  margin-inline: auto;
  padding-inline: 16px;
  padding-block: 1.25rem 4rem;
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}
h1, h2, h3 { font-family: var(--font-head); font-weight: 600; margin: 0; text-wrap: balance; line-height: 1.15; }
h1 { font-size: var(--fs-xl); letter-spacing: -0.01em; }
h2 { font-size: var(--fs-lg); }
h3 { font-size: var(--fs-sm); text-transform: uppercase; letter-spacing: 0.07em; color: var(--ink-3); font-family: var(--font-body); font-weight: 600; }
p { margin: 0; }
a { color: var(--accent); text-underline-offset: 2px; }
code, .mono, .cid, .gnum, .txline {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}
code {
  font-size: 0.86em;
  background: var(--surface-2);
  border-radius: 3px;
  padding: 0.08em 0.3em;
  overflow-wrap: anywhere;
}
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 3px; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

/* On-screen words, controls, and the small run-in labels. */
.q { color: var(--ink); background: var(--accent-soft); border-radius: 3px; padding: 0 0.2em; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
b.ui { font-weight: 600; color: var(--ink); border-bottom: 1.5px solid var(--accent); }
.k {
  font-size: var(--fs-xs);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--ink-3);
  margin-right: 0.5em;
  white-space: nowrap;
}

/* Masthead: the header line of a transmission report. */
.mast { display: flex; flex-direction: column; gap: 0.6rem; }
.txline {
  display: flex; flex-wrap: wrap; gap: 0.25rem 1.25rem;
  font-size: var(--fs-xs); letter-spacing: 0.04em; color: var(--ink-3);
  border-block: 1px dashed var(--line); padding-block: 0.4rem;
}
.lede { max-width: 65ch; color: var(--ink-2); font-size: var(--fs-md); }

/* Briefing. */
.first { display: flex; flex-direction: column; gap: 1rem; }
.money {
  background: var(--pay-bg); color: var(--ink);
  border: 1px solid var(--pay); border-radius: var(--radius);
  padding: 0.8rem 1rem; max-width: 80ch;
}
.money .k { color: var(--pay); }
.facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(21rem, 100%), 1fr)); gap: 0.75rem; }
.fact {
  background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius);
  padding: 0.85rem 1rem; display: flex; flex-direction: column; gap: 0.5rem; min-width: 0;
}
.fact p { color: var(--ink-2); }
.fact dl { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 0.25rem 0.75rem; }
.fact dt { color: var(--ink-3); }
.fact dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.settings { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
.settings th { text-align: left; font-weight: 400; color: var(--ink-2); padding: 0.15rem 0.5rem 0.15rem 0; }
.settings td { text-align: right; font-family: var(--font-mono); font-weight: 500; white-space: nowrap; }
.settings tr + tr th, .settings tr + tr td { border-top: 1px dotted var(--line); }
.how { display: flex; flex-direction: column; gap: 0.5rem; }
.how ul { margin: 0; padding-left: 1.1rem; display: flex; flex-direction: column; gap: 0.35rem; max-width: 80ch; color: var(--ink-2); }
.obs-k { color: var(--blocked); }
.see-k { color: var(--accent); }

/* Collapsible sections share one summary row. */
summary { cursor: pointer; list-style: none; }
summary::-webkit-details-marker { display: none; }
.prep > details > summary, .group > details > summary { display: block; border-bottom: 2px solid var(--ink); }
.prep > details > summary > .srow, .group > details > summary > .srow {
  display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.35rem 0.9rem; padding-block: 0.6rem;
}
.prep > details > summary > .srow::after, .group > details > summary > .srow::after {
  content: '+'; margin-left: auto; font-family: var(--font-mono); color: var(--ink-3); font-size: var(--fs-md);
}
.prep > details[open] > summary > .srow::after, .group > details[open] > summary > .srow::after { content: '\\2212'; }
.gmeta { display: flex; flex-wrap: wrap; gap: 0.15rem 0.9rem; font-size: var(--fs-sm); color: var(--ink-3); }
.gnum { color: var(--accent); font-weight: 500; font-size: var(--fs-md); }
.gintro { max-width: 80ch; color: var(--ink-2); margin-top: 0.75rem; }
.gwarn {
  margin-top: 0.75rem; max-width: 80ch;
  background: var(--set-bg); border: 1px solid var(--set); border-radius: var(--radius);
  padding: 0.7rem 0.9rem; color: var(--ink);
}
.gwarn .k { color: var(--set); }

.checks { list-style: none; margin: 0.75rem 0 0; padding: 0; display: flex; flex-direction: column; gap: 0.45rem; max-width: 85ch; }
.checks li { display: grid; grid-template-columns: 1.4rem 1fr; gap: 0.4rem; align-items: start; }
.checks input { width: 1.05rem; height: 1.05rem; margin: 0.22rem 0 0; accent-color: var(--accent); }
.checks label { color: var(--ink-2); }
.checks input:checked + label { color: var(--ink-3); }

.nb { margin-top: 0.75rem; display: grid; grid-template-columns: repeat(auto-fit, minmax(13.5rem, 1fr)); gap: 0.6rem 0.9rem; }
.nb label { display: flex; flex-direction: column; gap: 0.2rem; font-size: var(--fs-sm); color: var(--ink-3); min-width: 0; }
.nb .wide { grid-column: 1 / -1; }
input[type="text"], textarea, select {
  font: inherit; color: var(--ink); background: var(--surface);
  border: 1px solid var(--line); border-radius: 4px; padding: 0.4rem 0.55rem; width: 100%; min-width: 0;
}
textarea { resize: vertical; line-height: 1.4; }
#nb-grants, #reportText { font-family: var(--font-mono); font-size: var(--fs-sm); }
::placeholder { color: var(--ink-3); opacity: 0.75; }

.known { margin: 0.75rem 0 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(17rem, 1fr)); gap: 0.75rem 1.5rem; }
.known > div { min-width: 0; border-top: 1px dotted var(--line); padding-top: 0.5rem; }
.known dt { font-weight: 600; }
.known dd { margin: 0.15rem 0 0; color: var(--ink-2); }

/* The tally: counts that are also the result filter. */
.tally {
  position: sticky; top: env(safe-area-inset-top, 0px); z-index: 5;
  background: var(--paper);
  border-block: 2px solid var(--ink);
  padding-block: 0.5rem;
  display: grid; grid-template-columns: 1fr auto; gap: 0.45rem 0.75rem; align-items: center;
}
.counts { display: flex; flex-wrap: wrap; gap: 0.35rem; min-width: 0; }
.counts button {
  font: inherit; cursor: pointer; color: var(--ink-2);
  background: var(--surface); border: 1px solid var(--line); border-radius: 999px;
  padding: 0.2rem 0.65rem; display: inline-flex; gap: 0.4rem; align-items: baseline;
}
.counts button b { font-family: var(--font-mono); font-weight: 500; font-variant-numeric: tabular-nums; color: var(--ink); }
.counts button span { font-size: var(--fs-sm); }
.counts button[data-rf="pass"] b { color: var(--pass); }
.counts button[data-rf="fail"] b { color: var(--fail); }
.counts button[data-rf="blocked"] b { color: var(--blocked); }
.counts button[aria-pressed="true"] { background: var(--ink); border-color: var(--ink); color: var(--paper); }
.counts button[aria-pressed="true"] b { color: var(--paper); }
.bar { grid-column: 1 / -1; grid-row: 2; height: 5px; background: var(--idle-bg); border-radius: 3px; display: flex; overflow: hidden; }
.bar i { display: block; height: 100%; width: 0; }
.bar i[data-bar="pass"] { background: var(--pass); }
.bar i[data-bar="fail"] { background: var(--fail); }
.bar i[data-bar="blocked"] { background: var(--blocked); }
.tally-actions { display: flex; align-items: center; gap: 0.75rem; }
.tlink { font-size: var(--fs-sm); }
.restore {
  grid-column: 1 / -1; background: var(--set-bg); border: 1px solid var(--set); border-radius: var(--radius);
  padding: 0.45rem 0.7rem; font-size: var(--fs-sm);
}
.restore .k { color: var(--set); }

.btn {
  font: inherit; font-size: var(--fs-sm); font-weight: 500; cursor: pointer;
  color: var(--ink); background: var(--surface); border: 1px solid var(--line); border-radius: 4px;
  padding: 0.4rem 0.75rem; white-space: nowrap;
}
.btn:hover { border-color: var(--ink-3); }
.btn.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
.btn.danger { color: var(--fail); border-color: var(--fail); }
.btn[aria-pressed="true"] { background: var(--ink); border-color: var(--ink); color: var(--paper); }

.filters {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(12.5rem, 1fr)); gap: 0.6rem 0.9rem; align-items: end;
  scroll-margin-top: 6rem;
}
.filters label { display: flex; flex-direction: column; gap: 0.2rem; font-size: var(--fs-sm); color: var(--ink-3); min-width: 0; }
.fbtns { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
.fstate, .storage, .confirm { grid-column: 1 / -1; font-size: var(--fs-sm); color: var(--ink-3); }
.confirm {
  background: var(--fail-bg); border: 1px solid var(--fail); border-radius: var(--radius); color: var(--ink);
  padding: 0.7rem 0.9rem; display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center;
}
.confirm p { flex: 1 1 18rem; }
.storage { color: var(--blocked); }

/* Groups and cases. */
main { display: flex; flex-direction: column; gap: 2rem; }
.group > details { display: flex; flex-direction: column; }
.case {
  margin-top: 0.9rem;
  background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius);
  scroll-margin-top: 6.5rem;
}
.case > summary { display: block; border-radius: var(--radius); }
.case > summary > .srow {
  display: grid; grid-template-columns: auto 1fr auto; gap: 0.3rem 0.75rem; align-items: baseline;
  padding: 0.65rem 0.9rem;
}
.cid { font-size: var(--fs-sm); font-weight: 500; color: var(--accent); white-space: nowrap; }
.ctitle { font-weight: 600; min-width: 0; }
.chips { grid-column: 2 / -1; grid-row: 2; display: flex; flex-wrap: wrap; gap: 0.3rem; }
.chips:empty { display: none; }
.chip {
  display: inline-block; font-size: 0.6875rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em;
  border-radius: 3px; padding: 0.05rem 0.4rem; border: 1px solid currentColor; white-space: nowrap; line-height: 1.5;
}
.chip.pay { color: var(--pay); background: var(--pay-bg); }
.chip.fax { color: var(--fax); background: var(--fax-bg); }
.chip.op { color: var(--op); background: var(--op-bg); }
.chip.set { color: var(--set); background: var(--set-bg); white-space: normal; }
.chip.smoke { color: var(--accent); background: var(--accent-soft); }
.chip.opt { color: var(--idle); background: var(--idle-bg); border-style: dashed; }
.pill {
  font-size: var(--fs-xs); font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em;
  border-radius: 999px; padding: 0.1rem 0.6rem; white-space: nowrap;
  color: var(--idle); background: var(--idle-bg);
}
.case[data-r="pass"] .pill { color: var(--pass); background: var(--pass-bg); }
.case[data-r="fail"] .pill { color: var(--fail); background: var(--fail-bg); }
.case[data-r="blocked"] .pill { color: var(--blocked); background: var(--blocked-bg); }
.case[data-r="fail"] { border-color: var(--fail); }
.case[data-r="blocked"] { border-color: var(--blocked); }

.cbody { border-top: 1px solid var(--line); padding: 0.8rem 0.9rem 0.9rem; display: flex; flex-direction: column; gap: 0.7rem; }
.meta, .needs { font-size: var(--fs-sm); color: var(--ink-2); }
.dot { color: var(--ink-3); margin-inline: 0.35rem; }
.steps { margin: 0; padding: 0; list-style: none; counter-reset: step; display: flex; flex-direction: column; gap: 0.55rem; }
.steps li { counter-increment: step; display: grid; grid-template-columns: 1.7rem 1fr; column-gap: 0.4rem; row-gap: 0.2rem; }
.steps li::before {
  content: counter(step); font-family: var(--font-mono); font-size: var(--fs-sm); color: var(--ink-3);
  text-align: right; padding-right: 0.3rem; grid-row: 1 / span 2;
}
.do, .see { grid-column: 2; min-width: 0; max-width: 78ch; overflow-wrap: break-word; }
.see { color: var(--ink-2); }
.see .k { color: var(--accent); }
.see.obs .k { color: var(--blocked); }
.caution, .expect, .why { max-width: 82ch; }
.caution { background: var(--blocked-bg); border-radius: 4px; padding: 0.5rem 0.7rem; }
.caution .k { color: var(--blocked); }
.expect { background: var(--surface-2); border-radius: 4px; padding: 0.5rem 0.7rem; }
.expect .k { color: var(--ink); }
.why { color: var(--ink-2); font-size: var(--fs-sm); }

.result { border: 0; border-top: 1px dashed var(--line); margin: 0; padding: 0.75rem 0 0; min-width: 0; }
.rrow { display: grid; grid-template-columns: auto 1fr; gap: 0.6rem 0.9rem; align-items: start; min-width: 0; }
.result legend { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.seg { display: flex; flex-wrap: wrap; border: 1px solid var(--line); border-radius: 5px; overflow: hidden; align-self: start; }
.seg label { position: relative; cursor: pointer; }
.seg label + label { border-left: 1px solid var(--line); }
.seg input { position: absolute; opacity: 0; inset: 0; width: 100%; height: 100%; margin: 0; cursor: pointer; }
.seg span { display: block; padding: 0.4rem 0.75rem; font-size: var(--fs-sm); font-weight: 500; color: var(--ink-2); white-space: nowrap; }
.seg label:focus-within { outline: 2px solid var(--accent); outline-offset: -2px; }
.seg input:checked + span { color: var(--idle); background: var(--idle-bg); font-weight: 600; }
.seg label[data-v="pass"] input:checked + span { color: var(--pass); background: var(--pass-bg); }
.seg label[data-v="fail"] input:checked + span { color: var(--fail); background: var(--fail-bg); }
.seg label[data-v="blocked"] input:checked + span { color: var(--blocked); background: var(--blocked-bg); }
.note { display: grid; grid-template-columns: auto 1fr; gap: 0.5rem; align-items: start; min-width: 0; }
.note .k { padding-top: 0.55rem; margin: 0; }

.empty { color: var(--ink-2); }
.report { display: flex; flex-direction: column; gap: 0.7rem; border-top: 2px solid var(--ink); padding-top: 1rem; scroll-margin-top: 6rem; }
.report .gintro { margin: 0; }
.copied { font-size: var(--fs-sm); color: var(--pass); }
.foot { color: var(--ink-3); font-size: var(--fs-sm); max-width: 70ch; }

[data-hide] { display: none !important; }

@media (max-width: 34rem) {
  h1 { font-size: 1.75rem; }
  .tally { grid-template-columns: 1fr; gap: 0.35rem; padding-block: 0.4rem; }
  .tally-actions { justify-content: space-between; }
  .counts { flex-wrap: nowrap; gap: 0.25rem; }
  .counts button { flex: 1 1 0; min-width: 0; flex-direction: column; align-items: center; gap: 0; padding: 0.15rem 0.2rem; border-radius: 6px; line-height: 1.25; }
  .counts button span { font-size: 0.6875rem; white-space: nowrap; }
  .case { scroll-margin-top: 8.5rem; }
  .filters, .report { scroll-margin-top: 8rem; }
  .case > summary > .srow { grid-template-columns: auto 1fr; padding-inline: 0.7rem; }
  .pill { grid-column: 1 / -1; grid-row: 3; justify-self: start; }
  .chips { grid-column: 1 / -1; }
  .rrow { grid-template-columns: 1fr; }
  .seg label { flex: 1 1 auto; text-align: center; }
  .note { grid-template-columns: 1fr; gap: 0.15rem; }
  .note .k { padding-top: 0; }
  .cbody { padding-inline: 0.7rem; }
}

@media print {
  :root { --paper: #fff; --surface: #fff; --surface-2: #f1f1f1; --ink: #000; --ink-2: #222; --ink-3: #555; --line: #999; --accent: #000; --accent-soft: #eee; }
  body { font-size: 10.5pt; }
  .wrap { max-width: none; padding: 0; gap: 0.8rem; }
  .tally { position: static; }
  .tally-actions, .filters, .report, .btn, .restore a { display: none !important; }
  .case { break-inside: avoid; margin-top: 0.5rem; }
  .group > details > summary, .prep > details > summary { break-after: avoid; }
  [data-hide] { display: block !important; }
  textarea { border: 1px solid #999; min-height: 2.2rem; }
  a { color: inherit; text-decoration: none; }
  .srow::after { display: none; }
}

</style>

<div class="wrap">

<header class="mast">
<p class="txline" aria-hidden="true"><span>TX/RX REPORT</span><span>695.MYCOUNTRYMOBILE.COM</span><span>LIVE SINCE 02 OCT 2026</span><span>118 CASES</span></p>
<h1>Fax test run</h1>
<p class="lede">Manual test cases for fax, and for the call-number changes that came with it, on the live 695 site, to work through by hand. Record Pass, Fail or Blocked on each case as you go; <b class="ui">Copy results</b> turns what you recorded into a text report to paste back to the developer.</p>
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
<p><span class="mono">+16146359495</span>, belonging to one person in the test company (Numbers shows who). It has a licence priced at 0.00, so the account starts at 1 held, 1 in use, 0 spare.</p>
</div>
<div class="fact">
<h3>Settings today</h3>
<table class="settings"><tbody>
<tr><th scope="row">A line, a month</th><td>$10.00</td></tr><tr><th scope="row">One-off fee</th><td>$0.79</td></tr><tr><th scope="row">Pages included, each line each month</th><td>1,000</td></tr><tr><th scope="row">Most pages in one fax</th><td>100</td></tr><tr><th scope="row">Most lines a company may hold</th><td>10</td></tr><tr><th scope="row">A page beyond the allowance</th><td>$0.007</td></tr>
</tbody></table>
</div>
<div class="fact">
<h3>What you cannot do alone</h3>
<p>Sending needs a fax number <em>outside</em> the company, and receiving needs somebody outside to send one in. Those cases are marked <span class="chip fax">Needs outside fax</span>.</p>
<p>The carrier's signature check is enforcing, so a forged event is refused; the last group confirms it.</p>
<p>Groups and cases marked <b>Round 3 only</b> work once the third round is live on the server as well as in the portal; SET-03 checks that it is. Faxes and numbers from rounds 1 and 2 are live: the first real fax was sent on 2 October, and no fax has been received yet.</p>
</div>
</div>

<div class="how">
<h3>How to read a case</h3>
<ul>
<li>Each numbered step is one action. <span class="k see-k">See</span> is what the screen should show after it.</li>
<li>Text in <span class="q">“quotation marks”</span> is what the screen says, word for word. A <b class="ui">bold</b> word is a button, a tab or a menu entry.</li>
<li><span class="k obs-k">Observe</span> marks a result whose exact wording is not fixed: do the step, check the behaviour described, and write what you actually saw in the note.</li>
<li>Inside a quotation, L2, L3, Admin A and User B stand for the real number or name, and … for anything else that varies.</li>
<li><b>Pass</b> means every step showed what it should. <b>Fail</b> means something did not. <b>Blocked</b> means the case could not be run because something was missing; it is never a pass. A case marked <span class="chip opt">Optional</span> may stay Not run; say why.</li>
<li>Run the cases in the order they appear: a case's number is its name, not its place in the run, so a number may stand out of sequence.</li>
<li>Run the groups in order: each one sets up what the next needs. The cases you run by hand take about two and a half hours (148 minutes at a steady pace, waiting for faxes included); the Operator and Optional cases are extra. The 12 cases marked <span class="chip smoke">Smoke run</span> are the short run, about 23 minutes, in the order they appear: choose Smoke run under Filters.</li>
</ul>
</div>
</section>

<section class="prep" aria-labelledby="prep-h">
<details open>
<summary><div class="srow"><h2 id="prep-h">Before you start</h2><span class="gmeta"><span data-cktally>0 of 13 ready</span></span></div></summary>
<ul class="checks">
<li><input type="checkbox" id="ck-1"><label for="ck-1"><b class="ui">Admin A</b>: an admin, who may buy and assign numbers, of the company that holds the fax line +16146359495. Use the login of the person that line belongs to if you can.</label></li>
<li><input type="checkbox" id="ck-2"><label for="ck-2"><b class="ui">User B</b>: an ordinary user of the same company whose role has no "buy numbers", no "assign number" and no "send fax", and who has no fax line yet.</label></li>
<li><input type="checkbox" id="ck-3"><label for="ck-3"><b class="ui">Back-office login</b> for <a href="https://admin-695.mycountrymobile.com" target="_blank" rel="noopener">admin-695.mycountrymobile.com</a> that can edit <b class="ui">Add-ons</b>.</label></li>
<li><input type="checkbox" id="ck-4"><label for="ck-4"><b class="ui">A real card that does not ask for 3-D Secure.</b> It is charged up to three times: LIC-04, ADD-04 and REG-02 (and a fourth only if PRM-02 does not refuse as it should).</label></li>
<li><input type="checkbox" id="ck-5"><label for="ck-5"><b class="ui">An outside fax number</b> that can both send and receive: a real fax machine, or another provider's online fax number. Somebody has to be at it to send faxes in. Faxing between two numbers of the same company is refused by design.</label></li>
<li><input type="checkbox" id="ck-6"><label for="ck-6"><b class="ui">A number that is not a fax machine</b> (a mobile will do), to make a fax fail.</label></li>
<li><input type="checkbox" id="ck-7"><label for="ck-7"><b class="ui">Documents</b>: a PDF of 1 page, one of 3 pages, one of 7 pages or more, a .docx, and a PDF over 10 MB. Give the 3-page PDF a name you will recognise, with a capital letter and a space (for example Three Pages Test.pdf): SND-04 and SND-09 read it back. Optional: a password-protected PDF.</label></li>
<li><input type="checkbox" id="ck-8"><label for="ck-8"><b class="ui">Two browsers</b> (or one browser and a private window) so Admin A and User B stay signed in side by side, and a phone or a narrowed window for the phone group.</label></li>
<li><input type="checkbox" id="ck-9"><label for="ck-9"><b class="ui">User B's mailbox</b>, readable by you, for the e-mail in RCV-08.</label></li>
<li><input type="checkbox" id="ck-10"><label for="ck-10"><b class="ui">The current settings</b> are as listed under "Settings today". PS-01 checks them and has you write them in the notebook.</label></li>
<li><input type="checkbox" id="ck-11"><label for="ck-11"><b class="ui">For the Operator cases</b>: somebody with a shell on the server and the carrier and Stripe dashboards.</label></li>
<li><input type="checkbox" id="ck-12"><label for="ck-12"><b class="ui">Optional</b>: a company on a trial (ADD-06), a second admin (TWO-03), an admin of a different company (REG-03), a company with no balance (MON-09), a company on a plan with no fax rate card (LIC-06), an outside fax machine you can switch off (TWO-07), an admin whose role may not buy numbers (HIS-04).</label></li>
<li><input type="checkbox" id="ck-13"><label for="ck-13"><b class="ui">Admin C</b> (optional, for the PRM group): an admin of the same company whose role holds Virtual Number → Buy and Assign Number, and neither Virtual Number → Release nor Billing → Change Plan. The account owner passes every check, so Admin C must not be the owner.</label></li>
</ul>
</details>
</section>

<section class="prep" aria-labelledby="nb-h">
<details open>
<summary><div class="srow"><h2 id="nb-h">Notebook</h2><span class="gmeta"><span>settings to put back, and the numbers you add</span></span></div></summary>
<p class="gintro">PS-01 has you copy the back office's fax settings here before anything is changed. The grey text in each box is what the setting is believed to be today; type what you actually find. Everything here stays in this browser and goes into the report.</p>
<div class="nb">
<label for="nb-tester"><span>Tester</span><input type="text" id="nb-tester" autocomplete="off"></label>
<label for="nb-date"><span>Date (UTC)</span><input type="text" id="nb-date" autocomplete="off"></label>
<label for="nb-build"><span>Build tested (from SET-01)</span><input type="text" id="nb-build" autocomplete="off"></label>
<label for="nb-price"><span>Price</span><input type="text" id="nb-price" autocomplete="off" placeholder="10.00"></label>
<label for="nb-fee"><span>Set-up fee (one-off)</span><input type="text" id="nb-fee" autocomplete="off" placeholder="0.79"></label>
<label for="nb-max"><span>Maximum quantity</span><input type="text" id="nb-max" autocomplete="off" placeholder="10"></label>
<label for="nb-purch"><span>Purchasable here</span><input type="text" id="nb-purch" autocomplete="off" placeholder="Yes - can be bought"></label>
<label for="nb-plans"><span>Included on these plans</span><input type="text" id="nb-plans" autocomplete="off" placeholder="none"></label>
<label for="nb-l2"><span>L2 (added in ADD-02)</span><input type="text" id="nb-l2" autocomplete="off"></label>
<label for="nb-l3"><span>L3 (added in ADD-04)</span><input type="text" id="nb-l3" autocomplete="off"></label>
<label for="nb-balance"><span>Balance at the start of MON-02</span><input type="text" id="nb-balance" autocomplete="off"></label>
<label class="wide" for="nb-grants"><span>Grants (optional JSON), character for character</span><textarea id="nb-grants" rows="2" spellcheck="false" placeholder='{"fax_included_pages": 1000, "fax_max_pages_per_fax": 100}'></textarea></label>
</div>
</details>
</section>

<section class="prep" aria-labelledby="known-h">
<details open>
<summary><div class="srow"><h2 id="known-h">Known not to work yet, or not built</h2><span class="gmeta"><span>do not report these as failures</span></span></div></summary>
<dl class="known">
<div><dt>Payments that need 3-D Secure, and renewals, are not recorded here.</dt><dd>This site shares a Stripe account whose events go to another deployment. A card that succeeds at once is recorded in the same moment, which is why LIC-04 and ADD-04 work. A card that needs 3-D Secure can be charged without the licence ever appearing, and every renewal depends on the same events. Do not test with a 3-D Secure card.</dd></div>
<div><dt>Shared lines.</dt><dd>Not built. A fax line belongs to one person; only that person sees its faxes and sends from it.</dd></div>
<div><dt>An admin reading other people's faxes.</dt><dd>Not built, on purpose. The history shows each fax's line, direction, far end, status, pages and cost, and never the document, its file name or a preview. A fax is read only by the person whose line it is.</dd></div>
<div><dt>The fax itself by e-mail.</dt><dd>Not built, on purpose. The e-mail says a fax arrived, from whom, on which line and how many pages; the document is neither attached nor linked.</dd></div>
<div><dt>An automatic retry of a failed fax.</dt><dd>Not built. <b class="ui">Send again</b> is manual.</dd></div>
<div><dt>Stopping part of a multi-licence purchase.</dt><dd>Not possible. <b class="ui">Stop</b> ends a whole purchase: licences bought together (a quantity of 3) stop together. To keep some of them, buy them one at a time.</dd></div>
<div><dt>Lines above licences at the end of a period.</dt><dd>Not reconciled. If a company ends a period with more lines than licences, nothing takes a line away and nothing bills for it.</dd></div>
<div><dt>A released call number is not yet handed back to the carrier.</dt><dd>The nightly job only reports, and keeps the row, until the owner has checked it and switched it on. A release takes the number off the account at once and Bring back works, but the server's sentence "…then given back to the carrier" is true of a fax line and not yet of a call number.</dd></div>
<div><dt>The carrier's key was readable in a log.</dt><dd>The first real faxes wrote it in clear to a request log. It is masked now and rotating it at the carrier is recommended; nothing here tests that.</dd></div>
<div><dt>The backend runs as patches to compiled files.</dt><dd>A rebuild of the server from older source loses the fax changes until the operator applies them again. If fax stops working after a server rebuild, that is the first thing to check.</dd></div>
</dl>
</details>
</section>

<div class="tally" id="tally" role="region" aria-label="Results so far">
<div class="counts" role="group" aria-label="Show cases by result">
<button type="button" data-rf="all" aria-pressed="true"><b data-n="all">118</b><span>All</span></button>
<button type="button" data-rf="pass" aria-pressed="false"><b data-n="pass">0</b><span>Pass</span></button>
<button type="button" data-rf="fail" aria-pressed="false"><b data-n="fail">0</b><span>Fail</span></button>
<button type="button" data-rf="blocked" aria-pressed="false"><b data-n="blocked">0</b><span>Blocked</span></button>
<button type="button" data-rf="none" aria-pressed="false"><b data-n="none">118</b><span>Not run</span></button>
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
<option value="SET">01 Setup</option><option value="PS">02 Provider settings</option><option value="LIC">03 Licences on the Add-ons page</option><option value="ADD">04 Adding a fax line</option><option value="NUM">05 The line in Numbers</option><option value="PRM">06 Who may spend and release</option><option value="SND">07 Sending</option><option value="MON">08 Money and the meter</option><option value="RCV">09 Receiving</option><option value="HIS">10 Fax history</option><option value="COV">11 Cover page</option><option value="TWO">12 Doing things twice</option><option value="MOB">13 Phone and tablet</option><option value="OUT">14 Sign-out and notices</option><option value="REG">15 Nothing else broke</option><option value="CAL">16 Call numbers: price, release and Bring back</option><option value="OPS">17 Operator checks</option><option value="SIG">18 Confirming the signature check is enforcing</option>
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
<p class="fstate" id="fstate" aria-live="polite">Showing all 118 cases.</p>
<div class="confirm" id="resetConfirm" hidden role="group" aria-label="Confirm reset">
<p>Erase every result and note recorded in this browser? The notebook and the checklist are kept. This cannot be undone; copy the results first if you may need them.</p>
<button type="button" class="btn danger" id="resetYes">Erase results</button>
<button type="button" class="btn" id="resetNo">Keep them</button>
</div>
<p class="storage" id="storageNote" hidden>This browser is not saving anything for this page, so results last only until the page is closed. Copy the results before you leave.</p>
</div>

<main id="cases">

<section class="group" id="g-SET" data-group="SET">
<details open>
<summary><div class="srow">
<span class="gnum">01</span>
<h2>Setup</h2>
<span class="gmeta"><span>3 cases</span><span>about 4 min</span><span data-gtally>none recorded</span></span>
</div></summary>
<p class="gintro">Two sign-ins that stay open for the whole run: Admin A in one browser, User B in another (or in a private window). The third round of the fax work is in this build; groups and cases marked "Round 3 only" work once its server part is live too, and SET-03 checks that it is.</p>


<details class="case" id="SET-01" data-case="SET-01" data-g="SET" data-flags="smoke" data-min="2.0" data-r="" open>
<summary><span class="srow">
<span class="cid">SET-01</span>
<span class="ctitle">The portal opens and names its build</span>
<span class="chips"><span class="chip smoke" title="One of the dozen cases in the short run">Smoke run</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>

<ol class="steps"><li><div class="do">Open <a href="https://695.mycountrymobile.com" target="_blank" rel="noopener">695.mycountrymobile.com</a> and sign in as Admin A.</div></li><li><div class="do">Open <b class="ui">Dashboard</b>, <b class="ui">Inbox</b>, <b class="ui">Numbers</b> and <b class="ui">Billing</b> in turn.</div><div class="see"><span class="k">See</span><span>Each page draws. No blank page and no red error.</span></div></li><li><div class="do">Stay on <b class="ui">Inbox</b> for 30 seconds.</div><div class="see"><span class="k">See</span><span>Your numbers and conversations load, and you are not sent back to the sign-in page.</span></div></li><li><div class="do">Open <b class="ui">Billing → Licences &amp; resources</b>, then the tab <b class="ui">Fax</b>, and scroll below the fax lines.</div><div class="see"><span class="k">See</span><span>A card headed <span class="q">“History”</span>. If it is not there the round-3 portal is not on this site: stop and tell the developer.</span></div></li><li><div class="do">In a new tab open <a href="https://695.mycountrymobile.com/version.json" target="_blank" rel="noopener">695.mycountrymobile.com/version.json</a></div><div class="see obs"><span class="k">Observe</span><span>A few lines of text that name the build (a commit id). Copy the id into "Build tested" in the notebook above.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Every page opens, you stay signed in, round 3's History card is there, and the build id is in the notebook.</p>
<p class="why"><span class="k">Why it matters</span> Every result below is about one build; a result without it cannot be acted on.</p>
<fieldset class="result">
<legend>Result for SET-01</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-SET-01" id="r-SET-01-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-SET-01" id="r-SET-01-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-SET-01" id="r-SET-01-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-SET-01" id="r-SET-01-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-SET-01"><span class="k">Note</span>
<textarea id="n-SET-01" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="SET-02" data-case="SET-02" data-g="SET" data-flags="" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">SET-02</span>
<span class="ctitle">User B starts with no fax</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">In a second browser (or a private window) sign in as User B. Keep it open for the whole run.</div></li><li><div class="do">Look at the navigation and at <b class="ui">Inbox</b>.</div><div class="see"><span class="k">See</span><span>No <b class="ui">Fax</b> tab and nothing labelled <span class="q">“Fax number”</span>. If User B's role cannot open Inbox at all, that is a pass too.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> User B has no way to reach fax before a line is added for them.</p>
<p class="why"><span class="k">Why it matters</span> The Fax tab comes from having a line, so somebody without one must not see it.</p>
<fieldset class="result">
<legend>Result for SET-02</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-SET-02" id="r-SET-02-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-SET-02" id="r-SET-02-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-SET-02" id="r-SET-02-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-SET-02" id="r-SET-02-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-SET-02"><span class="k">Note</span>
<textarea id="n-SET-02" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="SET-03" data-case="SET-03" data-g="SET" data-flags="op" data-min="1.2" data-r="" open>
<summary><span class="srow">
<span class="cid">SET-03</span>
<span class="ctitle">Round 3 is on the server</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator (shell) <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">Read-only: <code>grep -c MCM_NUMBERS_ROUND3_V1 /var/www/prod/default-api/dist/routers/faxRoute.js</code></div><div class="see"><span class="k">See</span><span>A number above 0: default-api carries the third-round patch.</span></div></li><li><div class="do">Read-only: <code>grep -c x-fax-carrier /var/www/prod/sms-api/dist/src/index.js</code> and <code>grep -c 'fax/ledger' /var/www/prod/sms-api/dist/src/index.js</code></div><div class="see"><span class="k">See</span><span>Each prints a number above 0: the SMS service carries the third-round module.</span></div></li><li><div class="do">Read-only: <code>curl -s -o /dev/null -w '%{http_code}' -X POST localhost:3004/api/v1/fax/ledger</code></div><div class="see"><span class="k">See</span><span><code>401</code>, not <code>404</code>.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Both services carry round 3, so everything marked "Round 3 only" can be run.</p>
<p class="why"><span class="k">Why it matters</span> The page is deployed with the portal; if the server part is missing, the History, the notice and the release rules would fail for a reason that is not a bug in them.</p>
<fieldset class="result">
<legend>Result for SET-03</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-SET-03" id="r-SET-03-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-SET-03" id="r-SET-03-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-SET-03" id="r-SET-03-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-SET-03" id="r-SET-03-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-SET-03"><span class="k">Note</span>
<textarea id="n-SET-03" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>
</details>
</section>

<section class="group" id="g-PS" data-group="PS">
<details open>
<summary><div class="srow">
<span class="gnum">02</span>
<h2>Provider settings</h2>
<span class="gmeta"><span>7 cases</span><span>about 17 min</span><span data-gtally>none recorded</span></span>
</div></summary>
<p class="gintro">Every fax figure the portal shows is a setting on one row of the back office: <b class="ui">Add-ons</b>, the row whose Key is <code>fax</code>. Each case changes one setting, looks at the portal, and puts the setting back. Keep the back office open in one tab and the portal, signed in as Admin A, in another. After a change, reload the portal page: it shows at once or within a minute.</p>
<p class="gwarn" role="note"><span class="k">Warning</span> These settings are shared. A price, an on-sale switch or the Active switch applies to every company on this site, and a plan's line applies to every company on that plan. Finish each case to its last step so nothing is left changed. Never use <b class="ui">Delete</b> on the fax row.</p>

<details class="case" id="PS-01" data-case="PS-01" data-g="PS" data-flags="" data-min="2.4" data-r="" open>
<summary><span class="srow">
<span class="cid">PS-01</span>
<span class="ctitle">The fax settings, written down</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Back office, then Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>

<ol class="steps"><li><div class="do">Back office (<a href="https://admin-695.mycountrymobile.com" target="_blank" rel="noopener">admin-695.mycountrymobile.com</a>): open <b class="ui">Add-ons</b> and find the row whose Key is <code>fax</code>.</div><div class="see"><span class="k">See</span><span>Price <span class="q">“$10.00 + $0.79 set-up”</span>; Per <span class="q">“number”</span>; Purchasable <span class="q">“Yes”</span>; Included on <span class="q">“Every plan, as an add-on”</span>; Status <span class="q">“Active”</span>.</span></div></li><li><div class="do">Open the row's menu and choose <b class="ui">Edit</b>.</div><div class="see"><span class="k">See</span><span>A panel headed <span class="q">“Edit add-on”</span>.</span></div></li><li><div class="do">Copy into the notebook above: Price, Set-up fee (one-off), Maximum quantity (0 = no limit), Purchasable here, and anything listed under "Included on these plans".</div></li><li><div class="do">Copy the whole text of <b class="ui">Grants (optional JSON)</b> into the notebook, character for character.</div><div class="see obs"><span class="k">Observe</span><span>It should hold two figures: fax_included_pages (1000) and fax_max_pages_per_fax (100). How the field writes them is not fixed. If it shows anything other than a short line in curly brackets with those two figures, say so in the note and tell the developer before MON-02.</span></div></li><li><div class="do">Press <b class="ui">Cancel</b>.</div></li><li><div class="do">Portal, as Admin A: <b class="ui">Admin settings → Billing → Add-ons</b>. Find the fax card (named "Internet fax" unless it has been renamed) under <span class="q">“Per number”</span>.</div><div class="see"><span class="k">See</span><span><span class="q">“$10.00”</span> followed by <span class="q">“per number a month”</span>; <span class="q">“One-off fee”</span> with <span class="q">“$0.79”</span>; <span class="q">“Pages included”</span>: <span class="q">“1,000 a line, each month”</span>; <span class="q">“Most pages in one fax”</span>: <span class="q">“100”</span>; <span class="q">“Most licences an account may hold”</span>: <span class="q">“10”</span>. No "$0.00", no "$NaN", no "Price not set".</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The portal shows exactly what the back office holds, and every setting is in the notebook.</p>
<p class="why"><span class="k">Why it matters</span> Every later case that changes a setting is put back from what you write down here.</p>
<fieldset class="result">
<legend>Result for PS-01</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-PS-01" id="r-PS-01-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-PS-01" id="r-PS-01-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-PS-01" id="r-PS-01-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-PS-01" id="r-PS-01-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-PS-01"><span class="k">Note</span>
<textarea id="n-PS-01" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="PS-02" data-case="PS-02" data-g="PS" data-flags="set" data-min="2.8" data-r="" open>
<summary><span class="srow">
<span class="cid">PS-02</span>
<span class="ctitle">A new price reaches the portal</span>
<span class="chips"><span class="chip set" title="Changes a setting other companies share until it is put back">Changes a setting for everyone</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Back office, then Admin A <span class="dot">·</span> <span class="k">About</span> 3 min</p>

<ol class="steps"><li><div class="do">Back office: <b class="ui">Edit</b> the fax row, change <b class="ui">Price</b> to 11 and press <b class="ui">Update</b>.</div><div class="see"><span class="k">See</span><span>The row shows <span class="q">“$11.00 + $0.79 set-up”</span>.</span></div></li><li><div class="do">Admin A: reload the Add-ons page.</div><div class="see"><span class="k">See</span><span>The fax card shows <span class="q">“$11.00”</span>.</span></div></li><li><div class="do">Admin A: <b class="ui">Admin settings → People</b>, open any person's <b class="ui">More</b> menu and choose <b class="ui">Add a fax line</b>.</div><div class="see"><span class="k">See</span><span>A dialog headed <span class="q">“Add a fax line”</span>. <span class="q">“Fax licence, a month”</span> shows <span class="q">“$11.00”</span>.</span></div></li><li><div class="do">Press <b class="ui">Cancel</b>.</div></li><li><div class="do">Admin A: open <b class="ui">Billing → Plans &amp; pricing</b> and find the fax row under <span class="q">“Add-ons”</span>.</div><div class="see"><span class="k">See</span><span><span class="q">“$11.00”</span> with <span class="q">“a number a month”</span> and a one-off fee (<span class="q">“plus $0.79 once”</span>): the same price as the Add-ons card. Since round 3 nothing on this page, or on the Plan page's list of add-ons, is typed into the portal; they print the server's list.</span></div></li><li><div class="do">Back office: put <b class="ui">Price</b> back to the figure in the notebook and press <b class="ui">Update</b>.</div><div class="see"><span class="k">See</span><span>The row shows the old price.</span></div></li><li><div class="do">Admin A: reload the Add-ons page.</div><div class="see"><span class="k">See</span><span>The fax card shows the old price.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The price on the card, in the dialog and on the two pricing pages follows the back office both ways, and ends where it started.</p>
<p class="why"><span class="k">Why it matters</span> A customer must be quoted today's price, and the price is the provider's to change without a new release.</p>
<fieldset class="result">
<legend>Result for PS-02</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-PS-02" id="r-PS-02-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-PS-02" id="r-PS-02-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-PS-02" id="r-PS-02-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-PS-02" id="r-PS-02-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-PS-02"><span class="k">Note</span>
<textarea id="n-PS-02" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="PS-03" data-case="PS-03" data-g="PS" data-flags="set" data-min="2.8" data-r="" open>
<summary><span class="srow">
<span class="cid">PS-03</span>
<span class="ctitle">Off sale stops new lines, not the lines that exist</span>
<span class="chips"><span class="chip set" title="Changes a setting other companies share until it is put back">Changes a setting for everyone</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Back office, then Admin A <span class="dot">·</span> <span class="k">About</span> 3 min</p>

<ol class="steps"><li><div class="do">Back office: <b class="ui">Edit</b> the fax row, set <b class="ui">Purchasable here</b> to <span class="q">“No - shown, not sold here”</span>, type a sentence of your own in <b class="ui">Reason shown to the admin</b> (for example: Fax is paused for a test.) and press <b class="ui">Update</b>.</div><div class="see"><span class="k">See</span><span>Purchasable reads <span class="q">“No - ”</span> followed by your sentence.</span></div></li><li><div class="do">Admin A: reload the Add-ons page.</div><div class="see"><span class="k">See</span><span>The fax card is still there with its price and its <span class="q">“Pages included”</span> line. Where the buttons were it says your sentence. No <b class="ui">Buy licences</b>. The <span class="q">“Fax lines”</span> row says your sentence and has no <b class="ui">Add a fax line</b>.</span></div></li><li><div class="do"><b class="ui">People</b> → a <b class="ui">More</b> menu → <b class="ui">Add a fax line</b>.</div><div class="see"><span class="k">See</span><span>The dialog shows your sentence in a yellow box. No <span class="q">“Choose a number”</span>, no price, and only <b class="ui">Close</b>.</span></div></li><li><div class="do">Press <b class="ui">Close</b>.</div></li><li><div class="do">If Admin A owns the existing line +16146359495: open <b class="ui">Inbox → Fax</b>. (If not, skip this step and say so in the note.)</div><div class="see"><span class="k">See</span><span>The line is still in <span class="q">“Fax number”</span> and its conversations still open.</span></div></li><li><div class="do">Back office: set <b class="ui">Purchasable here</b> back to <span class="q">“Yes - can be bought”</span> and press <b class="ui">Update</b>.</div><div class="see"><span class="k">See</span><span>Purchasable reads <span class="q">“Yes”</span>.</span></div></li><li><div class="do">Admin A: reload the Add-ons page.</div><div class="see"><span class="k">See</span><span><b class="ui">Buy licences</b> and <b class="ui">Add a fax line</b> are back.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Off sale removes every way to buy a licence or add a line and shows the provider's own sentence, while the existing line keeps working.</p>
<p class="why"><span class="k">Why it matters</span> The provider must be able to pause sales without cutting off customers who already pay.</p>
<fieldset class="result">
<legend>Result for PS-03</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-PS-03" id="r-PS-03-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-PS-03" id="r-PS-03-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-PS-03" id="r-PS-03-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-PS-03" id="r-PS-03-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-PS-03"><span class="k">Note</span>
<textarea id="n-PS-03" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="PS-04" data-case="PS-04" data-g="PS" data-flags="set" data-min="2.0" data-r="" open>
<summary><span class="srow">
<span class="cid">PS-04</span>
<span class="ctitle">Not sold on one plan</span>
<span class="chips"><span class="chip set" title="Changes a setting other companies share until it is put back">Changes a setting for everyone</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Back office, then Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> Run PS-04, PS-05 and PS-06 together: the plan's line is removed at the end of PS-06.</p>
<ol class="steps"><li><div class="do">Back office: <b class="ui">Edit</b> the fax row. Under <span class="q">“Included on these plans”</span> choose the test company's plan in <span class="q">“Add a plan...”</span>.</div></li><li><div class="do">Set that plan's line to <span class="q">“Not available on this plan”</span> and press <b class="ui">Update</b>.</div><div class="see"><span class="k">See</span><span>Included on reads <span class="q">“1 plan blocked”</span>.</span></div></li><li><div class="do">Admin A: reload the Add-ons page.</div><div class="see"><span class="k">See</span><span>Where the buttons were the card says <span class="q">“Not available on your plan.”</span> The <span class="q">“Fax lines”</span> row says <span class="q">“Fax licences are not available on your plan.”</span> No <b class="ui">Buy licences</b>, no <b class="ui">Add a fax line</b>.</span></div></li><li><div class="do"><b class="ui">People</b> → a <b class="ui">More</b> menu → <b class="ui">Add a fax line</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“Fax licences are not available on your plan.”</span> Nothing to choose; only <b class="ui">Close</b>.</span></div></li><li><div class="do">Press <b class="ui">Close</b>. Leave the plan's line in place: the next two cases change it and PS-06 removes it.</div></li></ol>

<p class="expect"><span class="k">Expected result</span> A company on a blocked plan is told so and is offered nothing to buy.</p>
<p class="why"><span class="k">Why it matters</span> Which plans may have fax is the provider's decision, and it has to hold in every place a line can be added.</p>
<fieldset class="result">
<legend>Result for PS-04</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-PS-04" id="r-PS-04-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-PS-04" id="r-PS-04-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-PS-04" id="r-PS-04-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-PS-04" id="r-PS-04-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-PS-04"><span class="k">Note</span>
<textarea id="n-PS-04" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="PS-05" data-case="PS-05" data-g="PS" data-flags="set" data-min="1.6" data-r="" open>
<summary><span class="srow">
<span class="cid">PS-05</span>
<span class="ctitle">A plan with a price of its own</span>
<span class="chips"><span class="chip set" title="Changes a setting other companies share until it is put back">Changes a setting for everyone</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Back office, then Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> Follows PS-04.</p>
<ol class="steps"><li><div class="do">Back office: <b class="ui">Edit</b> the fax row, change that plan's line to <span class="q">“Add-on (extra, at this price)”</span>, type 7 in <span class="q">“Base price”</span> and press <b class="ui">Update</b>.</div><div class="see"><span class="k">See</span><span>Saved.</span></div></li><li><div class="do">Admin A: reload the Add-ons page.</div><div class="see"><span class="k">See</span><span>The fax card shows <span class="q">“$7.00”</span>, not the price in the notebook.</span></div></li><li><div class="do"><b class="ui">People</b> → a <b class="ui">More</b> menu → <b class="ui">Add a fax line</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“Fax licence, a month”</span> shows <span class="q">“$7.00”</span>.</span></div></li><li><div class="do">Press <b class="ui">Cancel</b>.</div></li></ol>

<p class="expect"><span class="k">Expected result</span> The plan's own price replaces the catalogue price everywhere the price is shown.</p>
<p class="why"><span class="k">Why it matters</span> What the card shows is what the purchase charges; two prices for one thing end in a refund.</p>
<fieldset class="result">
<legend>Result for PS-05</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-PS-05" id="r-PS-05-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-PS-05" id="r-PS-05-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-PS-05" id="r-PS-05-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-PS-05" id="r-PS-05-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-PS-05"><span class="k">Note</span>
<textarea id="n-PS-05" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="PS-06" data-case="PS-06" data-g="PS" data-flags="set" data-min="3.2" data-r="" open>
<summary><span class="srow">
<span class="cid">PS-06</span>
<span class="ctitle">Free on a plan, then back to normal</span>
<span class="chips"><span class="chip set" title="Changes a setting other companies share until it is put back">Changes a setting for everyone</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Back office, then Admin A <span class="dot">·</span> <span class="k">About</span> 3 min</p>
<p class="needs"><span class="k">Before this</span> Follows PS-05. If you stop before the last two steps the test company's plan stays free.</p>
<ol class="steps"><li><div class="do">Back office: <b class="ui">Edit</b> the fax row, change that plan's line to <span class="q">“Included (free on this plan)”</span> and press <b class="ui">Update</b>.</div><div class="see"><span class="k">See</span><span>Included on reads <span class="q">“1 plan free”</span>.</span></div></li><li><div class="do">Admin A: reload the Add-ons page.</div><div class="see"><span class="k">See</span><span>In place of a price the fax card says <span class="q">“Included with your plan”</span>. <span class="q">“How it is charged”</span> says <span class="q">“Included with your plan.”</span> There is no <span class="q">“One-off fee”</span> line. Beside the buttons: <span class="q">“Included with your plan, so adding it costs nothing.”</span></span></div></li><li><div class="do">Press <b class="ui">Buy licences</b>.</div><div class="see"><span class="k">See</span><span>A dialog saying <span class="q">“Included with your plan. Nothing is charged today, and nothing is added to your bill.”</span> A button <b class="ui">Add it to your plan</b> and no card form.</span></div></li><li><div class="do">Close the dialog with the cross. Do not press <b class="ui">Add it to your plan</b>: it would add a licence.</div></li><li><div class="do"><b class="ui">People</b> → a <b class="ui">More</b> menu → <b class="ui">Add a fax line</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“Fax licence, a month”</span> reads <span class="q">“No charge on your plan”</span>; <span class="q">“One-off fee”</span> reads <span class="q">“None”</span>.</span></div></li><li><div class="do">Press <b class="ui">Cancel</b>.</div></li><li><div class="do">Back office: <b class="ui">Edit</b> the fax row, press <b class="ui">Remove</b> on that plan's line and press <b class="ui">Update</b>.</div><div class="see"><span class="k">See</span><span>Included on reads <span class="q">“Every plan, as an add-on”</span> again.</span></div></li><li><div class="do">Admin A: reload the Add-ons page.</div><div class="see"><span class="k">See</span><span>The price and the one-off fee are back to the notebook's figures.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> A plan that includes fax says so in words, asks for no card, and the override is gone at the end.</p>
<p class="why"><span class="k">Why it matters</span> "$0.00" printed as a price is an offer somebody will hold us to; free must be said as free, and only where it is.</p>
<fieldset class="result">
<legend>Result for PS-06</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-PS-06" id="r-PS-06-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-PS-06" id="r-PS-06-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-PS-06" id="r-PS-06-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-PS-06" id="r-PS-06-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-PS-06"><span class="k">Note</span>
<textarea id="n-PS-06" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="PS-07" data-case="PS-07" data-g="PS" data-flags="set" data-min="2.4" data-r="" open>
<summary><span class="srow">
<span class="cid">PS-07</span>
<span class="ctitle">Deactivate hides fax, Activate brings it back</span>
<span class="chips"><span class="chip set" title="Changes a setting other companies share until it is put back">Changes a setting for everyone</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Back office, then Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>

<ol class="steps"><li><div class="do">Back office: the fax row's menu → <b class="ui">Deactivate</b>.</div><div class="see"><span class="k">See</span><span>Status reads <span class="q">“Inactive”</span>.</span></div></li><li><div class="do">Admin A: reload the Add-ons page.</div><div class="see"><span class="k">See</span><span>There is no fax card at all.</span></div></li><li><div class="do"><b class="ui">People</b> → a <b class="ui">More</b> menu → <b class="ui">Add a fax line</b>.</div><div class="see obs"><span class="k">Observe</span><span>A sentence saying fax licences are not on sale (the built-in one is <span class="q">“Fax licences are not on sale.”</span>; you see your own sentence from PS-03 instead if the back office kept it). Nothing to choose; only <b class="ui">Close</b>.</span></div></li><li><div class="do">Press <b class="ui">Close</b>.</div></li><li><div class="do">Back office: the fax row's menu → <b class="ui">Activate</b>.</div><div class="see"><span class="k">See</span><span>Status reads <span class="q">“Active”</span>.</span></div></li><li><div class="do">Admin A: reload the Add-ons page.</div><div class="see"><span class="k">See</span><span>The fax card is back and every figure is what it was in PS-01.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> An inactive row removes fax from sale completely, and activating it restores every figure.</p>
<p class="why"><span class="k">Why it matters</span> The Active switch is the provider's off switch for the whole product.</p>
<fieldset class="result">
<legend>Result for PS-07</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-PS-07" id="r-PS-07-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-PS-07" id="r-PS-07-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-PS-07" id="r-PS-07-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-PS-07" id="r-PS-07-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-PS-07"><span class="k">Note</span>
<textarea id="n-PS-07" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>
</details>
</section>

<section class="group" id="g-LIC" data-group="LIC">
<details open>
<summary><div class="srow">
<span class="gnum">03</span>
<h2>Licences on the Add-ons page</h2>
<span class="gmeta"><span>6 cases</span><span>about 10 min</span><span data-gtally>none recorded</span></span>
</div></summary>
<p class="gintro">Signed in as Admin A, on <b class="ui">Admin settings → Billing → Add-ons</b>. Run after Provider settings, while the account still reads 1 held, 1 in use, 0 spare.</p>


<details class="case" id="LIC-01" data-case="LIC-01" data-g="LIC" data-flags="smoke" data-min="1.6" data-r="" open>
<summary><span class="srow">
<span class="cid">LIC-01</span>
<span class="ctitle">The Add-ons page and the fax card</span>
<span class="chips"><span class="chip smoke" title="One of the dozen cases in the short run">Smoke run</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>

<ol class="steps"><li><div class="do">Open <b class="ui">Admin settings → Billing → Add-ons</b>.</div><div class="see"><span class="k">See</span><span>The page is headed <span class="q">“Add-ons”</span>. The first card is <span class="q">“What this page can and cannot tell you”</span> and says how many add-ons <span class="q">“are on your plan already”</span>. The cards below are grouped under <span class="q">“Per user licence”</span>, <span class="q">“Per number”</span> and <span class="q">“For the whole account”</span>.</span></div></li><li><div class="do">Read the fax card.</div><div class="see"><span class="k">See</span><span>A badge <span class="q">“On your plan”</span>. <span class="q">“What it saves you”</span>: <span class="q">“Replaces a physical fax line.”</span> <span class="q">“How it is charged”</span>: <span class="q">“Charged per number, each month.”</span> <span class="q">“One-off fee”</span>: <span class="q">“Charged once for each one, when it is bought.”</span> <span class="q">“Fax licences”</span>: <span class="q">“1 held · 1 in use · 0 spare”</span>. A row <span class="q">“On your plan: 1”</span> with <b class="ui">Stop</b> and <b class="ui">Buy licences</b>. A row <span class="q">“Fax lines”</span>: <span class="q">“All your fax licences are in use. Adding this line buys another.”</span> with <b class="ui">Add a fax line</b>.</span></div></li><li><div class="do">Press <b class="ui">How it works</b> on the fax card.</div><div class="see"><span class="k">See</span><span>Three sentences: a fax line is its own number and belongs to one person; a licence is used when a line is added and is billed whether or not it is in use; each line has its own pages each month.</span></div></li><li><div class="do">Press <b class="ui">Hide detail</b>.</div><div class="see"><span class="k">See</span><span>The three sentences close.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The card states the price, the fee, the three counts and what a licence is, with no figure missing or shown as zero.</p>
<p class="why"><span class="k">Why it matters</span> This card is where a customer decides to buy, so everything on it has to be true of their account.</p>
<fieldset class="result">
<legend>Result for LIC-01</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-LIC-01" id="r-LIC-01-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-LIC-01" id="r-LIC-01-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-LIC-01" id="r-LIC-01-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-LIC-01" id="r-LIC-01-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-LIC-01"><span class="k">Note</span>
<textarea id="n-LIC-01" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="LIC-02" data-case="LIC-02" data-g="LIC" data-flags="smoke" data-min="1.2" data-r="" open>
<summary><span class="srow">
<span class="cid">LIC-02</span>
<span class="ctitle">A licence that is in use cannot be stopped</span>
<span class="chips"><span class="chip smoke" title="One of the dozen cases in the short run">Smoke run</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> Run before LIC-04, while no licence is spare.</p>
<ol class="steps"><li><div class="do">Check the fax card reads <span class="q">“1 held · 1 in use · 0 spare”</span>, then press <b class="ui">Stop</b>.</div><div class="see"><span class="k">See</span><span>A question headed <span class="q">“Stop Internet fax?”</span></span></div></li><li><div class="do">Press <b class="ui">Keep it</b>.</div><div class="see"><span class="k">See</span><span>The question closes and nothing changes.</span></div></li><li><div class="do">Press <b class="ui">Stop</b> again, then <b class="ui">Stop at the end of the period</b>.</div><div class="see"><span class="k">See</span><span>A red message <span class="q">“Release a fax line first.”</span> The card still reads <span class="q">“1 held · 1 in use · 0 spare”</span> and nothing says <span class="q">“Stopping:”</span>.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The only licence, with a line using it, cannot be stopped.</p>
<p class="why"><span class="k">Why it matters</span> Stopping a licence under a working line would leave a line that nobody pays for.</p>
<fieldset class="result">
<legend>Result for LIC-02</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-LIC-02" id="r-LIC-02-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-LIC-02" id="r-LIC-02-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-LIC-02" id="r-LIC-02-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-LIC-02" id="r-LIC-02-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-LIC-02"><span class="k">Note</span>
<textarea id="n-LIC-02" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="LIC-03" data-case="LIC-03" data-g="LIC" data-flags="smoke" data-min="2.8" data-r="" open>
<summary><span class="srow">
<span class="cid">LIC-03</span>
<span class="ctitle">The price before you pay</span>
<span class="chips"><span class="chip smoke" title="One of the dozen cases in the short run">Smoke run</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 3 min</p>

<ol class="steps"><li><div class="do">Press <b class="ui">Buy licences</b> on the fax card.</div><div class="see"><span class="k">See</span><span>A dialog headed <span class="q">“Add Internet fax”</span>. <span class="q">“How many?”</span> starts at 1. Under it: <span class="q">“Up to 9. Charged per number.”</span></span></div></li><li><div class="do">Read the price table.</div><div class="see"><span class="k">See</span><span><span class="q">“1 × Internet fax, rest of this period”</span> with the days left and the monthly price under it; <span class="q">“Registration, 1 number”</span> with <span class="q">“One-off, charged in full”</span>, which is the one-off fee; a Tax line; <span class="q">“Total today”</span>; <span class="q">“Then, each month”</span> with <span class="q">“Added to the plan bill from the next period, before tax”</span>.</span></div></li><li><div class="do">Check the first line by hand: the monthly price ÷ the days in the period × the days left, to the cent.</div><div class="see"><span class="k">See</span><span>Example: $10.00 with 18 of 30 days left is $6.00. (A part-period that comes to under 51 cents is charged as $0.51.)</span></div></li><li><div class="do">Look at the Tax line.</div><div class="see obs"><span class="k">Observe</span><span>Either a percentage and an amount, or the word Tax with no amount and a short note. Write down which, and the amount, in the note.</span></div></li><li><div class="do">Press <b class="ui">+</b> once.</div><div class="see"><span class="k">See</span><span>Every amount doubles: <span class="q">“2 × …”</span> and <span class="q">“Registration, 2 numbers”</span>.</span></div></li><li><div class="do">Press <b class="ui">−</b> once.</div><div class="see"><span class="k">See</span><span>Back to one licence, as before.</span></div></li><li><div class="do">Leave the dialog open if you are going straight on to LIC-04. Otherwise close it with the cross.</div></li></ol>

<p class="expect"><span class="k">Expected result</span> The dialog shows what will be taken today, part by part, and the sum is right to the cent.</p>
<p class="why"><span class="k">Why it matters</span> The customer agrees to this table; the card must be charged exactly its last-but-one line.</p>
<fieldset class="result">
<legend>Result for LIC-03</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-LIC-03" id="r-LIC-03-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-LIC-03" id="r-LIC-03-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-LIC-03" id="r-LIC-03-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-LIC-03" id="r-LIC-03-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-LIC-03"><span class="k">Note</span>
<textarea id="n-LIC-03" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="LIC-04" data-case="LIC-04" data-g="LIC" data-flags="pay smoke" data-min="1.6" data-r="" open>
<summary><span class="srow">
<span class="cid">LIC-04</span>
<span class="ctitle">Buy one licence</span>
<span class="chips"><span class="chip smoke" title="One of the dozen cases in the short run">Smoke run</span><span class="chip pay" title="Takes a real charge on a real card">Real payment</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>

<ol class="steps"><li><div class="do">In the <b class="ui">Buy licences</b> dialog, with <span class="q">“How many?”</span> at 1, choose or enter the card. Use a card that does not ask for 3-D Secure.</div></li><li><div class="do">Write the <span class="q">“Total today”</span> amount in this case's note.</div></li><li><div class="do">Press <b class="ui">Pay $…</b> once (the button carries the total).</div><div class="see"><span class="k">See</span><span>A green message <span class="q">“Payment completed successfully”</span>. The dialog closes. No 3-D Secure window.</span></div></li><li><div class="do">Read the fax card.</div><div class="see"><span class="k">See</span><span><span class="q">“2 held · 1 in use · 1 spare”</span>. <span class="q">“On your plan: 2”</span>. The <span class="q">“Fax lines”</span> row now says <span class="q">“1 fax licence spare. This uses it — nothing extra to buy.”</span></span></div></li></ol>
<p class="caution"><span class="k">Take care</span> If the message ends "…will appear on your account shortly", or the card still reads 1 held after a reload, record Fail and do NOT pay again. If a 3-D Secure window opens, close it, record Blocked and use another card.</p>
<p class="expect"><span class="k">Expected result</span> One payment, and the licence is on the account at once: 2 held, 1 spare.</p>
<p class="why"><span class="k">Why it matters</span> This site cannot hear about payments that complete later, so the licence has to be recorded in the same moment the card is charged.</p>
<fieldset class="result">
<legend>Result for LIC-04</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-LIC-04" id="r-LIC-04-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-LIC-04" id="r-LIC-04-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-LIC-04" id="r-LIC-04-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-LIC-04" id="r-LIC-04-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-LIC-04"><span class="k">Note</span>
<textarea id="n-LIC-04" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="LIC-05" data-case="LIC-05" data-g="LIC" data-flags="" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">LIC-05</span>
<span class="ctitle">Where the licences show on Billing</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> LIC-04 passed.</p>
<ol class="steps"><li><div class="do">Open <b class="ui">Billing → Licences &amp; resources</b>, tab <b class="ui">Licences</b>.</div><div class="see"><span class="k">See</span><span>Under the plan seats, one line for each fax licence purchase with its quantity and the price it was bought at (the existing line's reads like <span class="q">“1 × $0 a number a month”</span>, the new one <span class="q">“1 × $10 a number a month”</span>), and a line <span class="q">“Add-ons, a month”</span>.</span></div></li><li><div class="do">Open the tab <b class="ui">Fax</b>.</div><div class="see"><span class="k">See</span><span>A card <span class="q">“Fax lines”</span> with <span class="q">“Period”</span> and this month's name. <span class="q">“Fax licences”</span>: <span class="q">“2 held · 1 in use · 1 spare”</span>. <span class="q">“Pages included”</span>: <span class="q">“1,000 a line, each month”</span>. One line for +16146359495 with its owner's name and <span class="q">“… of 1,000 included pages used”</span>. At the foot: <span class="q">“Received faxes cost nothing and are not counted.”</span></span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Billing shows each purchase at the price it was bought at, and the same three counts as the Add-ons card.</p>
<p class="why"><span class="k">Why it matters</span> The bill and the catalogue have to tell one story about what is held.</p>
<fieldset class="result">
<legend>Result for LIC-05</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-LIC-05" id="r-LIC-05-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-LIC-05" id="r-LIC-05-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-LIC-05" id="r-LIC-05-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-LIC-05" id="r-LIC-05-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-LIC-05"><span class="k">Note</span>
<textarea id="n-LIC-05" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="LIC-06" data-case="LIC-06" data-g="LIC" data-flags="fax opt" data-min="2.0" data-r="" open>
<summary><span class="srow">
<span class="cid">LIC-06</span>
<span class="ctitle">A plan with no fax rates</span>
<span class="chips"><span class="chip fax" title="Needs a fax number outside the company">Needs outside fax</span><span class="chip opt" title="May be left Not run; say why in the note">Optional</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> An admin of a company on a plan with no fax rate card <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> Round 3 only. Needs a company on a plan with no fax rate card. The back office will not save a plan without one, so only an older plan has none: ask the operator whether one exists, and leave as Not run if not.</p>
<ol class="steps"><li><div class="do"><b class="ui">Billing → Add-ons</b>: read the fax card.</div><div class="see"><span class="k">See</span><span>In place of the buttons the card says <span class="q">“Fax is not available on your plan yet.”</span> The <span class="q">“Fax lines”</span> row says the same. No <b class="ui">Buy licences</b> and no <b class="ui">Add a fax line</b>.</span></div></li><li><div class="do"><b class="ui">People</b> → a <b class="ui">More</b> menu → <b class="ui">Add a fax line</b>.</div><div class="see"><span class="k">See</span><span>The same sentence in a yellow box. Nothing to choose; only <b class="ui">Close</b>.</span></div></li><li><div class="do">If the company has a fax line: <b class="ui">Inbox → Fax → New → Send New Fax</b>, attach the 1-page PDF, put the outside fax number in <span class="q">“To:”</span> and press <b class="ui">Send Fax</b>.</div><div class="see"><span class="k">See</span><span>A message: <span class="q">“Faxes cannot be sent on your plan yet: it has no fax rates. Faxes you receive are not affected.”</span> The panel stays open with the file still attached. Nothing is charged and no fax appears in the conversation.</span></div></li><li><div class="do">From the outside fax, send a fax to that line.</div></li><li><div class="do">Look at the line's conversations.</div><div class="see"><span class="k">See</span><span>The fax arrived: faxes you receive are not affected.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> A plan with no fax rates is not sold fax, and a send from it is refused in words that say what is missing and what still works.</p>
<p class="why"><span class="k">Why it matters</span> With no rate card there is nothing to price a page by; selling the plan a licence would sell something that cannot be used.</p>
<fieldset class="result">
<legend>Result for LIC-06</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-LIC-06" id="r-LIC-06-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-LIC-06" id="r-LIC-06-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-LIC-06" id="r-LIC-06-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-LIC-06" id="r-LIC-06-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-LIC-06"><span class="k">Note</span>
<textarea id="n-LIC-06" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>
</details>
</section>

<section class="group" id="g-ADD" data-group="ADD">
<details open>
<summary><div class="srow">
<span class="gnum">04</span>
<h2>Adding a fax line</h2>
<span class="gmeta"><span>8 cases</span><span>about 13 min</span><span data-gtally>none recorded</span></span>
</div></summary>
<p class="gintro">A line always uses a licence, and adding a line is never itself a payment. With a spare licence nothing is paid. With none spare the same dialog sells one licence first and then adds the line.</p>


<details class="case" id="ADD-01" data-case="ADD-01" data-g="ADD" data-flags="" data-min="2.4" data-r="" open>
<summary><span class="srow">
<span class="cid">ADD-01</span>
<span class="ctitle">The dialog when a licence is spare</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> LIC-04 passed (one licence spare).</p>
<ol class="steps"><li><div class="do"><b class="ui">Admin settings → People</b> → User B's <b class="ui">More</b> menu → <b class="ui">Add a fax line</b>.</div><div class="see"><span class="k">See</span><span>A dialog <span class="q">“Add a fax line”</span>: <span class="q">“A fax line is its own number, for fax only. User B keeps the number they already have — this is a second one.”</span> A tinted box: <span class="q">“1 fax licence spare. This uses it — nothing extra to buy.”</span> No price and no "$" anywhere.</span></div></li><li><div class="do">Look at the rest of the dialog.</div><div class="see"><span class="k">See</span><span><span class="q">“United States”</span> with <span class="q">“Local”</span> beside it, and no way to choose another country or type. <span class="q">“Area code — optional”</span> with <span class="q">“Leave it blank to see what is free anywhere in the US.”</span> Under <span class="q">“Choose a number”</span>, up to twelve numbers, all starting +1.</span></div></li><li><div class="do">Type an area code that has no fax numbers free (try 999).</div><div class="see"><span class="k">See</span><span><span class="q">“No fax numbers are free in area code 999 right now. Try another, or clear it.”</span></span></div></li><li><div class="do">Clear the area code.</div><div class="see"><span class="k">See</span><span>The list of numbers comes back.</span></div></li><li><div class="do">Click one number.</div><div class="see"><span class="k">See</span><span>The number is highlighted and <b class="ui">Add fax line</b> can be pressed.</span></div></li><li><div class="do">Leave the dialog open for ADD-02, or press <b class="ui">Cancel</b>.</div></li></ol>

<p class="expect"><span class="k">Expected result</span> With a licence spare the dialog says so, shows no price, and offers United States local numbers only.</p>
<p class="why"><span class="k">Why it matters</span> Somebody who already owns a licence must never be asked for a card.</p>
<fieldset class="result">
<legend>Result for ADD-01</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-ADD-01" id="r-ADD-01-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-ADD-01" id="r-ADD-01-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-ADD-01" id="r-ADD-01-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-ADD-01" id="r-ADD-01-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-ADD-01"><span class="k">Note</span>
<textarea id="n-ADD-01" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="ADD-02" data-case="ADD-02" data-g="ADD" data-flags="smoke" data-min="2.4" data-r="" open>
<summary><span class="srow">
<span class="cid">ADD-02</span>
<span class="ctitle">Add the line with the spare licence: no payment</span>
<span class="chips"><span class="chip smoke" title="One of the dozen cases in the short run">Smoke run</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> LIC-04 passed (one licence spare).</p>
<ol class="steps"><li><div class="do">If the dialog is not open: <b class="ui">People</b> → User B's <b class="ui">More</b> menu → <b class="ui">Add a fax line</b>, then click one number.</div></li><li><div class="do">Write the chosen number in the notebook as L2.</div></li><li><div class="do">Press <b class="ui">Add fax line</b> (press it twice quickly if you like).</div><div class="see"><span class="k">See</span><span>The button turns into a spinner. Then a green message: <span class="q">“L2 is now User B's fax line.”</span> The dialog closes. No card was asked for.</span></div></li><li><div class="do">Open <b class="ui">Billing → Add-ons</b> and read the fax card.</div><div class="see"><span class="k">See</span><span><span class="q">“2 held · 2 in use · 0 spare”</span>. <span class="q">“Fax lines”</span>: <span class="q">“All your fax licences are in use. Adding this line buys another.”</span></span></div></li><li><div class="do">Open <b class="ui">Numbers → All numbers</b>.</div><div class="see"><span class="k">See</span><span>L2 is in the table once, with a <span class="q">“FAX”</span> badge. One line was added, not two.</span></div></li><li><div class="do">Open <b class="ui">Directory → People</b> and look at User B's caller ID. (The People list under Admin settings has no caller ID column.)</div><div class="see obs"><span class="k">Observe</span><span>Whatever it was before: a voice number, or none. It is not L2.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The line exists, it is User B's, the spare licence is now in use, and nothing was paid.</p>
<p class="why"><span class="k">Why it matters</span> Adding a line on a licence already paid for must cost nothing and must not change the person's phone identity.</p>
<fieldset class="result">
<legend>Result for ADD-02</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-ADD-02" id="r-ADD-02-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-ADD-02" id="r-ADD-02-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-ADD-02" id="r-ADD-02-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-ADD-02" id="r-ADD-02-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-ADD-02"><span class="k">Note</span>
<textarea id="n-ADD-02" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="ADD-03" data-case="ADD-03" data-g="ADD" data-flags="" data-min="2.0" data-r="" open>
<summary><span class="srow">
<span class="cid">ADD-03</span>
<span class="ctitle">With no licence spare, the price comes first</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> ADD-02 passed (no licence spare).</p>
<ol class="steps"><li><div class="do"><b class="ui">Numbers → All numbers</b> → <b class="ui">Add fax line</b>.</div><div class="see"><span class="k">See</span><span>The same dialog, saying <span class="q">“It belongs to one person, and their faxes arrive in their Inbox.”</span> A box: <span class="q">“All your fax licences are in use. Adding this line buys another.”</span> with <span class="q">“Fax licence, a month”</span> (the price), <span class="q">“One-off fee”</span> (the fee) and <span class="q">“Due today, before tax”</span> with the days left in the period (example: $6.00 + $0.79 = $6.79). A list <span class="q">“Who is the line for?”</span></span></div></li><li><div class="do">Choose Admin A in <span class="q">“Who is the line for?”</span></div></li><li><div class="do">Click one number and write it in the notebook as L3.</div></li><li><div class="do">Press <b class="ui">Continue to payment</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“One fax licence, for L3 — Admin A's fax line. The number is added as soon as the licence is on the account; adding it costs nothing more.”</span> A price table like the one in LIC-03, for one licence.</span></div></li><li><div class="do">Press <b class="ui">Back</b>.</div><div class="see"><span class="k">See</span><span>The list of numbers again. Nothing has been bought.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Before any card is asked for, the dialog says a licence will be bought, what it costs a month and what is due today.</p>
<p class="why"><span class="k">Why it matters</span> Nobody should find out at the payment form that adding a line costs money.</p>
<fieldset class="result">
<legend>Result for ADD-03</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-ADD-03" id="r-ADD-03-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-ADD-03" id="r-ADD-03-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-ADD-03" id="r-ADD-03-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-ADD-03" id="r-ADD-03-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-ADD-03"><span class="k">Note</span>
<textarea id="n-ADD-03" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="ADD-04" data-case="ADD-04" data-g="ADD" data-flags="pay" data-min="2.0" data-r="" open>
<summary><span class="srow">
<span class="cid">ADD-04</span>
<span class="ctitle">Buy a licence and add the line in one go</span>
<span class="chips"><span class="chip pay" title="Takes a real charge on a real card">Real payment</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> ADD-03 passed.</p>
<ol class="steps"><li><div class="do">In the dialog from ADD-03 (Admin A chosen, L3 clicked) press <b class="ui">Continue to payment</b>.</div></li><li><div class="do">Choose or enter the card, and write <span class="q">“Total today”</span> in this case's note.</div></li><li><div class="do">Press <b class="ui">Pay $…</b> once.</div><div class="see"><span class="k">See</span><span>Briefly <span class="q">“Waiting for the fax licence to show on the account. This usually takes a few seconds.”</span>, then a green message: <span class="q">“L3 is now Admin A's fax line.”</span> The dialog closes.</span></div></li><li><div class="do">Open <b class="ui">Numbers → All numbers</b>.</div><div class="see"><span class="k">See</span><span>L2 and L3 are in the table with a <span class="q">“FAX”</span> badge. No strip above the table saying "Setting up" or "Not confirmed".</span></div></li><li><div class="do">Open <b class="ui">Billing → Add-ons</b> and read the fax card.</div><div class="see"><span class="k">See</span><span><span class="q">“3 held · 3 in use · 0 spare”</span>.</span></div></li></ol>
<p class="caution"><span class="k">Take care</span> If a yellow box says the licence "has not appeared on the account yet": record Fail, do NOT pay again, and press <b class="ui">Check again</b> after a minute. If the yellow notice says the licence "is paid for and is spare" and L3 could not be added, that is not a failure of the payment: choose another number (nothing more is charged) and say so in the note.</p>
<p class="expect"><span class="k">Expected result</span> One payment buys one licence, and the line is added on it without a second step.</p>
<p class="why"><span class="k">Why it matters</span> The old purchase could charge a card and deliver nothing; here the money always buys something the customer can see.</p>
<fieldset class="result">
<legend>Result for ADD-04</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-ADD-04" id="r-ADD-04-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-ADD-04" id="r-ADD-04-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-ADD-04" id="r-ADD-04-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-ADD-04" id="r-ADD-04-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-ADD-04"><span class="k">Note</span>
<textarea id="n-ADD-04" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="ADD-05" data-case="ADD-05" data-g="ADD" data-flags="set" data-min="2.4" data-r="" open>
<summary><span class="srow">
<span class="cid">ADD-05</span>
<span class="ctitle">The most licences an account may hold</span>
<span class="chips"><span class="chip set" title="Changes a setting other companies share until it is put back">Changes a setting for everyone</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Back office, then Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> ADD-04 passed (3 held, 3 in use).</p>
<ol class="steps"><li><div class="do">Back office: <b class="ui">Add-ons</b> → fax → <b class="ui">Edit</b> → set <b class="ui">Maximum quantity (0 = no limit)</b> to 3 and press <b class="ui">Update</b>. (If the account holds a number other than 3, use that number.)</div><div class="see"><span class="k">See</span><span>Saved.</span></div></li><li><div class="do">Admin A: reload the Add-ons page.</div><div class="see"><span class="k">See</span><span><span class="q">“Most licences an account may hold”</span>: <span class="q">“3”</span>. Beside <span class="q">“On your plan: 3”</span>: <span class="q">“This account already holds as many fax licences as it may.”</span> No <b class="ui">Buy licences</b>. <span class="q">“Fax lines”</span>: <span class="q">“Every fax licence is in use, and this account already holds the most it may: 3. Release a fax line to free a licence.”</span> No <b class="ui">Add a fax line</b>.</span></div></li><li><div class="do"><b class="ui">People</b> → a <b class="ui">More</b> menu → <b class="ui">Add a fax line</b>.</div><div class="see"><span class="k">See</span><span>The same sentence in a yellow box. Nothing to choose and nothing to pay; only <b class="ui">Close</b>.</span></div></li><li><div class="do">Press <b class="ui">Close</b>.</div></li><li><div class="do">Back office: put <b class="ui">Maximum quantity</b> back to the figure in the notebook and press <b class="ui">Update</b>.</div><div class="see"><span class="k">See</span><span>Saved.</span></div></li><li><div class="do">Admin A: reload the Add-ons page.</div><div class="see"><span class="k">See</span><span><b class="ui">Buy licences</b> is offered again and <span class="q">“Most licences an account may hold”</span> reads the notebook's figure.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> At the limit nothing more is sold and the screen says why; the limit is back afterwards.</p>
<p class="why"><span class="k">Why it matters</span> A purchase that must be refused should never reach the card form.</p>
<fieldset class="result">
<legend>Result for ADD-05</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-ADD-05" id="r-ADD-05-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-ADD-05" id="r-ADD-05-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-ADD-05" id="r-ADD-05-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-ADD-05" id="r-ADD-05-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-ADD-05"><span class="k">Note</span>
<textarea id="n-ADD-05" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="ADD-06" data-case="ADD-06" data-g="ADD" data-flags="opt" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">ADD-06</span>
<span class="ctitle">On a trial</span>
<span class="chips"><span class="chip opt" title="May be left Not run; say why in the note">Optional</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> An admin of a company on a trial <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> Needs a company on a trial. Leave as Not run if you have none.</p>
<ol class="steps"><li><div class="do"><b class="ui">People</b> → a <b class="ui">More</b> menu → <b class="ui">Add a fax line</b>. If numbers are offered, choose one and press the button.</div><div class="see obs"><span class="k">Observe</span><span>Either the dialog offers nothing and says why, or a red message: <span class="q">“Buying numbers isn’t available on a trial. Upgrade your plan to add numbers.”</span> Nothing is held, bought or added.</span></div></li><li><div class="do"><b class="ui">Billing → Add-ons</b> → <b class="ui">Buy licences</b>.</div><div class="see"><span class="k">See</span><span>A dialog whose price box says <span class="q">“Add-ons can be bought once the trial has been upgraded to a paid plan.”</span> and has no <b class="ui">Pay</b> button.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> A trial company cannot add a fax line or buy a licence, and is told to upgrade.</p>
<p class="why"><span class="k">Why it matters</span> A trial has no paid period to bill a licence against.</p>
<fieldset class="result">
<legend>Result for ADD-06</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-ADD-06" id="r-ADD-06-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-ADD-06" id="r-ADD-06-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-ADD-06" id="r-ADD-06-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-ADD-06" id="r-ADD-06-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-ADD-06"><span class="k">Note</span>
<textarea id="n-ADD-06" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="ADD-07" data-case="ADD-07" data-g="ADD" data-flags="" data-min="0.4" data-r="" open>
<summary><span class="srow">
<span class="cid">ADD-07</span>
<span class="ctitle">An ordinary user cannot add a line</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">As User B look for a way to add a fax line: the <b class="ui">People</b> row menus, <b class="ui">Numbers</b>, and the fax card on <b class="ui">Billing → Add-ons</b>.</div><div class="see"><span class="k">See</span><span>None of them offers <b class="ui">Add a fax line</b> or <b class="ui">Add fax line</b>. If User B's role cannot open these pages at all, that is a pass too.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Only somebody who may both buy and assign numbers is offered the button.</p>
<p class="why"><span class="k">Why it matters</span> Adding a line can spend the company's money and takes a number from the carrier.</p>
<fieldset class="result">
<legend>Result for ADD-07</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-ADD-07" id="r-ADD-07-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-ADD-07" id="r-ADD-07-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-ADD-07" id="r-ADD-07-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-ADD-07" id="r-ADD-07-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-ADD-07"><span class="k">Note</span>
<textarea id="n-ADD-07" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="ADD-08" data-case="ADD-08" data-g="ADD" data-flags="" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">ADD-08</span>
<span class="ctitle">Add number is unchanged</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do"><b class="ui">Numbers → All numbers</b> → <b class="ui">Add number</b>.</div><div class="see"><span class="k">See</span><span>The ordinary number order. It asks nothing about fax.</span></div></li><li><div class="do">Close it without buying.</div></li></ol>

<p class="expect"><span class="k">Expected result</span> Buying a voice number works as it always did and does not mention fax.</p>
<p class="why"><span class="k">Why it matters</span> Fax moved to its own button; the old path must not still sell it.</p>
<fieldset class="result">
<legend>Result for ADD-08</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-ADD-08" id="r-ADD-08-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-ADD-08" id="r-ADD-08-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-ADD-08" id="r-ADD-08-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-ADD-08" id="r-ADD-08-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-ADD-08"><span class="k">Note</span>
<textarea id="n-ADD-08" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>
</details>
</section>

<section class="group" id="g-NUM" data-group="NUM">
<details open>
<summary><div class="srow">
<span class="gnum">05</span>
<h2>The line in Numbers</h2>
<span class="gmeta"><span>8 cases</span><span>about 12 min</span><span data-gtally>none recorded</span></span>
</div></summary>
<p class="gintro">Signed in as Admin A, on <b class="ui">Admin settings → Numbers → All numbers</b>. The buttons at the end of a row are round icons; hover over one to read its name.</p>


<details class="case" id="NUM-01" data-case="NUM-01" data-g="NUM" data-flags="smoke" data-min="1.2" data-r="" open>
<summary><span class="srow">
<span class="cid">NUM-01</span>
<span class="ctitle">What a fax row shows</span>
<span class="chips"><span class="chip smoke" title="One of the dozen cases in the short run">Smoke run</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> ADD-02 passed (L2 exists).</p>
<ol class="steps"><li><div class="do">On <b class="ui">Numbers → All numbers</b> find L2's row.</div><div class="see"><span class="k">See</span><span>A <span class="q">“FAX”</span> badge beside the number and no <span class="q">“Not routed”</span> badge. Label <span class="q">“Fax DID”</span>. Assigned to: User B. Forwarded to: <span class="q">“Faxes go to User B's Inbox”</span>. Type <span class="q">“Local”</span>. Features <span class="q">“Fax”</span>.</span></div></li><li><div class="do">Hover over the round buttons at the end of L2's row.</div><div class="see"><span class="k">See</span><span>Exactly three: <b class="ui">Reassign fax line</b>, <b class="ui">Edit Label</b>, <b class="ui">Release Number</b>. None of Assign Number, Swap Number, Remove Assignment, Set Forwarding, Update Forwarding, Remove Forwarding or Make main number.</span></div></li><li><div class="do">Look at a voice number that has no forwarding, if there is one.</div><div class="see"><span class="k">See</span><span>It still carries <span class="q">“Not routed”</span>: that badge has only gone from fax lines.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> A fax row says whose Inbox its faxes reach and offers only the three actions that make sense for it.</p>
<p class="why"><span class="k">Why it matters</span> A fax line takes no calls; call actions on it would write call handling onto a number that never rings.</p>
<fieldset class="result">
<legend>Result for NUM-01</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-NUM-01" id="r-NUM-01-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-NUM-01" id="r-NUM-01-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-NUM-01" id="r-NUM-01-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-NUM-01" id="r-NUM-01-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-NUM-01"><span class="k">Note</span>
<textarea id="n-NUM-01" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="NUM-02" data-case="NUM-02" data-g="NUM" data-flags="" data-min="0.4" data-r="" open>
<summary><span class="srow">
<span class="cid">NUM-02</span>
<span class="ctitle">Rename the line</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">L2 → <b class="ui">Edit Label</b>, type Accounts fax, press <b class="ui">Save label</b>.</div><div class="see"><span class="k">See</span><span>The Label column reads <span class="q">“Accounts fax”</span>. Everything else on the row is unchanged.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The label changes and nothing else does.</p>
<p class="why"><span class="k">Why it matters</span> The label is the only thing that tells three fax lines apart at a glance.</p>
<fieldset class="result">
<legend>Result for NUM-02</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-NUM-02" id="r-NUM-02-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-NUM-02" id="r-NUM-02-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-NUM-02" id="r-NUM-02-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-NUM-02" id="r-NUM-02-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-NUM-02"><span class="k">Note</span>
<textarea id="n-NUM-02" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="NUM-03" data-case="NUM-03" data-g="NUM" data-flags="" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">NUM-03</span>
<span class="ctitle">Give a line to somebody else</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> ADD-04 passed (L3 exists).</p>
<ol class="steps"><li><div class="do">L3 → <b class="ui">Reassign fax line</b>.</div><div class="see"><span class="k">See</span><span>A dialog <span class="q">“Reassign fax line”</span> that begins: <span class="q">“L3 is Admin A's fax line. This changes who it belongs to and nothing else: the number, its label and its licence stay as they are.”</span> A list <span class="q">“Give it to”</span> without Admin A in it. The button cannot be pressed yet.</span></div></li><li><div class="do">Choose User B and press <b class="ui">Reassign fax line</b>.</div><div class="see"><span class="k">See</span><span>A green message: <span class="q">“L3 is now User B's fax line.”</span> The row reads <span class="q">“Faxes go to User B's Inbox”</span>.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The line changes hands in one step and the row says whose it is now.</p>
<p class="why"><span class="k">Why it matters</span> People leave and change jobs; the number and its history have to move without being bought again.</p>
<fieldset class="result">
<legend>Result for NUM-03</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-NUM-03" id="r-NUM-03-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-NUM-03" id="r-NUM-03-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-NUM-03" id="r-NUM-03-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-NUM-03" id="r-NUM-03-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-NUM-03"><span class="k">Note</span>
<textarea id="n-NUM-03" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="NUM-04" data-case="NUM-04" data-g="NUM" data-flags="" data-min="1.6" data-r="" open>
<summary><span class="srow">
<span class="cid">NUM-04</span>
<span class="ctitle">Take a line off somebody, then assign it</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> NUM-03 passed.</p>
<ol class="steps"><li><div class="do">L3 → <b class="ui">Reassign fax line</b> → choose <span class="q">“Nobody — take it off User B and leave it unassigned”</span> → <b class="ui">Reassign fax line</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“L3 is no longer assigned to anyone. Its faxes reach no Inbox until it is given to somebody.”</span> The row reads <span class="q">“Nobody”</span> and, in amber, <span class="q">“Not assigned to anyone, so its faxes reach no Inbox”</span>. Its first button is now <b class="ui">Assign fax line</b>.</span></div></li><li><div class="do">Open <b class="ui">Billing → Add-ons</b> and read the fax card.</div><div class="see"><span class="k">See</span><span>Still <span class="q">“3 held · 3 in use · 0 spare”</span>: a line nobody holds still uses its licence.</span></div></li><li><div class="do">Back on <b class="ui">Numbers</b>: L3 → <b class="ui">Assign fax line</b>.</div><div class="see"><span class="k">See</span><span>A dialog <span class="q">“Assign fax line”</span> that begins <span class="q">“L3 is not assigned to anyone, so its faxes reach no Inbox.”</span> A list <span class="q">“Who is it for?”</span> with no "Nobody" in it.</span></div></li><li><div class="do">Choose Admin A and press <b class="ui">Assign fax line</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“L3 is now Admin A's fax line.”</span></span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> An unassigned line is shown as nobody's, in amber, keeps its licence, and can be given to somebody again.</p>
<p class="why"><span class="k">Why it matters</span> An unassigned line silently swallows faxes; the screen has to say so where an admin will see it.</p>
<fieldset class="result">
<legend>Result for NUM-04</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-NUM-04" id="r-NUM-04-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-NUM-04" id="r-NUM-04-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-NUM-04" id="r-NUM-04-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-NUM-04" id="r-NUM-04-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-NUM-04"><span class="k">Note</span>
<textarea id="n-NUM-04" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="NUM-05" data-case="NUM-05" data-g="NUM" data-flags="" data-min="2.0" data-r="" open>
<summary><span class="srow">
<span class="cid">NUM-05</span>
<span class="ctitle">Release a line</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> NUM-04 passed (L3 is Admin A's).</p>
<ol class="steps"><li><div class="do">L3 → <b class="ui">Release Number</b>.</div><div class="see"><span class="k">See</span><span>A dialog <span class="q">“Release fax number”</span>: <span class="q">“Release L3? Admin A loses this fax line at once and can no longer send or receive faxes on it. For 30 days it can be brought back from Numbers › Released — unassigned. After 30 days it cannot be brought back. Its fax licence becomes spare, and is still billed until you remove it on the Add-ons page.”</span> The 30 is the server's figure: with none from the server it says <span class="q">“For a limited time”</span> and <span class="q">“After that”</span>. It names no date on which the carrier gets the number.</span></div></li><li><div class="do">Press <b class="ui">Cancel</b>.</div><div class="see"><span class="k">See</span><span>The dialog closes and L3 is still in the table.</span></div></li><li><div class="do">L3 → <b class="ui">Release Number</b> → <b class="ui">Release fax number</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“Number released. It is kept for 30 days in case you need it back, then given back to the carrier.”</span> L3 leaves the table.</span></div></li><li><div class="do">Open <b class="ui">Billing → Add-ons</b> and read the fax card.</div><div class="see"><span class="k">See</span><span><span class="q">“3 held · 2 in use · 1 spare”</span>.</span></div></li><li><div class="do">Reload <b class="ui">Inbox → Fax</b>.</div><div class="see"><span class="k">See</span><span>L3 is no longer in <span class="q">“Fax number”</span>.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Releasing takes the line away at once, frees its licence, and says the licence is still billed.</p>
<p class="why"><span class="k">Why it matters</span> A released number that stays at the carrier keeps costing the provider; a customer must also know the licence charge goes on.</p>
<fieldset class="result">
<legend>Result for NUM-05</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-NUM-05" id="r-NUM-05-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-NUM-05" id="r-NUM-05-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-NUM-05" id="r-NUM-05-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-NUM-05" id="r-NUM-05-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-NUM-05"><span class="k">Note</span>
<textarea id="n-NUM-05" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="NUM-06" data-case="NUM-06" data-g="NUM" data-flags="" data-min="1.6" data-r="" open>
<summary><span class="srow">
<span class="cid">NUM-06</span>
<span class="ctitle">Bring a released line back</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> NUM-05 passed. Only somebody who may release numbers is offered Bring back (the PRM group).</p>
<ol class="steps"><li><div class="do"><b class="ui">Numbers → Released</b>.</div><div class="see"><span class="k">See</span><span>Above the table a panel <span class="q">“Can still be brought back”</span>: <span class="q">“A released number can be brought back for 30 days. It comes back unassigned, with no call handling. After 30 days it cannot be brought back.”</span> Its columns are <span class="q">“Number”</span>, <span class="q">“Label”</span> and <span class="q">“Time left to bring it back”</span>. L3's row reads <span class="q">“30 days left”</span> (or 29: the server's count) and has a <b class="ui">Bring back</b> button. There is no "Goes back on" date.</span></div></li><li><div class="do">Press <b class="ui">Bring back</b> on L3.</div><div class="see"><span class="k">See</span><span>The button reads <span class="q">“Bringing back…”</span> for a moment. Then a green message in the server's own words: <span class="q">“… is back on the account. It is unassigned and has no forwarding; set those up again from Numbers.”</span> L3 leaves the panel.</span></div></li><li><div class="do">Open <b class="ui">Numbers → All numbers</b>.</div><div class="see"><span class="k">See</span><span>L3 is back with its <span class="q">“FAX”</span> badge, assigned to <span class="q">“Nobody”</span>, with <span class="q">“Not assigned to anyone, so its faxes reach no Inbox”</span>.</span></div></li><li><div class="do">Open <b class="ui">Billing → Add-ons</b> and read the fax card.</div><div class="see"><span class="k">See</span><span><span class="q">“3 held · 3 in use · 0 spare”</span> again.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Inside the time the server allows a released line comes back, unassigned, and uses a licence again.</p>
<p class="why"><span class="k">Why it matters</span> Release is the one fax action that is easy to press by mistake.</p>
<fieldset class="result">
<legend>Result for NUM-06</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-NUM-06" id="r-NUM-06-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-NUM-06" id="r-NUM-06-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-NUM-06" id="r-NUM-06-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-NUM-06" id="r-NUM-06-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-NUM-06"><span class="k">Note</span>
<textarea id="n-NUM-06" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="NUM-07" data-case="NUM-07" data-g="NUM" data-flags="" data-min="2.4" data-r="" open>
<summary><span class="srow">
<span class="cid">NUM-07</span>
<span class="ctitle">A fax line is never offered as a call number</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> NUM-06 passed (L3 is on the account and unassigned).</p>
<ol class="steps"><li><div class="do"><b class="ui">Admin settings → People</b> → any <b class="ui">More</b> menu → <b class="ui">Assign a number</b>.</div><div class="see obs"><span class="k">Observe</span><span>Voice numbers are offered. The fax lines are not, although L3 is unassigned.</span></div></li><li><div class="do">Close it without choosing.</div></li><li><div class="do"><b class="ui">Directory → People</b> → User B's row menu → <b class="ui">Assign caller ID</b> (or <b class="ui">Change caller ID</b>). User B holds L2.</div><div class="see obs"><span class="k">Observe</span><span>No fax line is offered as a caller ID, not even User B's own L2. Since round 3 the server marks each of a person's numbers that is a fax line, so the list is right when an admin edits somebody else.</span></div></li><li><div class="do">Close it without choosing.</div></li><li><div class="do"><b class="ui">Inbox → SMS / MMS</b>, open <span class="q">“Your number”</span>.</div><div class="see"><span class="k">See</span><span>No fax line is listed as a number to text from.</span></div></li><li><div class="do">Open a call queue and its list of numbers to add.</div><div class="see obs"><span class="k">Observe</span><span>No fax line is offered as a queue number.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> In every place a number is picked for calls or texts, the fax lines are absent.</p>
<p class="why"><span class="k">Why it matters</span> A fax line used as a caller ID or a queue number would ring nowhere and bill wrongly.</p>
<fieldset class="result">
<legend>Result for NUM-07</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-NUM-07" id="r-NUM-07-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-NUM-07" id="r-NUM-07-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-NUM-07" id="r-NUM-07-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-NUM-07" id="r-NUM-07-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-NUM-07"><span class="k">Note</span>
<textarea id="n-NUM-07" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="NUM-08" data-case="NUM-08" data-g="NUM" data-flags="" data-min="2.4" data-r="" open>
<summary><span class="srow">
<span class="cid">NUM-08</span>
<span class="ctitle">Release again, then stop one licence</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> NUM-07 done.</p>
<ol class="steps"><li><div class="do"><b class="ui">Numbers</b> → L3 → <b class="ui">Release Number</b> → <b class="ui">Release fax number</b>.</div><div class="see"><span class="k">See</span><span>Released as in NUM-05. The fax card on Add-ons reads <span class="q">“3 held · 2 in use · 1 spare”</span>.</span></div></li><li><div class="do">Open <b class="ui">Billing → Add-ons</b>.</div><div class="see"><span class="k">See</span><span>With licences from more than one purchase the fax card has one <b class="ui">Stop</b> for each, named by what it is, for example <span class="q">“Stop 1 at $10 a number a month”</span>.</span></div></li><li><div class="do">Press the <b class="ui">Stop</b> for a licence you bought in this run (not the one at $0), then <b class="ui">Stop at the end of the period</b>.</div><div class="see obs"><span class="k">Observe</span><span>A green message saying it ends with the current plan period. Under the card: <span class="q">“Stopping: 1 ends”</span> and a date. The card reads <span class="q">“3 held · 2 in use · 0 spare”</span> until that date: the stopped licence is still held, and still counts towards the most you may hold, but it is no longer spare because it is not staying.</span></div></li><li><div class="do">Open <b class="ui">Billing → Licences &amp; resources → Licences</b>.</div><div class="see"><span class="k">See</span><span>The line for that licence now says <span class="q">“ends”</span> and the date.</span></div></li><li><div class="do">Back on Add-ons, press a <b class="ui">Stop</b> that is still there and confirm.</div><div class="see"><span class="k">See</span><span>A red message <span class="q">“Release a fax line first.”</span> Two licences carry on and two lines use them.</span></div></li><li><div class="do"><b class="ui">People</b> → a <b class="ui">More</b> menu → <b class="ui">Add a fax line</b>.</div><div class="see"><span class="k">See</span><span>The dialog does not say a licence is spare: a stopped licence cannot carry a new line. It says <span class="q">“All your fax licences are in use. Adding this line buys another.”</span> with the price and <span class="q">“Due today, before tax”</span>. Press <b class="ui">Cancel</b>.</span></div></li></ol>
<p class="caution"><span class="k">Take care</span> Stopping cannot be taken back from this screen. From here on the company has +16146359495 and L2 in use, and L3 waiting out its 30 days.</p>
<p class="expect"><span class="k">Expected result</span> A spare licence can be stopped, it is clear which purchase is ending, a stopped licence is no longer offered to a new line, and a licence still in use cannot be stopped.</p>
<p class="why"><span class="k">Why it matters</span> Stopping the wrong purchase, at the wrong price, is a billing dispute; and a line added on a licence that is already leaving would outlive it.</p>
<fieldset class="result">
<legend>Result for NUM-08</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-NUM-08" id="r-NUM-08-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-NUM-08" id="r-NUM-08-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-NUM-08" id="r-NUM-08-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-NUM-08" id="r-NUM-08-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-NUM-08"><span class="k">Note</span>
<textarea id="n-NUM-08" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>
</details>
</section>

<section class="group" id="g-PRM" data-group="PRM">
<details open>
<summary><div class="srow">
<span class="gnum">06</span>
<h2>Who may spend and release</h2>
<span class="gmeta"><span>3 cases</span><span>about 3 min</span><span data-gtally>none recorded</span></span>
</div></summary>
<p class="gintro">Round 3 only (the server part). Buying or stopping an add-on now needs Billing → Change Plan, and releasing a number, or bringing one back, needs Virtual Number → Release. The account owner always passes. These cases need <b class="ui">Admin C</b>: an admin of the same company whose role holds Virtual Number → Buy and Assign Number and neither Virtual Number → Release nor Billing → Change Plan, and who is not the account owner. Run them here, while no licence is spare, so that nothing in them can succeed by accident.</p>
<p class="gwarn" role="note"><span class="k">Warning</span> PRM-02 presses Pay with the card. The server should refuse before any money moves; if it does not, a real payment is taken and the case is a Fail.</p>

<details class="case" id="PRM-01" data-case="PRM-01" data-g="PRM" data-flags="opt" data-min="0.4" data-r="" open>
<summary><span class="srow">
<span class="cid">PRM-01</span>
<span class="ctitle">Somebody who may not change what the company pays cannot stop an add-on</span>
<span class="chips"><span class="chip opt" title="May be left Not run; say why in the note">Optional</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin C <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> Round 3 only. Needs Admin C. Run now, while every licence is in use, so that a refusal that does not come cannot stop anything.</p>
<ol class="steps"><li><div class="do"><b class="ui">Billing → Add-ons</b>, the fax card: <b class="ui">Stop</b>, then <b class="ui">Stop at the end of the period</b>.</div><div class="see obs"><span class="k">Observe</span><span>A red message in the server's own words saying that the person's role does not allow it. Write the sentence in the note. The card does not say <span class="q">“Stopping:”</span>. If the message is <span class="q">“Release a fax line first.”</span> instead, the permission check did not refuse: record Fail.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The server refuses before it looks at the licence, and nothing is stopped.</p>
<p class="why"><span class="k">Why it matters</span> Stopping an add-on commits the company's money, and until round 3 any signed-in member could do it with a hand-made request.</p>
<fieldset class="result">
<legend>Result for PRM-01</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-PRM-01" id="r-PRM-01-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-PRM-01" id="r-PRM-01-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-PRM-01" id="r-PRM-01-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-PRM-01" id="r-PRM-01-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-PRM-01"><span class="k">Note</span>
<textarea id="n-PRM-01" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="PRM-02" data-case="PRM-02" data-g="PRM" data-flags="pay opt" data-min="1.2" data-r="" open>
<summary><span class="srow">
<span class="cid">PRM-02</span>
<span class="ctitle">May add a fax line, may not buy the licence for it</span>
<span class="chips"><span class="chip pay" title="Takes a real charge on a real card">Real payment</span><span class="chip opt" title="May be left Not run; say why in the note">Optional</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin C <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> Round 3 only. Needs Admin C, and the account reading 0 spare (after NUM-08).</p>
<ol class="steps"><li><div class="do"><b class="ui">People</b> → a <b class="ui">More</b> menu → <b class="ui">Add a fax line</b>, click one number and press <b class="ui">Continue to payment</b>.</div><div class="see"><span class="k">See</span><span>The price table with <span class="q">“Total today”</span>. The dialog cannot know that this person may not buy: adding a line and buying a licence are different permissions.</span></div></li><li><div class="do">Choose the card and press <b class="ui">Pay $…</b>.</div><div class="see obs"><span class="k">Observe</span><span>A yellow box: the server's own sentence, then <span class="q">“Nothing was charged and no fax line was added. A fax licence has to be bought by somebody who may change what the company pays for, on Billing › Add-ons. Once a licence is spare you can add this line with it.”</span> The card form is gone. Nothing was charged: look in the Stripe dashboard if you can.</span></div></li><li><div class="do">Press <b class="ui">Back</b>.</div><div class="see"><span class="k">See</span><span>The list of numbers again, and the dialog still works. Close it.</span></div></li></ol>
<p class="caution"><span class="k">Take care</span> This presses Pay with a real card. If a payment is taken instead (a licence appears, or Stripe shows a charge), record Fail at once and tell the operator: the permission check is not enforcing.</p>
<p class="expect"><span class="k">Expected result</span> The purchase is refused before any money moves, and the dialog says what was and was not done and who can do it.</p>
<p class="why"><span class="k">Why it matters</span> A person who may add lines but not spend must not be able to spend by pressing the button the dialog offers.</p>
<fieldset class="result">
<legend>Result for PRM-02</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-PRM-02" id="r-PRM-02-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-PRM-02" id="r-PRM-02-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-PRM-02" id="r-PRM-02-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-PRM-02" id="r-PRM-02-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-PRM-02"><span class="k">Note</span>
<textarea id="n-PRM-02" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="PRM-03" data-case="PRM-03" data-g="PRM" data-flags="opt" data-min="1.2" data-r="" open>
<summary><span class="srow">
<span class="cid">PRM-03</span>
<span class="ctitle">Release and Bring back are for people who may release</span>
<span class="chips"><span class="chip opt" title="May be left Not run; say why in the note">Optional</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin C, then Admin A <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> Round 3 only. Needs Admin C and a number in the Released panel (L3 from NUM-08).</p>
<ol class="steps"><li><div class="do">Admin C: <b class="ui">Numbers → All numbers</b>. Look at the round buttons at the end of a voice row and of a fax row.</div><div class="see"><span class="k">See</span><span>No <b class="ui">Release Number</b> on any row.</span></div></li><li><div class="do">Admin C: <b class="ui">Numbers → Released</b>.</div><div class="see"><span class="k">See</span><span>The panel <span class="q">“Can still be brought back”</span> lists L3 with its time left, and has no <b class="ui">Bring back</b> button.</span></div></li><li><div class="do">Admin A, the account owner: the same two pages.</div><div class="see"><span class="k">See</span><span><b class="ui">Release Number</b> and <b class="ui">Bring back</b> are there: nothing was taken from the people who may.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Only somebody whose role holds Virtual Number → Release is offered either action.</p>
<p class="why"><span class="k">Why it matters</span> The release routes asked for a permission no role has, and only logged, so any member could give the company's numbers away.</p>
<fieldset class="result">
<legend>Result for PRM-03</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-PRM-03" id="r-PRM-03-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-PRM-03" id="r-PRM-03-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-PRM-03" id="r-PRM-03-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-PRM-03" id="r-PRM-03-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-PRM-03"><span class="k">Note</span>
<textarea id="n-PRM-03" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>
</details>
</section>

<section class="group" id="g-SND" data-group="SND">
<details open>
<summary><div class="srow">
<span class="gnum">07</span>
<h2>Sending</h2>
<span class="gmeta"><span>10 cases</span><span>about 21 min</span><span data-gtally>none recorded</span></span>
</div></summary>
<p class="gintro">User B sends from L2. Follow the page counts exactly: the Money group assumes L2 has used 3 pages when this group ends.</p>


<details class="case" id="SND-01" data-case="SND-01" data-g="SND" data-flags="smoke" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">SND-01</span>
<span class="ctitle">The Fax tab belongs to the line's owner</span>
<span class="chips"><span class="chip smoke" title="One of the dozen cases in the short run">Smoke run</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B, then Admin A <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> ADD-02 passed (L2 is User B's).</p>
<ol class="steps"><li><div class="do">User B: reload the portal and open <b class="ui">Inbox</b>.</div><div class="see"><span class="k">See</span><span><b class="ui">Inbox</b> is in the navigation and has a <b class="ui">Fax</b> tab, although User B's role has no "send fax". <span class="q">“Fax number”</span> holds L2 and nothing else.</span></div></li><li><div class="do">Admin A: <b class="ui">Inbox → Fax</b>, open <span class="q">“Fax number”</span>.</div><div class="see"><span class="k">See</span><span>L2 is not in Admin A's list.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Having a line gives User B the Fax tab; not having L2 keeps it out of Admin A's.</p>
<p class="why"><span class="k">Why it matters</span> A fax line is private to one person, and the line itself is what grants access.</p>
<fieldset class="result">
<legend>Result for SND-01</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-SND-01" id="r-SND-01-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-SND-01" id="r-SND-01-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-SND-01" id="r-SND-01-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-SND-01" id="r-SND-01-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-SND-01"><span class="k">Note</span>
<textarea id="n-SND-01" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="SND-02" data-case="SND-02" data-g="SND" data-flags="" data-min="2.0" data-r="" open>
<summary><span class="srow">
<span class="cid">SND-02</span>
<span class="ctitle">The new-fax panel and the files it refuses</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B <span class="dot">·</span> <span class="k">About</span> 2 min</p>

<ol class="steps"><li><div class="do"><b class="ui">New</b> → <b class="ui">Send New Fax</b>.</div><div class="see"><span class="k">See</span><span>A panel <span class="q">“New fax”</span>. <span class="q">“From:”</span> is L2. <span class="q">“To:”</span> is empty. <span class="q">“Upload a PDF”</span>. A box <b class="ui">Add a cover page</b>, not ticked (the COV group). Above the buttons: <span class="q">“1,000 of 1,000 included pages left this month on this line.”</span> and <span class="q">“A fax is one PDF. Attach it above, then send.”</span></span></div></li><li><div class="do">Attach the .docx (drag it onto the box if the file chooser hides it).</div><div class="see"><span class="k">See</span><span><span class="q">“Only PDF files are allowed”</span></span></div></li><li><div class="do">Attach the PDF over 10 MB.</div><div class="see"><span class="k">See</span><span><span class="q">“PDF file size must be 10MB or less”</span></span></div></li><li><div class="do">Attach the 3-page PDF.</div><div class="see"><span class="k">See</span><span>The file's name, its size, <span class="q">“PDF”</span> and <span class="q">“3 pages”</span>. <span class="q">“This fax is inside the allowance — nothing extra to pay.”</span></span></div></li><li><div class="do">Leave the panel open for the next case.</div></li></ol>

<p class="expect"><span class="k">Expected result</span> Only a PDF of 10 MB or less is accepted, its pages are counted, and the panel says what the fax will cost before it is sent.</p>
<p class="why"><span class="k">Why it matters</span> The page count shown here is what the charge is worked out from.</p>
<fieldset class="result">
<legend>Result for SND-02</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-SND-02" id="r-SND-02-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-SND-02" id="r-SND-02-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-SND-02" id="r-SND-02-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-SND-02" id="r-SND-02-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-SND-02"><span class="k">Note</span>
<textarea id="n-SND-02" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="SND-03" data-case="SND-03" data-g="SND" data-flags="" data-min="0.4" data-r="" open>
<summary><span class="srow">
<span class="cid">SND-03</span>
<span class="ctitle">A fax to your own company is refused</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">With the 3-page PDF attached, type +16146359495 in <span class="q">“To:”</span> and press <b class="ui">Send Fax</b>.</div><div class="see"><span class="k">See</span><span>Refused: <span class="q">“You can not send fax to your own company DID number.”</span> The panel stays open. Nothing appears in the list of conversations.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The fax is refused and nothing is sent or counted.</p>
<p class="why"><span class="k">Why it matters</span> Faxing between two numbers of one company is not supported; it must fail cleanly, not half-send.</p>
<fieldset class="result">
<legend>Result for SND-03</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-SND-03" id="r-SND-03-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-SND-03" id="r-SND-03-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-SND-03" id="r-SND-03-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-SND-03" id="r-SND-03-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-SND-03"><span class="k">Note</span>
<textarea id="n-SND-03" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="SND-04" data-case="SND-04" data-g="SND" data-flags="fax smoke" data-min="4.4" data-r="" open>
<summary><span class="srow">
<span class="cid">SND-04</span>
<span class="ctitle">Send a three-page fax to an outside number</span>
<span class="chips"><span class="chip smoke" title="One of the dozen cases in the short run">Smoke run</span><span class="chip fax" title="Needs a fax number outside the company">Needs outside fax</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B <span class="dot">·</span> <span class="k">About</span> 4 min</p>
<p class="needs"><span class="k">Before this</span> ADD-02 passed (L2 is User B's). Name the 3-page PDF as the checklist says (a capital and a space), so its name can be read back.</p>
<ol class="steps"><li><div class="do">If the panel is not open: <b class="ui">New</b> → <b class="ui">Send New Fax</b>, and attach the 3-page PDF.</div></li><li><div class="do">Type the outside fax number in <span class="q">“To:”</span> and press <b class="ui">Send Fax</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“Fax sent. 3 pages came from the allowance — nothing was charged. 997 pages left on this line this month.”</span> The panel closes. A conversation with the outside number appears, tagged <span class="q">“Sent”</span>.</span></div></li><li><div class="do">Open the conversation.</div><div class="see obs"><span class="k">Observe</span><span>The file's own name exactly as you attached it (for example <span class="q">“Three Pages Test.pdf”</span>), not a string of letters and digits; <span class="q">“3 pages”</span>; and the status <span class="q">“Sending…”</span> in amber. Before the fax is final a figure may or may not be shown beside the status: write down what you see.</span></div></li><li><div class="do">Leave the conversation open and do not press anything, not even the refresh button.</div><div class="see"><span class="k">See</span><span>Within a minute or a few the status becomes <span class="q">“Delivered”</span> (green) by itself: since round 3 the open conversation asks again every 5 seconds while a fax in it is on its way. Beside it: <span class="q">“Not charged”</span>. The conversation's row in the list says <span class="q">“Delivered”</span> too.</span></div></li><li><div class="do">At the outside fax machine, look at what arrived.</div><div class="see"><span class="k">See</span><span>All 3 pages, legible.</span></div></li><li><div class="do">Press the open control on the fax (<b class="ui">Open PDF</b>).</div><div class="see"><span class="k">See</span><span>The PDF that was sent, in a new tab.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The fax arrives complete, is called by the name it was attached under, turns to Delivered and Not charged without a reload, and the line has 997 pages left.</p>
<p class="why"><span class="k">Why it matters</span> This is the product: a page that leaves here must arrive there, and be counted once. Until round 3 a fax went on saying Sending long after the carrier had answered.</p>
<fieldset class="result">
<legend>Result for SND-04</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-SND-04" id="r-SND-04-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-SND-04" id="r-SND-04-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-SND-04" id="r-SND-04-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-SND-04" id="r-SND-04-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-SND-04"><span class="k">Note</span>
<textarea id="n-SND-04" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="SND-05" data-case="SND-05" data-g="SND" data-flags="" data-min="1.6" data-r="" open>
<summary><span class="srow">
<span class="cid">SND-05</span>
<span class="ctitle">All, Sent, Received, Failed</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> SND-04 passed.</p>
<ol class="steps"><li><div class="do">In the conversation, above the faxes, press <b class="ui">Sent</b>.</div><div class="see"><span class="k">See</span><span>The fax you sent.</span></div></li><li><div class="do">Press <b class="ui">Received</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“Nothing to show”</span> and <span class="q">“No received faxes in this conversation.”</span></span></div></li><li><div class="do">Press <b class="ui">Failed</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“No failed faxes in this conversation.”</span></span></div></li><li><div class="do">Press <b class="ui">All</b>.</div><div class="see"><span class="k">See</span><span>The fax again.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Each choice shows only its own kind of fax, and says so plainly when there are none.</p>
<p class="why"><span class="k">Why it matters</span> In a long conversation the failed faxes are the ones somebody is looking for.</p>
<fieldset class="result">
<legend>Result for SND-05</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-SND-05" id="r-SND-05-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-SND-05" id="r-SND-05-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-SND-05" id="r-SND-05-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-SND-05" id="r-SND-05-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-SND-05"><span class="k">Note</span>
<textarea id="n-SND-05" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="SND-06" data-case="SND-06" data-g="SND" data-flags="" data-min="6.0" data-r="" open>
<summary><span class="srow">
<span class="cid">SND-06</span>
<span class="ctitle">A fax that fails gives its page back</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B <span class="dot">·</span> <span class="k">About</span> 6 min</p>
<p class="needs"><span class="k">Before this</span> SND-04 passed.</p>
<ol class="steps"><li><div class="do"><b class="ui">New</b> → <b class="ui">Send New Fax</b>: attach the 1-page PDF, put the number that is not a fax machine in <span class="q">“To:”</span>, press <b class="ui">Send Fax</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“Fax sent. 1 page came from the allowance — nothing was charged. 996 pages left on this line this month.”</span></span></div></li><li><div class="do">Open that conversation and leave it open, pressing nothing, until the status is final. It can take several minutes.</div><div class="see obs"><span class="k">Observe</span><span><span class="q">“Failed”</span> (red); then a plain sentence about what happened and what to do; the carrier's own code in small print beginning <span class="q">“Carrier code:”</span>; <span class="q">“Not charged”</span>; and under it <b class="ui">Send again</b>. There is no line beginning "Reason:" any more. Write the sentence and the code in the note. For a number that answers but is not a fax machine the sentence is likely to read <span class="q">“The number answered, but it is not a fax machine. Nothing was charged - check the number: Send again will not help unless a fax machine answers it.”</span> Another sentence is right too if it says what happened and what to do, and says nothing was charged.</span></div></li><li><div class="do">Look at the list of conversations.</div><div class="see"><span class="k">See</span><span>This conversation's row ends with the word <span class="q">“Failed”</span>, with a capital, not the stored word "failed".</span></div></li><li><div class="do"><b class="ui">New</b> → <b class="ui">Send New Fax</b>, and read the line above the buttons.</div><div class="see"><span class="k">See</span><span><span class="q">“997 of 1,000 included pages left this month on this line.”</span> The failed fax gave its page back.</span></div></li><li><div class="do">Close the panel.</div></li></ol>

<p class="expect"><span class="k">Expected result</span> A failed fax says why in a sentence, keeps the carrier's code in small print, costs nothing, and its page returns to the allowance.</p>
<p class="why"><span class="k">Why it matters</span> Nobody should pay, in money or in pages, for a fax that did not arrive, and "Fax Signaling Error" says nothing about what to do. The first real fax on this site failed this way.</p>
<fieldset class="result">
<legend>Result for SND-06</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-SND-06" id="r-SND-06-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-SND-06" id="r-SND-06-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-SND-06" id="r-SND-06-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-SND-06" id="r-SND-06-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-SND-06"><span class="k">Note</span>
<textarea id="n-SND-06" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="SND-07" data-case="SND-07" data-g="SND" data-flags="" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">SND-07</span>
<span class="ctitle">Send again asks first</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> SND-06 passed.</p>
<ol class="steps"><li><div class="do">Press <b class="ui">Send again</b> on the failed fax.</div><div class="see"><span class="k">See</span><span>A dialog <span class="q">“Send again”</span>: <span class="q">“Send this fax to … again? It has 1 page. This fax is inside the allowance — nothing extra to pay.”</span> with <b class="ui">Cancel</b> and <b class="ui">Send fax</b>.</span></div></li><li><div class="do">Press <b class="ui">Cancel</b>.</div><div class="see"><span class="k">See</span><span>Nothing is sent; the conversation is unchanged.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Only a failed fax that you sent has Send again, and it says what sending again costs before it sends.</p>
<p class="why"><span class="k">Why it matters</span> Send again can spend pages or money, so it has to ask.</p>
<fieldset class="result">
<legend>Result for SND-07</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-SND-07" id="r-SND-07-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-SND-07" id="r-SND-07-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-SND-07" id="r-SND-07-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-SND-07" id="r-SND-07-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-SND-07"><span class="k">Note</span>
<textarea id="n-SND-07" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="SND-08" data-case="SND-08" data-g="SND" data-flags="opt" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">SND-08</span>
<span class="ctitle">A PDF whose pages cannot be counted</span>
<span class="chips"><span class="chip opt" title="May be left Not run; say why in the note">Optional</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do"><b class="ui">New</b> → <b class="ui">Send New Fax</b>, and attach a password-protected PDF.</div><div class="see"><span class="k">See</span><span><span class="q">“page count unavailable”</span>, and a sentence that it <span class="q">“will be sent as a single page - check your bill if it is longer.”</span></span></div></li><li><div class="do">Close the panel without sending.</div></li></ol>

<p class="expect"><span class="k">Expected result</span> An uncountable document is said to be uncountable, not shown as one page.</p>
<p class="why"><span class="k">Why it matters</span> "1 page" on a document nobody could read would be a wrong price stated as a fact.</p>
<fieldset class="result">
<legend>Result for SND-08</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-SND-08" id="r-SND-08-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-SND-08" id="r-SND-08-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-SND-08" id="r-SND-08-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-SND-08" id="r-SND-08-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-SND-08"><span class="k">Note</span>
<textarea id="n-SND-08" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="SND-09" data-case="SND-09" data-g="SND" data-flags="" data-min="0.4" data-r="" open>
<summary><span class="srow">
<span class="cid">SND-09</span>
<span class="ctitle">The fax carries the attached file's own name</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> SND-04 passed. Round 3 only: the name is kept by the SMS service's third-round module.</p>
<ol class="steps"><li><div class="do">Open the conversation of the 3-page fax from SND-04 and read the title of its bubble.</div><div class="see"><span class="k">See</span><span>The name the PDF had when you attached it (for example <span class="q">“Three Pages Test.pdf”</span>): your capital letters and your spaces. Not the long string of letters and digits the file is stored under.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> A fax is called by the name its sender knows it by. (That its document still opens an hour later is checked in RCV-05.)</p>
<p class="why"><span class="k">Why it matters</span> The first real fax showed the random name the file was stored under, which nobody could recognise.</p>
<fieldset class="result">
<legend>Result for SND-09</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-SND-09" id="r-SND-09-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-SND-09" id="r-SND-09-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-SND-09" id="r-SND-09-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-SND-09" id="r-SND-09-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-SND-09"><span class="k">Note</span>
<textarea id="n-SND-09" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="SND-10" data-case="SND-10" data-g="SND" data-flags="" data-min="3.6" data-r="" open>
<summary><span class="srow">
<span class="cid">SND-10</span>
<span class="ctitle">A fax in the Failed view appears by itself</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B <span class="dot">·</span> <span class="k">About</span> 4 min</p>
<p class="needs"><span class="k">Before this</span> SND-06 passed. The fax fails, so its page goes back to the allowance: wait until it reads Failed before the Money group.</p>
<ol class="steps"><li><div class="do"><b class="ui">New</b> → <b class="ui">Send New Fax</b>: attach the 1-page PDF, put the number that is not a fax machine in <span class="q">“To:”</span>, press <b class="ui">Send Fax</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“Fax sent. 1 page came from the allowance — nothing was charged. … pages left on this line this month.”</span></span></div></li><li><div class="do">Open that conversation and press <b class="ui">Failed</b>. Then press nothing more.</div><div class="see"><span class="k">See</span><span>The failed fax of SND-06 is listed. The new fax, still on its way, is not: the whole conversation is watched meanwhile, every 5 seconds, without marking anything read.</span></div></li><li><div class="do">Wait, without pressing anything or reloading. It can take several minutes.</div><div class="see"><span class="k">See</span><span>The new fax appears in the Failed view by itself: <span class="q">“Failed”</span> (red), its sentence, its small print <span class="q">“Carrier code:”</span> and <b class="ui">Send again</b>. You did not press refresh.</span></div></li><li><div class="do">Press <b class="ui">All</b>.</div><div class="see"><span class="k">See</span><span>Both failed faxes are there, and none of them says <span class="q">“Sending…”</span> any more.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Somebody waiting on the Failed view sees the fax when it fails, without a reload, and the page stops asking once every fax in the conversation is finished.</p>
<p class="why"><span class="k">Why it matters</span> Before round 3 the Failed view said there were no failed faxes while one was about to fail, and nothing refreshed it.</p>
<fieldset class="result">
<legend>Result for SND-10</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-SND-10" id="r-SND-10-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-SND-10" id="r-SND-10-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-SND-10" id="r-SND-10-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-SND-10" id="r-SND-10-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-SND-10"><span class="k">Note</span>
<textarea id="n-SND-10" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>
</details>
</section>

<section class="group" id="g-MON" data-group="MON">
<details open>
<summary><div class="srow">
<span class="gnum">08</span>
<h2>Money and the meter</h2>
<span class="gmeta"><span>10 cases</span><span>about 19 min</span><span data-gtally>none recorded</span></span>
</div></summary>
<p class="gintro">A fax inside the line's included pages costs nothing. Pages beyond them are charged a page at a time from the company's balance, at the plan's fax rate ($0.007 a page today). To see that without sending a thousand pages, MON-02 lowers the included pages for a few minutes and MON-10 puts them back. Wait until every fax from the Sending group reads Delivered or Failed before you start.</p>
<p class="gwarn" role="note"><span class="k">Warning</span> MON-02 lowers the allowance for EVERY company on this site, not only the test company. While it is lowered, anybody's sixth page this month is charged and nobody can send a fax longer than 3 pages. Start this group only when you can run it straight through to MON-10, and do not stop for the day before MON-10 is a Pass.</p>

<details class="case" id="MON-01" data-case="MON-01" data-g="MON" data-flags="smoke" data-min="0.4" data-r="" open>
<summary><span class="srow">
<span class="cid">MON-01</span>
<span class="ctitle">Billing shows the pages a line has used</span>
<span class="chips"><span class="chip smoke" title="One of the dozen cases in the short run">Smoke run</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> SND-04 passed. If SND-06 or SND-10 was run, wait until its fax reads Failed.</p>
<ol class="steps"><li><div class="do"><b class="ui">Billing → Licences &amp; resources → Fax</b>, the line for L2.</div><div class="see"><span class="k">See</span><span><span class="q">“3 of 1,000 included pages used”</span>, a short bar, <span class="q">“1 fax · 3 pages sent”</span>. No warning.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The meter counts the three delivered pages and not the page of the fax that failed.</p>
<p class="why"><span class="k">Why it matters</span> This meter is what a customer checks a bill against.</p>
<fieldset class="result">
<legend>Result for MON-01</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-MON-01" id="r-MON-01-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-MON-01" id="r-MON-01-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-MON-01" id="r-MON-01-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-MON-01" id="r-MON-01-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-MON-01"><span class="k">Note</span>
<textarea id="n-MON-01" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="MON-02" data-case="MON-02" data-g="MON" data-flags="set" data-min="2.4" data-r="" open>
<summary><span class="srow">
<span class="cid">MON-02</span>
<span class="ctitle">Lower the allowance for the test</span>
<span class="chips"><span class="chip set" title="Changes a setting other companies share until it is put back">Changes a setting for everyone</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Back office, then Admin A and User B <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> MON-01 passed, and PS-01's notebook holds the original Grants text.</p>
<ol class="steps"><li><div class="do">Back office: <b class="ui">Add-ons</b> → fax → <b class="ui">Edit</b>.</div></li><li><div class="do">Replace the whole text of <b class="ui">Grants (optional JSON)</b> with <code>{"fax_included_pages": 5, "fax_max_pages_per_fax": 3}</code> (if MON-01 showed a number other than 3, use that number plus 2 in place of 5).</div></li><li><div class="do">Press <b class="ui">Update</b>.</div><div class="see obs"><span class="k">Observe</span><span>The panel closes and the row is saved. If pressing <b class="ui">Update</b> seems to do nothing, the text is not valid JSON: retype it exactly. If it still will not save, stop and ask the operator to set the two figures instead.</span></div></li><li><div class="do">Admin A: reload <b class="ui">Billing → Licences &amp; resources → Fax</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“Pages included”</span>: <span class="q">“5 a line, each month”</span>. <span class="q">“Most pages in one fax”</span>: <span class="q">“3”</span>. L2: <span class="q">“3 of 5 included pages used”</span>. No warning yet.</span></div></li><li><div class="do">Admin A: open <b class="ui">Billing → Credit &amp; payment</b> and write the <span class="q">“Current balance”</span> in this case's note.</div><div class="see obs"><span class="k">Observe</span><span>A figure in dollars and cents. A page costs under a cent, so this screen cannot show a single page being charged; the exact amounts are read on the Fax tab in the cases below.</span></div></li><li><div class="do">User B: reload the portal, then <b class="ui">Inbox → Fax → New → Send New Fax</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“2 of 5 included pages left this month on this line.”</span></span></div></li></ol>
<p class="caution"><span class="k">Take care</span> From this step until MON-10 the allowance is 5 pages and the longest fax is 3 pages for every company on the site. Go straight on.</p>
<p class="expect"><span class="k">Expected result</span> The portal and the composer follow the lowered figures within a reload.</p>
<p class="why"><span class="k">Why it matters</span> The allowance is a provider setting; lowering it is the only way to see overage without sending a thousand pages.</p>
<fieldset class="result">
<legend>Result for MON-02</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-MON-02" id="r-MON-02-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-MON-02" id="r-MON-02-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-MON-02" id="r-MON-02-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-MON-02" id="r-MON-02-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-MON-02"><span class="k">Note</span>
<textarea id="n-MON-02" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="MON-03" data-case="MON-03" data-g="MON" data-flags="fax set" data-min="1.6" data-r="" open>
<summary><span class="srow">
<span class="cid">MON-03</span>
<span class="ctitle">The last included pages, and the warning at four fifths</span>
<span class="chips"><span class="chip fax" title="Needs a fax number outside the company">Needs outside fax</span><span class="chip set" title="Changes a setting other companies share until it is put back">Changes a setting for everyone</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B, then Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> MON-02 passed.</p>
<ol class="steps"><li><div class="do">User B: attach the 1-page PDF and put the outside fax number in <span class="q">“To:”</span>.</div><div class="see"><span class="k">See</span><span><span class="q">“This fax is inside the allowance — nothing extra to pay.”</span></span></div></li><li><div class="do">Press <b class="ui">Send Fax</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“Fax sent. 1 page came from the allowance — nothing was charged. 1 page left on this line this month.”</span></span></div></li><li><div class="do">Admin A: reload the <b class="ui">Fax</b> tab on Billing.</div><div class="see"><span class="k">See</span><span>L2: <span class="q">“4 of 5 included pages used”</span> and a warning in a yellow box: <span class="q">“1 page left this month before pages are charged.”</span></span></div></li><li><div class="do">Admin A: look at the balance.</div><div class="see"><span class="k">See</span><span>It has not moved.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The warning appears at four fifths of the allowance, before anything costs money.</p>
<p class="why"><span class="k">Why it matters</span> A meter that only speaks once it has started charging is a bill, not a warning.</p>
<fieldset class="result">
<legend>Result for MON-03</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-MON-03" id="r-MON-03-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-MON-03" id="r-MON-03-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-MON-03" id="r-MON-03-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-MON-03" id="r-MON-03-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-MON-03"><span class="k">Note</span>
<textarea id="n-MON-03" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="MON-04" data-case="MON-04" data-g="MON" data-flags="fax set" data-min="3.0" data-r="" open>
<summary><span class="srow">
<span class="cid">MON-04</span>
<span class="ctitle">A fax partly beyond the allowance</span>
<span class="chips"><span class="chip fax" title="Needs a fax number outside the company">Needs outside fax</span><span class="chip set" title="Changes a setting other companies share until it is put back">Changes a setting for everyone</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B, then Admin A <span class="dot">·</span> <span class="k">About</span> 3 min</p>
<p class="needs"><span class="k">Before this</span> MON-03 passed.</p>
<ol class="steps"><li><div class="do">User B: <b class="ui">New → Send New Fax</b>, attach the 3-page PDF, put the outside fax number in <span class="q">“To:”</span>.</div><div class="see"><span class="k">See</span><span><span class="q">“1 of 5 included pages left this month on this line.”</span> and <span class="q">“2 of its 3 pages are beyond the allowance, charged per page.”</span></span></div></li><li><div class="do">Press <b class="ui">Send Fax</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“Fax sent. 1 page came from the allowance and 2 pages were charged per page. No included pages are left on this line this month.”</span></span></div></li><li><div class="do">Admin A: reload the <b class="ui">Fax</b> tab on Billing.</div><div class="see"><span class="k">See</span><span>L2: <span class="q">“5 of 5 included pages used”</span>; <span class="q">“All included pages are used. Further pages this month are charged per page.”</span>; <span class="q">“2 pages beyond the allowance · $0.014”</span>; <span class="q">“3 faxes · 7 pages sent”</span>.</span></div></li><li><div class="do">Admin A: look at the balance and write it in the note.</div><div class="see obs"><span class="k">Observe</span><span>It should be lower by 2 pages at the rate ($0.014). The screen shows cents, so you may see it fall by a cent or not at all. It must not have gone up, and must not have fallen by more than two cents.</span></div></li><li><div class="do">User B: once that fax reads Delivered, open the conversation.</div><div class="see"><span class="k">See</span><span>That fax reads <span class="q">“3 pages”</span> and <span class="q">“$0.014”</span>.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Only the two pages beyond the allowance are charged, and the same $0.014 is shown on Billing and on the fax.</p>
<p class="why"><span class="k">Why it matters</span> A fax that straddles the allowance is where a charge is most easily doubled or dropped.</p>
<fieldset class="result">
<legend>Result for MON-04</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-MON-04" id="r-MON-04-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-MON-04" id="r-MON-04-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-MON-04" id="r-MON-04-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-MON-04" id="r-MON-04-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-MON-04"><span class="k">Note</span>
<textarea id="n-MON-04" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="MON-05" data-case="MON-05" data-g="MON" data-flags="fax set" data-min="2.0" data-r="" open>
<summary><span class="srow">
<span class="cid">MON-05</span>
<span class="ctitle">Wholly beyond the allowance, and a double press</span>
<span class="chips"><span class="chip fax" title="Needs a fax number outside the company">Needs outside fax</span><span class="chip set" title="Changes a setting other companies share until it is put back">Changes a setting for everyone</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B, then Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> MON-04 passed.</p>
<ol class="steps"><li><div class="do">User B: <b class="ui">New → Send New Fax</b> and attach the 3-page PDF.</div><div class="see"><span class="k">See</span><span><span class="q">“No included pages left this month on this line (5 a month) — pages are charged per page.”</span> and <span class="q">“All 3 pages of this fax are beyond the allowance, charged per page.”</span></span></div></li><li><div class="do">Remove the PDF with the cross on the file, without sending.</div></li><li><div class="do">Attach the 1-page PDF, put the outside fax number in <span class="q">“To:”</span>, and press <b class="ui">Send Fax</b> twice as fast as you can.</div><div class="see"><span class="k">See</span><span>One message: <span class="q">“Fax sent. 1 page was charged per page. No included pages are left on this line this month.”</span> One new fax in the conversation, not two.</span></div></li><li><div class="do">Admin A: reload the <b class="ui">Fax</b> tab on Billing.</div><div class="see"><span class="k">See</span><span>L2: <span class="q">“3 pages beyond the allowance · $0.021”</span>. One page more than before, not two.</span></div></li><li><div class="do">Admin A: look at the balance and write it in the note.</div><div class="see obs"><span class="k">Observe</span><span>Lower by one page's rate ($0.007) at most: about a cent, or no visible change.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Two presses send one fax and charge one page.</p>
<p class="why"><span class="k">Why it matters</span> A double click is the commonest way to be charged twice.</p>
<fieldset class="result">
<legend>Result for MON-05</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-MON-05" id="r-MON-05-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-MON-05" id="r-MON-05-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-MON-05" id="r-MON-05-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-MON-05" id="r-MON-05-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-MON-05"><span class="k">Note</span>
<textarea id="n-MON-05" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="MON-06" data-case="MON-06" data-g="MON" data-flags="set" data-min="5.6" data-r="" open>
<summary><span class="srow">
<span class="cid">MON-06</span>
<span class="ctitle">A charged fax that fails is given back</span>
<span class="chips"><span class="chip set" title="Changes a setting other companies share until it is put back">Changes a setting for everyone</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B, then Admin A <span class="dot">·</span> <span class="k">About</span> 6 min</p>
<p class="needs"><span class="k">Before this</span> MON-05 passed.</p>
<ol class="steps"><li><div class="do">User B: <b class="ui">New → Send New Fax</b>, attach the 1-page PDF, put the number that is not a fax machine in <span class="q">“To:”</span>, press <b class="ui">Send Fax</b>.</div><div class="see"><span class="k">See</span><span>A message beginning <span class="q">“Fax sent. 1 page was charged per page.”</span></span></div></li><li><div class="do">Refresh the conversation until that fax reads Failed.</div><div class="see"><span class="k">See</span><span>The fax reads <span class="q">“Not charged”</span>.</span></div></li><li><div class="do">Admin A: reload the <b class="ui">Fax</b> tab on Billing.</div><div class="see"><span class="k">See</span><span>L2 reads <span class="q">“3 pages beyond the allowance · $0.021”</span> again: the failed page is not counted.</span></div></li><li><div class="do">Admin A: look at the balance and write it in the note.</div><div class="see obs"><span class="k">Observe</span><span>Back to what it was after MON-05: the page's charge went out once and came back once.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The failed fax is refunded once, in full, and drops out of the count.</p>
<p class="why"><span class="k">Why it matters</span> Money taken for a fax that did not arrive has to come back without anybody asking.</p>
<fieldset class="result">
<legend>Result for MON-06</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-MON-06" id="r-MON-06-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-MON-06" id="r-MON-06-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-MON-06" id="r-MON-06-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-MON-06" id="r-MON-06-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-MON-06"><span class="k">Note</span>
<textarea id="n-MON-06" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="MON-07" data-case="MON-07" data-g="MON" data-flags="set" data-min="1.2" data-r="" open>
<summary><span class="srow">
<span class="cid">MON-07</span>
<span class="ctitle">More pages than one fax may carry</span>
<span class="chips"><span class="chip set" title="Changes a setting other companies share until it is put back">Changes a setting for everyone</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> MON-02 passed (the limit is 3).</p>
<ol class="steps"><li><div class="do"><b class="ui">New → Send New Fax</b>, and attach the PDF of 7 pages or more.</div><div class="see"><span class="k">See</span><span>In red: <span class="q">“This PDF has 7 pages. One fax can carry at most 3 pages, so this one cannot be sent. Split it and send it in parts.”</span> (with your page count). <b class="ui">Send Fax</b> cannot be pressed.</span></div></li><li><div class="do">Replace it with the 3-page PDF and tick <b class="ui">Add a cover page</b>.</div><div class="see"><span class="k">See</span><span>In red: <span class="q">“With its cover page this fax has 4 pages. One fax can carry at most 3 pages, so this one cannot be sent. Send it without the cover page, or split it and send it in parts.”</span> <b class="ui">Send Fax</b> cannot be pressed. Untick the box and it can.</span></div></li><li><div class="do">Close the panel without sending.</div></li></ol>

<p class="expect"><span class="k">Expected result</span> A document over the limit, cover page included, is refused before anything is uploaded, and the message gives the limit.</p>
<p class="why"><span class="k">Why it matters</span> The page limit is a provider setting, and a refusal after upload would look like a failed send.</p>
<fieldset class="result">
<legend>Result for MON-07</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-MON-07" id="r-MON-07-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-MON-07" id="r-MON-07-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-MON-07" id="r-MON-07-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-MON-07" id="r-MON-07-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-MON-07"><span class="k">Note</span>
<textarea id="n-MON-07" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="MON-08" data-case="MON-08" data-g="MON" data-flags="op opt" data-min="0.4" data-r="" open>
<summary><span class="srow">
<span class="cid">MON-08</span>
<span class="ctitle">The carrier's page count settles the bill</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span><span class="chip opt" title="May be left Not run; say why in the note">Optional</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> Cannot be forced by hand. Leave as Not run unless a fax happens to differ.</p>
<ol class="steps"><li><div class="do">For each delivered fax, compare its pages on screen with the page count in the carrier's portal. This only reads.</div><div class="see obs"><span class="k">Observe</span><span>Equal: the cost stays as charged. If the carrier sent fewer pages, the fax reads like <span class="q">“3 pages sent of 5”</span>, its cost is the lower one and the difference came back to the balance. If it sent more, it reads like <span class="q">“7 pages sent, 5 expected”</span> and the difference was charged.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> What the customer paid matches what the carrier says went down the line.</p>
<p class="why"><span class="k">Why it matters</span> The page count at sending comes from the browser; the carrier's count is the last word.</p>
<fieldset class="result">
<legend>Result for MON-08</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-MON-08" id="r-MON-08-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-MON-08" id="r-MON-08-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-MON-08" id="r-MON-08-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-MON-08" id="r-MON-08-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-MON-08"><span class="k">Note</span>
<textarea id="n-MON-08" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="MON-09" data-case="MON-09" data-g="MON" data-flags="fax opt" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">MON-09</span>
<span class="ctitle">No balance</span>
<span class="chips"><span class="chip fax" title="Needs a fax number outside the company">Needs outside fax</span><span class="chip opt" title="May be left Not run; say why in the note">Optional</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> An admin of a company with no balance and no credits <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> Needs such a company. Leave as Not run if you have none.</p>
<ol class="steps"><li><div class="do">Send a fax whose pages are beyond the line's included pages.</div><div class="see obs"><span class="k">Observe</span><span>Refused before anything is sent, with a message that says why. Nothing is charged. Write the message in the note.</span></div></li><li><div class="do">Send a fax that is wholly inside the included pages.</div><div class="see"><span class="k">See</span><span>It goes: a fax inside the allowance needs no balance.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Without money only the pages beyond the allowance are refused.</p>
<p class="why"><span class="k">Why it matters</span> A licence that includes pages must deliver them even to an account with an empty balance.</p>
<fieldset class="result">
<legend>Result for MON-09</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-MON-09" id="r-MON-09-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-MON-09" id="r-MON-09-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-MON-09" id="r-MON-09-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-MON-09" id="r-MON-09-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-MON-09"><span class="k">Note</span>
<textarea id="n-MON-09" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="MON-10" data-case="MON-10" data-g="MON" data-flags="set" data-min="1.2" data-r="" open>
<summary><span class="srow">
<span class="cid">MON-10</span>
<span class="ctitle">Put the allowance back</span>
<span class="chips"><span class="chip set" title="Changes a setting other companies share until it is put back">Changes a setting for everyone</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Back office, then Admin A <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> Always run this if MON-02 was started, whatever happened in between.</p>
<ol class="steps"><li><div class="do">Back office: <b class="ui">Add-ons</b> → fax → <b class="ui">Edit</b>. Replace the text of <b class="ui">Grants (optional JSON)</b> with exactly what the notebook holds (with today's settings: <code>{"fax_included_pages": 1000, "fax_max_pages_per_fax": 100}</code>) and press <b class="ui">Update</b>.</div><div class="see obs"><span class="k">Observe</span><span>Saved.</span></div></li><li><div class="do">Admin A: reload <b class="ui">Billing → Licences &amp; resources → Fax</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“Pages included”</span>: <span class="q">“1,000 a line, each month”</span>. <span class="q">“Most pages in one fax”</span>: <span class="q">“100”</span>. L2: <span class="q">“5 of 1,000 included pages used”</span>, no warning, and still <span class="q">“3 pages beyond the allowance · $0.021”</span>.</span></div></li><li><div class="do">Admin A: open <b class="ui">Billing → Add-ons</b> and read the fax card.</div><div class="see"><span class="k">See</span><span>The same two figures: 1,000 pages and 100 pages in one fax.</span></div></li></ol>
<p class="caution"><span class="k">Take care</span> Do not stop for the day before this case is a Pass. If the field will not save, the operator can set the figures from the server; say so in the note.</p>
<p class="expect"><span class="k">Expected result</span> Both figures are back to the notebook's, on Billing and on the Add-ons card.</p>
<p class="why"><span class="k">Why it matters</span> Until this passes every company on the site is being charged from its sixth page.</p>
<fieldset class="result">
<legend>Result for MON-10</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-MON-10" id="r-MON-10-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-MON-10" id="r-MON-10-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-MON-10" id="r-MON-10-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-MON-10" id="r-MON-10-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-MON-10"><span class="k">Note</span>
<textarea id="n-MON-10" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>
</details>
</section>

<section class="group" id="g-RCV" data-group="RCV">
<details open>
<summary><div class="srow">
<span class="gnum">09</span>
<h2>Receiving</h2>
<span class="gmeta"><span>8 cases</span><span>about 14 min</span><span data-gtally>none recorded</span></span>
</div></summary>
<p class="gintro">Since round 3 the server tells the person a fax line belongs to the moment a fax arrives (a notice in the browser and an e-mail), and the page asks for the conversations at once. The list of conversations is also asked for again every 30 seconds while the Fax tab is showing, and whenever you come back to the window: that is the fallback, and what finds a fax if the notice never comes. Somebody outside the company has to send the faxes in. Round 3 only: on a site without the server part a new fax is noticed within 30 seconds and there is no e-mail.</p>


<details class="case" id="RCV-01" data-case="RCV-01" data-g="RCV" data-flags="fax smoke" data-min="3.0" data-r="" open>
<summary><span class="srow">
<span class="cid">RCV-01</span>
<span class="ctitle">A new fax is noticed as it arrives</span>
<span class="chips"><span class="chip smoke" title="One of the dozen cases in the short run">Smoke run</span><span class="chip fax" title="Needs a fax number outside the company">Needs outside fax</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B, with somebody at the outside fax <span class="dot">·</span> <span class="k">About</span> 3 min</p>
<p class="needs"><span class="k">Before this</span> ADD-02 passed (L2 is User B's).</p>
<ol class="steps"><li><div class="do">User B: open <b class="ui">Inbox → Fax</b> and leave it on the list of conversations.</div></li><li><div class="do">From the outside fax, send a 2-page fax to L2.</div></li><li><div class="do">Wait without reloading (or click away to another window and back).</div><div class="see"><span class="k">See</span><span>Once the fax has arrived, within a few seconds (up to 30 if the server's notice did not come): one notice beginning <span class="q">“New fax from”</span> with the sender's number, which is the number and never a contact's name; <span class="q">“1 new”</span> on that conversation's row; <span class="q">“1”</span> on the <b class="ui">Fax</b> tab. Not two notices for the one fax.</span></div></li><li><div class="do">Open the conversation.</div><div class="see obs"><span class="k">Observe</span><span>The fax on the left-hand side, <span class="q">“2 pages”</span>, <span class="q">“Received”</span> (green). No charge beside it; if any figure shows, write it in the note. Write down the name the document is titled with: a received fax has no file name of its own to keep. The <span class="q">“1 new”</span> and the number on the tab go.</span></div></li><li><div class="do">Press the open control on the fax.</div><div class="see"><span class="k">See</span><span>The document the outside party sent.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The fax appears by itself, is announced once, is counted as unread until opened, and opens.</p>
<p class="why"><span class="k">Why it matters</span> Somebody has to learn a fax has come without looking for it. The server now says so at once; the 30-second check is the fallback, and the only way on a site without round 3.</p>
<fieldset class="result">
<legend>Result for RCV-01</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-RCV-01" id="r-RCV-01-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-RCV-01" id="r-RCV-01-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-RCV-01" id="r-RCV-01-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-RCV-01" id="r-RCV-01-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-RCV-01"><span class="k">Note</span>
<textarea id="n-RCV-01" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="RCV-02" data-case="RCV-02" data-g="RCV" data-flags="" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">RCV-02</span>
<span class="ctitle">Received faxes cost nothing</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B, then Admin A <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> RCV-01 passed.</p>
<ol class="steps"><li><div class="do">User B: in that conversation press <b class="ui">Received</b>, then <b class="ui">Sent</b>, then <b class="ui">All</b>.</div><div class="see"><span class="k">See</span><span><b class="ui">Received</b>: only what came in. <b class="ui">Sent</b>: only what went out. <b class="ui">All</b>: both, in one conversation.</span></div></li><li><div class="do">Admin A: look at the balance, and at <b class="ui">Billing → Licences &amp; resources → Fax</b>.</div><div class="see"><span class="k">See</span><span>Neither has moved: a received fax costs nothing and is not counted.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Receiving changes neither the balance nor the page count.</p>
<p class="why"><span class="k">Why it matters</span> The licence includes receiving; a charge here would be a billing error on every inbound fax.</p>
<fieldset class="result">
<legend>Result for RCV-02</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-RCV-02" id="r-RCV-02-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-RCV-02" id="r-RCV-02-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-RCV-02" id="r-RCV-02-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-RCV-02" id="r-RCV-02-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-RCV-02"><span class="k">Note</span>
<textarea id="n-RCV-02" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="RCV-03" data-case="RCV-03" data-g="RCV" data-flags="fax" data-min="2.6" data-r="" open>
<summary><span class="srow">
<span class="cid">RCV-03</span>
<span class="ctitle">Looking at part of a conversation does not mark it read</span>
<span class="chips"><span class="chip fax" title="Needs a fax number outside the company">Needs outside fax</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B, with somebody at the outside fax <span class="dot">·</span> <span class="k">About</span> 3 min</p>
<p class="needs"><span class="k">Before this</span> RCV-01 passed.</p>
<ol class="steps"><li><div class="do">User B: in that conversation press <b class="ui">Failed</b>, and leave it there.</div><div class="see"><span class="k">See</span><span>Whatever failed faxes it has, or <span class="q">“Nothing to show”</span>.</span></div></li><li><div class="do">From the outside fax, send another fax to L2.</div></li><li><div class="do">Wait as in RCV-01, staying on <b class="ui">Failed</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“1 new”</span> appears on the row and stays.</span></div></li><li><div class="do">Press <b class="ui">All</b>.</div><div class="see"><span class="k">See</span><span>The new fax is shown and the <span class="q">“1 new”</span> goes.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The unread count clears only when the whole conversation is shown.</p>
<p class="why"><span class="k">Why it matters</span> Somebody looking at Failed has not seen the fax that just arrived.</p>
<fieldset class="result">
<legend>Result for RCV-03</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-RCV-03" id="r-RCV-03-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-RCV-03" id="r-RCV-03-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-RCV-03" id="r-RCV-03-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-RCV-03" id="r-RCV-03-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-RCV-03"><span class="k">Note</span>
<textarea id="n-RCV-03" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="RCV-04" data-case="RCV-04" data-g="RCV" data-flags="" data-min="2.4" data-r="" open>
<summary><span class="srow">
<span class="cid">RCV-04</span>
<span class="ctitle">Only the owner sees the faxes, and the history follows the line</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A and User B <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> RCV-01 passed.</p>
<ol class="steps"><li><div class="do">Admin A: <b class="ui">Inbox → Fax</b>.</div><div class="see"><span class="k">See</span><span>Admin A sees neither L2 nor these faxes.</span></div></li><li><div class="do">Admin A: <b class="ui">Numbers</b> → L2 → <b class="ui">Reassign fax line</b> → Admin A → <b class="ui">Reassign fax line</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“L2 is now Admin A's fax line.”</span></span></div></li><li><div class="do">Admin A: reload <b class="ui">Inbox → Fax</b> and choose L2 in <span class="q">“Fax number”</span>.</div><div class="see"><span class="k">See</span><span>L2's conversations, with everything sent and received so far.</span></div></li><li><div class="do">User B: reload the portal.</div><div class="see"><span class="k">See</span><span>No <b class="ui">Fax</b> tab: User B has no line now.</span></div></li><li><div class="do">Admin A: <b class="ui">Numbers</b> → L2 → <b class="ui">Reassign fax line</b> → User B → <b class="ui">Reassign fax line</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“L2 is now User B's fax line.”</span></span></div></li><li><div class="do">User B: reload the portal.</div><div class="see"><span class="k">See</span><span>The <b class="ui">Fax</b> tab and the history are back.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Whoever holds the line, and nobody else, sees its faxes; the history moves with the line.</p>
<p class="why"><span class="k">Why it matters</span> Faxes are often confidential, and an admin is not automatically entitled to read them.</p>
<fieldset class="result">
<legend>Result for RCV-04</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-RCV-04" id="r-RCV-04-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-RCV-04" id="r-RCV-04-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-RCV-04" id="r-RCV-04-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-RCV-04" id="r-RCV-04-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-RCV-04"><span class="k">Note</span>
<textarea id="n-RCV-04" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="RCV-05" data-case="RCV-05" data-g="RCV" data-flags="" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">RCV-05</span>
<span class="ctitle">A received fax still opens later</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> RCV-01 passed. Come back to this at the end of the run.</p>
<ol class="steps"><li><div class="do">An hour or more after RCV-01, open the received fax's PDF again.</div><div class="see"><span class="k">See</span><span>It still opens.</span></div></li><li><div class="do">Do the same with the 3-page fax you sent in SND-04 (<b class="ui">Open PDF</b>).</div><div class="see"><span class="k">See</span><span>It still opens too.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The document opens long after the carrier's own link would have run out.</p>
<p class="why"><span class="k">Why it matters</span> The copy is kept on this site, not at the carrier.</p>
<fieldset class="result">
<legend>Result for RCV-05</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-RCV-05" id="r-RCV-05-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-RCV-05" id="r-RCV-05-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-RCV-05" id="r-RCV-05-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-RCV-05" id="r-RCV-05-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-RCV-05"><span class="k">Note</span>
<textarea id="n-RCV-05" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="RCV-06" data-case="RCV-06" data-g="RCV" data-flags="op" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">RCV-06</span>
<span class="ctitle">The carrier got an answer for every event</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">In the carrier's portal open Debugging → webhooks. This only reads.</div><div class="see"><span class="k">See</span><span>Each event for the faxes above was answered 200, with no retries.</span></div></li><li><div class="do">Where the portal shows the answer's body, read one.</div><div class="see obs"><span class="k">Observe</span><span>Since round 3 it is just <span class="q">“{"success":true}”</span>: nothing about the event, the line or the person it belongs to.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> No event was refused or retried.</p>
<p class="why"><span class="k">Why it matters</span> A retried event is how a fax is charged, refunded or announced twice.</p>
<fieldset class="result">
<legend>Result for RCV-06</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-RCV-06" id="r-RCV-06-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-RCV-06" id="r-RCV-06-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-RCV-06" id="r-RCV-06-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-RCV-06" id="r-RCV-06-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-RCV-06"><span class="k">Note</span>
<textarea id="n-RCV-06" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="RCV-07" data-case="RCV-07" data-g="RCV" data-flags="fax" data-min="2.6" data-r="" open>
<summary><span class="srow">
<span class="cid">RCV-07</span>
<span class="ctitle">The notice reaches the person on any page, and the bell shows it</span>
<span class="chips"><span class="chip fax" title="Needs a fax number outside the company">Needs outside fax</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B, with somebody at the outside fax <span class="dot">·</span> <span class="k">About</span> 3 min</p>
<p class="needs"><span class="k">Before this</span> RCV-01 passed. Round 3 only: the notice comes from the server's third-round patch.</p>
<ol class="steps"><li><div class="do">User B: open the <b class="ui">Dashboard</b> (not the Inbox) and leave it. From the outside fax, send a 2-page fax to L2.</div></li><li><div class="do">Watch the Dashboard without touching it.</div><div class="see"><span class="k">See</span><span>Within a few seconds a notice <span class="q">“New fax from”</span> and the sender's number, once. Not a second one half a minute later: the 30-second refresh finds the fax too and says nothing more.</span></div></li><li><div class="do">Open the bell in the header.</div><div class="see"><span class="k">See</span><span>A panel <span class="q">“Notifications”</span> with an entry whose source reads <span class="q">“Fax”</span>, whose text is <span class="q">“New fax from”</span> and the number, and which has <b class="ui">Open Inbox</b>. The bell's filters include <b class="ui">Fax</b>.</span></div></li><li><div class="do">Press <b class="ui">Open Inbox</b> on that entry.</div><div class="see"><span class="k">See</span><span>The Inbox opens on its <b class="ui">Fax</b> tab, not on SMS, with <span class="q">“1 new”</span> on the conversation.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The person is told at once wherever they are in the portal, the bell keeps the notice, and it leads to the fax.</p>
<p class="why"><span class="k">Why it matters</span> Before round 3 a new fax was found only by the Fax tab asking again, and nothing was shown on other pages.</p>
<fieldset class="result">
<legend>Result for RCV-07</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-RCV-07" id="r-RCV-07-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-RCV-07" id="r-RCV-07-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-RCV-07" id="r-RCV-07-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-RCV-07" id="r-RCV-07-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-RCV-07"><span class="k">Note</span>
<textarea id="n-RCV-07" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="RCV-08" data-case="RCV-08" data-g="RCV" data-flags="" data-min="1.2" data-r="" open>
<summary><span class="srow">
<span class="cid">RCV-08</span>
<span class="ctitle">The e-mail says a fax arrived and carries no document</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B, in their mailbox <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> RCV-07 or RCV-01 passed, and User B's mailbox. If no message came, first check that User B's e-mail address is right and that e-mails for messages are not switched off in their own notification settings, then record Fail. Round 3 only.</p>
<ol class="steps"><li><div class="do">Open User B's mailbox and find the message that came with RCV-07's fax (or RCV-01's).</div><div class="see"><span class="k">See</span><span>One message, with the subject <span class="q">“New fax from”</span> the sender's number <span class="q">“on”</span> L2.</span></div></li><li><div class="do">Read it.</div><div class="see"><span class="k">See</span><span><span class="q">“Hello”</span> and your first name; <span class="q">“A fax from”</span> the sender's number <span class="q">“has arrived on your fax line”</span> L2 and <span class="q">“It has 2 pages.”</span>; a link <span class="q">“Open the Fax tab of your Inbox”</span> followed by <span class="q">“to read it.”</span>; and last: <span class="q">“The fax itself is not attached to this message and is not linked from it: a fax can carry private information, so it is only shown once you have signed in.”</span> No attachment, and the one link goes to the portal's Inbox: none goes to a PDF, a document or the carrier.</span></div></li><li><div class="do">Press the link while signed in; then, in a private window where you are not signed in, press it again.</div><div class="see"><span class="k">See</span><span>Signed in: the Inbox on its <b class="ui">Fax</b> tab. Signed out: the sign-in page, and after you sign in you land on the portal's usual first page, because it does not remember where you were going. Sign in first, then press the link again.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The e-mail says who, which line and how many pages, leads to the Fax tab, and carries nothing a stranger could read.</p>
<p class="why"><span class="k">Why it matters</span> A fax can hold medical or legal content, and e-mail is not where it belongs.</p>
<fieldset class="result">
<legend>Result for RCV-08</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-RCV-08" id="r-RCV-08-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-RCV-08" id="r-RCV-08-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-RCV-08" id="r-RCV-08-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-RCV-08" id="r-RCV-08-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-RCV-08"><span class="k">Note</span>
<textarea id="n-RCV-08" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>
</details>
</section>

<section class="group" id="g-HIS" data-group="HIS">
<details open>
<summary><div class="srow">
<span class="gnum">10</span>
<h2>Fax history</h2>
<span class="gmeta"><span>4 cases</span><span>about 5 min</span><span data-gtally>none recorded</span></span>
</div></summary>
<p class="gintro">Round 3 only. Billing → Licences &amp; resources → Fax now ends with a card headed <span class="q">“History”</span>: every fax in a range of days, one row each, newest first, as the server sent it. It is a record of what happened and nothing more: no document, no file name and no preview. Run it after the Receiving group, so there are faxes of every kind to find.</p>


<details class="case" id="HIS-01" data-case="HIS-01" data-g="HIS" data-flags="" data-min="2.4" data-r="" open>
<summary><span class="srow">
<span class="cid">HIS-01</span>
<span class="ctitle">The history table and what it shows</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> Round 3 only. Run after the Receiving group, and after MON-10 so that the MON faxes are settled.</p>
<ol class="steps"><li><div class="do"><b class="ui">Admin settings → Billing → Licences &amp; resources</b>, tab <b class="ui">Fax</b>; scroll down below the fax lines.</div><div class="see"><span class="k">See</span><span>A card headed <span class="q">“History”</span>: <span class="q">“Every fax in the days chosen, newest first. Days and times are in UTC, the clock a line's monthly pages are counted by.”</span> Beside it <span class="q">“Showing”</span> and the first and last day of this month. Under it <span class="q">“Every fax line on this account.”</span></span></div></li><li><div class="do">Read the controls and the table headings.</div><div class="see"><span class="k">See</span><span><span class="q">“First day”</span>, <span class="q">“Last day”</span>, <span class="q">“Fax line”</span>, <span class="q">“Direction”</span>, <span class="q">“Status”</span> and <b class="ui">Download CSV</b>. Headings <span class="q">“Date (UTC)”</span>, <span class="q">“Line”</span>, <span class="q">“Direction”</span>, <span class="q">“To / from”</span>, <span class="q">“Status”</span>, <span class="q">“Pages”</span>, <span class="q">“Settled pages”</span>, <span class="q">“Included”</span>, <span class="q">“Charged”</span>, <span class="q">“Rate a page”</span>, <span class="q">“Cost”</span>, <span class="q">“Refunded”</span> and <span class="q">“Finished (UTC)”</span>. At the foot <span class="q">“Faxes 1 to”</span> and the total, <b class="ui">Previous</b>, <span class="q">“Page 1 of 1”</span> and <b class="ui">Next</b>.</span></div></li><li><div class="do">Find the 3-page fax from SND-04.</div><div class="see"><span class="k">See</span><span>Its date and time in UTC, not in your own time zone; L2 with its owner's name under it; Direction <span class="q">“Sent”</span>; Status <span class="q">“Delivered”</span>; Pages 3, Included 3, Charged 0 and Cost <span class="q">“$0.00”</span>.</span></div></li><li><div class="do">Find the fax from MON-04 (1 page from the allowance, 2 charged).</div><div class="see"><span class="k">See</span><span>Pages 3, Included 1, Charged 2, Rate a page <span class="q">“$0.007”</span> and Cost <span class="q">“$0.014”</span>: a price under a cent is shown in full, never as $0.01 or $0.00. It agrees with the Fax tab's <span class="q">“2 pages beyond the allowance · $0.014”</span>.</span></div></li><li><div class="do">Find the fax from MON-06 (charged, then failed).</div><div class="see obs"><span class="k">Observe</span><span>Status <span class="q">“Failed”</span> in red, with the carrier's own code under it (the code as the carrier gave it, not the sentence the conversation shows); Refunded <span class="q">“Yes”</span>. Write down the code and what Refunded and Cost say.</span></div></li><li><div class="do">Find a fax received in the Receiving group.</div><div class="see obs"><span class="k">Observe</span><span>Direction <span class="q">“Received”</span>, and <span class="q">“From”</span> (not "To") over the sender's number. Whatever the server did not send for it is said in words, such as <span class="q">“Not set”</span>, <span class="q">“Not settled”</span> or <span class="q">“Not recorded”</span>, never as 0. Write down what each column says.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Every fax of the run is there once, with its pages and money as the server sent them, and nothing the server left out is shown as zero.</p>
<p class="why"><span class="k">Why it matters</span> This is the table a company reads to check its fax bill, so a figure must be the server's and a missing one must be said.</p>
<fieldset class="result">
<legend>Result for HIS-01</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-HIS-01" id="r-HIS-01-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-HIS-01" id="r-HIS-01-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-HIS-01" id="r-HIS-01-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-HIS-01" id="r-HIS-01-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-HIS-01"><span class="k">Note</span>
<textarea id="n-HIS-01" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="HIS-02" data-case="HIS-02" data-g="HIS" data-flags="" data-min="1.2" data-r="" open>
<summary><span class="srow">
<span class="cid">HIS-02</span>
<span class="ctitle">Narrowing the history and choosing the days</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> HIS-01 passed. Round 3 only.</p>
<ol class="steps"><li><div class="do">Open <b class="ui">Fax line</b> and choose L2, then put it back to <span class="q">“Every line”</span>.</div><div class="see"><span class="k">See</span><span>Each line is listed as its number and its owner. Only L2's faxes are shown while it is chosen.</span></div></li><li><div class="do">Choose Direction <b class="ui">Sent</b>, then Status <b class="ui">Failed</b>.</div><div class="see"><span class="k">See</span><span>Only the sent faxes, then only those that failed. A choice with nothing in it says <span class="q">“No faxes in these days with these filters.”</span> Put both back to <span class="q">“Sent and received”</span> and <span class="q">“Any status”</span>.</span></div></li><li><div class="do">Put <b class="ui">Last day</b> before <b class="ui">First day</b>.</div><div class="see"><span class="k">See</span><span>In red: <span class="q">“The first day is after the last day.”</span> No table, and <b class="ui">Download CSV</b> cannot be pressed. Put the days back.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Each choice narrows the list as it says, and an impossible range is refused in words.</p>
<p class="why"><span class="k">Why it matters</span> A company reading a month's fax bill needs to find one line's failed faxes without scrolling through everything.</p>
<fieldset class="result">
<legend>Result for HIS-02</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-HIS-02" id="r-HIS-02-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-HIS-02" id="r-HIS-02-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-HIS-02" id="r-HIS-02-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-HIS-02" id="r-HIS-02-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-HIS-02"><span class="k">Note</span>
<textarea id="n-HIS-02" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="HIS-03" data-case="HIS-03" data-g="HIS" data-flags="" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">HIS-03</span>
<span class="ctitle">Download the history as a CSV file</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> HIS-01 passed. Round 3 only.</p>
<ol class="steps"><li><div class="do">Press <b class="ui">Download CSV</b>.</div><div class="see"><span class="k">See</span><span>A file named <span class="q">“fax-history_&lt;first day&gt;_&lt;last day&gt;.csv”</span> (for this month, the first and last day of the month in the form 2026-10-01). Beside the button: <span class="q">“faxes written to the file.”</span> with the total in front.</span></div></li><li><div class="do">Open the file in a spreadsheet.</div><div class="see"><span class="k">See</span><span>The first row is the column names: <span class="q">“fax_id”</span>, <span class="q">“created_at”</span>, <span class="q">“finished_at”</span>, <span class="q">“did_number”</span>, <span class="q">“user_name”</span>, <span class="q">“user_uuid”</span>, <span class="q">“direction”</span>, <span class="q">“remote_number”</span>, <span class="q">“status”</span>, <span class="q">“failure_reason”</span>, <span class="q">“pages”</span>, <span class="q">“settled_pages”</span>, <span class="q">“allowance_pages”</span>, <span class="q">“charged_pages”</span>, <span class="q">“rate”</span>, <span class="q">“cost”</span> and <span class="q">“refunded”</span>. One row for each fax of the whole range, not just the page on screen. A telephone number begins with an apostrophe so that the spreadsheet shows it as text; no cell is a formula. No file name and no web address of any document. (Choose Status <b class="ui">Failed</b> and download again: the file then holds only the failed faxes, as many as the table says.)</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The file is the whole chosen range, narrowed as the table is, with nothing in it a spreadsheet can run.</p>
<p class="why"><span class="k">Why it matters</span> A fax number begins with a plus sign, which a spreadsheet takes for a formula.</p>
<fieldset class="result">
<legend>Result for HIS-03</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-HIS-03" id="r-HIS-03-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-HIS-03" id="r-HIS-03-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-HIS-03" id="r-HIS-03-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-HIS-03" id="r-HIS-03-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-HIS-03"><span class="k">Note</span>
<textarea id="n-HIS-03" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="HIS-04" data-case="HIS-04" data-g="HIS" data-flags="opt" data-min="0.4" data-r="" open>
<summary><span class="srow">
<span class="cid">HIS-04</span>
<span class="ctitle">Somebody who may not buy numbers sees only their own lines</span>
<span class="chips"><span class="chip opt" title="May be left Not run; say why in the note">Optional</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> An admin whose role may not buy numbers <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> Round 3 only. Needs an admin whose role holds no Virtual Number → Buy (not Admin C).</p>
<ol class="steps"><li><div class="do"><b class="ui">Billing → Licences &amp; resources → Fax</b>, the card <b class="ui">History</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“Your own fax lines only. Somebody who may buy numbers for the company sees every line.”</span> Only the faxes of their own lines are listed.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The history is the person's own, and the page says so.</p>
<p class="why"><span class="k">Why it matters</span> A fax history names who sent what; it must not reach people who may not see another person's line.</p>
<fieldset class="result">
<legend>Result for HIS-04</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-HIS-04" id="r-HIS-04-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-HIS-04" id="r-HIS-04-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-HIS-04" id="r-HIS-04-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-HIS-04" id="r-HIS-04-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-HIS-04"><span class="k">Note</span>
<textarea id="n-HIS-04" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>
</details>
</section>

<section class="group" id="g-COV" data-group="COV">
<details open>
<summary><div class="srow">
<span class="gnum">11</span>
<h2>Cover page</h2>
<span class="gmeta"><span>2 cases</span><span>about 5 min</span><span data-gtally>none recorded</span></span>
</div></summary>
<p class="gintro">Round 3 only. <b class="ui">Add a cover page</b> in the composer puts a page in front of the attached PDF: who the fax is to and from, the date, a subject, a short note and the number of pages. It is made in the browser and becomes page 1 of the same PDF, so the carrier sees one document. It is a page like any other: it is counted in the pages sent, in the sentence about the line's allowance, and in the most pages one fax may carry (MON-07 checks the last). It is off unless somebody turns it on. Run this group after MON-10, so the allowance is back to its real figure; the first case sends a fax to the outside number.</p>


<details class="case" id="COV-01" data-case="COV-01" data-g="COV" data-flags="fax" data-min="3.4" data-r="" open>
<summary><span class="srow">
<span class="cid">COV-01</span>
<span class="ctitle">A fax with a cover page</span>
<span class="chips"><span class="chip fax" title="Needs a fax number outside the company">Needs outside fax</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B, and the outside fax <span class="dot">·</span> <span class="k">About</span> 3 min</p>
<p class="needs"><span class="k">Before this</span> Round 3 (the portal). MON-10 passed. Name the PDF as the checklist says.</p>
<ol class="steps"><li><div class="do"><b class="ui">Inbox → Fax → New → Send New Fax</b>.</div><div class="see"><span class="k">See</span><span>A box <b class="ui">Add a cover page</b> under the file box, not ticked.</span></div></li><li><div class="do">Attach the 1-page PDF, put the outside fax number in <span class="q">“To:”</span> and tick <b class="ui">Add a cover page</b>.</div><div class="see"><span class="k">See</span><span>Three fields: <span class="q">“To (name)”</span>, <span class="q">“Subject”</span> and <span class="q">“Note”</span>, and: <span class="q">“Goes in front of your PDF as the first page, with who the fax is to and from, the date and the number of pages. It counts as a page.”</span> Under the file's name: <span class="q">“1 page + cover page = 2”</span>.</span></div></li><li><div class="do">Type a name in To (name), Signed contract in Subject and Please countersign and fax back. in Note.</div><div class="see"><span class="k">See</span><span>Above the buttons the sentence counts two pages: <span class="q">“This fax is inside the allowance — nothing extra to pay.”</span></span></div></li><li><div class="do">Press <b class="ui">Send Fax</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“Fax sent. 2 pages came from the allowance — nothing was charged. … pages left on this line this month.”</span> The cover came out of the allowance: it is a page.</span></div></li><li><div class="do">Open the conversation. Once it reads <span class="q">“Delivered”</span>, press the open control (<b class="ui">Open PDF</b>).</div><div class="see"><span class="k">See</span><span>A PDF of 2 pages: the cover first, then the page you attached. The fax is titled with the attached file's own name, not the name of a cover, and reads <span class="q">“2 pages”</span>.</span></div></li><li><div class="do">At the outside fax machine, look at what arrived.</div><div class="see"><span class="k">See</span><span>Page 1 is the cover: <span class="q">“FAX”</span> in large letters, then <span class="q">“To:”</span> (the name you typed and the outside number), <span class="q">“From:”</span> (User B's name and L2), <span class="q">“Date:”</span> (today, with the month as a word), <span class="q">“Subject:”</span> Signed contract, <span class="q">“Pages:”</span> <span class="q">“2 pages, including this cover page”</span>, and under a line <span class="q">“Note:”</span> with your note. Page 2 is the page you attached. Both legible.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The cover is page 1 of one document, is counted as a page everywhere, and says who, to whom, when and how many pages.</p>
<p class="why"><span class="k">Why it matters</span> A cover page that is not counted would be a page the customer is not told about, and not billed for.</p>
<fieldset class="result">
<legend>Result for COV-01</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-COV-01" id="r-COV-01-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-COV-01" id="r-COV-01-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-COV-01" id="r-COV-01-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-COV-01" id="r-COV-01-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-COV-01"><span class="k">Note</span>
<textarea id="n-COV-01" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="COV-02" data-case="COV-02" data-g="COV" data-flags="" data-min="1.6" data-r="" open>
<summary><span class="srow">
<span class="cid">COV-02</span>
<span class="ctitle">The cover page choice, characters it cannot print, a protected PDF</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> COV-01 passed. Round 3 (the portal).</p>
<ol class="steps"><li><div class="do">Open <b class="ui">New → Send New Fax</b> again, then reload the portal and open it once more.</div><div class="see"><span class="k">See</span><span><b class="ui">Add a cover page</b> is still ticked each time: the choice is remembered for this person in this browser. The three fields are empty: what was typed is kept nowhere.</span></div></li><li><div class="do">In To (name) type two Chinese or Cyrillic letters.</div><div class="see"><span class="k">See</span><span>Under the fields: <span class="q">“A cover page is printed in Western European letters only. These characters will be printed as "?":”</span> and the two letters. A fax can still be sent: it prints "?" in their place.</span></div></li><li><div class="do">Untick <b class="ui">Add a cover page</b>, reload, and open <b class="ui">Send New Fax</b>.</div><div class="see"><span class="k">See</span><span>Not ticked: the choice is off again. Close the panel.</span></div></li><li><div class="do">If you have a password-protected PDF: attach it, tick the cover and press <b class="ui">Send Fax</b>.</div><div class="see obs"><span class="k">Observe</span><span>Nothing is sent, the panel stays open with the file still attached, and a sentence says a cover page cannot be added: <span class="q">“This PDF is password-protected, so a cover page cannot be added to it and nothing was sent. Send it without a cover page, or remove the protection first.”</span> or <span class="q">“A cover page could not be added to this PDF, so nothing was sent. Send it without a cover page, or choose another PDF.”</span> Untick the box and the same file can be sent as it is. Skip this step, and say so, if you have no such file.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The choice is remembered and the text is not, characters that cannot be printed are said before sending, and a PDF a cover cannot go on is not sent.</p>
<p class="why"><span class="k">Why it matters</span> What is typed on a cover page can name a patient or a client, so only the on/off choice may be kept.</p>
<fieldset class="result">
<legend>Result for COV-02</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-COV-02" id="r-COV-02-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-COV-02" id="r-COV-02-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-COV-02" id="r-COV-02-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-COV-02" id="r-COV-02-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-COV-02"><span class="k">Note</span>
<textarea id="n-COV-02" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>
</details>
</section>

<section class="group" id="g-TWO" data-group="TWO">
<details open>
<summary><div class="srow">
<span class="gnum">12</span>
<h2>Doing things twice</h2>
<span class="gmeta"><span>7 cases</span><span>about 12 min</span><span data-gtally>none recorded</span></span>
</div></summary>
<p class="gintro">Pressing <b class="ui">Send Fax</b> twice is in MON-05, and pressing <b class="ui">Add fax line</b> twice is in ADD-02.</p>


<details class="case" id="TWO-01" data-case="TWO-01" data-g="TWO" data-flags="" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">TWO-01</span>
<span class="ctitle">Send again, pressed twice</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> SND-06 passed, and MON-10 passed if the Money group was run.</p>
<ol class="steps"><li><div class="do">On the failed fax from SND-06 press <b class="ui">Send again</b>.</div></li><li><div class="do">Press <b class="ui">Send fax</b> twice quickly.</div><div class="see"><span class="k">See</span><span>One new fax in the conversation, not two. (It fails again, as that number is not a fax machine, and its page is given back.)</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Two presses make one fax.</p>
<p class="why"><span class="k">Why it matters</span> The confirmation button is pressed twice more often than any other.</p>
<fieldset class="result">
<legend>Result for TWO-01</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-TWO-01" id="r-TWO-01-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-TWO-01" id="r-TWO-01-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-TWO-01" id="r-TWO-01-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-TWO-01" id="r-TWO-01-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-TWO-01"><span class="k">Note</span>
<textarea id="n-TWO-01" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="TWO-02" data-case="TWO-02" data-g="TWO" data-flags="fax opt" data-min="2.2" data-r="" open>
<summary><span class="srow">
<span class="cid">TWO-02</span>
<span class="ctitle">The connection drops as you send</span>
<span class="chips"><span class="chip fax" title="Needs a fax number outside the company">Needs outside fax</span><span class="chip opt" title="May be left Not run; say why in the note">Optional</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B <span class="dot">·</span> <span class="k">About</span> 2 min</p>

<ol class="steps"><li><div class="do">Start a 1-page fax to the outside fax number.</div></li><li><div class="do">Switch the network off the moment you press <b class="ui">Send Fax</b>, and wait for the message.</div><div class="see obs"><span class="k">Observe</span><span><span class="q">“No answer from the server, so this fax may not have been sent. Press Send again - it will not be sent twice.”</span> If the network went before the PDF finished uploading you see an upload error instead; switch back on and try the timing again.</span></div></li><li><div class="do">Switch the network back on and press <b class="ui">Send Fax</b> again.</div><div class="see"><span class="k">See</span><span>Either <span class="q">“Already sent - not sent again.”</span> (the first press had got through) or an ordinary <span class="q">“Fax sent. …”</span> Either way one fax and one charge.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> However the timing falls, exactly one fax goes out.</p>
<p class="why"><span class="k">Why it matters</span> After silence from the server the natural thing is to press Send again; that must be safe.</p>
<fieldset class="result">
<legend>Result for TWO-02</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-TWO-02" id="r-TWO-02-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-TWO-02" id="r-TWO-02-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-TWO-02" id="r-TWO-02-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-TWO-02" id="r-TWO-02-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-TWO-02"><span class="k">Note</span>
<textarea id="n-TWO-02" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="TWO-03" data-case="TWO-03" data-g="TWO" data-flags="opt" data-min="2.6" data-r="" open>
<summary><span class="srow">
<span class="cid">TWO-03</span>
<span class="ctitle">Two admins choose the same number</span>
<span class="chips"><span class="chip opt" title="May be left Not run; say why in the note">Optional</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Two admins <span class="dot">·</span> <span class="k">About</span> 3 min</p>
<p class="needs"><span class="k">Before this</span> Needs a second admin. Leave as Not run if you have none.</p>
<ol class="steps"><li><div class="do">Both admins open <b class="ui">Add a fax line</b> and choose the same number.</div></li><li><div class="do">Both press the button at the same moment.</div><div class="see obs"><span class="k">Observe</span><span>One gets the line. The other is told the number <span class="q">“could not be held”</span> or <span class="q">“was not added”</span>, and that <span class="q">“Nothing was charged.”</span></span></div></li><li><div class="do">If a payment step opens for either of you, press <b class="ui">Back</b>: this case is not a payment.</div></li><li><div class="do">Afterwards release the line that was added (<b class="ui">Numbers</b> → <b class="ui">Release Number</b>) unless you mean to keep it.</div></li></ol>
<p class="caution"><span class="k">Take care</span> This adds one more fax line, on the licence that is spare until the end of the period. Release it afterwards.</p>
<p class="expect"><span class="k">Expected result</span> One line is added, once, and the loser is told plainly that nothing was charged.</p>
<p class="why"><span class="k">Why it matters</span> Two people working through a list of new starters will collide on a number sooner or later.</p>
<fieldset class="result">
<legend>Result for TWO-03</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-TWO-03" id="r-TWO-03-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-TWO-03" id="r-TWO-03-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-TWO-03" id="r-TWO-03-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-TWO-03" id="r-TWO-03-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-TWO-03"><span class="k">Note</span>
<textarea id="n-TWO-03" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="TWO-04" data-case="TWO-04" data-g="TWO" data-flags="op" data-min="0.4" data-r="" open>
<summary><span class="srow">
<span class="cid">TWO-04</span>
<span class="ctitle">The carrier repeats a final event</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">From the carrier's portal, re-deliver a "delivered" or "failed" event for one fax. This is not read-only: it sends the event again.</div><div class="see"><span class="k">See</span><span>No second fax, no second refund or charge, and the balance does not move.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> A repeated final event changes nothing.</p>
<p class="why"><span class="k">Why it matters</span> Carriers retry; each fax must be settled exactly once.</p>
<fieldset class="result">
<legend>Result for TWO-04</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-TWO-04" id="r-TWO-04-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-TWO-04" id="r-TWO-04-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-TWO-04" id="r-TWO-04-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-TWO-04" id="r-TWO-04-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-TWO-04"><span class="k">Note</span>
<textarea id="n-TWO-04" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="TWO-05" data-case="TWO-05" data-g="TWO" data-flags="op" data-min="0.4" data-r="" open>
<summary><span class="srow">
<span class="cid">TWO-05</span>
<span class="ctitle">A late "sending" event</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">From the carrier's portal, re-deliver an old "sending" event for a fax that already reads Delivered. This is not read-only.</div><div class="see"><span class="k">See</span><span>The fax stays <span class="q">“Delivered”</span>.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> A finished fax stays finished.</p>
<p class="why"><span class="k">Why it matters</span> Events can arrive out of order, and a delivered fax must not go back to pending or be refunded.</p>
<fieldset class="result">
<legend>Result for TWO-05</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-TWO-05" id="r-TWO-05-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-TWO-05" id="r-TWO-05-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-TWO-05" id="r-TWO-05-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-TWO-05" id="r-TWO-05-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-TWO-05"><span class="k">Note</span>
<textarea id="n-TWO-05" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="TWO-06" data-case="TWO-06" data-g="TWO" data-flags="op" data-min="0.4" data-r="" open>
<summary><span class="srow">
<span class="cid">TWO-06</span>
<span class="ctitle">The carrier repeats a "received" event</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> RCV-01 passed. Round 3 only.</p>
<ol class="steps"><li><div class="do">From the carrier's portal, re-deliver the "received" event of the fax from RCV-01. This is not read-only: it sends the event again.</div><div class="see"><span class="k">See</span><span>No second notice in User B's browser, no second e-mail, no second copy of the fax, and <span class="q">“1 new”</span> does not come back on a conversation that was already read.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> A repeated arrival tells nobody a second time.</p>
<p class="why"><span class="k">Why it matters</span> Carriers retry, and an e-mail sent twice for one fax would be noise people learn to ignore.</p>
<fieldset class="result">
<legend>Result for TWO-06</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-TWO-06" id="r-TWO-06-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-TWO-06" id="r-TWO-06-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-TWO-06" id="r-TWO-06-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-TWO-06" id="r-TWO-06-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-TWO-06"><span class="k">Note</span>
<textarea id="n-TWO-06" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="TWO-07" data-case="TWO-07" data-g="TWO" data-flags="fax opt" data-min="5.4" data-r="" open>
<summary><span class="srow">
<span class="cid">TWO-07</span>
<span class="ctitle">Send again delivers a fax that failed</span>
<span class="chips"><span class="chip fax" title="Needs a fax number outside the company">Needs outside fax</span><span class="chip opt" title="May be left Not run; say why in the note">Optional</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B, with somebody at the outside fax <span class="dot">·</span> <span class="k">About</span> 5 min</p>
<p class="needs"><span class="k">Before this</span> Needs a machine you can switch off. It delivers a page, so run it after MON-10. Leave as Not run if you cannot.</p>
<ol class="steps"><li><div class="do">Ask whoever is at the outside fax to switch the machine off, or take its line out.</div></li><li><div class="do"><b class="ui">New → Send New Fax</b>: attach the 1-page PDF, put the outside fax number in <span class="q">“To:”</span> and press <b class="ui">Send Fax</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“Fax sent. …”</span></span></div></li><li><div class="do">Open the conversation and wait until it reads <span class="q">“Failed”</span>.</div><div class="see obs"><span class="k">Observe</span><span><span class="q">“Failed”</span> (red) with a sentence about what happened (write it down; for a machine that is switched off it is likely to say nobody answered), the carrier's small print and <b class="ui">Send again</b>.</span></div></li><li><div class="do">Ask for the machine to be switched on again.</div></li><li><div class="do">Press <b class="ui">Send again</b>, then <b class="ui">Send fax</b>.</div><div class="see"><span class="k">See</span><span>A new fax appears under the failed one at once and reads <span class="q">“Sending…”</span>. The failed one stays <span class="q">“Failed”</span>.</span></div></li><li><div class="do">Wait, pressing nothing.</div><div class="see"><span class="k">See</span><span>The new fax becomes <span class="q">“Delivered”</span> by itself. Its title is the same file name as the failed one's. At the machine: the page arrives.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> A fax that failed for a reason that passes can be sent again, from the same screen, and arrives.</p>
<p class="why"><span class="k">Why it matters</span> This is exactly what happened to the first real fax on this site: it failed at the carrier's handshake and Send again delivered it.</p>
<fieldset class="result">
<legend>Result for TWO-07</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-TWO-07" id="r-TWO-07-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-TWO-07" id="r-TWO-07-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-TWO-07" id="r-TWO-07-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-TWO-07" id="r-TWO-07-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-TWO-07"><span class="k">Note</span>
<textarea id="n-TWO-07" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>
</details>
</section>

<section class="group" id="g-MOB" data-group="MOB">
<details open>
<summary><div class="srow">
<span class="gnum">13</span>
<h2>Phone and tablet</h2>
<span class="gmeta"><span>7 cases</span><span>about 11 min</span><span data-gtally>none recorded</span></span>
</div></summary>
<p class="gintro">Check at phone width (about 390 px), at tablet width (768 px) and on a laptop. A real phone is best; a narrowed browser window will do. Nothing here needs a payment: close every dialog without paying.</p>


<details class="case" id="MOB-01" data-case="MOB-01" data-g="MOB" data-flags="" data-min="2.4" data-r="" open>
<summary><span class="srow">
<span class="cid">MOB-01</span>
<span class="ctitle">The fax list and a conversation on a phone</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B <span class="dot">·</span> <span class="k">About</span> 2 min</p>

<ol class="steps"><li><div class="do">Open <b class="ui">Inbox → Fax</b> at phone width.</div><div class="see"><span class="k">See</span><span>The list scrolls; the page behind it does not; nothing runs off the side.</span></div></li><li><div class="do">Open the longest conversation.</div><div class="see"><span class="k">See</span><span>It scrolls inside itself. The header (back arrow, name, the other party's number, refresh) stays in place.</span></div></li><li><div class="do">Read the header.</div><div class="see"><span class="k">See</span><span>The name and number are readable. No "From" chip on a phone; it appears on a laptop.</span></div></li><li><div class="do">Find a fax with a long file name.</div><div class="see"><span class="k">See</span><span>The name is shortened with "…", never wider than the bubble.</span></div></li><li><div class="do">Look at the row <b class="ui">All / Sent / Received / Failed</b>.</div><div class="see"><span class="k">See</span><span>All four on one line, none cut off.</span></div></li><li><div class="do">If any conversation has unread faxes, look at its "… new" and the number on the <b class="ui">Fax</b> tab.</div><div class="see"><span class="k">See</span><span>Both fit; the tab is no taller than the one beside it.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Everything on the Fax tab can be read and reached at phone width.</p>
<p class="why"><span class="k">Why it matters</span> A fax is often checked from a phone, away from the desk.</p>
<fieldset class="result">
<legend>Result for MOB-01</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-MOB-01" id="r-MOB-01-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-MOB-01" id="r-MOB-01-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-MOB-01" id="r-MOB-01-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-MOB-01" id="r-MOB-01-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-MOB-01"><span class="k">Note</span>
<textarea id="n-MOB-01" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="MOB-02" data-case="MOB-02" data-g="MOB" data-flags="" data-min="1.6" data-r="" open>
<summary><span class="srow">
<span class="cid">MOB-02</span>
<span class="ctitle">New fax and Send again on a phone</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B <span class="dot">·</span> <span class="k">About</span> 2 min</p>

<ol class="steps"><li><div class="do"><b class="ui">New</b> → <b class="ui">Send New Fax</b> at phone width.</div><div class="see"><span class="k">See</span><span><b class="ui">Send Fax</b> and <b class="ui">Cancel</b> are visible without scrolling. The flag shows once. The sentences about included pages wrap inside the panel.</span></div></li><li><div class="do">Close the panel.</div></li><li><div class="do">Press <b class="ui">Send again</b> on a failed fax.</div><div class="see"><span class="k">See</span><span>The question fits the screen and <b class="ui">Send fax</b> can be reached.</span></div></li><li><div class="do">Press <b class="ui">Cancel</b>.</div></li></ol>

<p class="expect"><span class="k">Expected result</span> A fax can be composed and re-sent with every button in reach.</p>
<p class="why"><span class="k">Why it matters</span> A Send button below the fold on a phone is a fax that never goes.</p>
<fieldset class="result">
<legend>Result for MOB-02</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-MOB-02" id="r-MOB-02-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-MOB-02" id="r-MOB-02-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-MOB-02" id="r-MOB-02-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-MOB-02" id="r-MOB-02-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-MOB-02"><span class="k">Note</span>
<textarea id="n-MOB-02" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="MOB-03" data-case="MOB-03" data-g="MOB" data-flags="" data-min="2.0" data-r="" open>
<summary><span class="srow">
<span class="cid">MOB-03</span>
<span class="ctitle">Add-ons, Buy licences and Add a fax line on a phone</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>

<ol class="steps"><li><div class="do">Open <b class="ui">Billing → Add-ons</b> at phone width.</div><div class="see"><span class="k">See</span><span>The fax card fits. <b class="ui">Buy licences</b> and <b class="ui">Add a fax line</b> are inside the screen. The page does not scroll sideways.</span></div></li><li><div class="do">Press <b class="ui">Buy licences</b>.</div><div class="see"><span class="k">See</span><span>The quantity, the price table and the <b class="ui">Pay</b> button can all be reached by scrolling inside the dialog.</span></div></li><li><div class="do">Close it with the cross. Do not pay.</div></li><li><div class="do">Press <b class="ui">Add a fax line</b>.</div><div class="see"><span class="k">See</span><span>The dialog fits the screen, or scrolls inside itself; <b class="ui">Add fax line</b> (or <b class="ui">Continue to payment</b>) can be reached.</span></div></li><li><div class="do">Press <b class="ui">Cancel</b>.</div></li></ol>

<p class="expect"><span class="k">Expected result</span> Both dialogs are fully usable at phone width, without paying.</p>
<p class="why"><span class="k">Why it matters</span> A payment form whose Pay button cannot be reached loses the sale; one that cannot be closed is worse.</p>
<fieldset class="result">
<legend>Result for MOB-03</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-MOB-03" id="r-MOB-03-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-MOB-03" id="r-MOB-03-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-MOB-03" id="r-MOB-03-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-MOB-03" id="r-MOB-03-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-MOB-03"><span class="k">Note</span>
<textarea id="n-MOB-03" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="MOB-04" data-case="MOB-04" data-g="MOB" data-flags="" data-min="2.0" data-r="" open>
<summary><span class="srow">
<span class="cid">MOB-04</span>
<span class="ctitle">Numbers and its dialogs on a phone</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>

<ol class="steps"><li><div class="do">Open <b class="ui">Numbers → All numbers</b> at phone width.</div><div class="see"><span class="k">See</span><span>The table scrolls sideways inside its own box; the page does not. The buttons at the end of a fax row can be reached.</span></div></li><li><div class="do">On a fax row press <b class="ui">Release Number</b>.</div><div class="see"><span class="k">See</span><span>The dialog fits the screen, with its long sentence wrapped.</span></div></li><li><div class="do">Press <b class="ui">Cancel</b>.</div></li><li><div class="do">On a fax row press <b class="ui">Reassign fax line</b>.</div><div class="see"><span class="k">See</span><span>The dialog fits the screen.</span></div></li><li><div class="do">Press <b class="ui">Cancel</b>.</div></li></ol>

<p class="expect"><span class="k">Expected result</span> The table and both dialogs fit; nothing is released or reassigned.</p>
<p class="why"><span class="k">Why it matters</span> The Release dialog's warning is long, and it is the one that must be read.</p>
<fieldset class="result">
<legend>Result for MOB-04</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-MOB-04" id="r-MOB-04-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-MOB-04" id="r-MOB-04-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-MOB-04" id="r-MOB-04-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-MOB-04" id="r-MOB-04-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-MOB-04"><span class="k">Note</span>
<textarea id="n-MOB-04" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="MOB-05" data-case="MOB-05" data-g="MOB" data-flags="" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">MOB-05</span>
<span class="ctitle">Billing's Fax tab and People on a phone</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">Open <b class="ui">Billing → Licences &amp; resources → Fax</b> at phone width.</div><div class="see"><span class="k">See</span><span>Every line is inside the screen; a warning, if there is one, wraps.</span></div></li><li><div class="do">Open <b class="ui">Admin settings → People</b>.</div><div class="see"><span class="k">See</span><span>The table scrolls sideways inside its own box; the page does not.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Neither page scrolls sideways as a whole.</p>
<p class="why"><span class="k">Why it matters</span> A page that slides sideways hides its own right-hand column, which is where the actions are.</p>
<fieldset class="result">
<legend>Result for MOB-05</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-MOB-05" id="r-MOB-05-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-MOB-05" id="r-MOB-05-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-MOB-05" id="r-MOB-05-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-MOB-05" id="r-MOB-05-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-MOB-05"><span class="k">Note</span>
<textarea id="n-MOB-05" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="MOB-06" data-case="MOB-06" data-g="MOB" data-flags="" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">MOB-06</span>
<span class="ctitle">Landscape, and tablet width</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A or User B <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">Rotate the phone to landscape on the Fax tab and on the Add-ons page.</div><div class="see"><span class="k">See</span><span>Nothing is cut off.</span></div></li><li><div class="do">Look at the Fax tab, the Add-ons page and Numbers at tablet width (768 px).</div><div class="see"><span class="k">See</span><span>Nothing overlaps or runs off the side.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The same screens hold together in landscape and at tablet width.</p>
<p class="why"><span class="k">Why it matters</span> Layouts break at the widths nobody designed for.</p>
<fieldset class="result">
<legend>Result for MOB-06</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-MOB-06" id="r-MOB-06-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-MOB-06" id="r-MOB-06-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-MOB-06" id="r-MOB-06-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-MOB-06" id="r-MOB-06-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-MOB-06"><span class="k">Note</span>
<textarea id="n-MOB-06" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="MOB-07" data-case="MOB-07" data-g="MOB" data-flags="" data-min="1.2" data-r="" open>
<summary><span class="srow">
<span class="cid">MOB-07</span>
<span class="ctitle">The history, the cover page and the Released panel on a phone</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A, then User B <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> Round 3 only. Needs a released number for the last step (L3 from NUM-08, or Call number X).</p>
<ol class="steps"><li><div class="do">Admin A: open <b class="ui">Billing → Licences &amp; resources → Fax</b> at phone width and scroll to <b class="ui">History</b>.</div><div class="see"><span class="k">See</span><span>The filters wrap inside the window and every one can be reached, <b class="ui">Download CSV</b> included. The table scrolls sideways inside its own box; the page does not.</span></div></li><li><div class="do">User B: <b class="ui">New → Send New Fax</b> at phone width, with <b class="ui">Add a cover page</b> ticked.</div><div class="see"><span class="k">See</span><span>The box, <span class="q">“To (name)”</span>, <span class="q">“Subject”</span>, <span class="q">“Note”</span> and the line about letters that cannot be printed all fit; <b class="ui">Send Fax</b> stays in the window. Close the panel.</span></div></li><li><div class="do">Admin A: <b class="ui">Numbers → Released</b> at phone width.</div><div class="see"><span class="k">See</span><span>The panel <span class="q">“Can still be brought back”</span> fits, and its rows and <b class="ui">Bring back</b> can be reached.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The three round-3 screens fit a phone, with every button in reach.</p>
<p class="why"><span class="k">Why it matters</span> A thirteen-column table and a long dialog are what break first on a phone.</p>
<fieldset class="result">
<legend>Result for MOB-07</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-MOB-07" id="r-MOB-07-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-MOB-07" id="r-MOB-07-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-MOB-07" id="r-MOB-07-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-MOB-07" id="r-MOB-07-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-MOB-07"><span class="k">Note</span>
<textarea id="n-MOB-07" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>
</details>
</section>

<section class="group" id="g-OUT" data-group="OUT">
<details open>
<summary><div class="srow">
<span class="gnum">14</span>
<h2>Sign-out and notices</h2>
<span class="gmeta"><span>3 cases</span><span>about 5 min</span><span data-gtally>none recorded</span></span>
</div></summary>
<p class="gintro">Signing out, and the strip on Numbers that speaks about a purchase made the old way. Nothing in this release makes such a strip any more; it is kept for the notes the old purchase left in people's browsers.</p>


<details class="case" id="OUT-01" data-case="OUT-01" data-g="OUT" data-flags="smoke" data-min="1.6" data-r="" open>
<summary><span class="srow">
<span class="cid">OUT-01</span>
<span class="ctitle">Sign out ends this session only</span>
<span class="chips"><span class="chip smoke" title="One of the dozen cases in the short run">Smoke run</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A, in two browsers <span class="dot">·</span> <span class="k">About</span> 2 min</p>

<ol class="steps"><li><div class="do">Sign in as Admin A in a second browser as well, and leave it open.</div></li><li><div class="do">In the first browser click your avatar and press <b class="ui">Sign out</b>.</div><div class="see"><span class="k">See</span><span>The button reads <span class="q">“Signing out…”</span> for a moment, then the sign-in page: <span class="q">“Log in to your account”</span>.</span></div></li><li><div class="do">In the first browser open the portal's address again.</div><div class="see"><span class="k">See</span><span>The sign-in page: you are not signed in.</span></div></li><li><div class="do">In the second browser open another page.</div><div class="see"><span class="k">See</span><span>Still signed in: signing out ends the one session, not every device.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The browser you signed out of is signed out for good; the other one is untouched.</p>
<p class="why"><span class="k">Why it matters</span> Sign out used to only forget the session in the browser, leaving it alive on the server.</p>
<fieldset class="result">
<legend>Result for OUT-01</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-OUT-01" id="r-OUT-01-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-OUT-01" id="r-OUT-01-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-OUT-01" id="r-OUT-01-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-OUT-01" id="r-OUT-01-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-OUT-01"><span class="k">Note</span>
<textarea id="n-OUT-01" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="OUT-02" data-case="OUT-02" data-g="OUT" data-flags="opt" data-min="1.6" data-r="" open>
<summary><span class="srow">
<span class="cid">OUT-02</span>
<span class="ctitle">The notice for an old purchase that never finished</span>
<span class="chips"><span class="chip opt" title="May be left Not run; say why in the note">Optional</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> Needs the browser console. This plants a note in your own browser only; nothing is sent to the server.</p>
<ol class="steps"><li><div class="do">Signed in as Admin A, open the browser's console on the portal (F12, then Console).</div></li><li><div class="do">Paste this one line, with NUMBER replaced by any United States number that is not on the account, and press Enter: <code>localStorage.setItem('mcm.pendingNumberPurchases.v1', JSON.stringify([{ didNumber: 'NUMBER', startedAt: Date.now() - 25 * 60000, isFax: true }]))</code></div></li><li><div class="do">Open <b class="ui">Numbers → All numbers</b>.</div><div class="see"><span class="k">See</span><span>A yellow strip above the table with the number, a badge <span class="q">“Fax · Not confirmed”</span> and: <span class="q">“We could not confirm this order. It was placed 25 minutes ago and the number is still not in your inventory. Your card may have been charged. Do not buy this number again - contact support and quote”</span> the number <span class="q">“, and they will find the order.”</span> It does not say the card was not charged, and it does not say "cancelled".</span></div></li><li><div class="do">Press the cross on the strip, then reload.</div><div class="see"><span class="k">See</span><span>The strip goes and does not come back.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> A stalled purchase is described without claiming anything about the card that the browser cannot know.</p>
<p class="why"><span class="k">Why it matters</span> On 1 October the old wording told a customer they had not been charged when they had.</p>
<fieldset class="result">
<legend>Result for OUT-02</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-OUT-02" id="r-OUT-02-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-OUT-02" id="r-OUT-02-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-OUT-02" id="r-OUT-02-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-OUT-02" id="r-OUT-02-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-OUT-02"><span class="k">Note</span>
<textarea id="n-OUT-02" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="OUT-03" data-case="OUT-03" data-g="OUT" data-flags="opt" data-min="1.6" data-r="" open>
<summary><span class="srow">
<span class="cid">OUT-03</span>
<span class="ctitle">The "setting up" notice</span>
<span class="chips"><span class="chip opt" title="May be left Not run; say why in the note">Optional</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> Needs the browser console.</p>
<ol class="steps"><li><div class="do">In the console paste this line, with NUMBER replaced as before, and press Enter: <code>localStorage.setItem('mcm.pendingNumberPurchases.v1', JSON.stringify([{ didNumber: 'NUMBER', startedAt: Date.now() - 60000, isFax: true }]))</code></div></li><li><div class="do">Reload <b class="ui">Numbers → All numbers</b>.</div><div class="see"><span class="k">See</span><span>A tinted strip with a badge <span class="q">“Fax · Setting up”</span> and: <span class="q">“Payment authorized. This number is being set up - it should appear in the list below on its own, usually within a minute.”</span> After ten minutes it turns into the strip from OUT-02.</span></div></li><li><div class="do">Press the cross on the strip, then reload.</div><div class="see"><span class="k">See</span><span>The strip goes and does not come back.</span></div></li><li><div class="do">If a strip is left behind, clear it from the console: <code>localStorage.removeItem('mcm.pendingNumberPurchases.v1')</code></div></li></ol>

<p class="expect"><span class="k">Expected result</span> A purchase still inside its ten minutes is described as being set up, and can be dismissed.</p>
<p class="why"><span class="k">Why it matters</span> The strip stays for the notes the old purchase left in people's browsers.</p>
<fieldset class="result">
<legend>Result for OUT-03</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-OUT-03" id="r-OUT-03-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-OUT-03" id="r-OUT-03-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-OUT-03" id="r-OUT-03-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-OUT-03" id="r-OUT-03-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-OUT-03"><span class="k">Note</span>
<textarea id="n-OUT-03" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>
</details>
</section>

<section class="group" id="g-REG" data-group="REG">
<details open>
<summary><div class="srow">
<span class="gnum">15</span>
<h2>Nothing else broke</h2>
<span class="gmeta"><span>8 cases</span><span>about 13 min</span><span data-gtally>none recorded</span></span>
</div></summary>
<p class="gintro">The parts of the product the fax work sat next to.</p>


<details class="case" id="REG-01" data-case="REG-01" data-g="REG" data-flags="" data-min="2.2" data-r="" open>
<summary><span class="srow">
<span class="cid">REG-01</span>
<span class="ctitle">A voice call in the browser, both ways</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>

<ol class="steps"><li><div class="do">From the portal's phone, call a mobile and speak both ways.</div><div class="see"><span class="k">See</span><span>Two-way audio.</span></div></li><li><div class="do">From the mobile, call your portal number and answer it in the browser.</div><div class="see"><span class="k">See</span><span>Two-way audio.</span></div></li><li><div class="do">Open the call history.</div><div class="see"><span class="k">See</span><span>Both calls are listed.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Calls connect both ways, carry audio both ways, and are in the history.</p>
<p class="why"><span class="k">Why it matters</span> The fax work touched the same number tables the phone uses.</p>
<fieldset class="result">
<legend>Result for REG-01</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-REG-01" id="r-REG-01-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-REG-01" id="r-REG-01-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-REG-01" id="r-REG-01-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-REG-01" id="r-REG-01-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-REG-01"><span class="k">Note</span>
<textarea id="n-REG-01" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="REG-02" data-case="REG-02" data-g="REG" data-flags="pay" data-min="2.2" data-r="" open>
<summary><span class="srow">
<span class="cid">REG-02</span>
<span class="ctitle">Buy a voice number: the amount is the server's</span>
<span class="chips"><span class="chip pay" title="Takes a real charge on a real card">Real payment</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>

<ol class="steps"><li><div class="do"><b class="ui">Numbers → All numbers</b> → <b class="ui">Add number</b>. Give it a name (<span class="q">“Enter DID Name”</span>), choose a location, number type and area, click one local number under <span class="q">“Choose your number”</span> and press <b class="ui">Next</b>. Write the number in this case's note as Call number X.</div><div class="see"><span class="k">See</span><span><span class="q">“Bill Details”</span>, with a table headed <span class="q">“Billing Period”</span>, <span class="q">“Number”</span>, <span class="q">“Type”</span> and <span class="q">“Amount”</span>.</span></div></li><li><div class="do">Read the <span class="q">“Order Summary”</span>.</div><div class="see"><span class="k">See</span><span><span class="q">“Prorated Charge for 1 DID:”</span>, <span class="q">“Total due today:”</span> and <span class="q">“Then $…/month, starting …”</span>. Check the first by hand as in LIC-03: the monthly price ÷ the days in the period × the days left, to the cent. Write <span class="q">“Total due today:”</span> and the monthly price in the note. The server quoted both; nothing in the portal holds a price.</span></div></li><li><div class="do">Press <b class="ui">Pay</b>; in the checkout (<span class="q">“Select and add your payment information”</span>) choose the card; the button reads <span class="q">“Pay $… due today”</span> with exactly the Total due today; press it once.</div><div class="see obs"><span class="k">Observe</span><span>A green message that ends <span class="q">“was charged today. From the next period it is”</span> and the monthly price <span class="q">“a month.”</span> The first figure is the Total due today, the second the monthly price. The number appears in the table without a <span class="q">“FAX”</span> badge; it may be set up for a minute first. Write down the whole message.</span></div></li></ol>
<p class="caution"><span class="k">Take care</span> This is the third real payment of the run, and it leaves a number on the account that is billed each month until it is released. The CAL group releases it.</p>
<p class="expect"><span class="k">Expected result</span> The purchase completes, what is charged is the amount the screen said, and the number is not a fax line.</p>
<p class="why"><span class="k">Why it matters</span> Until round 3 the server charged whatever amount the browser sent, and kept it as the number's monthly cost, so a number bought late in a period renewed for a fraction of its price.</p>
<fieldset class="result">
<legend>Result for REG-02</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-REG-02" id="r-REG-02-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-REG-02" id="r-REG-02-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-REG-02" id="r-REG-02-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-REG-02" id="r-REG-02-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-REG-02"><span class="k">Note</span>
<textarea id="n-REG-02" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="REG-03" data-case="REG-03" data-g="REG" data-flags="" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">REG-03</span>
<span class="ctitle">Assign and unassign a voice number</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">Assign an unassigned voice number to a person, then take it off them again.</div><div class="see obs"><span class="k">Observe</span><span>Both work as before.</span></div></li><li><div class="do">If you have an admin of a different company: signed in as them, try to unassign a number of the test company, and to give it to one of their own people.</div><div class="see obs"><span class="k">Observe</span><span>Both are refused, exactly as for a number that does not exist: since round 3 every number route looks inside the caller's own company. If one works, give the number back at once and record Fail. (Skip this step, and say so, if you have no such login.)</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Voice numbers are assigned and unassigned as before, and never across companies.</p>
<p class="why"><span class="k">Why it matters</span> The rule that keeps one company's numbers away from another's was rewritten for fax.</p>
<fieldset class="result">
<legend>Result for REG-03</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-REG-03" id="r-REG-03-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-REG-03" id="r-REG-03-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-REG-03" id="r-REG-03-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-REG-03" id="r-REG-03-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-REG-03"><span class="k">Note</span>
<textarea id="n-REG-03" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="REG-04" data-case="REG-04" data-g="REG" data-flags="" data-min="1.8" data-r="" open>
<summary><span class="srow">
<span class="cid">REG-04</span>
<span class="ctitle">Sign-up reaches the payment screen</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Nobody (a private window) <span class="dot">·</span> <span class="k">About</span> 2 min</p>

<ol class="steps"><li><div class="do">In a private window open <a href="https://695.mycountrymobile.com/get-started" target="_blank" rel="noopener">695.mycountrymobile.com/get-started</a> and go through the steps up to the payment screen.</div><div class="see obs"><span class="k">Observe</span><span>Local numbers only are offered; fax is not mentioned.</span></div></li><li><div class="do">Stop at the payment screen. Do not pay.</div></li></ol>

<p class="expect"><span class="k">Expected result</span> Sign-up still works up to payment and offers no fax number.</p>
<p class="why"><span class="k">Why it matters</span> Sign-up used to share the number order that fax was removed from.</p>
<fieldset class="result">
<legend>Result for REG-04</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-REG-04" id="r-REG-04-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-REG-04" id="r-REG-04-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-REG-04" id="r-REG-04-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-REG-04" id="r-REG-04-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-REG-04"><span class="k">Note</span>
<textarea id="n-REG-04" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="REG-05" data-case="REG-05" data-g="REG" data-flags="" data-min="0.4" data-r="" open>
<summary><span class="srow">
<span class="cid">REG-05</span>
<span class="ctitle">The Billing pages</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">Open <b class="ui">Billing</b> and each of its sections in turn.</div><div class="see"><span class="k">See</span><span>Each renders. Fax is not described anywhere as "Not built yet".</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Billing draws completely and speaks of fax as a product that exists.</p>
<p class="why"><span class="k">Why it matters</span> An earlier Billing page said fax was not built.</p>
<fieldset class="result">
<legend>Result for REG-05</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-REG-05" id="r-REG-05-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-REG-05" id="r-REG-05-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-REG-05" id="r-REG-05-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-REG-05" id="r-REG-05-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-REG-05"><span class="k">Note</span>
<textarea id="n-REG-05" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="REG-06" data-case="REG-06" data-g="REG" data-flags="" data-min="3.6" data-r="" open>
<summary><span class="srow">
<span class="cid">REG-06</span>
<span class="ctitle">The look of the main pages</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 4 min</p>

<ol class="steps"><li><div class="do">Open Dashboard, Inbox, People, Numbers, Billing and Campaigns.</div><div class="see"><span class="k">See</span><span>All look as they did before: no unstyled text, no missing spacing or colours.</span></div></li><li><div class="do">Start a video meeting, alone or with as many people as you can gather.</div><div class="see obs"><span class="k">Observe</span><span>It starts and everybody can see and hear. The video start window, whiteboard and captions were changed in the same build, not by the fax work, so they will not look "as before": report anything cut off or broken.</span></div></li><li><div class="do">Open the Pricing page and its AI agents tab.</div><div class="see"><span class="k">See</span><span>The AI agent band is laid out and styled.</span></div></li><li><div class="do">Look at the sign-in page (in the browser you signed out of).</div><div class="see"><span class="k">See</span><span>It looks as before.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> No page has lost its styling.</p>
<p class="why"><span class="k">Why it matters</span> This release ships a smaller stylesheet; anything it dropped by mistake shows here.</p>
<fieldset class="result">
<legend>Result for REG-06</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-REG-06" id="r-REG-06-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-REG-06" id="r-REG-06-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-REG-06" id="r-REG-06-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-REG-06" id="r-REG-06-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-REG-06"><span class="k">Note</span>
<textarea id="n-REG-06" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="REG-07" data-case="REG-07" data-g="REG" data-flags="" data-min="1.6" data-r="" open>
<summary><span class="srow">
<span class="cid">REG-07</span>
<span class="ctitle">Text messages still work</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A, with a mobile <span class="dot">·</span> <span class="k">About</span> 2 min</p>

<ol class="steps"><li><div class="do">Open <b class="ui">Dashboard</b>.</div><div class="see"><span class="k">See</span><span>The SMS graph loads.</span></div></li><li><div class="do">Open the SMS brand and campaign screens.</div><div class="see obs"><span class="k">Observe</span><span>They load.</span></div></li><li><div class="do"><b class="ui">Inbox → SMS / MMS</b>: send a text to a mobile.</div><div class="see"><span class="k">See</span><span>It appears in the conversation.</span></div></li><li><div class="do">Reply from the mobile.</div><div class="see"><span class="k">See</span><span>The reply appears. You are still signed in.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Texts go out and come in, and none of these pages signs you out.</p>
<p class="why"><span class="k">Why it matters</span> The SMS service was repaired on 1 October after five days without its database, and the fax module lives inside it.</p>
<fieldset class="result">
<legend>Result for REG-07</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-REG-07" id="r-REG-07-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-REG-07" id="r-REG-07-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-REG-07" id="r-REG-07-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-REG-07" id="r-REG-07-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-REG-07"><span class="k">Note</span>
<textarea id="n-REG-07" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="REG-08" data-case="REG-08" data-g="REG" data-flags="" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">REG-08</span>
<span class="ctitle">No unexpected sign-out</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A and User B <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">Leave <b class="ui">Inbox</b> open for 15 minutes at some point in the run, switching between <b class="ui">SMS / MMS</b> and <b class="ui">Fax</b> now and then.</div><div class="see"><span class="k">See</span><span>You are not sent to the sign-in page.</span></div></li><li><div class="do">At the end of the run, think back over the whole of it.</div><div class="see"><span class="k">See</span><span>Neither Admin A nor User B was signed out at any time, apart from OUT-01.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Two hours of ordinary use without being signed out.</p>
<p class="why"><span class="k">Why it matters</span> Until 1 October opening the Inbox could sign a person out.</p>
<fieldset class="result">
<legend>Result for REG-08</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-REG-08" id="r-REG-08-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-REG-08" id="r-REG-08-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-REG-08" id="r-REG-08-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-REG-08" id="r-REG-08-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-REG-08"><span class="k">Note</span>
<textarea id="n-REG-08" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>
</details>
</section>

<section class="group" id="g-CAL" data-group="CAL">
<details open>
<summary><div class="srow">
<span class="gnum">16</span>
<h2>Call numbers: price, release and Bring back</h2>
<span class="gmeta"><span>4 cases</span><span>about 4 min</span><span data-gtally>none recorded</span></span>
</div></summary>
<p class="gintro">Round 3 only (the server part). What a call number costs is the server's figure, and releasing one now ends in one state: it is out of service at once and kept for a time (the server says how long, 30 days today), during which <b class="ui">Bring back</b> works. These cases use Call number X, the number REG-02 bought: write it in the notes.</p>
<p class="gwarn" role="note"><span class="k">Warning</span> Release only X. The nightly job that hands a released call number back to the carrier is switched off until the owner has checked it (see the known-gaps list), so releasing X is not final yet, and Bring back works.</p>

<details class="case" id="CAL-01" data-case="CAL-01" data-g="CAL" data-flags="" data-min="0.4" data-r="" open>
<summary><span class="srow">
<span class="cid">CAL-01</span>
<span class="ctitle">The number keeps the monthly price</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> REG-02 passed (the number is on the account). Round 3 only: the server part stores the right figure.</p>
<ol class="steps"><li><div class="do"><b class="ui">Billing → Licences &amp; resources</b>, tab <b class="ui">Numbers</b>: find the row of Call number X (the number REG-02 bought).</div><div class="see"><span class="k">See</span><span><span class="q">“DID Cost ($)”</span> shows the monthly price, the second figure in REG-02's message, with <span class="q">“Paid”</span>: not the smaller amount charged on the day. This is what every renewal will charge. A fax line's row in the same table says <span class="q">“Billed with its fax licence”</span> instead of a price.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> What the number renews at is its package's monthly price, not the prorated first charge.</p>
<p class="why"><span class="k">Why it matters</span> The prorated first charge used to be stored as the monthly cost, so a number bought on the last days of a period renewed for almost nothing.</p>
<fieldset class="result">
<legend>Result for CAL-01</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-CAL-01" id="r-CAL-01-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-CAL-01" id="r-CAL-01-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-CAL-01" id="r-CAL-01-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-CAL-01" id="r-CAL-01-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-CAL-01"><span class="k">Note</span>
<textarea id="n-CAL-01" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="CAL-02" data-case="CAL-02" data-g="CAL" data-flags="" data-min="1.6" data-r="" open>
<summary><span class="srow">
<span class="cid">CAL-02</span>
<span class="ctitle">Release a call number that is assigned</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> CAL-01 done. Round 3 only.</p>
<ol class="steps"><li><div class="do"><b class="ui">Admin settings → People</b> → User B's <b class="ui">More</b> menu → <b class="ui">Assign a number</b>: give X to User B.</div><div class="see"><span class="k">See</span><span>X is User B's number.</span></div></li><li><div class="do"><b class="ui">Numbers → All numbers</b> → X's round buttons → <b class="ui">Release Number</b>.</div><div class="see"><span class="k">See</span><span>A dialog <span class="q">“Release number”</span>: <span class="q">“Release X? It stops working straight away: it is taken off whoever has it, loses its call handling and is nobody’s caller ID. For 30 days it can be brought back from Numbers › Released — unassigned and with no call handling. After 30 days it cannot be brought back.”</span> Nothing asks you to unassign it first. The 30 is the server's figure.</span></div></li><li><div class="do">Press <b class="ui">Release number</b>.</div><div class="see"><span class="k">See</span><span><span class="q">“Number released. It is kept for 30 days in case you need it back. After that it cannot be brought back.”</span> X leaves <b class="ui">All numbers</b>.</span></div></li><li><div class="do"><b class="ui">Directory → People</b>: look at User B.</div><div class="see"><span class="k">See</span><span>X is no longer their number, and is not their caller ID.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> A call number is taken out of service at once, off whoever held it, whether or not it was assigned or routed.</p>
<p class="why"><span class="k">Why it matters</span> Until round 3 a release terminated the number at the carrier and then marked the wrong row, so the number was gone at the carrier and still on the account, assigned and renewed.</p>
<fieldset class="result">
<legend>Result for CAL-02</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-CAL-02" id="r-CAL-02-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-CAL-02" id="r-CAL-02-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-CAL-02" id="r-CAL-02-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-CAL-02" id="r-CAL-02-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-CAL-02"><span class="k">Note</span>
<textarea id="n-CAL-02" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="CAL-03" data-case="CAL-03" data-g="CAL" data-flags="" data-min="1.2" data-r="" open>
<summary><span class="srow">
<span class="cid">CAL-03</span>
<span class="ctitle">The Released panel and Bring back</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> CAL-02 passed. Round 3 only.</p>
<ol class="steps"><li><div class="do"><b class="ui">Numbers → Released</b>. Open the same page in a second browser tab as well, and leave that tab alone.</div><div class="see"><span class="k">See</span><span>Above the table a panel <span class="q">“Can still be brought back”</span>: <span class="q">“A released number can be brought back for 30 days. It comes back unassigned, with no call handling. After 30 days it cannot be brought back.”</span> The row of X: <span class="q">“Number”</span>, <span class="q">“Label”</span>, <span class="q">“Time left to bring it back”</span> reading <span class="q">“30 days left”</span> (or 29: the server's count) and a <b class="ui">Bring back</b> button. No date on which the carrier gets the number.</span></div></li><li><div class="do">In the first tab press <b class="ui">Bring back</b> on X.</div><div class="see"><span class="k">See</span><span>The button reads <span class="q">“Bringing back…”</span> for a moment. Then a green message in the server's own words: <span class="q">“… is back on the account. It is unassigned and has no forwarding; set those up again from Numbers.”</span> X leaves the panel.</span></div></li><li><div class="do"><b class="ui">Numbers → All numbers</b>.</div><div class="see"><span class="k">See</span><span>X is back, assigned to nobody and carrying <span class="q">“Not routed”</span>. User B does not have it again.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Inside the time the server allows, a released call number comes back, unassigned and with no call handling.</p>
<p class="why"><span class="k">Why it matters</span> Release is easy to press by mistake, and the dialog now promises a way back.</p>
<fieldset class="result">
<legend>Result for CAL-03</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-CAL-03" id="r-CAL-03-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-CAL-03" id="r-CAL-03-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-CAL-03" id="r-CAL-03-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-CAL-03" id="r-CAL-03-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-CAL-03"><span class="k">Note</span>
<textarea id="n-CAL-03" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="CAL-04" data-case="CAL-04" data-g="CAL" data-flags="" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">CAL-04</span>
<span class="ctitle">A stale list is refused, and X is released again</span>
<span class="chips"></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Admin A <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> CAL-03 passed, with the second tab still open. Round 3 only.</p>
<ol class="steps"><li><div class="do">In the second tab, whose list is out of date, press <b class="ui">Bring back</b> on X.</div><div class="see obs"><span class="k">Observe</span><span>A red message in the server's own words; it says the number is not waiting to be released. The row goes when the list is read again. X is still on the account. Write the sentence in the note.</span></div></li><li><div class="do">Release X again, as in CAL-02 (there is nothing to assign this time), and leave it released.</div><div class="see"><span class="k">See</span><span>X is in the panel <span class="q">“Can still be brought back”</span> and not in <b class="ui">All numbers</b>.</span></div></li></ol>
<p class="caution"><span class="k">Take care</span> Three other refusals cannot be made by hand: the carrier no longer has the number, it has been given out again or returned to stock, or the carrier could not be asked just now. Each is the server's own sentence, and if one ever shows, write it in the note. After the first two the row goes; after the third it stays so it can be tried again, and nothing was changed.</p>
<p class="expect"><span class="k">Expected result</span> A bring-back that cannot work is refused in the server's words and never claims the number is back.</p>
<p class="why"><span class="k">Why it matters</span> The server now asks the carrier first, so that a number the carrier has let go is not shown, and billed, as if it were live.</p>
<fieldset class="result">
<legend>Result for CAL-04</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-CAL-04" id="r-CAL-04-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-CAL-04" id="r-CAL-04-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-CAL-04" id="r-CAL-04-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-CAL-04" id="r-CAL-04-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-CAL-04"><span class="k">Note</span>
<textarea id="n-CAL-04" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>
</details>
</section>

<section class="group" id="g-OPS" data-group="OPS">
<details open>
<summary><div class="srow">
<span class="gnum">17</span>
<h2>Operator checks</h2>
<span class="gmeta"><span>15 cases</span><span>about 14 min</span><span data-gtally>none recorded</span></span>
</div></summary>
<p class="gintro">For somebody with a shell on the server and the carrier and Stripe dashboards. Each case says whether it only reads. The hand-made requests are sent with a signed-in person's token; none of them should create a payment in Stripe.</p>


<details class="case" id="OPS-01" data-case="OPS-01" data-g="OPS" data-flags="op" data-min="2.0" data-r="" open>
<summary><span class="srow">
<span class="cid">OPS-01</span>
<span class="ctitle">Stripe shows exactly the payments that were made</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator (Stripe dashboard) <span class="dot">·</span> <span class="k">About</span> 2 min</p>
<p class="needs"><span class="k">Before this</span> After LIC-04 and ADD-04.</p>
<ol class="steps"><li><div class="do">Read-only. In the Stripe dashboard find the payment made in LIC-04.</div><div class="see"><span class="k">See</span><span>One payment, equal to that case's <span class="q">“Total today”</span> to the cent.</span></div></li><li><div class="do">Look for a payment at the time of ADD-02.</div><div class="see"><span class="k">See</span><span>None: a line added on a spare licence is not a payment.</span></div></li><li><div class="do">Find the payment made in ADD-04.</div><div class="see"><span class="k">See</span><span>One payment, equal to that case's <span class="q">“Total today”</span>.</span></div></li><li><div class="do">If REG-02 was run, find its payment.</div><div class="see"><span class="k">See</span><span>One payment for the voice number, equal to the <span class="q">“Total due today:”</span> you wrote down in REG-02 and to the first figure of its message: since round 3 it is the server's own amount, not the monthly price and not whatever the browser sent.</span></div></li><li><div class="do">If PRM-02 was run, look for a payment at its time.</div><div class="see"><span class="k">See</span><span>None: the purchase was refused before any money moved.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Two fax payments (and the voice number's, if bought), each matching what the screen said, and no others.</p>
<p class="why"><span class="k">Why it matters</span> The live Stripe account is real money; an extra or a missing payment is a refund or a loss.</p>
<fieldset class="result">
<legend>Result for OPS-01</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-OPS-01" id="r-OPS-01-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-OPS-01" id="r-OPS-01-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-OPS-01" id="r-OPS-01-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-OPS-01" id="r-OPS-01-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-OPS-01"><span class="k">Note</span>
<textarea id="n-OPS-01" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="OPS-02" data-case="OPS-02" data-g="OPS" data-flags="op" data-min="1.2" data-r="" open>
<summary><span class="srow">
<span class="cid">OPS-02</span>
<span class="ctitle">Signing out reached the server</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator (shell) <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">Read-only. Before OUT-01 run: <code>grep -c '/api/logout' /var/www/prod/default-api/logs/requests-$(date -u +%F).log</code></div></li><li><div class="do">Run it again after OUT-01.</div><div class="see"><span class="k">See</span><span>The count went up by one at the sign-out.</span></div></li><li><div class="do">Not read-only (sends one request, changes nothing): repeat any request with the token copied before OUT-01.</div><div class="see obs"><span class="k">Observe</span><span>Refused: the old session is no longer accepted.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The server was told about the sign-out and refuses the old session.</p>
<p class="why"><span class="k">Why it matters</span> A session that only the browser forgot can still be used by anybody who copied it.</p>
<fieldset class="result">
<legend>Result for OPS-02</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-OPS-02" id="r-OPS-02-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-OPS-02" id="r-OPS-02-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-OPS-02" id="r-OPS-02-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-OPS-02" id="r-OPS-02-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-OPS-02"><span class="k">Note</span>
<textarea id="n-OPS-02" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="OPS-03" data-case="OPS-03" data-g="OPS" data-flags="op" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">OPS-03</span>
<span class="ctitle">The card secret is hidden in the request log</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator (shell) <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">Read-only. After LIC-04 run: <code>grep '_secret_' /var/www/prod/default-api/logs/requests-$(date -u +%F).log | tail -3</code></div><div class="see"><span class="k">See</span><span>What follows <code>_secret_</code> is <code>*****</code>, never letters and digits.</span></div></li><li><div class="do">Do not paste the command's output into the note, whatever it shows.</div></li></ol>

<p class="expect"><span class="k">Expected result</span> No payment secret is readable in the log.</p>
<p class="why"><span class="k">Why it matters</span> The log used to hold the secret that lets anybody finish somebody else's payment.</p>
<fieldset class="result">
<legend>Result for OPS-03</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-OPS-03" id="r-OPS-03-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-OPS-03" id="r-OPS-03-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-OPS-03" id="r-OPS-03-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-OPS-03" id="r-OPS-03-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-OPS-03"><span class="k">Note</span>
<textarea id="n-OPS-03" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="OPS-04" data-case="OPS-04" data-g="OPS" data-flags="op" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">OPS-04</span>
<span class="ctitle">Nothing new in the error logs</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator (shell) <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> At the end of the run.</p>
<ol class="steps"><li><div class="do">Read-only: <code>grep -c 'Unauthorized internal request' /var/www/prod/sms-api/logs/requests-$(date -u +%F).log</code></div><div class="see obs"><span class="k">Observe</span><span>No new lines since the fix on 1 October.</span></div></li><li><div class="do">Read-only: <code>tail -50 ~/.pm2/logs/default-api-error.log</code></div><div class="see obs"><span class="k">Observe</span><span>No kind of error that was not there before the run.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The run produced no new kind of error on the server.</p>
<p class="why"><span class="k">Why it matters</span> A screen can look right while the server logs a failure behind it.</p>
<fieldset class="result">
<legend>Result for OPS-04</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-OPS-04" id="r-OPS-04-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-OPS-04" id="r-OPS-04-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-OPS-04" id="r-OPS-04-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-OPS-04" id="r-OPS-04-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-OPS-04"><span class="k">Note</span>
<textarea id="n-OPS-04" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="OPS-05" data-case="OPS-05" data-g="OPS" data-flags="op" data-min="0.4" data-r="" open>
<summary><span class="srow">
<span class="cid">OPS-05</span>
<span class="ctitle">The old one-step fax purchase is retired</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator, with Admin A's token <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">Not read-only (sends one request that should be refused): <code>POST /api/fax/buy-did-numbers</code> with any body.</div><div class="see"><span class="k">See</span><span>409 <span class="q">“Fax lines are added with a fax licence. Buy a licence, then add the line.”</span> Nothing is authorised or charged.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The old purchase answers 409 and takes no money.</p>
<p class="why"><span class="k">Why it matters</span> That purchase is the one that charged a card and delivered nothing.</p>
<fieldset class="result">
<legend>Result for OPS-05</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-OPS-05" id="r-OPS-05-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-OPS-05" id="r-OPS-05-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-OPS-05" id="r-OPS-05-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-OPS-05" id="r-OPS-05-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-OPS-05"><span class="k">Note</span>
<textarea id="n-OPS-05" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="OPS-06" data-case="OPS-06" data-g="OPS" data-flags="op" data-min="0.4" data-r="" open>
<summary><span class="srow">
<span class="cid">OPS-06</span>
<span class="ctitle">An ordinary user cannot add or move a line by hand</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator, with User B's token <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">Not read-only (requests that should be refused): <code>POST /api/fax/assign-line</code> and <code>POST /api/fax/reassign-line</code>.</div><div class="see"><span class="k">See</span><span>403 for both. No number is ordered and no line changes hands.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The server enforces the permissions the screens hide the buttons for.</p>
<p class="why"><span class="k">Why it matters</span> Hiding a button is not a permission.</p>
<fieldset class="result">
<legend>Result for OPS-06</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-OPS-06" id="r-OPS-06-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-OPS-06" id="r-OPS-06-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-OPS-06" id="r-OPS-06-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-OPS-06" id="r-OPS-06-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-OPS-06"><span class="k">Note</span>
<textarea id="n-OPS-06" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="OPS-07" data-case="OPS-07" data-g="OPS" data-flags="op" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">OPS-07</span>
<span class="ctitle">United States local numbers only, and only for people on the account</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator, with Admin A's token <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">Not read-only (should be refused): <code>POST /api/fax/assign-line</code> with a toll-free number, and again with a number that is not +1.</div><div class="see"><span class="k">See</span><span>422 <span class="q">“Fax numbers are sold as United States local numbers only.”</span> twice.</span></div></li><li><div class="do">Not read-only (should be refused): <code>POST /api/fax/assign-line</code> with <code>assign_to_user_uuid</code> of a person in another company.</div><div class="see"><span class="k">See</span><span>422 <span class="q">“That person is not on this account.”</span></span></div></li></ol>
<p class="caution"><span class="k">Take care</span> If one of these is NOT refused, a number has been ordered on a spare licence: release it and record Fail.</p>
<p class="expect"><span class="k">Expected result</span> The server refuses what the dialog never offers.</p>
<p class="why"><span class="k">Why it matters</span> A request sent by hand must not buy what the screen does not sell.</p>
<fieldset class="result">
<legend>Result for OPS-07</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-OPS-07" id="r-OPS-07-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-OPS-07" id="r-OPS-07-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-OPS-07" id="r-OPS-07-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-OPS-07" id="r-OPS-07-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-OPS-07"><span class="k">Note</span>
<textarea id="n-OPS-07" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="OPS-08" data-case="OPS-08" data-g="OPS" data-flags="op" data-min="1.2" data-r="" open>
<summary><span class="srow">
<span class="cid">OPS-08</span>
<span class="ctitle">Nobody can send from a line that is not theirs</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">Not read-only (should be refused). With Admin A's token: <code>POST /api/fax/send</code> with <code>from</code> set to L2, which is User B's.</div><div class="see"><span class="k">See</span><span>403 <span class="q">“That fax number is not assigned to you.”</span> Nothing charged.</span></div></li><li><div class="do">With Admin A's token: <code>POST /api/fax/send</code> with <code>from</code> set to another company's fax line.</div><div class="see"><span class="k">See</span><span>403 <span class="q">“That fax number is not on this account.”</span></span></div></li><li><div class="do">With User B's token, from L2: <code>POST /api/fax/send</code> with <code>mediaUrl</code> pointing at another company's fax folder.</div><div class="see"><span class="k">See</span><span>422 <span class="q">“The fax document does not belong to this account.”</span> Anything taken is returned.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> A line sends only for its owner, and only that company's documents.</p>
<p class="why"><span class="k">Why it matters</span> Otherwise one customer could fax, and be billed, as another, or send another's document.</p>
<fieldset class="result">
<legend>Result for OPS-08</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-OPS-08" id="r-OPS-08-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-OPS-08" id="r-OPS-08-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-OPS-08" id="r-OPS-08-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-OPS-08" id="r-OPS-08-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-OPS-08"><span class="k">Note</span>
<textarea id="n-OPS-08" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="OPS-09" data-case="OPS-09" data-g="OPS" data-flags="op fax" data-min="0.4" data-r="" open>
<summary><span class="srow">
<span class="cid">OPS-09</span>
<span class="ctitle">The same fax sent twice by hand goes once</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span><span class="chip fax" title="Needs a fax number outside the company">Needs outside fax</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator, with User B's token <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">Not read-only (sends one real fax): <code>POST /api/fax/send</code> twice with the same body and the same <code>idempotency_key</code>.</div><div class="see"><span class="k">See</span><span>One fax. The second answer has <code>fax_details.duplicate: true</code> and <code>fax_cost: 0</code>; one charge, and the included pages moved once.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The key makes a repeated request harmless.</p>
<p class="why"><span class="k">Why it matters</span> This is the rule behind every double-press case above.</p>
<fieldset class="result">
<legend>Result for OPS-09</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-OPS-09" id="r-OPS-09-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-OPS-09" id="r-OPS-09-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-OPS-09" id="r-OPS-09-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-OPS-09" id="r-OPS-09-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-OPS-09"><span class="k">Note</span>
<textarea id="n-OPS-09" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="OPS-10" data-case="OPS-10" data-g="OPS" data-flags="op" data-min="0.4" data-r="" open>
<summary><span class="srow">
<span class="cid">OPS-10</span>
<span class="ctitle">A fax line cannot be assigned as a call number</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator, with Admin A's token <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">Not read-only (should be refused): <code>POST /api/did/assign-did/&lt;uuid of L2&gt;</code>, the voice-number assign.</div><div class="see"><span class="k">See</span><span>422 <span class="q">“A fax line is assigned from its own action, not as a call number.”</span> L2 is unchanged.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The call-number assign refuses a fax line.</p>
<p class="why"><span class="k">Why it matters</span> That assign writes call handling and a caller ID, both wrong on a fax line.</p>
<fieldset class="result">
<legend>Result for OPS-10</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-OPS-10" id="r-OPS-10-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-OPS-10" id="r-OPS-10-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-OPS-10" id="r-OPS-10-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-OPS-10" id="r-OPS-10-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-OPS-10"><span class="k">Note</span>
<textarea id="n-OPS-10" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="OPS-11" data-case="OPS-11" data-g="OPS" data-flags="op set opt" data-min="1.2" data-r="" open>
<summary><span class="srow">
<span class="cid">OPS-11</span>
<span class="ctitle">An internal fault does not sign anyone out</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span><span class="chip set" title="Changes a setting other companies share until it is put back">Changes a setting for everyone</span><span class="chip opt" title="May be left Not run; say why in the note">Optional</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator (shell) <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">NOT read-only: <code>pm2 stop sms-api</code>. Texts and fax stop for everybody until it is started again.</div></li><li><div class="do">In the portal open <b class="ui">Inbox</b>.</div><div class="see"><span class="k">See</span><span>An error on the page; the person stays signed in.</span></div></li><li><div class="do">At once: <code>pm2 start sms-api</code></div><div class="see"><span class="k">See</span><span>The Inbox loads again after a reload.</span></div></li></ol>
<p class="caution"><span class="k">Take care</span> This stops SMS and fax for every company for as long as the service is down. Do it at a quiet time, and start the service again immediately.</p>
<p class="expect"><span class="k">Expected result</span> A broken service shows an error and leaves the session alone.</p>
<p class="why"><span class="k">Why it matters</span> This fault used to sign every user out.</p>
<fieldset class="result">
<legend>Result for OPS-11</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-OPS-11" id="r-OPS-11-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-OPS-11" id="r-OPS-11-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-OPS-11" id="r-OPS-11-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-OPS-11" id="r-OPS-11-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-OPS-11"><span class="k">Note</span>
<textarea id="n-OPS-11" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="OPS-12" data-case="OPS-12" data-g="OPS" data-flags="op" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">OPS-12</span>
<span class="ctitle">The nightly release of call numbers is still off</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator (shell) <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> Round 3 only. Not a failure if the owner has already done the pre-checks and switched it on: write that in the note.</p>
<ol class="steps"><li><div class="do">Read-only: <code>grep -c '^VOICE_NUMBER_RELEASE_MODE=release' /var/www/prod/default-api/.env</code></div><div class="see"><span class="k">See</span><span><code>0</code>, until the owner has done the pre-checks in the runbook.</span></div></li><li><div class="do">Read-only, the morning after 02:30 UTC: <code>grep -h VOICE_NUMBER_RELEASE_REPORT ~/.pm2/logs/default-api-out.log ~/.pm2/logs/default-api-error.log | tail -3</code></div><div class="see obs"><span class="k">Observe</span><span>Lines saying what the job WOULD have told the carrier to let go, and that the row is kept; none beginning <code>VOICE_NUMBER_RELEASED</code>. Do not copy the numbers into the note.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Until it is switched on, the nightly job reports and keeps the rows, and tells the voice carrier nothing.</p>
<p class="why"><span class="k">Why it matters</span> The termination has never been tried against the real carrier, the carrier account is shared with another deployment, and a termination cannot be taken back once the number's period ends.</p>
<fieldset class="result">
<legend>Result for OPS-12</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-OPS-12" id="r-OPS-12-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-OPS-12" id="r-OPS-12-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-OPS-12" id="r-OPS-12-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-OPS-12" id="r-OPS-12-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-OPS-12"><span class="k">Note</span>
<textarea id="n-OPS-12" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="OPS-13" data-case="OPS-13" data-g="OPS" data-flags="op" data-min="1.2" data-r="" open>
<summary><span class="srow">
<span class="cid">OPS-13</span>
<span class="ctitle">The carrier's key is not in the logs, and the logs are rotated</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator (shell) <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> Round 3 only, and after the scrub runbook step. Rotating the key at the carrier afterwards is recommended: it is not a case, because only the owner can do it.</p>
<ol class="steps"><li><div class="do">Read-only. Count the readable keys in today's SMS request log, send any fax, and count again: <code>grep -c -E 'KEY[0-9A-F]{16,}_' /var/www/prod/sms-api/logs/requests-$(date -u +%F).log</code></div><div class="see"><span class="k">See</span><span>The count does not rise: since round 3 the key travels in a header the log does not write. (Today's file may still hold the copies written on 2 October, until the second scrub after 00:00 UTC.) Never paste a line.</span></div></li><li><div class="do">Read-only: <code>grep -c -E 'KEY[0-9A-F]{16,}_' /var/www/prod/sms-api/logs/requests-*.log</code> and, for the compressed ones, <code>zgrep -c -E 'KEY[0-9A-F]{16,}_' /var/www/prod/sms-api/logs/requests-*.gz</code></div><div class="see"><span class="k">See</span><span>0 for every file, after both scrubs.</span></div></li><li><div class="do">Read-only: <code>ls -l /etc/logrotate.d/mcm-pm2-logs /etc/cron.daily/mcm-service-logs</code> and <code>stat -c '%a' /var/www/prod/default-api/logs /var/www/prod/sms-api/logs</code></div><div class="see"><span class="k">See</span><span>Both files are there, and <code>700</code> twice.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> No key is written to the log any more, the old copies are masked, and the logs are rotated and closed to other users.</p>
<p class="why"><span class="k">Why it matters</span> The first real faxes put the carrier's key in clear in a file that is kept, and nothing rotated the logs, which had grown to gigabytes.</p>
<fieldset class="result">
<legend>Result for OPS-13</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-OPS-13" id="r-OPS-13-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-OPS-13" id="r-OPS-13-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-OPS-13" id="r-OPS-13-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-OPS-13" id="r-OPS-13-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-OPS-13"><span class="k">Note</span>
<textarea id="n-OPS-13" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="OPS-14" data-case="OPS-14" data-g="OPS" data-flags="op" data-min="0.8" data-r="" open>
<summary><span class="srow">
<span class="cid">OPS-14</span>
<span class="ctitle">Nobody without the permission can spend or release by hand</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator, with the token of a person whose role has neither Change Plan nor Release <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> Round 3 only. Admin C's token, or User B's if you know its role has neither permission.</p>
<ol class="steps"><li><div class="do">Not read-only (should be refused). <code>POST /api/company-addon/buy</code> with the body <code>{}</code>, and <code>POST /api/company-addon/cancel</code> with an id that does not exist.</div><div class="see obs"><span class="k">Observe</span><span>403 for both, with the server's sentence, before anything is checked. No payment, and nothing stopped.</span></div></li><li><div class="do">Not read-only (should be refused). <code>DELETE /api/did/delete-did/&lt;a number that is not on the account&gt;</code> and <code>POST /api/did/undo-release/&lt;any id&gt;</code>.</div><div class="see obs"><span class="k">Observe</span><span>403 for both. Without the check they would say the number is not found, and change nothing either.</span></div></li></ol>
<p class="caution"><span class="k">Take care</span> Use only ids and numbers that do not exist, so that a request that is NOT refused still changes nothing, and tell the developer at once if one is not.</p>
<p class="expect"><span class="k">Expected result</span> The server enforces the permissions the screens hide the buttons for.</p>
<p class="why"><span class="k">Why it matters</span> Until round 3 the add-on routes asked only for a sign-in, and the release routes asked for a permission no role has, so any member could spend the company's money or give its numbers away.</p>
<fieldset class="result">
<legend>Result for OPS-14</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-OPS-14" id="r-OPS-14-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-OPS-14" id="r-OPS-14-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-OPS-14" id="r-OPS-14-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-OPS-14" id="r-OPS-14-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-OPS-14"><span class="k">Note</span>
<textarea id="n-OPS-14" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="OPS-15" data-case="OPS-15" data-g="OPS" data-flags="op" data-min="1.2" data-r="" open>
<summary><span class="srow">
<span class="cid">OPS-15</span>
<span class="ctitle">The history cannot be read wider than it should</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator, with User B's token, then Admin A's <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> Round 3 only.</p>
<ol class="steps"><li><div class="do">Not read-only, but it only asks. User B: <code>POST /api/fax/ledger</code> with the body <code>{}</code>, then with <code>line</code> set to +16146359495.</div><div class="see"><span class="k">See</span><span>The first: only L2's faxes. The second: no rows and a total of 0, as for a line with no faxes: another person's line is not shown to User B, and is not said to exist.</span></div></li><li><div class="do">Admin A: <code>POST /api/fax/ledger</code> with <code>limit</code> 201, and again with <code>from</code> after <code>to</code>.</div><div class="see"><span class="k">See</span><span>422 <span class="q">“Limit must be a whole number from 1 to 200.”</span> and 422 <span class="q">“From must not be after To.”</span></span></div></li><li><div class="do">Read a row of any answer.</div><div class="see"><span class="k">See</span><span>No file name, no document address and no preview in any row.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> A person is shown their own lines' faxes, bad requests are refused in words, and no row carries a document.</p>
<p class="why"><span class="k">Why it matters</span> A fax history names who sent what to whom; it is metadata for the company and nothing more.</p>
<fieldset class="result">
<legend>Result for OPS-15</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-OPS-15" id="r-OPS-15-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-OPS-15" id="r-OPS-15-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-OPS-15" id="r-OPS-15-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-OPS-15" id="r-OPS-15-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-OPS-15"><span class="k">Note</span>
<textarea id="n-OPS-15" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>
</details>
</section>

<section class="group" id="g-SIG" data-group="SIG">
<details open>
<summary><div class="srow">
<span class="gnum">18</span>
<h2>Confirming the signature check is enforcing</h2>
<span class="gmeta"><span>5 cases</span><span>about 7 min</span><span data-gtally>none recorded</span></span>
</div></summary>
<p class="gintro">The check on the carrier's signature is enforcing: it was switched on on 2 October 2026, after eight genuine events had verified. A forged carrier event is refused, so it cannot refund or charge a fax. This group confirms that it is still on and that the real carrier is not locked out by it. Run it last, after a fax has been received in the Receiving group.</p>
<p class="gwarn" role="note"><span class="k">Warning</span> If genuine events are being refused (a received fax never appears, a sent fax stays on Sending… for ever), tell the operator at once: the carrier's key may have changed. Only the owner puts the mode back to observe.</p>

<details class="case" id="SIG-01" data-case="SIG-01" data-g="SIG" data-flags="op" data-min="0.4" data-r="" open>
<summary><span class="srow">
<span class="cid">SIG-01</span>
<span class="ctitle">The setting is enforce</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator (shell) <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">Read-only: <code>grep '^TELNYX_WEBHOOK_MODE=' /var/www/prod/default-api/.env</code></div><div class="see"><span class="k">See</span><span><code>TELNYX_WEBHOOK_MODE=enforce</code></span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> The check is set to refuse what does not verify.</p>
<p class="why"><span class="k">Why it matters</span> Observe lets everything through; only enforce stops a forged event from refunding or charging a fax.</p>
<fieldset class="result">
<legend>Result for SIG-01</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-SIG-01" id="r-SIG-01-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-SIG-01" id="r-SIG-01-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-SIG-01" id="r-SIG-01-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-SIG-01" id="r-SIG-01-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-SIG-01"><span class="k">Note</span>
<textarea id="n-SIG-01" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="SIG-02" data-case="SIG-02" data-g="SIG" data-flags="op" data-min="1.2" data-r="" open>
<summary><span class="srow">
<span class="cid">SIG-02</span>
<span class="ctitle">An unsigned event is refused</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator (shell) <span class="dot">·</span> <span class="k">About</span> 1 min</p>

<ol class="steps"><li><div class="do">Not read-only (sends one empty, unsigned event): <code>curl -s -X POST https://695api.mycountrymobile.com/api/fax/webhook/inbound -H 'Content-Type: application/json' -d '{}'</code></div></li><li><div class="do">Look at the answer.</div><div class="see"><span class="k">See</span><span><code>401</code> with <span class="q">“Invalid webhook signature.”</span></span></div></li><li><div class="do">Read-only: <code>grep 'telnyx-webhook' ~/.pm2/logs/default-api-out.log | tail</code></div><div class="see"><span class="k">See</span><span>A line containing <code>unverified (missing_signature)</code> and <code>mode=enforce</code>.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> An unsigned event is refused, and logged as unverified.</p>
<p class="why"><span class="k">Why it matters</span> This is what enforcing means; it has to be seen to refuse, not only to be set.</p>
<fieldset class="result">
<legend>Result for SIG-02</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-SIG-02" id="r-SIG-02-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-SIG-02" id="r-SIG-02-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-SIG-02" id="r-SIG-02-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-SIG-02" id="r-SIG-02-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-SIG-02"><span class="k">Note</span>
<textarea id="n-SIG-02" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="SIG-03" data-case="SIG-03" data-g="SIG" data-flags="op" data-min="0.4" data-r="" open>
<summary><span class="srow">
<span class="cid">SIG-03</span>
<span class="ctitle">A genuine carrier event verifies while it enforces</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator (shell) <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> RCV-01 passed.</p>
<ol class="steps"><li><div class="do">Read-only. After a fax has been received (RCV-01) run: <code>grep 'telnyx-webhook' ~/.pm2/logs/default-api-out.log | tail</code></div><div class="see"><span class="k">See</span><span>Lines containing <code>verified mode=enforce</code>.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Real events from the carrier are logged as verified in enforce mode.</p>
<p class="why"><span class="k">Why it matters</span> Enforce refuses everything that does not verify, so real events must be seen to verify under it.</p>
<fieldset class="result">
<legend>Result for SIG-03</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-SIG-03" id="r-SIG-03-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-SIG-03" id="r-SIG-03-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-SIG-03" id="r-SIG-03-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-SIG-03" id="r-SIG-03-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-SIG-03"><span class="k">Note</span>
<textarea id="n-SIG-03" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="SIG-04" data-case="SIG-04" data-g="SIG" data-flags="fax" data-min="4.2" data-r="" open>
<summary><span class="srow">
<span class="cid">SIG-04</span>
<span class="ctitle">Enforce does not block the carrier</span>
<span class="chips"><span class="chip fax" title="Needs a fax number outside the company">Needs outside fax</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> User B, with somebody at the outside fax <span class="dot">·</span> <span class="k">About</span> 4 min</p>
<p class="needs"><span class="k">Before this</span> SIG-01 passed.</p>
<ol class="steps"><li><div class="do">Receive a fax again, as in RCV-01.</div><div class="see"><span class="k">See</span><span>It arrives, is announced and opens.</span></div></li><li><div class="do">Send a fax to the outside number, as in SND-04, and leave the conversation open until it is final.</div><div class="see"><span class="k">See</span><span>It reads <span class="q">“Delivered”</span>.</span></div></li><li><div class="do">Operator: run the grep from SIG-03.</div><div class="see"><span class="k">See</span><span>New lines containing <code>verified mode=enforce</code>.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> Real faxes still flow both ways with enforce on.</p>
<p class="why"><span class="k">Why it matters</span> If genuine events were refused, every fax would stay pending and no failed fax would be refunded.</p>
<fieldset class="result">
<legend>Result for SIG-04</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-SIG-04" id="r-SIG-04-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-SIG-04" id="r-SIG-04-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-SIG-04" id="r-SIG-04-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-SIG-04" id="r-SIG-04-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-SIG-04"><span class="k">Note</span>
<textarea id="n-SIG-04" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>

<details class="case" id="SIG-05" data-case="SIG-05" data-g="SIG" data-flags="op" data-min="0.4" data-r="" open>
<summary><span class="srow">
<span class="cid">SIG-05</span>
<span class="ctitle">The old addresses are closed</span>
<span class="chips"><span class="chip op" title="Needs server access, or the carrier or Stripe dashboard">Operator</span></span>
<span class="pill" data-pill>Not run</span>
</span></summary>
<div class="cbody">
<p class="meta"><span class="k">Signed in as</span> Operator (shell) <span class="dot">·</span> <span class="k">About</span> 1 min</p>
<p class="needs"><span class="k">Before this</span> SIG-01 passed.</p>
<ol class="steps"><li><div class="do">Not read-only (should be refused). Send any body to the old fax address: <code>POST …/api/v1/webhook/fax</code></div><div class="see obs"><span class="k">Observe</span><span><code>401</code>. Write the answer in the note.</span></div></li></ol>

<p class="expect"><span class="k">Expected result</span> No older address accepts an unsigned carrier event.</p>
<p class="why"><span class="k">Why it matters</span> A check on the new address is worth little if the old one still listens.</p>
<fieldset class="result">
<legend>Result for SIG-05</legend>
<div class="rrow">
<div class="seg">
<label data-v="pass"><input type="radio" name="r-SIG-05" id="r-SIG-05-pass" value="pass"><span>Pass</span></label><label data-v="fail"><input type="radio" name="r-SIG-05" id="r-SIG-05-fail" value="fail"><span>Fail</span></label><label data-v="blocked"><input type="radio" name="r-SIG-05" id="r-SIG-05-blocked" value="blocked"><span>Blocked</span></label><label data-v="none"><input type="radio" name="r-SIG-05" id="r-SIG-05-none" value="" checked><span>Not run</span></label>
</div>
<label class="note" for="n-SIG-05"><span class="k">Note</span>
<textarea id="n-SIG-05" rows="2" placeholder="What you saw, with one piece of evidence: a screenshot name, the exact words, an amount."></textarea></label>
</div>
</fieldset>
</div>
</details>
</details>
</section>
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
<p>Built from the written plan for the fax work, rounds 1 to 3, and checked against the screens' own wording in the code of the third round on 2 October 2026. Results and notes stay in this browser until you copy them.</p>
</footer>

</div>

<script>
const CASE_INDEX = [{"id":"SET-01","g":"SET","t":"The portal opens and names its build"},{"id":"SET-02","g":"SET","t":"User B starts with no fax"},{"id":"SET-03","g":"SET","t":"Round 3 is on the server"},{"id":"PS-01","g":"PS","t":"The fax settings, written down"},{"id":"PS-02","g":"PS","t":"A new price reaches the portal"},{"id":"PS-03","g":"PS","t":"Off sale stops new lines, not the lines that exist"},{"id":"PS-04","g":"PS","t":"Not sold on one plan"},{"id":"PS-05","g":"PS","t":"A plan with a price of its own"},{"id":"PS-06","g":"PS","t":"Free on a plan, then back to normal"},{"id":"PS-07","g":"PS","t":"Deactivate hides fax, Activate brings it back"},{"id":"LIC-01","g":"LIC","t":"The Add-ons page and the fax card"},{"id":"LIC-02","g":"LIC","t":"A licence that is in use cannot be stopped"},{"id":"LIC-03","g":"LIC","t":"The price before you pay"},{"id":"LIC-04","g":"LIC","t":"Buy one licence"},{"id":"LIC-05","g":"LIC","t":"Where the licences show on Billing"},{"id":"LIC-06","g":"LIC","t":"A plan with no fax rates"},{"id":"ADD-01","g":"ADD","t":"The dialog when a licence is spare"},{"id":"ADD-02","g":"ADD","t":"Add the line with the spare licence: no payment"},{"id":"ADD-03","g":"ADD","t":"With no licence spare, the price comes first"},{"id":"ADD-04","g":"ADD","t":"Buy a licence and add the line in one go"},{"id":"ADD-05","g":"ADD","t":"The most licences an account may hold"},{"id":"ADD-06","g":"ADD","t":"On a trial"},{"id":"ADD-07","g":"ADD","t":"An ordinary user cannot add a line"},{"id":"ADD-08","g":"ADD","t":"Add number is unchanged"},{"id":"NUM-01","g":"NUM","t":"What a fax row shows"},{"id":"NUM-02","g":"NUM","t":"Rename the line"},{"id":"NUM-03","g":"NUM","t":"Give a line to somebody else"},{"id":"NUM-04","g":"NUM","t":"Take a line off somebody, then assign it"},{"id":"NUM-05","g":"NUM","t":"Release a line"},{"id":"NUM-06","g":"NUM","t":"Bring a released line back"},{"id":"NUM-07","g":"NUM","t":"A fax line is never offered as a call number"},{"id":"NUM-08","g":"NUM","t":"Release again, then stop one licence"},{"id":"PRM-01","g":"PRM","t":"Somebody who may not change what the company pays cannot stop an add-on"},{"id":"PRM-02","g":"PRM","t":"May add a fax line, may not buy the licence for it"},{"id":"PRM-03","g":"PRM","t":"Release and Bring back are for people who may release"},{"id":"SND-01","g":"SND","t":"The Fax tab belongs to the line's owner"},{"id":"SND-02","g":"SND","t":"The new-fax panel and the files it refuses"},{"id":"SND-03","g":"SND","t":"A fax to your own company is refused"},{"id":"SND-04","g":"SND","t":"Send a three-page fax to an outside number"},{"id":"SND-05","g":"SND","t":"All, Sent, Received, Failed"},{"id":"SND-06","g":"SND","t":"A fax that fails gives its page back"},{"id":"SND-07","g":"SND","t":"Send again asks first"},{"id":"SND-08","g":"SND","t":"A PDF whose pages cannot be counted"},{"id":"SND-09","g":"SND","t":"The fax carries the attached file's own name"},{"id":"SND-10","g":"SND","t":"A fax in the Failed view appears by itself"},{"id":"MON-01","g":"MON","t":"Billing shows the pages a line has used"},{"id":"MON-02","g":"MON","t":"Lower the allowance for the test"},{"id":"MON-03","g":"MON","t":"The last included pages, and the warning at four fifths"},{"id":"MON-04","g":"MON","t":"A fax partly beyond the allowance"},{"id":"MON-05","g":"MON","t":"Wholly beyond the allowance, and a double press"},{"id":"MON-06","g":"MON","t":"A charged fax that fails is given back"},{"id":"MON-07","g":"MON","t":"More pages than one fax may carry"},{"id":"MON-08","g":"MON","t":"The carrier's page count settles the bill"},{"id":"MON-09","g":"MON","t":"No balance"},{"id":"MON-10","g":"MON","t":"Put the allowance back"},{"id":"RCV-01","g":"RCV","t":"A new fax is noticed as it arrives"},{"id":"RCV-02","g":"RCV","t":"Received faxes cost nothing"},{"id":"RCV-03","g":"RCV","t":"Looking at part of a conversation does not mark it read"},{"id":"RCV-04","g":"RCV","t":"Only the owner sees the faxes, and the history follows the line"},{"id":"RCV-05","g":"RCV","t":"A received fax still opens later"},{"id":"RCV-06","g":"RCV","t":"The carrier got an answer for every event"},{"id":"RCV-07","g":"RCV","t":"The notice reaches the person on any page, and the bell shows it"},{"id":"RCV-08","g":"RCV","t":"The e-mail says a fax arrived and carries no document"},{"id":"HIS-01","g":"HIS","t":"The history table and what it shows"},{"id":"HIS-02","g":"HIS","t":"Narrowing the history and choosing the days"},{"id":"HIS-03","g":"HIS","t":"Download the history as a CSV file"},{"id":"HIS-04","g":"HIS","t":"Somebody who may not buy numbers sees only their own lines"},{"id":"COV-01","g":"COV","t":"A fax with a cover page"},{"id":"COV-02","g":"COV","t":"The cover page choice, characters it cannot print, a protected PDF"},{"id":"TWO-01","g":"TWO","t":"Send again, pressed twice"},{"id":"TWO-02","g":"TWO","t":"The connection drops as you send"},{"id":"TWO-03","g":"TWO","t":"Two admins choose the same number"},{"id":"TWO-04","g":"TWO","t":"The carrier repeats a final event"},{"id":"TWO-05","g":"TWO","t":"A late \\"sending\\" event"},{"id":"TWO-06","g":"TWO","t":"The carrier repeats a \\"received\\" event"},{"id":"TWO-07","g":"TWO","t":"Send again delivers a fax that failed"},{"id":"MOB-01","g":"MOB","t":"The fax list and a conversation on a phone"},{"id":"MOB-02","g":"MOB","t":"New fax and Send again on a phone"},{"id":"MOB-03","g":"MOB","t":"Add-ons, Buy licences and Add a fax line on a phone"},{"id":"MOB-04","g":"MOB","t":"Numbers and its dialogs on a phone"},{"id":"MOB-05","g":"MOB","t":"Billing's Fax tab and People on a phone"},{"id":"MOB-06","g":"MOB","t":"Landscape, and tablet width"},{"id":"MOB-07","g":"MOB","t":"The history, the cover page and the Released panel on a phone"},{"id":"OUT-01","g":"OUT","t":"Sign out ends this session only"},{"id":"OUT-02","g":"OUT","t":"The notice for an old purchase that never finished"},{"id":"OUT-03","g":"OUT","t":"The \\"setting up\\" notice"},{"id":"REG-01","g":"REG","t":"A voice call in the browser, both ways"},{"id":"REG-02","g":"REG","t":"Buy a voice number: the amount is the server's"},{"id":"REG-03","g":"REG","t":"Assign and unassign a voice number"},{"id":"REG-04","g":"REG","t":"Sign-up reaches the payment screen"},{"id":"REG-05","g":"REG","t":"The Billing pages"},{"id":"REG-06","g":"REG","t":"The look of the main pages"},{"id":"REG-07","g":"REG","t":"Text messages still work"},{"id":"REG-08","g":"REG","t":"No unexpected sign-out"},{"id":"CAL-01","g":"CAL","t":"The number keeps the monthly price"},{"id":"CAL-02","g":"CAL","t":"Release a call number that is assigned"},{"id":"CAL-03","g":"CAL","t":"The Released panel and Bring back"},{"id":"CAL-04","g":"CAL","t":"A stale list is refused, and X is released again"},{"id":"OPS-01","g":"OPS","t":"Stripe shows exactly the payments that were made"},{"id":"OPS-02","g":"OPS","t":"Signing out reached the server"},{"id":"OPS-03","g":"OPS","t":"The card secret is hidden in the request log"},{"id":"OPS-04","g":"OPS","t":"Nothing new in the error logs"},{"id":"OPS-05","g":"OPS","t":"The old one-step fax purchase is retired"},{"id":"OPS-06","g":"OPS","t":"An ordinary user cannot add or move a line by hand"},{"id":"OPS-07","g":"OPS","t":"United States local numbers only, and only for people on the account"},{"id":"OPS-08","g":"OPS","t":"Nobody can send from a line that is not theirs"},{"id":"OPS-09","g":"OPS","t":"The same fax sent twice by hand goes once"},{"id":"OPS-10","g":"OPS","t":"A fax line cannot be assigned as a call number"},{"id":"OPS-11","g":"OPS","t":"An internal fault does not sign anyone out"},{"id":"OPS-12","g":"OPS","t":"The nightly release of call numbers is still off"},{"id":"OPS-13","g":"OPS","t":"The carrier's key is not in the logs, and the logs are rotated"},{"id":"OPS-14","g":"OPS","t":"Nobody without the permission can spend or release by hand"},{"id":"OPS-15","g":"OPS","t":"The history cannot be read wider than it should"},{"id":"SIG-01","g":"SIG","t":"The setting is enforce"},{"id":"SIG-02","g":"SIG","t":"An unsigned event is refused"},{"id":"SIG-03","g":"SIG","t":"A genuine carrier event verifies while it enforces"},{"id":"SIG-04","g":"SIG","t":"Enforce does not block the carrier"},{"id":"SIG-05","g":"SIG","t":"The old addresses are closed"}];
(function () {
  'use strict';

  var KEY = 'fax695TestRun.v1';
  var LABEL = { pass: 'Pass', fail: 'Fail', blocked: 'Blocked', '': 'Not run' };
  /* Cases that leave the allowance lowered, and the case that puts it back. */
  var LOWERED_BY = ['MON-02', 'MON-03', 'MON-04', 'MON-05', 'MON-06', 'MON-07'];
  var RESTORED_BY = 'MON-10';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  /* ---- state: kept in memory, mirrored to localStorage when it is there ---- */
  var state = { r: {}, n: {}, nb: {}, ck: {}, f: { group: '', flag: '', result: 'all' } };
  var storageWorks = true;

  function load() {
    try {
      var raw = window.localStorage.getItem(KEY);
      if (!raw) return;
      var saved = JSON.parse(raw);
      if (saved && typeof saved === 'object') {
        ['r', 'n', 'nb', 'ck'].forEach(function (part) {
          if (saved[part] && typeof saved[part] === 'object') state[part] = saved[part];
        });
        if (saved.f && typeof saved.f === 'object') {
          state.f.group = String(saved.f.group || '');
          state.f.flag = String(saved.f.flag || '');
        }
      }
    } catch (e) {
      storageWorks = false;
    }
  }

  function save() {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      storageWorks = false;
    }
    var note = $('#storageNote');
    if (note) note.hidden = storageWorks;
  }

  function probeStorage() {
    try {
      window.localStorage.setItem(KEY + '.probe', '1');
      window.localStorage.removeItem(KEY + '.probe');
    } catch (e) {
      storageWorks = false;
    }
  }

  var caseEls = $$('.case');
  var byId = {};
  caseEls.forEach(function (el) { byId[el.getAttribute('data-case')] = el; });

  function resultOf(id) {
    var r = state.r[id];
    return r === 'pass' || r === 'fail' || r === 'blocked' ? r : '';
  }

  /* ---- painting ---- */
  function paintCase(el) {
    var id = el.getAttribute('data-case');
    var r = resultOf(id);
    el.setAttribute('data-r', r);
    var pill = $('[data-pill]', el);
    if (pill) pill.textContent = LABEL[r];
    var radio = document.getElementById('r-' + id + '-' + (r || 'none'));
    if (radio && !radio.checked) radio.checked = true;
    var note = document.getElementById('n-' + id);
    var text = typeof state.n[id] === 'string' ? state.n[id] : '';
    if (note && note.value !== text && document.activeElement !== note) note.value = text;
  }

  function counts(list) {
    var c = { pass: 0, fail: 0, blocked: 0, none: 0, all: list.length };
    list.forEach(function (el) {
      var r = resultOf(el.getAttribute('data-case'));
      c[r || 'none'] += 1;
    });
    return c;
  }

  function paintTally() {
    var c = counts(caseEls);
    ['all', 'pass', 'fail', 'blocked', 'none'].forEach(function (k) {
      var n = $('[data-n="' + k + '"]');
      if (n) n.textContent = String(c[k]);
    });
    ['pass', 'fail', 'blocked'].forEach(function (k) {
      var bar = $('[data-bar="' + k + '"]');
      if (bar) bar.style.width = (c.all ? (c[k] / c.all) * 100 : 0) + '%';
    });

    $$('.group').forEach(function (group) {
      var mine = $$('.case', group);
      var g = counts(mine);
      var out = $('[data-gtally]', group);
      if (!out) return;
      var done = g.pass + g.fail + g.blocked;
      if (!done) { out.textContent = 'none recorded'; return; }
      var parts = [];
      if (g.pass) parts.push(g.pass + ' pass');
      if (g.fail) parts.push(g.fail + ' fail');
      if (g.blocked) parts.push(g.blocked + ' blocked');
      if (g.none) parts.push(g.none + ' not run');
      out.textContent = parts.join(', ');
    });

    var lowered = LOWERED_BY.some(function (id) { return resultOf(id) !== ''; });
    var warn = $('#restoreWarn');
    if (warn) warn.hidden = !(lowered && resultOf(RESTORED_BY) !== 'pass');

    var ready = $$('.checks input').filter(function (box) { return box.checked; }).length;
    var ck = $('[data-cktally]');
    if (ck) ck.textContent = ready + ' of ' + $$('.checks input').length + ' ready';
  }

  /* ---- filters ---- */
  function matches(el) {
    var f = state.f;
    if (f.group && el.getAttribute('data-g') !== f.group) return false;
    var flags = (el.getAttribute('data-flags') || '').split(' ');
    if (f.flag === 'hand') {
      if (flags.indexOf('op') !== -1 || flags.indexOf('opt') !== -1) return false;
    } else if (f.flag && flags.indexOf(f.flag) === -1) {
      return false;
    }
    if (f.result && f.result !== 'all') {
      var r = resultOf(el.getAttribute('data-case')) || 'none';
      if (r !== f.result) return false;
    }
    return true;
  }

  function applyFilters() {
    var shown = 0;
    var minutes = 0;
    caseEls.forEach(function (el) {
      var ok = matches(el);
      if (ok) {
        el.removeAttribute('data-hide');
        shown += 1;
        minutes += Number(el.getAttribute('data-min')) || 0;
      } else {
        el.setAttribute('data-hide', '');
      }
    });
    $$('.group').forEach(function (group) {
      var any = $$('.case', group).some(function (el) { return !el.hasAttribute('data-hide'); });
      if (any) group.removeAttribute('data-hide'); else group.setAttribute('data-hide', '');
    });

    $$('.counts button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-rf') === (state.f.result || 'all')));
    });
    var groupSel = $('#f-group');
    var flagSel = $('#f-flag');
    if (groupSel) groupSel.value = state.f.group;
    if (flagSel) flagSel.value = state.f.flag;

    var filtered = Boolean(state.f.group || state.f.flag || (state.f.result && state.f.result !== 'all'));
    var line = $('#fstate');
    if (line) {
      line.textContent = filtered
        ? 'Showing ' + shown + ' of ' + caseEls.length + ' cases, about ' + Math.round(minutes) + ' minutes.'
        : 'Showing all ' + caseEls.length + ' cases.';
    }
    var empty = $('#emptyNote');
    if (empty) empty.hidden = shown !== 0;
  }

  function clearFilters() {
    state.f = { group: '', flag: '', result: 'all' };
    save();
    applyFilters();
  }

  /* ---- the report ---- */
  function oneLine(text) {
    return String(text || '').replace(/\\s*\\n+\\s*/g, ' / ').replace(/\\s+/g, ' ').trim();
  }
  function pad(text, width) {
    text = String(text);
    while (text.length < width) text += ' ';
    return text;
  }
  function field(id) {
    var el = document.getElementById(id);
    return el ? oneLine(el.value) : '';
  }

  function buildReport() {
    var c = counts(caseEls);
    var lines = [];
    lines.push('FAX TEST RUN - 695.mycountrymobile.com');
    lines.push('Tester: ' + (field('nb-tester') || '-'));
    lines.push('Date: ' + (field('nb-date') || '-'));
    lines.push('Build tested: ' + (field('nb-build') || '-'));
    lines.push('Report made: ' + new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC');
    lines.push('Totals: ' + c.pass + ' pass, ' + c.fail + ' fail, ' + c.blocked + ' blocked, ' + c.none + ' not run (' + c.all + ' cases)');

    var attention = CASE_INDEX.filter(function (item) {
      var r = resultOf(item.id);
      return r === 'fail' || r === 'blocked';
    });
    if (attention.length) {
      lines.push('');
      lines.push('NEEDS ATTENTION');
      attention.forEach(function (item) {
        lines.push(pad(item.id, 8) + pad(LABEL[resultOf(item.id)].toUpperCase(), 9) + item.t);
        var note = oneLine(state.n[item.id]);
        lines.push(pad('', 17) + (note || '(no note)'));
      });
    }

    lines.push('');
    lines.push('EVERY CASE (id, result, note)');
    CASE_INDEX.forEach(function (item) {
      var note = oneLine(state.n[item.id]);
      lines.push((pad(item.id, 8) + pad(LABEL[resultOf(item.id)].toUpperCase(), 9) + note).replace(/\\s+$/, ''));
    });

    var book = [
      ['Price', 'nb-price'], ['Set-up fee', 'nb-fee'], ['Maximum quantity', 'nb-max'],
      ['Purchasable here', 'nb-purch'], ['Included on these plans', 'nb-plans'], ['Grants', 'nb-grants'],
      ['L2', 'nb-l2'], ['L3', 'nb-l3'], ['Balance at the start of MON-02', 'nb-balance'],
    ].filter(function (row) { return field(row[1]); });
    if (book.length) {
      lines.push('');
      lines.push('NOTEBOOK');
      book.forEach(function (row) { lines.push(row[0] + ': ' + field(row[1])); });
    }

    var lowered = LOWERED_BY.some(function (id) { return resultOf(id) !== ''; });
    if (lowered && resultOf(RESTORED_BY) !== 'pass') {
      lines.push('');
      lines.push('WARNING: the allowance was lowered (MON-02) and MON-10 is not a pass. It may still be lowered for every company.');
    }
    return lines.join('\\n');
  }

  function showReport() {
    var box = $('#reportText');
    if (box) box.value = buildReport();
    return box;
  }

  function selectReport() {
    var box = showReport();
    if (!box) return;
    box.focus();
    box.select();
  }

  function say(text) {
    var out = $('#copied');
    if (out) out.textContent = text;
  }

  function copyReport(fromTally) {
    var box = showReport();
    var text = box ? box.value : buildReport();
    var fallback = function () {
      if (fromTally && box) box.scrollIntoView({ block: 'center' });
      selectReport();
      say('Could not copy for you. The text is selected: copy it with Ctrl+C or Cmd+C.');
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          say('Copied ' + CASE_INDEX.length + ' cases to the clipboard.');
          flash(fromTally ? $('#copyBtn') : $('#copyBtn2'));
        }, fallback);
        return;
      }
    } catch (e) { /* falls through */ }
    fallback();
  }

  function flash(button) {
    if (!button) return;
    var was = button.textContent;
    button.textContent = 'Copied';
    window.setTimeout(function () { button.textContent = was; }, 1600);
  }

  /* ---- going to a case by its id ---- */
  function reveal(id) {
    var el = byId[id];
    if (!el) return;
    if (el.hasAttribute('data-hide')) clearFilters();
    var group = el.closest('.group');
    var outer = group ? $('details', group) : null;
    if (outer) outer.open = true;
    el.open = true;
  }

  /* ---- wiring ---- */
  probeStorage();
  load();

  caseEls.forEach(function (el) {
    var id = el.getAttribute('data-case');
    $$('input[type="radio"]', el).forEach(function (radio) {
      radio.addEventListener('change', function () {
        if (!radio.checked) return;
        if (radio.value) state.r[id] = radio.value; else delete state.r[id];
        save();
        paintCase(el);
        paintTally();
        showReport();
      });
    });
    var note = document.getElementById('n-' + id);
    if (note) {
      note.addEventListener('input', function () {
        if (note.value) state.n[id] = note.value; else delete state.n[id];
        save();
      });
      note.addEventListener('change', showReport);
    }
    /* A radio or a note inside <summary> would toggle the case; none is, but a
       press on the pill should not either. */
    paintCase(el);
  });

  $$('.nb input, .nb textarea').forEach(function (input) {
    if (typeof state.nb[input.id] === 'string') input.value = state.nb[input.id];
    input.addEventListener('input', function () {
      if (input.value) state.nb[input.id] = input.value; else delete state.nb[input.id];
      save();
    });
    input.addEventListener('change', showReport);
  });

  $$('.checks input').forEach(function (box) {
    box.checked = state.ck[box.id] === true;
    box.addEventListener('change', function () {
      if (box.checked) state.ck[box.id] = true; else delete state.ck[box.id];
      save();
      paintTally();
    });
  });

  $$('.counts button').forEach(function (button) {
    button.addEventListener('click', function () {
      state.f.result = button.getAttribute('data-rf');
      applyFilters();
    });
  });
  var groupSel = $('#f-group');
  if (groupSel) groupSel.addEventListener('change', function () { state.f.group = groupSel.value; save(); applyFilters(); });
  var flagSel = $('#f-flag');
  if (flagSel) flagSel.addEventListener('change', function () { state.f.flag = flagSel.value; save(); applyFilters(); });
  ['#clearBtn', '#emptyClear'].forEach(function (sel) {
    var b = $(sel);
    if (b) b.addEventListener('click', clearFilters);
  });

  var foldBtn = $('#foldBtn');
  if (foldBtn) {
    foldBtn.addEventListener('click', function () {
      var folding = foldBtn.getAttribute('aria-pressed') !== 'true';
      foldBtn.setAttribute('aria-pressed', String(folding));
      foldBtn.textContent = folding ? 'Unfold all' : 'Fold finished';
      caseEls.forEach(function (el) {
        el.open = folding ? resultOf(el.getAttribute('data-case')) === '' : true;
      });
    });
  }

  var resetBtn = $('#resetBtn');
  var confirmBox = $('#resetConfirm');
  if (resetBtn && confirmBox) {
    resetBtn.addEventListener('click', function () {
      confirmBox.hidden = false;
      var no = $('#resetNo');
      if (no) no.focus();
    });
    $('#resetNo').addEventListener('click', function () { confirmBox.hidden = true; resetBtn.focus(); });
    $('#resetYes').addEventListener('click', function () {
      state.r = {};
      state.n = {};
      save();
      caseEls.forEach(function (el) {
        var note = document.getElementById('n-' + el.getAttribute('data-case'));
        if (note) note.value = '';
        paintCase(el);
      });
      paintTally();
      applyFilters();
      showReport();
      confirmBox.hidden = true;
      resetBtn.focus();
    });
  }

  var copyBtn = $('#copyBtn');
  if (copyBtn) copyBtn.addEventListener('click', function () { copyReport(true); });
  var copyBtn2 = $('#copyBtn2');
  if (copyBtn2) copyBtn2.addEventListener('click', function () { copyReport(false); });
  var selectBtn = $('#selectBtn');
  if (selectBtn) selectBtn.addEventListener('click', selectReport);

  $$('[data-goto]').forEach(function (link) {
    link.addEventListener('click', function () { reveal(link.getAttribute('data-goto')); });
  });
  function fromHash() {
    var id = String(window.location.hash || '').replace(/^#/, '');
    if (id && byId[id]) reveal(id);
  }
  window.addEventListener('hashchange', fromHash);

  /* Everything is unfolded for paper, whatever was folded on screen. */
  window.addEventListener('beforeprint', function () {
    $$('details').forEach(function (d) { d.open = true; });
  });

  paintTally();
  applyFilters();
  showReport();
  fromHash();
  var storageNote = $('#storageNote');
  if (storageNote) storageNote.hidden = storageWorks;
})();

<\/script>
`,f=()=>{const a=h(),s=l.useRef(null),[d,c]=l.useState(640),[i,o]=l.useState(void 0);l.useEffect(()=>{let n=!0;return fetch("/version.json",{cache:"no-store"}).then(e=>e.ok?e.json():null).then(e=>{n&&o(e&&typeof e=="object"?e:null)}).catch(()=>{n&&o(null)}),()=>{n=!1}},[]),l.useEffect(()=>{const n=()=>{var p;const e=((p=s.current)==null?void 0:p.getBoundingClientRect().top)??0;c(Math.max(360,Math.floor(window.innerHeight-e-12)))};return n(),window.addEventListener("resize",n),()=>window.removeEventListener("resize",n)},[i]);const r=l.useMemo(()=>b(v,a?"dark":"light"),[a]);return i===void 0?t.jsx("p",{className:"p-6 text-sm text-gray-600","data-testid":"fax-test-run-loading",children:"Opening the fax test run…"}):u(i)?t.jsx("iframe",{ref:s,title:"695 Fax Test Run","data-testid":"fax-test-run-frame",srcDoc:r,sandbox:"allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox",style:{display:"block",width:"100%",height:d,border:0}}):t.jsxs("div",{className:"p-6","data-testid":"fax-test-run-not-here",children:[t.jsx("h1",{className:"text-lg font-bold text-gray-900",children:"Fax test run"}),t.jsx("p",{className:"mt-2 max-w-prose text-sm text-gray-700",children:"The fax test run is not kept on the production site. It asks for real payments and changes settings every company shares, so it lives on the staging site only."})]})};export{f as default};
