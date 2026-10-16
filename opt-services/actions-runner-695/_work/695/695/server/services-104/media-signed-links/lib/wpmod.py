"""Edit one module of a webpack "eval" devtool bundle (dist/src/index.js).

Each module is `eval("<JSON.stringify'd source>")`. We find the module by its
id, decode the string with json (the roundtrip is byte-exact on today's
sms-api and video-api bundles - the tests check it), apply exact-anchor
replacements to the SOURCE, and re-encode just that one string. Nothing else
in the bundle is touched.
"""
import json
import re

MOD_RE = re.compile(r'(/\*\*\*/ "([^"]+)"\n/\*![^\n]*\n[^\n]*\n[^\n]*\*/\n\([^)]*\) \{\n\neval\()("(?:[^"\\]|\\.)*")(\);)', re.S)


class Refused(Exception):
    pass


def modules(bundle_text):
    return {m.group(2): m for m in MOD_RE.finditer(bundle_text)}


def get_source(bundle_text, module_id):
    mods = modules(bundle_text)
    if module_id not in mods:
        raise Refused("module %s not in bundle" % module_id)
    return json.loads(mods[module_id].group(3))


def edit(bundle_text, module_id, replacements):
    """replacements: list of (anchor, new). Each anchor must occur exactly once
    in the module source. Returns the new bundle text."""
    mods = modules(bundle_text)
    if module_id not in mods:
        raise Refused("module %s not in bundle" % module_id)
    m = mods[module_id]
    lit = m.group(3)
    src = json.loads(lit)
    if json.dumps(src, ensure_ascii=False) != lit:
        raise Refused("module %s does not re-encode byte-exactly; refusing to touch it" % module_id)
    for anchor, new in replacements:
        n = src.count(anchor)
        if n != 1:
            raise Refused("anchor in %s found %d times, need exactly 1:\n    %s" % (module_id, n, anchor[:110]))
        src = src.replace(anchor, new, 1)
    new_lit = json.dumps(src, ensure_ascii=False)
    return bundle_text[:m.start(3)] + new_lit + bundle_text[m.end(3):]
