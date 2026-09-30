import re, json, time, sys, importlib.util
src = open('/root/mycountrymobile-web/backend-patches/switch/patch_display_number_rule.py').read()
spec = importlib.util.spec_from_file_location('p', '/root/mycountrymobile-web/backend-patches/switch/patch_display_number_rule.py'); p = importlib.util.module_from_spec(spec); spec.loader.exec_module(p)
ns = {}
logs = []
state = {'company': None, 'person': None, 'owned': set()}
def _as_object(v):
    if isinstance(v, str):
        try: return json.loads(v)
        except Exception: return {}
    return v or {}
class Cur:
    def __enter__(self): return self
    def __exit__(self, *a): pass
    def execute(self, q, args): pass
    def fetchone(self): return {'settings': json.dumps({'display_number': state['person']} if state['person'] is not None else {})}
class Conn:
    def cursor(self): return Cur()
ns.update(dict(re=re, time=time, json=json, _as_object=_as_object, CALLING_RULES_CACHE_SECONDS=60,
               company_section=lambda db, s: state['company'], get_db=lambda: Conn(),
               company_owns_did=lambda c, n: n in state['owned'], log=lambda lvl, msg, **kw: logs.append((lvl, msg, kw))))
exec(p.FUNC, ns)
f = ns['display_number_caller_id']
fails = 0
def check(name, expect, company, person, owned=(), caller='14422128756'):
    global fails
    state.update(company=company, person=person, owned=set(owned)); ns['_display_number_cache'].clear()
    got = f('db', 'co', 'user-' + name, caller)
    ok = got == expect
    print(('PASS' if ok else 'FAIL'), name, '->', got)
    if not ok: fails += 1
mask = lambda t, v: {'masking': {'type': {'value': t, 'label': t}, 'value': v}}
check('no rule, no person', '14422128756', None, None)
check('company replace, apply+locked, owned (E.164 store)', '+12135103420', dict(mask('R', '+1 (213) 510-3420'), apply=True, locked=True), None, owned={'+12135103420'})
check('company replace, not owned -> kept', '14422128756', dict(mask('R', '19999999999'), apply=True, locked=True), None)
check('company apply only, person has own prefix', '9914422128756', dict(mask('R', '12135103420'), apply=True, locked=False), mask('P', '99'), owned={'12135103420'})
check('company apply only, person none -> company', '12135103420', dict(mask('R', '12135103420'), apply=True, locked=False), None, owned={'12135103420'})
check('company locked only -> person own', '1442212875600', dict(mask('R', '12135103420'), apply=False, locked=True), mask('E', '00'), owned={'12135103420'})
check('legacy override true -> company', '12135103420', dict(mask('R', '12135103420'), override=True), mask('P', '99'), owned={'12135103420'})
check('strip 3', '22128756', dict(mask('S', '3'), apply=True, locked=True), None)
check('strip too many -> kept', '14422128756', dict(mask('S', '20'), apply=True, locked=True), None)
check('type N -> kept', '14422128756', dict({'masking': {'type': {'value': 'N'}, 'value': ''}}, apply=True, locked=True), None)
check('company none, person replace owned', '12135103420', None, mask('R', '12135103420'), owned={'12135103420'})
check('company none, person replace NOT owned -> kept', '14422128756', None, mask('R', '15550001111'))
# lookup failure leaves caller id
ns['get_db'] = lambda: (_ for _ in ()).throw(RuntimeError('db down')); ns['_display_number_cache'].clear()
got = f('db', 'co', 'user-x', '14422128756'); print(('PASS' if got == '14422128756' else 'FAIL'), 'db failure -> kept ->', got); fails += got != '14422128756'
print('refusal logged:', any(l[1].startswith('display-number rule refused') for l in logs))
print('ALL PASSED' if not fails else f'{fails} FAILED'); sys.exit(1 if fails else 0)
