#!/usr/bin/env python3
"""Write fixtures/resolver-cases.json: the inputs both languages are driven with.

The file carries INPUTS only, plus a hand-reasoned `expect` on the named cases.
The grid rows deliberately carry no expected answer: what they are for is the
two implementations agreeing with each other, and an expected column generated
from either one of them would have made that agreement circular.

Run: python3 tools/build_resolver_cases.py
"""

import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "fixtures", "resolver-cases.json")

# The field both sides resolve. `recording` because POLICY_FIELDS maps it to the
# bare node path `recording`, the C5 feature table gives it the same settings
# path, and it is governed at all three levels and lockable.
FIELD = "recording"

C = {"automatic": "C"}
O = {"automatic": "O"}
U = {"automatic": "U"}


def node(value, **flags):
    out = dict(value)
    out.update(flags)
    return out


# Every flag shape a stored node can have, including both legacy spellings.
SHAPES = [
    ("absent", None),
    ("value only", lambda v: dict(v)),
    ("apply", lambda v: node(v, apply=True)),
    ("locked", lambda v: node(v, locked=True)),
    ("apply+locked", lambda v: node(v, apply=True, locked=True)),
    ("legacy override true", lambda v: node(v, override=True)),
    ("legacy override false", lambda v: node(v, override=False)),
]


def shaped(shape, value):
    return None if shape is None else shape(value)


NAMED = [
    ("nothing set anywhere", None, None, None,
     {"value": None, "source": "none", "lockedBy": None}),
    ("the company applies a default and nobody else has one",
     node(C, apply=True), None, None,
     {"value": C, "source": "company", "lockedBy": None}),
    ("only the person has a value", None, None, dict(U),
     {"value": U, "source": "user", "lockedBy": None}),
    ("an unlocked company default loses to the person's own value",
     node(C, apply=True), None, dict(U),
     {"value": U, "source": "user", "lockedBy": None}),
    ("a company lock that applies its own value replaces the person's",
     node(C, apply=True, locked=True), None, dict(U),
     {"value": C, "source": "company", "lockedBy": "company"}),
    ("a company lock asserting NO value freezes the person on their own",
     node(C, locked=True), None, dict(U),
     {"value": U, "source": "user", "lockedBy": "company"}),
    ("a company lock asserting no value, and the person has none either",
     node(C, locked=True), None, None,
     {"value": None, "source": "none", "lockedBy": "company"}),
    ("an unlocked office default loses to the person's own value",
     None, node(O, apply=True), dict(U),
     {"value": U, "source": "user", "lockedBy": None}),
    ("an office lock that applies its own value replaces the person's",
     None, node(O, apply=True, locked=True), dict(U),
     {"value": O, "source": "office", "lockedBy": "office"}),
    ("an office lock asserting no value freezes the person on their own",
     None, node(O, locked=True), dict(U),
     {"value": U, "source": "user", "lockedBy": "office"}),
    # THE CORRECTION. Before it, the switch moved this person off their own
    # value and onto the company's, which is the one case an admin would least
    # expect a lock to change somebody's recording setting.
    ("an office lock asserting no value, OVER an applied company default, still freezes the person",
     node(C, apply=True), node(O, locked=True), dict(U),
     {"value": U, "source": "user", "lockedBy": "office"}),
    ("the same, but the person has no value: the company default stands",
     node(C, apply=True), node(O, locked=True), None,
     {"value": C, "source": "company", "lockedBy": "office"}),
    ("a company lock outranks the office entirely",
     node(C, apply=True, locked=True), node(O, apply=True), dict(U),
     {"value": C, "source": "company", "lockedBy": "company"}),
    ("legacy override:false at the company is a lock with no value",
     node(C, override=False), None, dict(U),
     {"value": U, "source": "user", "lockedBy": "company"}),
    ("legacy override:true at the office is an apply with no lock",
     None, node(O, override=True), dict(U),
     {"value": U, "source": "user", "lockedBy": None}),
]


def main():
    named = [{"name": name, "company": company, "office": office, "user": user,
              "expect": expect}
             for name, company, office, user, expect in NAMED]

    grid = []
    for company_name, company_shape in SHAPES:
        for office_name, office_shape in SHAPES:
            for user_name, user_value in (("no person value", None),
                                          ("person has a value", dict(U))):
                grid.append({
                    "name": "company %s / office %s / %s"
                            % (company_name, office_name, user_name),
                    "company": shaped(company_shape, C),
                    "office": shaped(office_shape, O),
                    "user": user_value,
                })

    payload = {
        "field": FIELD,
        "note": ("Inputs for the cross-language resolver parity test. The TS side is "
                 "resolveSetting() in src/lib/settings-resolver.ts; the Python side is "
                 "resolve_policy_node() in the patched dialplan. Sources map "
                 "user<->person and none<->default. Rule flags are stripped from the "
                 "value on both sides before comparison."),
        "namedCases": named,
        "gridCases": grid,
    }
    with open(os.path.abspath(OUT), "w", encoding="utf-8") as handle:
        json.dump(payload, handle, indent=2, sort_keys=False)
        handle.write("\n")
    print("wrote %s: %d named, %d grid" % (os.path.abspath(OUT), len(named), len(grid)))


if __name__ == "__main__":
    main()
