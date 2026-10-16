#!/usr/bin/env python3
"""Which roles lose access when the D/E guards go on (READ-ONLY).

usage: python3 -I role_impact.py /var/www/prod/default-api/.env

Reads the role trees the guard reads (role_features per plan, the predefined
roles rows, custom_roles) and counts, per system role, how many trees hold
each new key as true / false / missing. ADMIN passes every guard and is not
counted. Prints role NAMES and counts only - no company, no person, no custom
role name. One SELECT per table, run at nice 19. Writes nothing.

It approximates the guard's choice of tree (PermissionTreeService: custom
role tree, else role_features for the company's plan, else roles.permission,
else users.permission, else the default plan's role_features): a role whose
tree here says false/missing is refused by the guard on that tree.
"""
import collections
import json
import os
import subprocess
import sys
import tempfile

KEYS = [
    "settings.action.greeting.add",
    "settings.action.greeting.edit",
    "settings.action.greeting.delete",
    "phone_system_action.action.add",
    "phone_system_action.action.edit",
]


def env_file(path):
    out = {}
    for line in open(path, encoding="utf-8"):
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        out[k.replace("export ", "").strip()] = v.strip().strip('"').strip("'")
    return out


def peel(tree):
    for _ in range(4):
        if isinstance(tree, str):
            try:
                tree = json.loads(tree)
            except ValueError:
                return {}
        if isinstance(tree, dict) and "plan_features" in tree:
            tree = tree["plan_features"]
    return tree if isinstance(tree, dict) else {}


def read(tree, key):
    node = tree
    for part in key.split("."):
        if not isinstance(node, dict) or part not in node:
            return "missing"
        node = node[part]
    if node is True or node in (1, "1", "true"):
        return "true"
    if node is False or node in (0, "0", "false"):
        return "false"
    return "missing"


def main():
    env = env_file(sys.argv[1] if len(sys.argv) > 1 else "/var/www/prod/default-api/.env")
    fd, cnf = tempfile.mkstemp(prefix="mcm-roles-")
    os.chmod(cnf, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write("[client]\nhost=%s\nuser=%s\npassword=%s\nport=%s\n" % (
            env.get("DB_HOST", "127.0.0.1"), env.get("DB_USER", ""), env.get("DB_PASSWORD", ""), env.get("DB_PORT", "3306")))
    try:
        def q(sql):
            r = subprocess.run(["nice", "-n", "19", "mysql", "--defaults-extra-file=" + cnf, "-N", "-B", "--raw", env.get("DB_NAME", ""), "-e", sql],
                               capture_output=True, text=True, timeout=60)
            if r.returncode:
                err = r.stderr[:200]
                if env.get("DB_PASSWORD"):
                    err = err.replace(env["DB_PASSWORD"], "***")
                raise SystemExit("query failed: " + err)
            return [line.split("\t") for line in r.stdout.splitlines()]

        names = {u: n for u, n in q("SELECT uuid, name FROM roles")}
        tally = collections.defaultdict(collections.Counter)
        sources = collections.Counter()
        for role_uuid, perm in q("SELECT role_uuid, permission FROM role_features WHERE permission IS NOT NULL"):
            role = names.get(role_uuid, "?")
            sources[("role_features", role)] += 1
            t = peel(perm)
            for k in KEYS:
                tally[("role_features", role)][(k, read(t, k))] += 1
        for uuid, perm in q("SELECT uuid, permission FROM roles WHERE permission IS NOT NULL"):
            role = names.get(uuid, "?")
            sources[("roles", role)] += 1
            t = peel(perm)
            for k in KEYS:
                tally[("roles", role)][(k, read(t, k))] += 1
        for role_uuid, perm in q("SELECT role_uuid, permission FROM custom_roles WHERE permission IS NOT NULL"):
            role = "custom on " + names.get(role_uuid, "?")
            sources[("custom_roles", role)] += 1
            t = peel(perm)
            for k in KEYS:
                tally[("custom_roles", role)][(k, read(t, k))] += 1

        print("trees read: " + ", ".join("%s/%s=%d" % (s, r, n) for (s, r), n in sorted(sources.items())))
        print("(ADMIN passes every guard; rows below with false/missing are refused in enforce mode)")
        for (src, role), c in sorted(tally.items()):
            if role == "ADMIN":
                continue
            cells = []
            for k in KEYS:
                cells.append("%s t%d/f%d/m%d" % (k.replace("settings.action.greeting.", "greet.").replace("phone_system_action.action.", "phone."),
                                                 c[(k, "true")], c[(k, "false")], c[(k, "missing")]))
            print("  %-13s %-28s %s" % (src, role, "  ".join(cells)))
    finally:
        os.remove(cnf)


main()
