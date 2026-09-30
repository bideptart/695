#!/usr/bin/env python3
"""Offer SRTP the way the standard asks for it - RTP/SAVP - and see whether
the switch answers with real media.

The phones are currently set to "SRTP optional", which puts the crypto keys in
a plain RTP/AVP line. The switch accepts that offer and then answers
"m=audio 0", media off, so the handset hangs up at once.
"""
import sys, time
sys.path.insert(0, "../deskua")
import ua
ua.PROXY = ("104.194.8.181", 5060)
from ua import Phone, pump

SAVP_SDP = (
    "v=0\r\no=- 20000 20000 IN IP4 %s\r\ns=SDP data\r\nc=IN IP4 %s\r\nt=0 0\r\n"
    "m=audio %d RTP/SAVP 9 0 8 18 101\r\n"
    "a=rtpmap:9 G722/8000\r\na=rtpmap:0 PCMU/8000\r\na=rtpmap:8 PCMA/8000\r\n"
    "a=rtpmap:18 G729/8000\r\na=fmtp:18 annexb=no\r\n"
    "a=rtpmap:101 telephone-event/8000\r\na=fmtp:101 0-15\r\na=ptime:20\r\n"
    "a=crypto:1 AES_256_CM_HMAC_SHA1_80 inline:+YLG3iGgnnZgvnPFbVM5cqrcjdeQYavvd/i3hdeMxvO9rtEV8AVNO6Ye4S28Hg==\r\n"
    "a=crypto:3 AES_CM_128_HMAC_SHA1_80 inline:NOfIb2hKVbDiRzpozmkqTbgjeE8MzMDEYQbzJWwg\r\n"
    "a=%s\r\n")

target = sys.argv[1] if len(sys.argv) > 1 else "*97"
p = Phone("T46U-savp", "2002_p1", "RUNKaXrrTHPZWWkMUU43hH8Z",
          "1785851118409.mycountrymobile.com", "134.119.214.215", 5093,
          ua="Yealink SIP-T46U 108.86.0.90")
p.sdp = lambda direction="sendrecv": SAVP_SDP % (p.ip, p.ip, p.rtp_port, direction)
p.register(); pump([p], 4)
d = p.call(target)
p.log("dialling %s with a proper RTP/SAVP offer" % target)
start = None
for _ in range(25):
    pump([p], 1)
    if d.state == "confirmed" and start is None:
        start = time.time()
    if d.state == "ended":
        break
p.log("state=%s, up for %.1fs" % (d.state, (time.time() - start) if start else 0))
try:
    p.bye(d); pump([p], 1)
except Exception: pass
