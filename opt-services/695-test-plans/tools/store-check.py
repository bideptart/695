#!/usr/bin/env python3
"""695 test plans: release check and result guard. Nothing a tester or developer saved may change, go missing or be
hidden by a release. Ported in spirit from Unified tools/store-check.py + result-guard.cjs @ ebf82c43, for 695's own
store kept IN PLACE (owner, 29 Oct): DATA/<plan>/state.json + DATA/<plan>/files/.

  store-check.py snapshot --data DIR [--api URL] [--page PAGE.html]          > before.json
  store-check.py verify before.json --data DIR [--api URL] [--page PAGE.html]  exit 0 = safe, 1 = something changed
  store-check.py guard --data DIR --old-page OLD.html --new-page NEW.html      exit 0 = every saved result stays attached
  store-check.py merge KEPT.json CURRENT.json > OUT.json                       put back every record of KEPT, keep CURRENT's new ones
  store-check.py counts --data DIR                                             counts per record kind (no names, no notes)

Records (one sha256 each; no note, name or file content is copied into a snapshot, only hashes and ids):
  result versions  every version of every results[id] (the current one and every entry of history[id]), keyed by
                   id + the version's hash, so a re-save ADDS a key and never changes one. Kinds by id: case results,
                   DEV: developer notes, FIN: final checks, DONE: ticks, NOTE- free notes, other.
  files / custom / plans   every entry, by id (the API never changes or deletes one; a removal is a mark)
  marks            removed.{files,custom,plans}[id] (append-only)
  disk             every file in DATA/<plan>/files/ (sha256 of the bytes); unfinished *.part uploads are not records
verify passes when every record and file of the snapshot is still there with the same hash, in the store file AND as
the API serves it (GET /state?plan=X&all=1), and everything visible before (result ids, unmarked files/custom/plans)
is still visible. New records added meanwhile (a tester saving during the release) are fine.
The release check line prints counts + a digest of every stored item before and the same items now: EQUAL or DIFFERENT.
guard (result guard): every saved result, DEV:/FIN: note and file attached to a case of the old page is still attached
to a case of the new page (case ids are read from the page's PLAN_GROUPS, or MT_GROUPS on the batch 3 page). Standard library only; reads only.
"""
import argparse, hashlib, json, os, re, sys, urllib.request

PLAN_RE = re.compile(r'^[a-z0-9-]{1,40}$')
TABLES = ('files', 'custom', 'plans')


def h(obj):
    return hashlib.sha256(json.dumps(obj, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def kind_of(rid):
    for p, k in (('DEV:', 'dev'), ('FIN:', 'fin'), ('DONE:', 'done'), ('NOTE-', 'note')):
        if rid.startswith(p):
            return k
    return 'case' if re.match(r'^[A-Za-z0-9_.@+~-]+$', rid) else 'other'


def plans(data):
    try:
        return sorted(n for n in os.listdir(data) if PLAN_RE.match(n) and os.path.isdir(os.path.join(data, n)))
    except FileNotFoundError:
        return []


def load_state(data, plan):
    p = os.path.join(data, plan, 'state.json')
    if not os.path.exists(p):
        return {}
    with open(p, encoding='utf-8') as f:
        return json.load(f)


def load_api(api, plan):
    try:
        with urllib.request.urlopen('%s/state?plan=%s&all=1' % (api.rstrip('/'), plan), timeout=15) as r:
            return json.loads(r.read() or b'{}')
    except Exception as e:
        return {'_error': str(e)}


def versions(st):
    """(id, version) for every stored version of every result, the current one included, de-duplicated."""
    out = {}
    hist = st.get('history') or {}
    for rid in set(hist) | set(st.get('results') or {}):
        vs = list(hist.get(rid) or [])
        cur = (st.get('results') or {}).get(rid)
        if cur is not None:
            vs.append(cur)
        for v in vs:
            out['result:%s@%s' % (rid, h(v)[:24])] = h(v)
    return out


def records(st, plan):
    out = {}
    for k, v in versions(st).items():
        out['%s:%s' % (plan, k)] = v
    for t in TABLES:
        for i, v in (st.get(t) or {}).items():
            out['%s:%s:%s' % (plan, t[:-1] if t != 'custom' else t, i)] = h(v)
    for t, m in ((st.get('removed') or {}).items()):
        for i, v in (m or {}).items():
            out['%s:mark:%s:%s' % (plan, t, i)] = h(v)
    return out


def visible(st, plan):
    rem = st.get('removed') or {}
    out = ['%s:result:%s' % (plan, r) for r in (st.get('results') or {})]
    for t in TABLES:
        out += ['%s:%s:%s' % (plan, t, i) for i in (st.get(t) or {}) if i not in (rem.get(t) or {})]
    return sorted(out)


def disk(data, plan):
    out = {}
    d = os.path.join(data, plan, 'files')
    if os.path.isdir(d):
        for n in sorted(os.listdir(d)):
            p = os.path.join(d, n)
            if os.path.isfile(p) and not n.endswith('.part'):
                s = hashlib.sha256()
                with open(p, 'rb') as f:
                    for b in iter(lambda: f.read(1 << 20), b''):
                        s.update(b)
                out['%s:disk:%s' % (plan, n)] = s.hexdigest()
    return out


def page_cases(page):
    if not page or not os.path.exists(page):
        return None
    t = open(page, encoding='utf-8').read()
    m = re.search(r'const (?:PLAN_GROUPS|MT_GROUPS) = ', t)   # old page / batch 3 views page
    if not m:
        sys.exit('!! %s has no PLAN_GROUPS or MT_GROUPS: cannot read its cases' % page)
    groups, _ = json.JSONDecoder().raw_decode(t, m.end())
    return sorted(c['id'] for g in groups for c in g.get('cases', []))


def counts_of(st):
    c = {'case': 0, 'dev': 0, 'fin': 0, 'done': 0, 'note': 0, 'other': 0}
    for rid in st.get('results') or {}:
        c[kind_of(rid)] += 1
    c['versions'] = len(versions(st))
    for t in TABLES:
        c[t] = len(st.get(t) or {})
    c['marked'] = sum(len(m or {}) for m in (st.get('removed') or {}).values())
    return c


def collect(a):
    snap = {'records': {}, 'visible': [], 'disk': {}, 'api': None, 'counts': {}, 'cases': page_cases(getattr(a, 'page', None))}
    api_recs = {} if a.api else None
    for p in plans(a.data):
        st = load_state(a.data, p)
        snap['records'].update(records(st, p))
        snap['visible'] += visible(st, p)
        snap['disk'].update(disk(a.data, p))
        snap['counts'][p] = counts_of(st)
        if a.api:
            x = load_api(a.api, p)
            if '_error' in x:
                api_recs = {'_error': x['_error']}
            elif '_error' not in api_recs:
                api_recs.update(records(x, p))
                api_recs.setdefault('_visible', []).extend(visible(x, p))
    snap['api'] = api_recs
    return snap


def snapshot(a):
    json.dump(collect(a), sys.stdout)
    print()


def summary(counts):
    return '; '.join('%s: %d case results, %d DEV notes, %d FIN, %d DONE, %d free notes, %d other, %d result versions, %d files/links, %d added cases, %d plan docs, %d removal marks' % (
        p, c['case'], c['dev'], c['fin'], c['done'], c['note'], c['other'], c['versions'], c['files'], c['custom'], c['plans'], c['marked']) for p, c in sorted(counts.items())) or 'empty store'


def verify(a):
    with open(a.before, encoding='utf-8') as f:
        snap = json.load(f)
    now = collect(a)
    problems = []

    def compare(label, old, new):
        gone = [k for k in old if k not in new]
        changed = [k for k in old if k in new and new[k] != old[k]]
        if gone:
            problems.append('%s: %d record(s) missing, e.g. %s' % (label, len(gone), ', '.join(gone[:5])))
        if changed:
            problems.append('%s: %d record(s) changed, e.g. %s' % (label, len(changed), ', '.join(changed[:5])))

    def hidden(label, vis_now):
        vis = set(vis_now)
        gone = [i for i in snap['visible'] if i not in vis]
        if gone:
            problems.append('%s: %d item(s) visible before are hidden or gone now, e.g. %s' % (label, len(gone), ', '.join(gone[:5])))
    compare('store file', snap['records'], now['records'])
    hidden('store file', now['visible'])
    compare('files on disk', snap['disk'], now['disk'])
    if a.api:
        if not now['api'] or '_error' in now['api']:
            problems.append('the API did not answer /state?all=1: %s' % (now['api'] or {}).get('_error', 'no answer'))
        else:
            compare('what the API serves', snap['records'], now['api'])
            hidden('what the API serves', now['api'].get('_visible', []))
    if snap.get('cases') is not None and now.get('cases') is not None:
        lost = [c for c in snap['cases'] if c not in set(now['cases'])]
        if lost:
            problems.append('page: %d case(s) gone, e.g. %s' % (len(lost), ', '.join(lost[:5])))
    old_items = sorted(list(snap['records'].items()) + list(snap['disk'].items()))
    now_all = dict(now['records']); now_all.update(now['disk'])
    now_items = sorted((k, now_all.get(k, 'GONE')) for k, _ in old_items)
    dig = lambda xs: hashlib.sha256('\n'.join('%s %s' % x for x in xs).encode()).hexdigest()
    eq = dig(old_items) == dig(now_items)
    print('release check: %d records + %d files; sha256 before %s, after %s: %s' % (
        len(snap['records']), len(snap['disk']), dig(old_items)[:16], dig(now_items)[:16], 'EQUAL' if eq else 'DIFFERENT'))
    if not eq and not problems:
        problems.append('stored items differ from before (digest)')
    if problems:
        print('STORE CHECK FAILED (before: %s)' % summary(snap['counts']))
        for p in problems:
            print('  - ' + p)
        sys.exit(1)
    print('store check ok: every record and file of before is unchanged and visible (before: %s; now: %s)' % (summary(snap['counts']), summary(now['counts'])))


def guard(a):
    old, new = page_cases(a.old_page), page_cases(a.new_page)
    if old is None or new is None:
        sys.exit('!! guard needs both pages')
    old, new = set(old), set(new)
    bad, n = {}, 0
    for p in plans(a.data):
        st = load_state(a.data, p)
        custom = set(st.get('custom') or {})
        refs = []
        for rid in st.get('results') or {}:
            k = kind_of(rid)
            if k == 'case':
                refs.append((rid, 'result'))
            elif k in ('dev', 'fin'):
                refs.append((rid.split(':', 1)[1], k + ' note'))
        for fid, f in (st.get('files') or {}).items():
            c = str(f.get('caseId', ''))
            if not c.startswith('PLAN:'):
                refs.append((c, 'file'))
        for cid, what in refs:
            if cid in custom or cid not in old:
                continue   # a tester-added case, or not a case on the live page either (cannot get worse)
            n += 1
            if cid not in new:
                bad.setdefault(cid, set()).add(what)
    if bad:
        print('!! result guard: %d case(s) with saved results/notes/files would no longer exist on the new page:' % len(bad), file=sys.stderr)
        for k, v in sorted(bad.items())[:30]:
            print('   %s: %s' % (k, ', '.join(sorted(v))), file=sys.stderr)
        sys.exit(1)
    print('result guard ok: %d saved results/notes/files stay attached to cases of the new page (%d cases before, %d now)' % (n, len(old), len(new)))


def merge(a):
    """KEPT (the store copy taken before the release) wins for every record it has: every result version of KEPT and of
    CURRENT is kept in history (oldest first by time), the latest by time is results[id]. files/custom/plans: KEPT's
    entries, plus CURRENT's new ones. Removal marks made during the failed release are NOT adopted (listed on stderr)."""
    with open(a.kept, encoding='utf-8') as f:
        kept = json.load(f)
    with open(a.current, encoding='utf-8') as f:
        cur = json.load(f)
    out = dict(cur)
    out.update({k: v for k, v in kept.items() if k not in ('results', 'history', 'removed', 'rev') + TABLES})
    res, hist = {}, {}
    for rid in set(kept.get('results') or {}) | set(cur.get('results') or {}) | set(kept.get('history') or {}) | set(cur.get('history') or {}):
        vs = []
        for st in (kept, cur):
            for v in list((st.get('history') or {}).get(rid) or []) + ([st['results'][rid]] if rid in (st.get('results') or {}) else []):
                if not any(h(v) == h(x) for x in vs):
                    vs.append(v)
        vs.sort(key=lambda v: str(v.get('at', '')))   # stable: equal times keep KEPT first
        if len(vs) > 1 or rid in (kept.get('history') or {}) or rid in (cur.get('history') or {}):
            hist[rid] = vs
        res[rid] = vs[-1]
    out['results'] = res
    if hist or 'history' in kept or 'history' in cur:
        out['history'] = hist
    for t in TABLES:
        m = dict(cur.get(t) or {})
        m.update(kept.get(t) or {})
        out[t] = m
    km = kept.get('removed') or {}
    for t, m in (cur.get('removed') or {}).items():
        for i, v in (m or {}).items():
            if i not in (km.get(t) or {}):
                print('not kept (removal mark made during the failed release): %s %s' % (t, i), file=sys.stderr)
    if 'removed' in kept or 'removed' in cur:
        out['removed'] = km
    out['rev'] = max(int(kept.get('rev', 0)), int(cur.get('rev', 0))) + 1
    json.dump(out, sys.stdout)


def counts(a):
    for p in plans(a.data):
        print(summary({p: counts_of(load_state(a.data, p))}) + '; %d files on disk' % len(disk(a.data, p)))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest='cmd', required=True)
    for name in ('snapshot', 'verify'):
        x = sp.add_parser(name)
        if name == 'verify':
            x.add_argument('before')
        x.add_argument('--data', required=True)
        x.add_argument('--api')
        x.add_argument('--page')
    x = sp.add_parser('guard'); x.add_argument('--data', required=True); x.add_argument('--old-page', required=True); x.add_argument('--new-page', required=True)
    x = sp.add_parser('merge'); x.add_argument('kept'); x.add_argument('current')
    x = sp.add_parser('counts'); x.add_argument('--data', required=True)
    a = ap.parse_args()
    {'snapshot': snapshot, 'verify': verify, 'guard': guard, 'merge': merge, 'counts': counts}[a.cmd](a)


if __name__ == '__main__':
    main()
