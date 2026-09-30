"""Current direct-call decision logic; external device/clock/channel reads stubbed."""
import ast
import json
import re
import sys
import unittest
from pathlib import Path

tree = ast.parse(Path(sys.argv.pop(1)).read_text())
names = {'_person_value','_person_dict','person_route','_own_voicemail','person_presence',
         'person_ring_seconds','busy_action_route','person_call_plan'}
constants = {'PERSON_ROUTE_TYPES','PERSON_AFTER_RING_TYPES','_PERSON_VALUE_RE',
             'PRESENCE_DND','PRESENCE_BUSY','RING_SECONDS_MIN','RING_SECONDS_MAX'}
nodes = [n for n in tree.body if (isinstance(n,ast.FunctionDef) and n.name in names)
         or (isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id in constants for t in n.targets))]
def as_object(v):
    try: return json.loads(v) if isinstance(v,str) else v or {}
    except Exception: return {}
scope = dict(re=re, _as_object=as_object, OPERATIONAL_HOURS_CLOSED='closed',
    business_hours_state=lambda hours:hours.get('_state'),
    caller_in_blocklist_settings=lambda settings,caller:caller in settings.get('blocked',[]),
    person_on_call=lambda *a,**kw:True, log=lambda *a,**kw:None,
    person_endpoints=lambda *a,**kw:{'legs':[]})
exec(compile(ast.Module(body=nodes,type_ignores=[]),'<actual-call-plan>','exec'),scope)

class Routing(unittest.TestCase):
    def plan(self, rules=None, settings=None, **kw):
        return scope['person_call_plan']({'call_forwarding':rules or {},'settings':settings or {}},'1001',30,**kw)
    def vm(self, plan): self.assertEqual(plan['reroute']['type'],'VOICEMAIL'); self.assertEqual(plan['reroute']['value'],'1001')
    def test_dnd_on(self): self.vm(self.plan({'dnd':True}))
    def test_dnd_off(self): self.assertIsNone(self.plan({'dnd':False})['reroute'])
    def test_legacy_dnd_block(self): self.vm(self.plan({'dnd':{'enabled':True}}))
    def test_forward_precedes_phone_dnd(self):
        p=self.plan({'dnd':True,'forward_calls':{'enabled':True,'type':'EXTENSION','value':'2002'}})
        self.assertEqual(p['reroute']['value'],'2002'); self.assertEqual(p['rule'],'forward all calls')
    def test_avatar_dnd_precedes_forward(self):
        self.vm(self.plan({'status':'dnd','forward_calls':{'enabled':True,'type':'EXTENSION','value':'2002'}}))
    def test_busy_presence_stops_colleague(self): self.vm(self.plan({'status':'busy'},internal=True))
    def test_busy_presence_allows_customer(self): self.assertIsNone(self.plan({'status':'busy'})['reroute'])
    def test_call_waiting_default(self): self.assertIsNone(self.plan({},domain='example.test')['reroute'])
    def test_call_waiting_disabled(self): self.vm(self.plan({'busy_action':{'enabled':True}},domain='example.test'))
    def test_personal_hours_closed(self): self.vm(self.plan(settings={'operational_hours':{'_state':'closed'}}))
    def test_blocked_caller(self): self.vm(self.plan(settings={'blocked':['test-caller']},caller='test-caller'))
    def test_after_ring(self):
        p=self.plan({'incoming_calls':{'failure_action':{'enabled':True,'type':'VOICEMAIL','personal':True}}})
        self.assertIsNone(p['reroute']); self.assertEqual(p['after_ring']['value'],'1001')
    def test_ring_time_cap(self):
        p=self.plan({'incoming_calls':{'device_options':[{'value':'1001','status':True,'timeout':60}]}})
        self.assertEqual(p['ring_seconds'],30)
    def test_invalid_destination(self):
        self.assertIsNone(self.plan({'forward_calls':{'enabled':True,'type':'EXTENSION','value':'<unsafe>'}})['reroute'])

unittest.main()
