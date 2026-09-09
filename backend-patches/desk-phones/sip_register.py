#!/usr/bin/env python3
"""Register (or unregister) a SIP user over UDP with digest auth, the way a
desk phone does. Used to prove the switch accepts a phone's OWN password.
  sip_register.py <host> <port> <user> <realm> <password> <expires> [user-agent]
Prints the final status line. Exit 0 on 200 OK."""
import hashlib, random, socket, sys, re

host, port, user, realm, password, expires = sys.argv[1], int(sys.argv[2]), sys.argv[3], sys.argv[4], sys.argv[5], sys.argv[6]
ua = sys.argv[7] if len(sys.argv) > 7 else "Yealink SIP-T46U 108.86.0.45"
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.settimeout(6)
s.connect((host, port)); lip, lport = s.getsockname()
callid = f"reg{random.randint(100000,999999)}@{lip}"
tag = f"t{random.randint(1000,9999)}"

def build(cseq, auth=None):
    h = [f"REGISTER sip:{realm} SIP/2.0",
         f"Via: SIP/2.0/UDP {lip}:{lport};branch=z9hG4bK{random.randint(100000,999999)};rport",
         f"From: <sip:{user}@{realm}>;tag={tag}",
         f"To: <sip:{user}@{realm}>",
         f"Call-ID: {callid}",
         f"CSeq: {cseq} REGISTER",
         f"Contact: <sip:{user}@{lip}:{lport}>",
         f"User-Agent: {ua}",
         "Max-Forwards: 70",
         f"Expires: {expires}"]
    if auth: h.append(auth)
    h.append("Content-Length: 0")
    return ("\r\n".join(h) + "\r\n\r\n").encode()

def send(msg):
    s.send(msg)
    data = s.recv(8192).decode(errors="replace")
    while data.startswith("SIP/2.0 100"):
        data = s.recv(8192).decode(errors="replace")
    return data

r1 = send(build(1))
status1 = r1.split("\r\n")[0]
if not status1.startswith("SIP/2.0 401"):
    print("unexpected first reply:", status1); sys.exit(2)
m = re.search(r'WWW-Authenticate:\s*Digest\s+(.*)', r1, re.I)
params = dict(re.findall(r'(\w+)="?([^",]+)"?', m.group(1)))
nonce, drealm = params["nonce"], params.get("realm", realm)
qop = params.get("qop")
uri = f"sip:{realm}"
ha1 = hashlib.md5(f"{user}:{drealm}:{password}".encode()).hexdigest()
ha2 = hashlib.md5(f"REGISTER:{uri}".encode()).hexdigest()
if qop:
    nc, cnonce = "00000001", "%08x" % random.randint(0, 0xFFFFFFFF)
    resp = hashlib.md5(f"{ha1}:{nonce}:{nc}:{cnonce}:auth:{ha2}".encode()).hexdigest()
    auth = (f'Authorization: Digest username="{user}", realm="{drealm}", nonce="{nonce}", uri="{uri}", '
            f'response="{resp}", algorithm=MD5, qop=auth, nc={nc}, cnonce="{cnonce}"')
else:
    resp = hashlib.md5(f"{ha1}:{nonce}:{ha2}".encode()).hexdigest()
    auth = f'Authorization: Digest username="{user}", realm="{drealm}", nonce="{nonce}", uri="{uri}", response="{resp}", algorithm=MD5'
r2 = send(build(2, auth))
status2 = r2.split("\r\n")[0]
print(status2)
sys.exit(0 if status2.startswith("SIP/2.0 200") else 1)
