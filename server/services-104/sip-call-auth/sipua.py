#!/usr/bin/env python3
"""MCM_SIP_CALL_AUTH_V1 - tiny SIP user agent for the call-auth lab and the
kit's self-probes. Standard library only (UDP and WSS transports).

  sipua.py register --proxy H:P --user U --domain D --password P [--transport udp|wss]
  sipua.py serve    ... same as register, then answers INVITEs for --hold seconds
  sipua.py call     --proxy H:P --from-user U --from-domain D --to DEST
                    [--register-password P]           register first, same socket
                    [--auth-user U --auth-pass P --auth-realm R]
                    [--no-auth]                        do not answer a 407
                    [--bogus-auth]                     send a made-up Proxy-Authorization
  sipua.py options  --proxy H:P

Every command prints one JSON line: {"ok":..., "final":code, "steps":[...], ...}.
Nothing here is secret: passwords come from the command line of a lab run or
are not used at all (probes never authenticate).
"""
import argparse
import base64
import hashlib
import json
import os
import random
import re
import select
import socket
import ssl
import string
import struct
import sys
import time


def rnd(n=10):
    return "".join(random.choice(string.ascii_lowercase + string.digits) for _ in range(n))


# ---------------------------------------------------------------- transports
class UDP:
    proto = "UDP"

    def __init__(self, proxy, lport=0):
        self.host, self.port = proxy.rsplit(":", 1)
        self.port = int(self.port)
        self.s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.s.bind(("0.0.0.0", lport))
        self.s.connect((self.host, self.port))
        self.lip, self.lport = self.s.getsockname()
        self.via_host = f"{self.lip}:{self.lport}"
        self.contact_host = f"{self.lip}:{self.lport}"
        self.contact_params = ""

    def send(self, data):
        self.s.send(data.encode())

    def recv(self, timeout):
        r, _, _ = select.select([self.s], [], [], timeout)
        if not r:
            return None
        return self.s.recv(65535).decode(errors="replace")


class WSS:
    proto = "WSS"

    def __init__(self, proxy, host_header):
        host, port = proxy.rsplit(":", 1)
        raw = socket.create_connection((host, int(port)), timeout=5)
        ctx = ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
        self.s = ctx.wrap_socket(raw, server_hostname=host_header.split(":")[0])
        key = base64.b64encode(os.urandom(16)).decode()
        req = (f"GET / HTTP/1.1\r\nHost: {host_header}\r\nUpgrade: websocket\r\n"
               f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\n"
               f"Sec-WebSocket-Version: 13\r\nSec-WebSocket-Protocol: sip\r\n"
               f"Origin: https://lab.invalid\r\n\r\n")
        self.s.sendall(req.encode())
        resp = b""
        while b"\r\n\r\n" not in resp:
            chunk = self.s.recv(4096)
            if not chunk:
                break
            resp += chunk
        head, _, self.buf = resp.partition(b"\r\n\r\n")
        if b" 101 " not in head.split(b"\r\n")[0]:
            raise RuntimeError("websocket handshake refused: " + head.split(b"\r\n")[0].decode())
        self.s.setblocking(True)
        name = rnd(10)
        self.via_host = f"{name}.invalid"
        self.contact_host = f"{name}.invalid"
        self.contact_params = ";transport=ws"

    def send(self, data):
        payload = data.encode()
        hdr = bytearray([0x81])
        n = len(payload)
        if n < 126:
            hdr.append(0x80 | n)
        elif n < 65536:
            hdr.append(0x80 | 126)
            hdr += struct.pack("!H", n)
        else:
            hdr.append(0x80 | 127)
            hdr += struct.pack("!Q", n)
        mask = os.urandom(4)
        hdr += mask
        self.s.sendall(bytes(hdr) + bytes(b ^ mask[i % 4] for i, b in enumerate(payload)))

    def _read(self, n, deadline):
        while len(self.buf) < n:
            left = deadline - time.time()
            if left <= 0 and not self.s.pending():
                return None
            if not self.s.pending():
                r, _, _ = select.select([self.s], [], [], max(left, 0))
                if not r:
                    return None
            chunk = self.s.recv(65535)
            if not chunk:
                raise RuntimeError("websocket closed by server")
            self.buf += chunk
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def recv(self, timeout):
        deadline = time.time() + timeout
        while True:
            h = self._read(2, deadline)
            if h is None:
                return None
            op, ln = h[0] & 0x0F, h[1] & 0x7F
            if ln == 126:
                ln = struct.unpack("!H", self._read(2, deadline + 5))[0]
            elif ln == 127:
                ln = struct.unpack("!Q", self._read(8, deadline + 5))[0]
            data = self._read(ln, deadline + 5) if ln else b""
            if op == 0x9:  # ping -> pong
                self.s.sendall(bytes([0x8A, 0x80 | len(data)]) + b"\0\0\0\0" + data)
                continue
            if op == 0x8:
                raise RuntimeError("websocket closed by server")
            if op in (0x1, 0x2):
                return data.decode(errors="replace")


# ---------------------------------------------------------------- SIP bits
def parse(msg):
    head, _, body = msg.partition("\r\n\r\n")
    lines = head.split("\r\n")
    first = lines[0]
    hdrs = []
    for ln in lines[1:]:
        if ln[:1] in (" ", "\t") and hdrs:
            hdrs[-1] = (hdrs[-1][0], hdrs[-1][1] + " " + ln.strip())
            continue
        k, _, v = ln.partition(":")
        hdrs.append((k.strip().lower(), v.strip()))
    m = {"first": first, "hdrs": hdrs, "body": body}
    if first.startswith("SIP/2.0"):
        parts = first.split(" ", 2)
        m["code"] = int(parts[1])
        m["reason"] = parts[2] if len(parts) > 2 else ""
    else:
        m["method"] = first.split(" ", 1)[0]
    return m


COMPACT = {"v": "via", "f": "from", "t": "to", "i": "call-id", "m": "contact", "l": "content-length"}


def hget(m, name, all_=False):
    name = name.lower()
    vals = [v for k, v in m["hdrs"] if COMPACT.get(k, k) == name]
    if all_:
        return vals
    return vals[0] if vals else None


def digest(chal, method, uri, user, password, realm_override=None):
    p = dict(re.findall(r'(\w+)="?([^",]*)"?', chal.split(" ", 1)[1]))
    realm = realm_override or p.get("realm", "")
    nonce = p.get("nonce", "")
    ha1 = hashlib.md5(f"{user}:{realm}:{password}".encode()).hexdigest()
    ha2 = hashlib.md5(f"{method}:{uri}".encode()).hexdigest()
    out = f'Digest username="{user}", realm="{realm}", nonce="{nonce}", uri="{uri}", algorithm=MD5'
    if "auth" in p.get("qop", "").split(","):
        cnonce, nc = rnd(8), "00000001"
        resp = hashlib.md5(f"{ha1}:{nonce}:{nc}:{cnonce}:auth:{ha2}".encode()).hexdigest()
        out += f', response="{resp}", qop=auth, nc={nc}, cnonce="{cnonce}"'
    else:
        resp = hashlib.md5(f"{ha1}:{nonce}:{ha2}".encode()).hexdigest()
        out += f', response="{resp}"'
    if "opaque" in p:
        out += f', opaque="{p["opaque"]}"'
    return out


class UA:
    def __init__(self, t, log):
        self.t = t
        self.log = log
        self.dialogs = {}

    def via(self, branch):
        return f"SIP/2.0/{self.t.proto} {self.t.via_host};branch={branch};rport"

    def contact(self, user):
        return f"<sip:{user}@{self.t.contact_host}{self.t.contact_params}>"

    def build(self, method, ruri, hdrs, body=""):
        lines = [f"{method} {ruri} SIP/2.0"] + [f"{k}: {v}" for k, v in hdrs]
        lines.append(f"Content-Length: {len(body.encode())}")
        return "\r\n".join(lines) + "\r\n\r\n" + body

    def reply(self, req, code, reason, extra=(), body="", to_tag=None):
        hs = [("Via", v) for v in hget(req, "via", True)]
        to = hget(req, "to")
        if to_tag and ";tag=" not in to:
            to += f";tag={to_tag}"
        hs += [("From", hget(req, "from")), ("To", to), ("Call-ID", hget(req, "call-id")),
               ("CSeq", hget(req, "cseq"))]
        for rr in hget(req, "record-route", True):
            hs.append(("Record-Route", rr))
        hs += list(extra)
        lines = [f"SIP/2.0 {code} {reason}"] + [f"{k}: {v}" for k, v in hs]
        lines.append(f"Content-Length: {len(body.encode())}")
        self.t.send("\r\n".join(lines) + "\r\n\r\n" + body)

    def sdp(self):
        ip = getattr(self.t, "lip", "127.0.0.1")
        return (f"v=0\r\no=lab 1 1 IN IP4 {ip}\r\ns=lab\r\nc=IN IP4 {ip}\r\nt=0 0\r\n"
                f"m=audio 40000 RTP/AVP 0 8 101\r\na=rtpmap:0 PCMU/8000\r\n"
                f"a=rtpmap:8 PCMA/8000\r\na=rtpmap:101 telephone-event/8000\r\na=sendrecv\r\n")

    def handle_request(self, req, user="lab", answer=False):
        meth = req["method"]
        if meth == "INVITE":
            if not answer:
                self.reply(req, 486, "Busy Here", to_tag=rnd())
                return
            tag = rnd()
            self.reply(req, 100, "Trying")
            self.reply(req, 180, "Ringing", to_tag=tag)
            self.reply(req, 200, "OK", extra=[("Contact", self.contact(user)),
                                              ("Content-Type", "application/sdp")],
                       body=self.sdp(), to_tag=tag)
            self.log.append({"event": "answered", "from": hget(req, "from"),
                             "ruri": req["first"].split(" ")[1]})
        elif meth in ("ACK",):
            return
        elif meth == "BYE":
            self.reply(req, 200, "OK")
            self.log.append({"event": "bye"})
        elif meth == "CANCEL":
            self.reply(req, 200, "OK")
        else:  # OPTIONS, NOTIFY, INFO, ...
            self.reply(req, 200, "OK")

    def wait_response(self, callid, cseq_method, timeout, user="lab", answer=False):
        deadline = time.time() + timeout
        while time.time() < deadline:
            raw = self.t.recv(max(deadline - time.time(), 0.05))
            if raw is None:
                return None
            if not raw.strip():
                continue
            m = parse(raw)
            if "method" in m:
                self.handle_request(m, user, answer)
                continue
            if hget(m, "call-id") != callid or not (hget(m, "cseq") or "").endswith(cseq_method):
                continue
            if m["code"] < 200:
                self.log.append({"prov": m["code"]})
                deadline = max(deadline, time.time() + 2)
                continue
            return m
        return None

    def transact(self, method, ruri, hdrs, body="", timeout=8, user="lab"):
        branch = "z9hG4bK" + rnd(12)
        full = [("Via", self.via(branch)), ("Max-Forwards", "70")] + hdrs
        self.t.send(self.build(method, ruri, full, body))
        cid = dict(hdrs)["Call-ID"]
        return branch, self.wait_response(cid, method, timeout, user)

    # ---------------------------------------------------------- REGISTER
    def register(self, user, domain, password, expires=300):
        cid, ftag = rnd(16) + "@lab", rnd()
        cseq = 1
        auth = None
        for _ in range(3):
            hs = [("From", f"<sip:{user}@{domain}>;tag={ftag}"), ("To", f"<sip:{user}@{domain}>"),
                  ("Call-ID", cid), ("CSeq", f"{cseq} REGISTER"), ("Contact", self.contact(user)),
                  ("Expires", str(expires)), ("User-Agent", "callauth-lab")]
            if auth:
                hs.append(("Authorization", auth))
            _, r = self.transact("REGISTER", f"sip:{domain}", hs, user=user)
            if r is None:
                return {"ok": False, "final": None, "why": "no response"}
            self.log.append({"register": r["code"]})
            if r["code"] == 401 and password is not None and auth is None:
                auth = digest(hget(r, "www-authenticate"), "REGISTER", f"sip:{domain}", user, password)
                cseq += 1
                continue
            return {"ok": r["code"] == 200, "final": r["code"], "reason": r["reason"]}
        return {"ok": False, "final": None}

    # ---------------------------------------------------------- INVITE
    def call(self, from_user, from_domain, to, auth_user=None, auth_pass=None, auth_realm=None,
             no_auth=False, bogus_auth=False, hold=1.0, to_domain=None):
        to_domain = to_domain or from_domain
        ruri = f"sip:{to}@{to_domain}"
        cid, ftag = rnd(16) + "@lab", rnd()
        cseq = 1
        body = self.sdp()
        auth_hdr = None
        if bogus_auth:
            auth_hdr = (f'Digest username="{auth_user or from_user}", realm="{auth_realm or from_domain}", '
                        f'nonce="{rnd(24)}", uri="{ruri}", response="{rnd(32)}", algorithm=MD5')
        res = {"ok": False, "final": None, "challenges": 0}
        for attempt in range(3):
            hs = [("From", f"<sip:{from_user}@{from_domain}>;tag={ftag}"), ("To", f"<{ruri}>"),
                  ("Call-ID", cid), ("CSeq", f"{cseq} INVITE"), ("Contact", self.contact(from_user)),
                  ("Content-Type", "application/sdp"), ("User-Agent", "callauth-lab")]
            if auth_hdr:
                hs.append(("Proxy-Authorization", auth_hdr))
            branch, r = self.transact("INVITE", ruri, hs, body, timeout=10, user=from_user)
            if r is None:
                res["why"] = "no final response"
                return res
            res["final"], res["reason"] = r["code"], r["reason"]
            res["x_lab_auth"] = hget(r, "x-lab-auth")
            res["x_lab_ctx"] = hget(r, "x-lab-ctx")
            if r["code"] >= 300:
                # ACK for a non-2xx: same branch, To with the reply's tag
                ack = [("Via", self.via(branch)), ("Max-Forwards", "70"),
                       ("From", f"<sip:{from_user}@{from_domain}>;tag={ftag}"), ("To", hget(r, "to")),
                       ("Call-ID", cid), ("CSeq", f"{cseq} ACK")]
                self.t.send(self.build("ACK", ruri, ack))
            if r["code"] == 407:
                res["challenges"] += 1
                if no_auth or auth_pass is None or attempt > 0 and not bogus_auth:
                    if attempt > 0:
                        res["why"] = "challenged again after credentials"
                    return res
                auth_hdr = digest(hget(r, "proxy-authenticate"), "INVITE", ruri,
                                  auth_user or from_user, auth_pass, realm_override=auth_realm)
                bogus_auth = False
                cseq += 1
                continue
            if 200 <= r["code"] < 300:
                res["ok"] = True
                self._ack_bye(r, from_user, from_domain, ftag, cid, cseq, hold)
            return res
        return res

    def _ack_bye(self, r, fu, fd, ftag, cid, cseq, hold):
        m = re.search(r"<([^>]+)>", hget(r, "contact") or "")
        target = m.group(1) if m else hget(r, "contact")
        routes = list(reversed([x.strip() for rr in hget(r, "record-route", True) for x in rr.split(",")]))
        base = [("From", f"<sip:{fu}@{fd}>;tag={ftag}"), ("To", hget(r, "to")), ("Call-ID", cid)]
        rh = [("Route", x) for x in routes]
        ack = [("Via", self.via("z9hG4bK" + rnd(12))), ("Max-Forwards", "70")] + rh + base + [
            ("CSeq", f"{cseq} ACK")]
        self.t.send(self.build("ACK", target, ack))
        end = time.time() + hold
        while time.time() < end:
            raw = self.t.recv(0.2)
            if raw and raw.strip():
                m2 = parse(raw)
                if "method" in m2:
                    self.handle_request(m2)
        bye = rh + base + [("CSeq", f"{cseq + 1} BYE")]
        _, br = self.transact("BYE", target, bye, timeout=4)
        self.log.append({"bye": br["code"] if br else None})

    def serve(self, seconds, user):
        end = time.time() + seconds
        while time.time() < end:
            raw = self.t.recv(min(1.0, max(end - time.time(), 0.05)))
            if raw and raw.strip():
                m = parse(raw)
                if "method" in m:
                    self.handle_request(m, user, answer=True)
                    print(json.dumps(self.log[-1]) if self.log else "", flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["register", "serve", "call", "options"])
    ap.add_argument("--proxy", required=True)
    ap.add_argument("--transport", default="udp", choices=["udp", "wss"])
    ap.add_argument("--ws-host", default="695sip.mycountrymobile.com:8080")
    ap.add_argument("--lport", type=int, default=0)
    ap.add_argument("--user")
    ap.add_argument("--domain")
    ap.add_argument("--password")
    ap.add_argument("--expires", type=int, default=300)
    ap.add_argument("--hold", type=float, default=1.0)
    ap.add_argument("--from-user")
    ap.add_argument("--from-domain")
    ap.add_argument("--to")
    ap.add_argument("--to-domain")
    ap.add_argument("--register-password")
    ap.add_argument("--register-user")
    ap.add_argument("--auth-user")
    ap.add_argument("--auth-pass")
    ap.add_argument("--auth-realm")
    ap.add_argument("--no-auth", action="store_true")
    ap.add_argument("--bogus-auth", action="store_true")
    a = ap.parse_args()

    log = []
    try:
        t = WSS(a.proxy, a.ws_host) if a.transport == "wss" else UDP(a.proxy, a.lport)
    except Exception as e:
        print(json.dumps({"ok": False, "final": None, "why": f"transport: {e}"}))
        return 1
    ua = UA(t, log)
    out = {}
    try:
        if a.cmd in ("register", "serve"):
            out = ua.register(a.user, a.domain, a.password, a.expires)
            if a.cmd == "serve" and out.get("ok"):
                print(json.dumps({"serving": a.user, **out}), flush=True)
                ua.serve(a.hold, a.user)
        elif a.cmd == "call":
            if a.register_password:
                reg = ua.register(a.register_user or a.from_user, a.from_domain, a.register_password)
                out["registered"] = reg.get("final")
                if not reg.get("ok"):
                    out.update({"ok": False, "final": None, "why": "register failed"})
                    raise SystemExit
            out.update(ua.call(a.from_user, a.from_domain, a.to, a.auth_user, a.auth_pass, a.auth_realm,
                               a.no_auth, a.bogus_auth, a.hold, a.to_domain))
        elif a.cmd == "options":
            cid = rnd(16) + "@probe"
            _, r = ua.transact("OPTIONS", f"sip:{a.proxy}", [
                ("From", f"<sip:probe@{a.from_domain or 'callauth-probe.mycountrymobile.com'}>;tag={rnd()}"), ("To", f"<sip:{a.proxy}>"),
                ("Call-ID", cid), ("CSeq", "1 OPTIONS")])
            out = {"ok": bool(r and r["code"] == 200), "final": r["code"] if r else None}
    except SystemExit:
        pass
    except Exception as e:
        out.update({"ok": False, "why": f"{type(e).__name__}: {e}"})
    out["steps"] = log
    print(json.dumps(out), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
