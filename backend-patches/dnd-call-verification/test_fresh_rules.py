"""Exercise the actual person_record function with a fake database, no live writes."""
import ast
import json
import sys
import time
import unittest
from pathlib import Path

tree = ast.parse(Path(sys.argv.pop(1)).read_text())
node = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'person_record')

class FreshRules(unittest.TestCase):
    def test_saved_rule_is_read_on_the_very_next_call(self):
        row = {'settings': '{}', 'call_forwarding': '{"dnd":false}', 'greetings': '{}'}
        queries = []
        class Cursor:
            def __enter__(self): return self
            def __exit__(self, *_): pass
            def execute(self, sql, params): queries.append(params)
            def fetchone(self): return row
        class DB:
            def cursor(self): return Cursor()
        scope = dict(time=time, _person_cache={}, _person_cache_time={}, PRESENCE_CACHE_SECONDS=5,
                     get_db=lambda: DB(), _as_object=json.loads, log=lambda *a, **k: None)
        exec(compile(ast.Module(body=[node], type_ignores=[]), '<actual-person-record>', 'exec'), scope)
        read = scope['person_record']
        self.assertFalse(read('test-company','1001')['call_forwarding']['dnd'])
        row['call_forwarding'] = '{"dnd":true}'
        self.assertTrue(read('test-company','1001')['call_forwarding']['dnd'])
        row['call_forwarding'] = '{"dnd":false}'
        self.assertFalse(read('test-company','1001')['call_forwarding']['dnd'])
        self.assertEqual(queries, [('test-company','1001')]*3)

unittest.main()
