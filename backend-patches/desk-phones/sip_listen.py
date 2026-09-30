#!/usr/bin/env python3
"""Register as a desk phone, then sit and report any INVITE the switch sends
to this contact for N seconds (answering nothing). Proves a call path reaches
the handset leg without needing a real phone.
  sip_listen.py <host> <port> <user> <realm> <password> <seconds> [ua]"""
import hashlib, random, socket, sys, re, time

host, port, user, realm, password, seconds = sys.argv[1], int(sys.argv[2]), sys.argv[3], sys.argv[4], sys.argv[5], int(sys.argv[6])
ua = sys.argv[7] if len(sys.argv) > 7 else "Yealink SIP-T46U 108.86.0.45"
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.settimeout(2)
s.connect((host, port)); lip, lport = s.getsockname()
callid = f"reg{random.randint(100000,999999)}@{lip}"; tag = f"t{random.randint(1000,9999)}"

def build(cseq, expires, auth=None):
    h = [f"REGISTER sip:{realm} SIP/2.0",
         f"Via: SIP/2.0/UDP {lip}:{lport};branch=z9hG4bK{random.randint(100000,999999)};rport",
         f"From: <sip:{user}@{realm}>;tag={tag}", f"To: <sip:{user}@{realm}>",
         f"Call-ID: {callid}", f"CSeq: {cseq} REGISTER",
         f"Contact: <sip:{user}@{lip}:{lport}>", f"User-Agent: {ua}",
         "Max-Forwards: 70", f"Expires: {expires}"]
    if auth: h.append(auth)
    h.append("Content-Length: 0")
    return ("\r\n".join(h) + "\r\n\r\n").encode()

def register(expires, cseq_base):
    s.send(build(cseq_base, expires))
    r = s.recv(8192).decode(errors="replace")
    m = re.search(r'WWW-Authenticate:\s*Digest\s+(.*)', r, re.I)
    p = dict(re.findall(r'(\w+)="?([^",]+)"?', m.group(1)))
    uri = f"sip:{realm}"
    ha1 = hashlib.md5(f"{user}:{p.get('realm', realm)}:{password}".encode()).hexdigest()
    ha2 = hashlib.md5(f"REGISTER:{uri}".encode()).hexdigest()
    nc, cn = "00000001", "%08x" % random.randint(0, 0xFFFFFFFF)
    resp = hashlib.md5(f"{ha1}:{p['nonce']}:{nc}:{cn}:auth:{ha2}".encode()).hexdigest()
    auth = (f'Authorization: Digest username="{user}", realm="{p.get("realm", realm)}", nonce="{p["nonce"]}", '
            f'uri="{uri}", response="{resp}", algorithm=MD5, qop=auth, nc={nc}, cnonce="{cn}"')
    s.send(build(cseq_base + 1, expires, auth))
    r2 = s.recv(8192).decode(errors="replace")
    return r2.split("\r\n")[0]

print("register:", register(seconds + 30, 1), flush=True)
deadline = time.time() + seconds
invites = 0
while time.time() < deadline:
    try:
        data, addr = s.recvfrom(8192)
    except socket.timeout:
        continue
    text = data.decode(errors="replace")
    first = text.split("\r\n")[0]
    if first.startswith("INVITE"):
        invites += 1
        hdrs = {k.lower(): v for k, v in re.findall(r'^([A-Za-z\-]+):\s*(.*)$', text, re.M)}
        print(f"INVITE #{invites} from {hdrs.get('from','?')[:60]} | X-ForwardType={hdrs.get('x-forwardtype','-')} X-ForwardValue={hdrs.get('x-forwardvalue','-')[:40]}", flush=True)
        # decline politely so the queue moves on
        via = hdrs.get("via", ""); to = hdrs.get("to", ""); frm = hdrs.get("from", ""); cid = hdrs.get("call-id", ""); cseq = hdrs.get("cseq", "")
        reply = f"SIP/2.0 486 Busy Here\r\nVia: {via}\r\nTo: {to};tag=x{random.randint(1000,9999)}\r\nFrom: {frm}\r\nCall-ID: {cid}\r\nCSeq: {cseq}\r\nContent-Length: 0\r\n\r\n"
        s.sendto(reply.encode(), addr)
    elif first.startswith("OPTIONS"):
        pass
print("unregister:", register(0, 10), flush=True)
print("invites seen:", invites)
