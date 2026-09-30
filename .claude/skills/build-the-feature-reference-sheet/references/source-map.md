# Source map

The four tiers of source, where they are, how to get at them, and the query recipes.
Verified working 8 September 2026. Re-verify each tier before a long run — a source that
stopped rendering is much cheaper to find on day one than on module nine.

---

## Tier 1 — Prose corpus (how it behaves)

**Dialpad help centre, mirrored locally:** `/root/dialpad-kb/articles/<slug>.md` — 918 articles,
markdown, boilerplate stripped. Index at `index.txt`, bare slugs at `slugs.txt`.

Grep it; do not fetch it. The live site is Document360 behind Cloudflare and a plain fetch gets a
challenge page that *looks* like a successful 5 KB download.

```bash
cd /root/dialpad-kb/articles
ls | grep -iE 'voicemail|record|greeting'      # find candidates by slug
grep -rln 'retention' *.md | head -20          # find by content
```

To re-fetch: raw markdown is at `https://help.dialpad.com/docs/<slug>.md` and the machine-readable
index at `https://help.dialpad.com/llms.txt`. curl needs **both** a browser User-Agent **and** a
primed cookie jar (`-c`/`-b`); concurrency above ~2 trips the challenge. Loop until
`grep -l 'Just a moment' *.md` returns nothing.

Watch for category stubs that redirect to their first child — `number-management.md` and
`add-local-or-toll-free-numbers.md` are the same article. Do not cite both as corroboration.

---

## Tier 2 — Machine-readable specs (endpoints, enums, permissions)

**Dialpad OpenAPI 3.1:** `https://dialpad.com/static/openapi/platform-v1.0.json`
~1 MB, 152 paths, 244 operations, 39 tags. Fetches cleanly with a browser UA.
Docs index: `https://developers.dialpad.com/llms.txt`; append `.md` to any
`developers.dialpad.com` page URL for raw markdown.

**Genesys Cloud Platform API:** `https://api.mypurecloud.com/api/v2/docs/swagger`
302s to S3 — use `curl -L`. ~23 MB, 2,179 paths, 3,216 operations, 98 tags.
The authoritative object model, and it embeds the permission string for every operation under
`x-inin-requires-permissions`. Mine this before reading any Genesys prose.

### Query recipes

```python
# Genesys: find operations and their required permissions
import json, re
D = json.load(open('swagger.json'))
rx = re.compile('queue|wrapup', re.I)
for path, methods in D['paths'].items():
    for m, o in methods.items():
        if m not in ('get','post','put','delete','patch'): continue
        if rx.search(f"{path} {o.get('operationId','')} {o.get('summary','')}"):
            print(m.upper(), path, '|', o.get('operationId'),
                  '|', o.get('x-inin-requires-permissions', {}))

# Genesys: dump a definition's fields and enums - the fastest way to learn their model
for k, v in D['definitions']['Queue']['properties'].items():
    print(k, v.get('type', v.get('$ref', '')), v.get('description', '')[:100], v.get('enum', ''))

# Genesys: find which enum contains a value (how the routing-method list was found)
for name, defn in D['definitions'].items():
    for k, v in (defn.get('properties') or {}).items():
        if v.get('enum') and any('ullseye' in str(x) for x in v['enum']):
            print(name, k, v['enum'])
```

An enum is often the single most informative artefact available: `usedRouting` =
`['Bullseye','Conditional','Direct','Last','Manual','Predictive','Preferred','Standard','Vip']`
is simultaneously the routing-method list *and* proof that the routing decision is reportable.

---

## Tier 3 — Pricing surfaces (the money)

The help centre carries plan-inclusion markers but almost no dollar figures. Money lives on the
marketing site, and both pages fetch cleanly with a browser UA:

- `https://www.dialpad.com/pricing/` — per-seat prices in six currencies, plan feature matrices
- `https://www.dialpad.com/rates/` — the metered per-minute and per-message note

Both are Next.js. The rendered text is nearly empty; the data is in the React Flight payload:

```python
import re, json
s = open('dp-pricing.html').read()
chunks = re.findall(r'self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)', s)
buf = ''.join(json.loads('"' + c + '"') for c in chunks)   # then regex over buf
re.findall(r'"usd":\{"annual":(\d+),"monthly":(\d+)\}', buf)
re.findall(r'\{"name":"([^"]+)","tierOne":"([^"]*)","tierTwo":"([^"]*)","tierThree":"([^"]*)"\}', buf)
```

Note the off-by-one when parsing the plan matrices: the comparison rows for a tab appear
**before** that tab's own `tabAnchor`, so attribute each block to the anchor that follows it.

Genesys publishes no public price list, and the Billing domain in its swagger exposes usage
reporting rather than rates. Comparative pricing is legitimately `NOT DOCUMENTED`.

**Always stamp the capture date.** Pricing pages change without notice and an undated price is
unusable within months.

---

## Tier 4 — Third vendor (so "industry standard" is not one opinion)

- **help.genesys.cloud** — renders per page via WebFetch, unpredictably. Try it; if you get a
  loading shell, fall back to the swagger or to search-result snippets, which often carry the
  concrete numbers the page will not render.
- **support.ringcentral.com** — fetches well; find real slugs by search first, guessed URLs 404.
- **support.zoom.com** — fetches well; good for call-queue and auto-receptionist comparisons.
- **Webex Calling curriculum** (`elearning.voicebootcamp.com/slides/cisco-webex-calling-training-videos-1024-04-6`) —
  a chapter and lab list rather than prose. Useful as topic-level evidence that something is a
  standard concern (dial plans, local gateway, FAC, park groups, hunt groups), not for behaviour.

One or two fetches per module is enough. Where you have no third source for a row, say so in R
rather than inflating a two-vendor observation into an industry claim.

---

## Saving the evidence

Copy the specs and the decoded pricing into a `_research/` directory beside the workbook and cite
those paths in column Q. It makes the work reproducible, and it means the next person does not
rediscover that the OpenAPI spec existed all along.
