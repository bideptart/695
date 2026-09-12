#!/usr/bin/env python3
"""Leave a voicemail with real audio in it.

The earlier test caller sent no RTP at all, so every "message" it left was a
44-byte wav with nothing in it - the recorder had nothing to record. That is
enough to prove the light works and not enough to prove a person can hear
anything. This one plays a real file down the call, so the message that lands
on disk has sound in it.

  vm_leave.py <extension> [seconds-of-audio]
"""
import audioop, socket, struct, sys, threading, time, wave

sys.path.insert(0, "../deskua")
from ua import Phone, pump

REALM = "1785851118409.mycountrymobile.com"
MY_IP = "134.119.214.215"
AUDIO = "/tmp/greet.wav"

target = sys.argv[1] if len(sys.argv) > 1 else "1000"
want_seconds = float(sys.argv[2]) if len(sys.argv) > 2 else 12.0


def mulaw_frames(path, seconds):
    """The file as 20ms G.711 mu-law packets, repeated to fill the time."""
    with wave.open(path) as w:
        assert w.getnchannels() == 1 and w.getframerate() == 8000 and w.getsampwidth() == 2
        pcm = w.readframes(w.getnframes())
    ulaw = audioop.lin2ulaw(pcm, 2)
    need = int(seconds * 8000)
    while len(ulaw) < need:
        ulaw += ulaw
    ulaw = ulaw[:need]
    return [ulaw[i:i + 160] for i in range(0, len(ulaw), 160)]


def stream(sock, dest, frames, stop):
    """One 160-sample packet every 20ms, which is what a phone sends."""
    seq, ts, ssrc = 0, 0, 0x4D434D01
    start = time.time()
    for i, payload in enumerate(frames):
        if stop.is_set():
            return
        header = struct.pack("!BBHII", 0x80, 0, seq & 0xFFFF, ts & 0xFFFFFFFF, ssrc)
        try:
            sock.sendto(header + payload, dest)
        except Exception:
            return
        seq, ts = seq + 1, ts + 160
        target_time = start + (i + 1) * 0.02
        delay = target_time - time.time()
        if delay > 0:
            time.sleep(delay)


p = Phone("caller", "2002_p1", "RUNKaXrrTHPZWWkMUU43hH8Z", REALM, MY_IP, 5062)

# The harness does not keep the far end's media address, and this is the one
# script that needs it. Watch every message go past and remember the last SDP.
p.last_sdp = ""
_handle = p.handle


def remember(text):
    if "m=audio" in text:
        p.last_sdp = text.partition("\r\n\r\n")[2]
    return _handle(text)


p.handle = remember
p.register()
pump([p], 3)
d = p.call(target)
p.log("calling %s" % target)

answered = None
end = time.time() + 45
while time.time() < end:
    pump([p], 1)
    if d.state == "confirmed" and answered is None:
        answered = time.time()
        p.log("answered; voicemail is recording")
        break
if answered is None:
    p.log("never answered")
    sys.exit(1)

# Where the far end wants the audio. The harness keeps the last message it saw.
import re
sdp = p.last_sdp
conn = re.search(r"c=IN IP4 ([0-9.]+)", sdp or "")
port = re.search(r"m=audio (\d+)", sdp or "")
if not conn or not port:
    p.log("no media address in the answer; cannot send audio")
    sys.exit(2)
dest = (conn.group(1), int(port.group(1)))
p.log("sending audio to %s:%d" % dest)

sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
sock.bind(("0.0.0.0", p.rtp_port))
stop = threading.Event()
t = threading.Thread(target=stream, args=(sock, dest, mulaw_frames(AUDIO, want_seconds), stop))
t.start()
t.join(want_seconds + 5)
stop.set()
p.log("audio finished")
pump([p], 1)
p.bye(d)
pump([p], 2)
p.log("hung up")
