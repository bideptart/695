#!/usr/bin/env python3
"""Call the way a Yealink set to "SRTP optional" calls: crypto keys offered
inside a plain RTP/AVP media line.

That combination is what RFC 3711 does not allow, and FreeSWITCH answers it
"488 Not Acceptable Here" unless it is told to permit it. Every desk phone
vendor's "optional" setting produces exactly this offer, so this one script
stands in for all of them.
"""
import sys, time
sys.path.insert(0, "../deskua")
import ua
from ua import Phone, pump

REALM = "1785851118409.mycountrymobile.com"
MY_IP = "134.119.214.215"

CRYPTO_SDP = (
    "v=0\r\no=- %d %d IN IP4 %s\r\ns=SDP data\r\nc=IN IP4 %s\r\nt=0 0\r\n"
    "m=audio %d RTP/AVP 0 8 101\r\n"                     # plain profile...
    "a=rtpmap:0 PCMU/8000\r\na=rtpmap:8 PCMA/8000\r\n"
    "a=rtpmap:101 telephone-event/8000\r\na=fmtp:101 0-15\r\na=ptime:20\r\n"
    "a=crypto:3 AES_CM_128_HMAC_SHA1_80 inline:lwLmtvkJqvaCfy4GOxPLur7SDpnJnqFyDmxRlvGR\r\n"
    "a=crypto:4 AES_CM_128_HMAC_SHA1_32 inline:rDN0TfhynVlka+mnVCQI8e1tntRfR4+gZluJ8oX+\r\n"
    "a=%s\r\n"                                            # ...with crypto keys
)

target = sys.argv[1] if len(sys.argv) > 1 else "1000"
p = Phone("yealink", "2002_p1", "RUNKaXrrTHPZWWkMUU43hH8Z", REALM, MY_IP, 5068)
p.sdp = lambda direction="sendrecv": CRYPTO_SDP % (
    int(time.time()), int(time.time()), MY_IP, MY_IP, p.rtp_port, direction)

p.register()
pump([p], 3)
d = p.call(target)
p.log("calling %s with crypto keys in a plain RTP offer" % target)
for _ in range(8):
    pump([p], 1)
    if d.state in ("early", "confirmed", "ended"):
        break
p.log("result: state=%s" % d.state)
if d.state == "ended":
    print("\n--> REFUSED. This is what the desk phone hits.")
else:
    print("\n--> ACCEPTED. The switch takes crypto in a plain RTP offer.")
try:
    p.bye(d)
    pump([p], 1)
except Exception:
    pass
