#!/usr/bin/env python3
"""Sit on a handset's mailbox subscription and print every NOTIFY it receives.

This is the phone's half of the message waiting light. It registers, asks to
be told about its own mailbox exactly as a desk phone does, then stays on the
line answering every NOTIFY and printing the body - which is where the count
lives, and which was empty on this platform until today.

  mwi_watch.py <user> <password> <realm> <local-ip> <local-port> [seconds]
"""
import hashlib, os, random, re, select, socket, sys, time

user, password, realm = sys.argv[1], sys.argv[2], sys.argv[3]
ip, port = sys.argv[4], int(sys.argv[5])
seconds = float(sys.argv[6]) if len(sys.argv) > 6 else 120.0
# 17 Sep 2026: this used to default to 142.93.121.121, which is the PBX box and not a
# unified target. There is no safe default proxy any more - name it.
proxy_host = os.environ.get("MCM_SIP_PROXY", "")
if not proxy_host:
    sys.exit("set MCM_SIP_PROXY to the SIP proxy host - 142.93.121.121 is the PBX box, not a unified target")
PROXY = (proxy_host, 5060)

sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
sock.bind(("0.0.0.0", port))
tag = "t%x" % random.getrandbits(32)


def out(text):
    print("%s %s" % (time.strftime("%H:%M:%S"), text), flush=True)


def digest(method, uri, challenge):
    p = dict(re.findall(r'(\w+)="?([^",]+)"?', challenge))
    r_realm, nonce = p.get("realm", realm), p["nonce"]
    ha1 = hashlib.md5(("%s:%s:%s" % (user, r_realm, password)).encode()).hexdigest()
    ha2 = hashlib.md5(("%s:%s" % (method, uri)).encode()).hexdigest()
    if p.get("qop"):
        nc, cn = "00000001", "%08x" % random.getrandbits(32)
        rs = hashlib.md5(("%s:%s:%s:%s:auth:%s" % (ha1, nonce, nc, cn, ha2)).encode()).hexdigest()
        return ('Digest username="%s", realm="%s", nonce="%s", uri="%s", response="%s", '
                'algorithm=MD5, qop=auth, nc=%s, cnonce="%s"' % (user, r_realm, nonce, uri, rs, nc, cn))
    rs = hashlib.md5(("%s:%s:%s" % (ha1, nonce, ha2)).encode()).hexdigest()
    return ('Digest username="%s", realm="%s", nonce="%s", uri="%s", response="%s", algorithm=MD5'
            % (user, r_realm, nonce, uri, rs))


def send(lines, body=""):
    sock.sendto(("\r\n".join(lines + ["Content-Length: %d" % len(body)]) + "\r\n\r\n" + body).encode(), PROXY)


def recv(timeout=3.0):
    if select.select([sock], [], [], timeout)[0]:
        return sock.recv(16384).decode(errors="replace")
    return ""


def register(cseq, auth=None):
    h = ["REGISTER sip:%s SIP/2.0" % realm,
         "Via: SIP/2.0/UDP %s:%d;branch=z9hG4bK%x;rport" % (ip, port, random.getrandbits(48)),
         "From: <sip:%s@%s>;tag=%s" % (user, realm, tag),
         "To: <sip:%s@%s>" % (user, realm),
         "Call-ID: reg%x@%s" % (random.getrandbits(32), ip), "CSeq: %d REGISTER" % cseq,
         "Contact: <sip:%s@%s:%d>" % (user, ip, port),
         "User-Agent: Yealink SIP-T46U 108.86.0.45", "Max-Forwards: 70", "Expires: 300"]
    if auth:
        h.append("Authorization: %s" % auth)
    send(h)
    r = recv()
    while r.startswith("SIP/2.0 100"):
        r = recv()
    return r


r = register(1)
ch = re.search(r"WWW-Authenticate:\s*Digest\s+(.*)", r, re.I)
if ch:
    r = register(2, digest("REGISTER", "sip:%s" % realm, ch.group(1)))
out("register: " + r.split("\r\n")[0])

sub_callid = "mwi%x@%s" % (random.getrandbits(32), ip)


def subscribe(cseq, auth=None):
    h = ["SUBSCRIBE sip:%s@%s SIP/2.0" % (user, realm),
         "Via: SIP/2.0/UDP %s:%d;branch=z9hG4bK%x;rport" % (ip, port, random.getrandbits(48)),
         "From: <sip:%s@%s>;tag=%s" % (user, realm, tag),
         "To: <sip:%s@%s>" % (user, realm),
         "Call-ID: %s" % sub_callid, "CSeq: %d SUBSCRIBE" % cseq,
         "Contact: <sip:%s@%s:%d>" % (user, ip, port),
         "Event: message-summary", "Accept: application/simple-message-summary",
         "User-Agent: Yealink SIP-T46U 108.86.0.45", "Max-Forwards: 70", "Expires: 3600"]
    if auth:
        h.append(auth)
    send(h)
    r = recv()
    while r.startswith("SIP/2.0 100"):
        r = recv()
    return r


r = subscribe(1)
ch = re.search(r"(Proxy|WWW)-Authenticate:\s*Digest\s+(.*)", r, re.I)
if ch:
    header = "Proxy-Authorization" if ch.group(1).lower() == "proxy" else "Authorization"
    r = subscribe(2, "%s: %s" % (header, digest("SUBSCRIBE", "sip:%s@%s" % (user, realm), ch.group(2))))
out("subscribe: " + r.split("\r\n")[0])

out("listening %gs for NOTIFY..." % seconds)
end = time.time() + seconds
lit = False
while time.time() < end:
    msg = recv(1.0)
    if not msg or not msg.startswith("NOTIFY"):
        continue
    head, _, body = msg.partition("\r\n\r\n")
    # answer it, or the switch retries and eventually drops the subscription
    # every Via, in order: a NOTIFY relayed by the proxy carries two, and a
    # reply that keeps only the first cannot find its way back - which looks
    # exactly like the switch sending the same NOTIFY six times.
    # rstrip the carriage return: SIP lines end "\r\n", and $ in multiline mode
    # matches before the \n only, so a captured header keeps a trailing \r. Join
    # those with "\r\n" and every line ends "\r\r\n", which no stack will parse -
    # the switch then sees no reply and retransmits, six or eight times.
    grab = lambda pat: [m.rstrip("\r") for m in re.findall(pat, head, re.M)]
    vias = grab(r"^Via:.*$")
    frm = grab(r"^From:.*$")[0]
    to = grab(r"^To:.*$")[0]
    cid = grab(r"^Call-ID:.*$")[0]
    cseq = grab(r"^CSeq:.*$")[0]
    if ";tag=" not in to:
        to += ";tag=%s" % tag
    send(["SIP/2.0 200 OK"] + vias + [frm, to, cid, cseq])
    waiting = re.search(r"^Messages-Waiting:\s*(\S+)", body, re.M | re.I)
    voice = re.search(r"^Voice-Message:\s*(.+)$", body, re.M | re.I)
    if not body.strip():
        out("NOTIFY with an EMPTY body - the phone learns nothing, lamp stays dark")
        continue
    lit = lit or (waiting and waiting.group(1).lower() == "yes")
    out("NOTIFY  Messages-Waiting=%s  Voice-Message=%s"
        % (waiting.group(1) if waiting else "?", voice.group(1).strip() if voice else "?"))
    for l in body.strip().splitlines():
        out("   | " + l)
out("lamp was lit at least once: %s" % ("YES" if lit else "no"))
