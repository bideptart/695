"""Shared by /opt/voicemail-process.py and /opt/call-transcribe.py on the switch box.

The switch records 48 kHz 16-bit wav (5.7 MB a minute). default-api parses JSON
bodies up to 5 MB, and the audio travels base64-encoded (x1.33), so any message
or recording longer than about 40 seconds came back "413 Payload Too Large" and
was never transcribed (seen 10 Sep 2026, d5a39615). Opus at 16 kHz mono 24 kb/s
is ~30x smaller with no loss the model can hear: a 15-minute recording is ~2.7 MB.

Falls back to the wav itself when ffmpeg is missing or fails, so a transcode
problem can only ever cost the size saving, never the transcript.
"""
import os
import subprocess
import tempfile


def compress_audio(wav_path, log=print, tag=""):
    """Return (bytes, mime) for the audio to send: Opus/Ogg when ffmpeg manages it,
    else the wav as it is."""
    fd, out = tempfile.mkstemp(suffix=".ogg", prefix="tx-")
    os.close(fd)
    try:
        subprocess.run(
            ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", wav_path,
             "-ac", "1", "-ar", "16000", "-c:a", "libopus", "-b:a", "24k", out],
            check=True, timeout=180, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        data = open(out, "rb").read()
        if len(data) > 100:
            return data, "audio/ogg"
        log(f"  {tag} transcode produced nothing usable; sending the wav")
    except Exception as e:  # missing ffmpeg, bad file, timeout: send what we have
        log(f"  {tag} transcode skipped ({str(e)[:120]}); sending the wav")
    finally:
        try:
            os.remove(out)
        except OSError:
            pass
    return open(wav_path, "rb").read(), "audio/wav"
