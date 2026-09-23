#!/usr/bin/env python3
# A room handset rings with its department, and a person's ring path does not
# change at all.
#
# The control that matters is the second half: the whole value of this patch is
# that it is invisible to every member who is a person. Every case below that
# involves a person asserts the leg string is byte-identical to what
# person_bridge_legs returns today.
#
# No database, no switch. run: python3 tests/test_room_members.py

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from c12_room_members import (  # noqa: E402
    group_member_targets,
    member_bridge_legs,
    member_is_person,
)

passed = 0
failed = 0


def is_(name, actual, expected):
    global passed, failed
    if actual == expected:
        passed += 1
    else:
        failed += 1
        print("FAIL %s\n  expected %r\n  actual   %r" % (name, expected, actual))


def ok(name, condition):
    global passed, failed
    if condition:
        passed += 1
    else:
        failed += 1
        print("FAIL %s" % name)


def quiet_log(*args, **kwargs):
    return None


# Stand-ins shaped exactly like the real ones on 181.
def person_bridge_legs(company_uuid, extension, domain):
    return "[suppress_cng=true]user/%s_web@%s,[opts]user/%s_p1@%s" % (
        extension, domain, extension, domain)


def desk_legs(company_uuid, extension, domain, alone=False):
    if extension == "2050":
        return "[opts]user/2050_p1@%s" % domain
    if extension == "2060":
        return "[opts]user/2060_p1@%s,[opts]user/2060_p2@%s" % (domain, domain)
    return ""


class _Cursor(object):
    def __init__(self, rows, seen):
        self.rows = rows
        self.seen = seen
        self.row = None

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def execute(self, sql, params):
        self.seen.append((sql, params))
        self.row = self.rows.get(params[1])

    def fetchone(self):
        return self.row


class _Conn(object):
    def __init__(self, rows, seen):
        self.rows = rows
        self.seen = seen

    def cursor(self):
        return _Cursor(self.rows, self.seen)


# 2001 is a person. 2050 and 2060 are room handsets. 2099 is neither.
PEOPLE = {"2001": {"uuid": "u-1"}}


def db_for(tag):
    seen = []
    rows = dict(PEOPLE)
    return (lambda: _Conn(rows, seen)), seen


# ---- Which members are people --------------------------------------------

get_db, _ = db_for("a")
ok("a person's extension reads as a person", member_is_person(get_db, quiet_log, "c1", "2001") is True)

get_db, _ = db_for("b")
ok("CONTROL: a room's extension does not", member_is_person(get_db, quiet_log, "c1", "2050") is False)


def exploding_db():
    raise RuntimeError("the database is gone")


# A different extension, because the answer above is cached for a minute.
ok("a dead database answers 'person', which is today's behaviour",
   member_is_person(exploding_db, quiet_log, "c1", "2051") is True)
ok("no extension answers 'person' too", member_is_person(exploding_db, quiet_log, "c1", None) is True)

# ---- THE CONTROL: a person's legs are untouched ---------------------------

get_db, _ = db_for("c")
is_("CONTROL: a person's legs are exactly what the switch builds today",
    member_bridge_legs(get_db, quiet_log, person_bridge_legs, desk_legs, "c1", "2001", "d.com"),
    person_bridge_legs("c1", "2001", "d.com"))

get_db, _ = db_for("d")
ok("CONTROL: a person still gets a browser leg",
   "_web@" in member_bridge_legs(get_db, quiet_log, person_bridge_legs, desk_legs, "c1", "2001", "d.com"))

# ---- A room gets handset legs and no browser leg --------------------------

get_db, _ = db_for("e")
legs = member_bridge_legs(get_db, quiet_log, person_bridge_legs, desk_legs, "c1", "2050", "d.com")
is_("a room rings on its handset", legs, "[opts]user/2050_p1@d.com")
ok("and carries no browser leg nobody can answer", "_web@" not in legs)

get_db, _ = db_for("f")
legs = member_bridge_legs(get_db, quiet_log, person_bridge_legs, desk_legs, "c1", "2060", "d.com")
is_("a room with two handsets rings on both",
    legs, "[opts]user/2060_p1@d.com,[opts]user/2060_p2@d.com")

get_db, _ = db_for("g")
is_("a member who is neither a person nor a handset contributes no leg",
    member_bridge_legs(get_db, quiet_log, person_bridge_legs, desk_legs, "c1", "2099", "d.com"), "")

# ---- A mixed group ---------------------------------------------------------

get_db, _ = db_for("h")
targets = group_member_targets(get_db, quiet_log, person_bridge_legs, desk_legs,
                               "c1", ["2001", "2050", "2099"], "d.com")
is_("the unringable member is dropped, not joined as an empty leg", len(targets), 2)
is_("the person is first and unchanged", targets[0], person_bridge_legs("c1", "2001", "d.com"))
is_("the room is second", targets[1], "[opts]user/2050_p1@d.com")
ok("no empty element could put a stray separator in the bridge",
   all(target for target in targets))

get_db, _ = db_for("i")
is_("CONTROL: a group of only people is exactly the list built today",
    group_member_targets(get_db, quiet_log, person_bridge_legs, desk_legs, "c1", ["2001"], "d.com"),
    [person_bridge_legs("c1", "2001", "d.com")])

get_db, _ = db_for("j")
is_("an empty group is an empty list, not a crash",
    group_member_targets(get_db, quiet_log, person_bridge_legs, desk_legs, "c1", [], "d.com"), [])

# ---- The lookup is scoped to the company ---------------------------------

get_db, seen = db_for("k")
member_is_person(get_db, quiet_log, "c-scoped", "2077")
ok("the lookup names the company in its WHERE",
   seen and "company_uuid = %s" in seen[0][0] and seen[0][1][0] == "c-scoped")

print("c12-room-operators ring path: %d passed, %d failed" % (passed, failed))
sys.exit(1 if failed else 0)
