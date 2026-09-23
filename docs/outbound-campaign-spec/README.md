# Outbound campaign — the developer specification

**21 September 2026.** One row per feature: what it must do, what we have today
with the read that proves it, what to build, **how it must behave**, and the test
that will be run against it.

| File | What it is |
|---|---|
| `outbound-campaign-developer-spec.xlsx` | 15 sheets — an index plus one per area. Filter the Status column |
| `outbound-campaign-developer-spec.md` | The same content, readable without a spreadsheet |
| `_data/area*.py` | The source. Edit these, then run `python3 build.py` |
| `build.py` | Rebuilds both outputs and refuses a row that is not 9 cells |

Read alongside `../BUILD-OUTBOUND-CAMPAIGN-2026-09-21.md` (the ordered build
brief and the ground rules) and `../SECTION-08-CONCURRENCY-AND-DIALLER-2026-09-21.md`
(the concurrency audit). Reference research is in `../genesys-cloud-reference.md`
and `../campaign-feature-reference/`.

**Rival names appear in the research files and in the analysis. They must never
appear in product UI text, in code comments, or in a branch or migration name.**

---

## Where we stand — 103 features

| Status | Count | Meaning |
|---|---|---|
| **HAVE** | 43 | Built and running. Do not rebuild |
| **PARTIAL** | 30 | Something real exists; it is incomplete, or nobody has checked it |
| **GAP** | 26 | Not there |
| **OWNER** | 4 | A pricing decision, not a build item |

**42% of the surface is already built.** That is the headline, and it is higher
than any document in this repository previously said. The dialler is not a green
field — it is a working product with holes in specific, nameable places.

---

## The ten findings that should change a decision

1. **A campaign is created with no line ceiling.** `max_lines` defaults to 0 and
   0 means unlimited, in both the engine and the wizard. One campaign can take
   the whole platform.
2. **Nothing protects inbound from outbound.** Campaign traffic is deliberately
   excluded from the channel limit — one `limit_actions` call site, inside the
   inbound path, control confirmed. A busy campaign can leave the same company's
   queue with no lines. This is the first thing a contact centre asks for.
3. **Attempt caps are counted per campaign, not per person.** One lead group
   through four campaigns means twelve calls to one person, with no campaign
   breaching its own cap. The sharpest legal edge after the SMS opt-out blocker.
4. **A disposition carries no meaning.** An agent marks "do not call again" and
   nothing happens. The word is stored; the consequence is not.
5. **We sign no outbound call.** STIR/SHAKEN is absent entirely —
   every marker 0 against a working control, `mod_stirshaken` false. If our
   traffic is attested, the carrier does it. **Ask them, in writing.**
6. **Five live dialler features have no source on 215** — and the deployed
   bundle was built in development mode, so the source is recoverable from it.
   Nobody may build from the mirror until that is done.
7. **Three reports are dead**: dispositions, wrap-up codes, call-script answers.
   The last has data and no exposed route. Script answers are the report a sales
   manager buys the product for.
8. **Consent is refused-on correctly, but the proof may not be retrievable.**
   The engine will not dial without consent. Whether the source and timestamp
   can be produced for one named person, through the product, was not checked.
   None of the three benchmarked products models this either.
9. **No agentless mode.** The highest-volume, lowest-cost mode does not exist.
   It is also the most regulated — the compliance question has a longer lead
   time than the code.
10. **Campaign call billing was not verified.** Campaign calls take a different
    switch path from ordinary outbound. If they do not carry the billing
    headers, every campaign minute is a loss until the carrier invoice arrives.

---

## Where we are already ahead

An honest comparison finds gaps in both directions. Three, with evidence:

- **Campaign health vocabulary.** Eleven named states distinguishing a campaign
  that is *broken* from one *correctly refusing to dial*. Two of the three
  products benchmarked do not make this explicit. Protect it: every new limit
  built from this sheet must add its own named state.
- **Hours at three levels.** Company, location and number each keep their own,
  and either one saying closed is enough. Only a definite "closed" diverts.
- **The abandon cap clamp.** A supervisor may set it lower, never higher, and a
  stored value above the legal ceiling is treated as the ceiling. Correct by
  construction rather than by policy.

And one thing nobody has: **telling a customer what a campaign will cost before
they run it.** None of the three benchmarked products does it. We have the
numbers to.

---

## How the phases are ordered

> **Superseded on 21 September, same day.** The owner set a two-phase shape:
> **phase one is time-boxed and contains no big development, and agentless
> campaigns lead phase two.** The `Phase` column below still carries the original
> 0–3 ordering. Where the two disagree,
> **`../SECTION-08-DEVELOPER-SPEC-2026-09-21.md` §9 is authoritative** — it names
> exactly what is in phase one and the order things drop in if it runs tight.


Phases order by dependency and risk, not by size. **No item carries a time
estimate — the developer sizes their own work.**

| Phase | What it is |
|---|---|
| **0** | Blockers. Source recovery, then the SMS opt-out. Nothing else starts |
| **1** | The guard rails. Line ceilings, cross-campaign attempt caps, dispositions that act, consent proof, campaign billing |
| **2** | Parity. Agentless, power mode, local presence, field mapping, the dead reports, inbound-driven throttling |
| **3** | After launch. State rules, multi-day strategy, sequences, cost estimates, metric definitions |

---

## What this sheet cannot tell you

- **Nothing here has been proven with a real phone call.** Every "HAVE" is code
  read on the running system, which is a weaker claim than a call. The test
  column is what somebody must still run.
- **PARTIAL sometimes means "nobody looked".** Where it does, the row says
  NOT CHECKED and names what to read first. Do not treat those as designed gaps.
- **The reference product's narrative documentation could not be read** — the
  help site renders nothing to a fetch. Its behaviour comes from its public API
  spec, which is exact about structure and silent about guidance. Where this
  sheet describes how they *guide* customers, that comes from the other two
  products in the research set.
- **Charges are the owner's**, except the campaign billing dependency in area 14,
  which is a real build item.
