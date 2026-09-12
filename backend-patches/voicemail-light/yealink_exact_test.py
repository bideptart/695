#!/usr/bin/env python3
"""Dial *97 with byte-for-byte the offer the T46U makes.

Taken from the live call at 07:34:51 on 11 Sep: G722 first, four crypto
suites, and the crypto keys inside a plain RTP/AVP line.
"""
import sys, time
sys.path.insert(0, "../deskua")
import ua
ua.PROXY = ("104.194.8.181", 5060)
from ua import Phone, pump

YEALINK_SDP = (
    "v=0\r\no=- 20000 20000 IN IP4 %s\r\ns=SDP data\r\nc=IN IP4 %s\r\nt=0 0\r\n"
    "m=audio %d RTP/AVP 9 0 8 18 101\r\n"
    "a=rtpmap:9 G722/8000\r\n"
    "a=rtpmap:0 PCMU/8000\r\n"
    "a=rtpmap:8 PCMA/8000\r\n"
    "a=rtpmap:18 G729/8000\r\n"
    "a=fmtp:18 annexb=no\r\n"
    "a=rtpmap:101 telephone-event/8000\r\n"
    "a=fmtp:101 0-15\r\n"
    "a=ptime:20\r\n"
    "a=crypto:1 AES_256_CM_HMAC_SHA1_80 inline:+YLG3iGgnnZgvnPFbVM5cqrcjdeQYavvd/i3hdeMxvO9rtEV8AVNO6Ye4S28Hg==\r\n"
    "a=crypto:2 AES_256_CM_HMAC_SHA1_32 inline:Ein2PjkgfCYldRoEl2AGBGY6UnIW1X5DS6c8xllKLfkkJQassgO2zmSTXi9XHA==\r\n"
    "a=crypto:3 AES_CM_128_HMAC_SHA1_80 inline:NOfIb2hKVbDiRzpozmkqTbgjeE8MzMDEYQbzJWwg\r\n"
    "a=crypto:4 AES_CM_128_HMAC_SHA1_32 inline:QZ9QwTwNh+roZdXn5m8ZYLqep/BlkMYd7dM0R+uU\r\n"
    "a=%s\r\n")

target = sys.argv[1] if len(sys.argv) > 1 else "*97"
p = Phone("T46U", "2002_p1", "RUNKaXrrTHPZWWkMUU43hH8Z",
          "1785851118409.mycountrymobile.com", "134.119.214.215", 5092,
          ua="Yealink SIP-T46U 108.86.0.90")
p.sdp = lambda direction="sendrecv": YEALINK_SDP % (p.ip, p.ip, p.rtp_port, direction)
p.register(); pump([p], 4)
d = p.call(target)
p.log("dialling %s exactly as the T46U does" % target)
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
