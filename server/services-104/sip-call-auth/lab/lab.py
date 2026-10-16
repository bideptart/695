#!/usr/bin/env python3
"""MCM_SIP_CALL_AUTH_V1 - isolated lab for the SIP call-auth kit.

Builds, on a docker network with NO outside access (--internal):
  callauth-lab-kam   Kamailio 5.8.8 (same packages as the host) running a COPY
                     of /etc/kamailio, adjusted only for the lab address and a
                     self-signed TLS cert (the live private key is never copied)
  callauth-lab-fs    safarov/freeswitch (same image as mcm-freeswitch) sharing
                     the Kamailio container's network namespace, so Kamailio ->
                     127.0.0.1:5066 / :4066 is exactly the live path; it runs a
                     COPY of the live sofia.conf.xml + acl.conf.xml, a static
                     directory of synthetic logins and a tiny dialplan
  callauth-lab-ua1..4 test clients (sipua.py): user, second user, attacker,
                     "carrier" (its address is added to address group 1 in the
                     lab copy of kamailio.db)

Phases (each one runs the same tests):
  baseline   live configs as they are today
  interim    FreeSWITCH patched (patch_fs.py), applied with reloadacl +
             "sofia profile internal rescan" - no FreeSWITCH restart
  proper-log / proper-enforce   + Kamailio patched (patch_kamailio.py)
  restored   FreeSWITCH files put back + rescan (proves the rollback)

Usage: lab.py --src DIR --work DIR [--keep]
  DIR/src must hold kamailio/ (copy of /etc/kamailio without privkey.pem)
  and fs/ (sofia.conf.xml, acl.conf.xml). Only containers and the network
  named callauth-lab-* are created and removed (by exact name; no prune).
"""
import argparse
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
KIT = os.path.dirname(HERE)
NET, SUBNET = "callauth-lab-net", "172.31.250.0/24"
KAM_IP = "172.31.250.10"
UA = {"ua1": "172.31.250.21", "ua2": "172.31.250.22", "ua3": "172.31.250.23", "ua4": "172.31.250.24"}
KAM_IMG, FS_IMG = "callauth-lab-kamailio:5.8.8", "safarov/freeswitch:latest"
NAMES = ["callauth-lab-fs", "callauth-lab-kam"] + [f"callauth-lab-{u}" for u in UA]
D1, D2 = "lab1.mycountrymobile.com", "lab2.mycountrymobile.com"
PROXY = f"{KAM_IP}:5060"
JSSIP_NM = None


def sh(cmd, check=True, capture=True, timeout=120):
    r = subprocess.run(cmd, shell=isinstance(cmd, str), text=True, timeout=timeout,
                       stdout=subprocess.PIPE if capture else None, stderr=subprocess.STDOUT if capture else None)
    if check and r.returncode != 0:
        raise RuntimeError(f"command failed ({r.returncode}): {cmd}\n{r.stdout}")
    return r.stdout or ""


def dex(name, *args, check=True, timeout=60):
    return sh(["docker", "exec", name, *args], check=check, timeout=timeout)


def cleanup():
    for n in NAMES:
        sh(["docker", "rm", "-f", n], check=False)
    sh(["docker", "network", "rm", NET], check=False)


# ------------------------------------------------------------ config variants
def labify_kamailio(src, final, work):
    """Build the lab copy in a temp dir, then sync it INTO `final` so the
    container's bind mount (same directory inode) sees the new files."""
    dst = final + ".next"
    if os.path.exists(dst):
        shutil.rmtree(dst)
    shutil.copytree(src, dst)
    p = os.path.join(dst, "main.cfg")
    t = open(p).read().replace("advertise 45.58.113.194", f"advertise {KAM_IP}")
    open(p, "w").write(t)
    # self-signed lab cert at the paths main.tls.cfg names (/etc/kamailio/...)
    cert = os.path.join(work, "lab-cert")
    if not os.path.exists(cert + ".key"):
        sh(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "3",
            "-subj", "/CN=695sip.mycountrymobile.com", "-keyout", cert + ".key", "-out", cert + ".pem"])
    shutil.copy(cert + ".key", os.path.join(dst, "privkey.pem"))
    shutil.copy(cert + ".pem", os.path.join(dst, "fullchain.pem"))
    db = sqlite3.connect(os.path.join(dst, "kamailio.db"))
    db.execute("INSERT INTO address (grp, ip_addr, mask, port, tag) VALUES (1, ?, 32, 0, 'lab carrier')",
               (UA["ua4"],))
    db.commit()
    db.close()
    os.chmod(dst, 0o755)
    for root, dirs, files in os.walk(dst):
        for f in files:
            os.chmod(os.path.join(root, f), 0o644)
    os.makedirs(final, exist_ok=True)
    sh(["rsync", "-a", "--delete", dst + "/", final + "/"])
    shutil.rmtree(dst)


def labify_fs_files(src_dir, dst_conf):
    """sofia.conf.xml + acl.conf.xml into the lab FreeSWITCH conf dir."""
    ac = os.path.join(dst_conf, "autoload_configs")
    t = open(os.path.join(src_dir, "sofia.conf.xml")).read()
    t = t.replace('value="45.58.113.194"', f'value="{KAM_IP}"')
    t = t.replace('<param name="capture-server" value="udp:127.0.0.1:9060;hep=3;capture_id=3001" />', "")
    open(os.path.join(ac, "sofia.conf.xml"), "w").write(t)
    shutil.copy(os.path.join(src_dir, "acl.conf.xml"), os.path.join(ac, "acl.conf.xml"))


def build_fs_conf(work):
    conf = os.path.join(work, "fsconf")
    if os.path.exists(conf):
        shutil.rmtree(conf)
    os.makedirs(conf)
    sh(["docker", "run", "--rm", "--name", "callauth-lab-fscopy", "--network", "none",
        "--entrypoint", "sh", "-v", f"{conf}:/out", FS_IMG, "-c",
        "cp -a /usr/share/freeswitch/conf/vanilla/. /out/ && chmod -R a+rwX /out"])
    for sub in ("dialplan", "directory"):
        shutil.rmtree(os.path.join(conf, sub))
        os.makedirs(os.path.join(conf, sub))
    for sub in ("dialplan", "autoload_configs"):
        for f in os.listdir(os.path.join(HERE, "fs-overlay", sub)):
            shutil.copy(os.path.join(HERE, "fs-overlay", sub, f), os.path.join(conf, sub, f))
    es = os.path.join(conf, "autoload_configs", "event_socket.conf.xml")
    open(es, "w").write(open(es).read().replace('value="::"', 'value="127.0.0.1"'))  # no IPv6 in the lab
    v = os.path.join(conf, "vars.xml")
    lines = [ln for ln in open(v).read().splitlines() if "stun-set" not in ln]
    out = "\n".join(lines).replace("</include>", f'  <X-PRE-PROCESS cmd="set" data="external_rtp_ip={KAM_IP}"/>\n'
                                    f'  <X-PRE-PROCESS cmd="set" data="external_sip_ip={KAM_IP}"/>\n</include>')
    open(v, "w").write(out)
    return conf


# ------------------------------------------------------------ lab lifecycle
def start(work, kamdir, fsconf):
    cleanup()
    sh(["docker", "network", "create", "--internal", "--subnet", SUBNET, NET])
    sh(["docker", "run", "-d", "--name", "callauth-lab-kam", "--network", NET, "--ip", KAM_IP,
        "-v", f"{kamdir}:/etc/kamailio", "-v", f"{work}:/labwork:ro", "-v", f"{KIT}:/kit:ro",
        KAM_IMG, "sleep", "infinity"])
    sh(["docker", "run", "-d", "--name", "callauth-lab-fs", "--network", "container:callauth-lab-kam",
        "-v", f"{fsconf}:/etc/freeswitch", FS_IMG])
    for u, ip in UA.items():
        sh(["docker", "run", "-d", "--name", f"callauth-lab-{u}", "--network", NET, "--ip", ip,
            "-v", f"{KIT}:/kit:ro", KAM_IMG, "sleep", "infinity"])
    start_kamailio()
    start_directory("/labwork/ds-live.py")
    for _ in range(60):
        out = dex("callauth-lab-fs", "fs_cli", "-x", "sofia status", check=False)
        if "internal" in out and "RUNNING" in out and "inbound" in out:
            break
        time.sleep(1)
    else:
        raise RuntimeError("FreeSWITCH profiles did not come up:\n" + out)


def start_kamailio():
    dex("callauth-lab-kam", "sh", "-c", "pkill -x kamailio; sleep 1; mkdir -p /run/kamailio; "
        "kamailio -DD -E -m 64 -M 8 -f /etc/kamailio/main.cfg > /tmp/kamailio.log 2>&1 &", check=False)
    for _ in range(20):
        r = ua("ua3", "options", check=False)
        if r.get("final") == 200:
            return
        time.sleep(0.5)
    raise RuntimeError("Kamailio did not answer OPTIONS:\n" + dex("callauth-lab-kam", "tail", "-30", "/tmp/kamailio.log", check=False))


def start_directory(path):
    """(re)start the real directory handler on the fake DB, inside the shared netns"""
    dex("callauth-lab-kam", "sh", "-c", "[ -f /tmp/dir.pid ] && kill $(cat /tmp/dir.pid); sleep 0.5; "
        f"nohup python3 /kit/lab/dir_stub.py --ds {path} >> /tmp/dir.log 2>&1 & echo $! > /tmp/dir.pid", check=False)
    time.sleep(1.5)


def ua(who, *args, check=True, timeout=40):
    out = dex(f"callauth-lab-{who}", "python3", "/kit/sipua.py", args[0], "--proxy",
              PROXY if "--transport" not in args else f"{KAM_IP}:8080", *args[1:], check=False, timeout=timeout)
    last = [ln for ln in out.strip().splitlines() if ln.startswith("{")]
    try:
        return json.loads(last[-1])
    except Exception:
        return {"ok": False, "final": None, "why": "no json", "raw": out[-400:]}


def fs_rescan():
    a = dex("callauth-lab-fs", "fs_cli", "-x", "reloadacl")
    b = dex("callauth-lab-fs", "fs_cli", "-x", "sofia profile internal rescan")
    return (a + b).strip().replace("\n", " ")


def regs():
    out = dex("callauth-lab-fs", "fs_cli", "-x", "show registrations")
    for ln in out.splitlines():
        if "total" in ln:
            return ln.strip().split(" ")[0]
    return "?"


# ------------------------------------------------------------ the tests
def run_tests(phase):
    res = []

    def t(name, r, expect, note=""):
        passed = expect(r)
        res.append({"phase": phase, "test": name, "pass": passed, "final": r.get("final"),
                    "reason": r.get("reason"), "challenges": r.get("challenges"),
                    "x_lab_auth": r.get("x_lab_auth"), "x_lab_ctx": r.get("x_lab_ctx"),
                    "registered": r.get("registered"), "why": r.get("why"), "note": note})
        print(f"  [{'PASS' if passed else 'FAIL'}] {phase:15s} {name:58s} final={r.get('final')} "
              f"407s={r.get('challenges')} auth={r.get('x_lab_auth')} ctx={r.get('x_lab_ctx')} {r.get('why') or ''}",
              flush=True)
    secure = phase not in ("baseline", "restored")
    fsonly = phase == "fs-only"
    bound = phase == "proper-enforce"

    # B = 1001_web registered on ua2 and answering for the whole run
    dex("callauth-lab-ua2", "sh", "-c", "pkill -f '[s]ipua.py serve' ; true", check=False)
    dex("callauth-lab-ua2", "sh", "-c",
        f"nohup python3 /kit/sipua.py serve --proxy {PROXY} --user 1001_web --domain {D1} "
        f"--password lab-pw-1001 --hold 120 --lport 5070 > /tmp/serve.log 2>&1 &")
    time.sleep(1.5)

    r = ua("ua1", "call", "--from-user", "1000_web", "--from-domain", D1, "--to", "9999",
           "--register-password", "lab-pw-1000", "--auth-pass", "lab-pw-1000")
    t("T1 registered user calls (UDP), answers 407 with password", r,
      lambda r: r.get("ok") and (r.get("challenges") == 1) == secure
      and r.get("x_lab_ctx") == ("default" if fsonly else "internal"),
      "fs-only expects context 'default' = the problem patch_directory.py fixes")

    r = ua("ua3", "call", "--from-user", "1000_web", "--from-domain", D1, "--to", "9999", "--no-auth")
    t("T2 unregistered device, valid From, no password", r,
      lambda r: (not r.get("ok") and r.get("final") == 407) if secure else r.get("ok"),
      "the hole: today this is answered 200")

    r = ua("ua3", "call", "--from-user", "1000_web", "--from-domain", D1, "--to", "9999",
           "--auth-pass", "wrong-password")
    t("T3 wrong password", r, lambda r: (not r.get("ok") and r.get("final") in (403, 407)) if secure else r.get("ok"))

    r = ua("ua3", "call", "--from-user", "1000_web", "--from-domain", D1, "--to", "9999",
           "--auth-user", "1000_web", "--auth-pass", "x", "--bogus-auth")
    t("T4 made-up Proxy-Authorization on first INVITE", r,
      lambda r: (not r.get("ok")) if secure else r.get("ok"))

    r = ua("ua4", "call", "--from-user", "+12135550100", "--from-domain", "carrier.example", "--to", "15550001111",
           "--to-domain", KAM_IP, "--no-auth")
    t("T5 carrier source (address group 1) -> inbound profile, no challenge", r,
      lambda r: r.get("ok") and r.get("x_lab_ctx") == "public" and not r.get("challenges"))

    r = ua("ua1", "call", "--transport", "wss", "--from-user", "1000_web", "--from-domain", D1, "--to", "9999",
           "--register-password", "lab-pw-1000", "--auth-pass", "lab-pw-1000")
    t("T6 browser-style WSS client registers and calls", r,
      lambda r: r.get("ok") and (r.get("challenges") == 1) == secure
      and r.get("x_lab_ctx") == ("default" if fsonly else "internal"))

    r = ua("ua1", "call", "--from-user", "1000_web", "--from-domain", D1, "--to", "1001",
           "--register-password", "lab-pw-1000", "--auth-pass", "lab-pw-1000", "--hold", "1")
    answered_before = dex("callauth-lab-ua2", "grep", "-c", "answered", "/tmp/serve.log", check=False).strip()
    t("T7 call TO a registered user (1001_web on ua2) still delivered", r,
      lambda r: r.get("ok") and (fsonly or r.get("x_lab_ctx") == "internal"))
    answered_after = dex("callauth-lab-ua2", "grep", "-c", "answered", "/tmp/serve.log", check=False).strip()
    t("T7b ... and the callee (ua2) really answered it", {"final": f"{answered_before}->{answered_after}"},
      lambda r: fsonly or answered_after not in ("", "0"))

    r = ua("ua3", "call", "--from-user", "1000_web", "--from-domain", D1, "--to", "9999",
           "--auth-user", "2000_web", "--auth-pass", "lab-pw-2000", "--auth-realm", D2)
    t("T8 cross-company: company-2 login, From = company-1 user", r,
      lambda r: (not r.get("ok")) if bound else True, "informational unless proper-enforce")

    r = ua("ua3", "call", "--from-user", "1000_web", "--from-domain", D1, "--to", "9999",
           "--auth-user", "1001_web", "--auth-pass", "lab-pw-1001")
    t("T9 same company: 1001's login, From = 1000", r,
      lambda r: (not r.get("ok")) if bound else True, "informational unless proper-enforce")

    r = ua("ua1", "call", "--from-user", "1000", "--from-domain", D1, "--to", "9999",
           "--register-user", "1000_p1", "--register-password", "lab-pw-p1",
           "--auth-user", "1000_p1", "--auth-pass", "lab-pw-p1")
    t("T10 desk phone: From 1000, login 1000_p1", r,
      lambda r: r.get("ok") and (fsonly or r.get("x_lab_ctx") == "internal"))

    r = ua("ua1", "call", "--from-user", "1000_p1", "--from-domain", D1, "--to", "9999",
           "--register-password", "lab-pw-p1", "--auth-pass", "lab-pw-p1")
    t("T11 desk phone: From 1000_p1, login 1000_p1", r,
      lambda r: r.get("ok") and (fsonly or r.get("x_lab_ctx") == "internal"))

    r = ua("ua3", "call", "--from-user", "1002_web", "--from-domain", D1, "--to", "9999",
           "--auth-pass", "lab-pw-1002")
    t("T13 suspended person with the right password", r,
      lambda r: (not r.get("ok")) if secure else r.get("ok"), "refused once INVITEs are authenticated")

    def invite_authfails():
        out = dex("callauth-lab-kam", "sh", "-c", "grep -o '\\[INVITE\\]: SIPAUTHFAIL' /tmp/kamailio.log | wc -l",
                  check=False)
        return int(out.strip() or 0)
    n0 = invite_authfails()
    r = ua("ua1", "call", "--from-user", "1000_web", "--from-domain", D1, "--to", "4030",
           "--register-password", "lab-pw-1000", "--auth-pass", "lab-pw-1000")
    n1 = invite_authfails()
    r["why"] = f"INVITE SIPAUTHFAIL lines {n0}->{n1}"
    t("T15 dialplan refusal (403 + Reason Q.850) is not logged as SIPAUTHFAIL", r,
      lambda r: (fsonly or r.get("final") == 403) and n1 == n0)
    n0 = invite_authfails()
    r = ua("ua3", "call", "--from-user", "1000_web", "--from-domain", D1, "--to", "9999", "--auth-pass", "bad")
    n1 = invite_authfails()
    r["why"] = f"INVITE SIPAUTHFAIL lines {n0}->{n1}"
    t("T16 wrong INVITE password IS logged as SIPAUTHFAIL (proper modes)", r,
      lambda r: (n1 == n0 + 1) if phase.startswith("proper") else True)

    r = ua("ua1", "register", "--user", "1000_web", "--domain", D1, "--password", "wrong")
    t("T12 REGISTER with wrong password still refused", r, lambda r: not r.get("ok"))

    r = ua("ua1", "register", "--user", "1000_web", "--domain", D1, "--password", "lab-pw-1000")
    t("T14 REGISTER with right password still accepted", r, lambda r: r.get("ok"))

    if JSSIP_NM:
        out = sh(["node", os.path.join(HERE, "jssip_test.cjs"), JSSIP_NM, f"wss://{KAM_IP}:8080", "1000",
                  D1, "lab-pw-1000", "9999"], check=False, timeout=40)
        try:
            r = json.loads([ln for ln in out.splitlines() if ln.startswith("{")][-1])
        except Exception:
            r = {"final": None, "why": out[-300:]}
        r["challenges"] = None
        t("T17 REAL JsSIP (web phone library) over WSS registers and calls", r,
          lambda r: r.get("registered") and r.get("final") == 200 and r.get("x_lab_ctx") == ("default" if fsonly else "internal")
          and (str(r.get("x_lab_auth") or "").startswith("1000_web|") == secure or fsonly))

    serve = dex("callauth-lab-ua2", "cat", "/tmp/serve.log", check=False)
    return res, serve


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--work", required=True)
    ap.add_argument("--keep", action="store_true")
    ap.add_argument("--jssip-nm", help="node_modules dir holding jssip + ws (runs T17 with node on the host)")
    a = ap.parse_args()
    global JSSIP_NM
    JSSIP_NM = os.path.abspath(a.jssip_nm) if a.jssip_nm else None
    work = os.path.abspath(a.work)
    os.makedirs(work, exist_ok=True)
    src = os.path.abspath(a.src)

    # variants
    v = os.path.join(work, "variants")
    os.makedirs(v, exist_ok=True)
    os.makedirs(f"{v}/fs-interim", exist_ok=True)
    sh([sys.executable, f"{KIT}/patch_fs.py", "--sofia", f"{src}/fs/sofia.conf.xml", "--acl", f"{src}/fs/acl.conf.xml",
        "--sofia-out", f"{v}/fs-interim/sofia.conf.xml", "--acl-out", f"{v}/fs-interim/acl.conf.xml"])
    for mode in ("log", "enforce"):
        d = f"{v}/kam-proper-{mode}"
        if os.path.exists(d):
            shutil.rmtree(d)
        shutil.copytree(f"{src}/kamailio", d)
        sh([sys.executable, f"{KIT}/patch_kamailio.py", "--in", f"{src}/kamailio/include/routing.cfg",
            "--out", f"{d}/include/routing.cfg", "--bind", mode])
    shutil.copy(f"{src}/directory/directory_service.py", os.path.join(work, "ds-live.py"))
    sh([sys.executable, f"{KIT}/patch_directory.py", "--in", f"{src}/directory/directory_service.py",
        "--out", os.path.join(work, "ds-interim.py")])
    kamdir = os.path.join(work, "kam-live")
    labify_kamailio(f"{src}/kamailio", kamdir, work)
    fsconf = build_fs_conf(work)
    labify_fs_files(f"{src}/fs", fsconf)

    kv = sh(["docker", "run", "--rm", "--name", "callauth-lab-kver", "--network", "none", KAM_IMG, "kamailio", "-v"]).splitlines()[0]
    fv = sh(["docker", "run", "--rm", "--name", "callauth-lab-fver", "--network", "none", "--entrypoint", "freeswitch",
             FS_IMG, "-version"]).strip().splitlines()[-1][:60]
    print(f"lab: {kv} | {fv}", flush=True)

    allres, notes = [], {}
    try:
        start(work, kamdir, fsconf)
        print("phase baseline (live configs)", flush=True)
        r, _ = run_tests("baseline")
        allres += r

        # interim step 1 alone: FreeSWITCH challenges, directory NOT patched
        labify_fs_files(f"{v}/fs-interim", fsconf)
        fs_rescan()
        print("phase fs-only (FreeSWITCH patched, directory as live)", flush=True)
        r, _ = run_tests("fs-only")
        allres += r
        start_directory("/labwork/ds-interim.py")
        before = regs()
        notes["interim_rescan"] = fs_rescan()
        notes["registrations_before_after_rescan"] = f"{before} -> {regs()}"
        print(f"phase interim  rescan: {notes['interim_rescan']}  regs {notes['registrations_before_after_rescan']}", flush=True)
        r, _ = run_tests("interim")
        allres += r

        for mode in ("log", "enforce"):
            labify_kamailio(f"{v}/kam-proper-{mode}", kamdir, work)
            start_kamailio()
            print(f"phase proper-{mode}", flush=True)
            r, _ = run_tests(f"proper-{mode}")
            allres += r
            notes[f"kamailio_log_{mode}"] = dex("callauth-lab-kam", "sh", "-c",
                                                "grep -E 'MCM_CALLAUTH|SIPAUTHFAIL' /tmp/kamailio.log | tail -20", check=False)

        labify_kamailio(f"{src}/kamailio", kamdir, work)
        start_kamailio()
        labify_fs_files(f"{src}/fs", fsconf)
        start_directory("/labwork/ds-live.py")
        notes["restore_rescan"] = fs_rescan()
        print("phase restored (original files back, rescan, Kamailio restarted on the original)", flush=True)
        r, _ = run_tests("restored")
        allres += r
        notes["directory_requests"] = dex("callauth-lab-kam", "sh", "-c",
                                          "grep dir_req /tmp/dir.log | sort | uniq -c | sort -rn | head -20", check=False)
        notes["fs_auth_log"] = dex("callauth-lab-fs", "sh", "-c",
                                   "grep -hE 'acl|Rejected|Forbidden|auth' /var/log/freeswitch/freeswitch.log | tail -40",
                                   check=False)
    finally:
        json.dump({"results": allres, "notes": notes}, open(os.path.join(work, "results.json"), "w"), indent=1)
        if not a.keep:
            cleanup()
    failed = [x for x in allres if not x["pass"]]
    print(f"\n{len(allres) - len(failed)}/{len(allres)} passed; results: {work}/results.json")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
