#!/usr/bin/env python3
"""MCM_SIP_CALL_AUTH_V1 lab only: runs the REAL fs-directory-manager handler
(a copy of /opt/fs-directory-manager/directory_service.py, patched or not)
with its MySQL connection replaced by an in-memory fake holding synthetic
companies, people and desk phones. Every SQL statement the real code sends is
answered from the tables below, so lookup_sip_user / lookup_sip_device /
person-state refusal / desk-phone digest matching all run unmodified.

  dir_stub.py --ds /path/to/directory_service.py [--listen 127.0.0.1:9001]
"""
import argparse
import datetime
import importlib.util
import json
import sys
import types
from http.server import HTTPServer

USERS = {  # (db_name, extension) -> row
    ("mcm_lab1", "1000"): {"password": "lab-pw-1000", "status": "ACTIVE", "first_name": "Lab", "last_name": "One"},
    ("mcm_lab1", "1001"): {"password": "lab-pw-1001", "status": "ACTIVE", "first_name": "Lab", "last_name": "Two"},
    ("mcm_lab1", "1002"): {"password": "lab-pw-1002", "status": "SUSPENDED", "first_name": "Lab", "last_name": "Gone"},
    ("mcm_lab2", "2000"): {"password": "lab-pw-2000", "status": "ACTIVE", "first_name": "Other", "last_name": "Co"},
}
DEVICES = {  # db_name -> rows
    "mcm_lab1": [{"sip_username": "1000_p1", "password": "lab-pw-p1", "user": "1000"}],
}
COMPANY = {"mcm_lab1": "lab1-company-uuid", "mcm_lab2": "lab2-company-uuid"}
SEEN = []


class Cursor:
    def __init__(self):
        self.rows = []

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def execute(self, q, p=()):
        SEEN.append(q.split()[0])
        self.rows = []
        if "FROM users u" in q:
            db, ext = p
            u = USERS.get((db, ext))
            if u:
                self.rows = [{"extension": ext, "uuid": f"user-{db}-{ext}", "name": f"{u['first_name']} {u['last_name']}",
                              "caller_id": None, "company_uuid": COMPANY[db], "password": u["password"],
                              "status": u["status"], "deleted_at": None}]
        elif "FROM sip_devices d" in q:
            db, exact, like = p
            prefix = like[:-4] if like.endswith("\\_p%") else None
            for d in DEVICES.get(db, []):
                if d["sip_username"] == exact or (prefix and d["sip_username"].startswith(prefix + "_p")):
                    u = USERS[(db, d["user"])]
                    self.rows.append({
                        "device_uuid": f"dev-{d['sip_username']}", "extension": d["sip_username"],
                        "password": d["password"], "label": "Lab desk phone", "user_uuid": f"user-{db}-{d['user']}",
                        "company_uuid": COMPANY[db], "vendor": "Lab", "model": "1", "created_at": datetime.datetime(2026, 1, 1),
                        "last_seen_at": None, "first_name": u["first_name"], "last_name": u["last_name"],
                        "status": u["status"], "deleted_at": None})

    def fetchone(self):
        return self.rows[0] if self.rows else None

    def fetchall(self):
        return list(self.rows)


class Conn:
    def cursor(self):
        return Cursor()

    def commit(self):
        pass

    def close(self):
        pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ds", required=True)
    ap.add_argument("--listen", default="127.0.0.1:9001")
    a = ap.parse_args()
    fake = types.ModuleType("pymysql")
    fake.cursors = types.SimpleNamespace(DictCursor=object)
    fake.connect = lambda **kw: Conn()
    sys.modules["pymysql"] = fake
    sys.modules["pymysql.cursors"] = fake.cursors
    spec = importlib.util.spec_from_file_location("directory_service", a.ds)
    ds = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(ds)
    ds.get_db_connection = lambda: Conn()

    orig_post = ds.DirectoryHandler.do_POST

    def logged_post(self):
        # record what FreeSWITCH asked (no secrets: lab data only)
        n = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(n)
        from urllib.parse import parse_qs
        p = {k: v[0] for k, v in parse_qs(body.decode()).items()}
        print(json.dumps({"dir_req": {k: p.get(k) for k in ("action", "user", "domain", "sip_auth_username",
                                                             "sip_auth_realm", "sip_auth_method", "purpose")}}), flush=True)
        import io
        self.rfile = io.BytesIO(body)
        return orig_post(self)

    ds.DirectoryHandler.do_POST = logged_post
    host, port = a.listen.rsplit(":", 1)
    print(json.dumps({"listening": a.listen, "ds": a.ds}), flush=True)
    HTTPServer((host, int(port)), ds.DirectoryHandler).serve_forever()


if __name__ == "__main__":
    main()
