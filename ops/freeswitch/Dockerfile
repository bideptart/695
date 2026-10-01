# FreeSWITCH for MyCountryMobile.
#
# There was no Dockerfile before this. The container ran the stock public image
# safarov/freeswitch, and two things were added BY HAND to the running
# container - so recreating it silently lost both:
#
#   mod_audio_stream.so   live transcription stops, with no error
#   the CA certificate store   /etc/ssl/certs does not exist in the stock image
#
# This file makes both part of the image, so a rebuild can no longer drop them.
FROM safarov/freeswitch:latest

# The stock image ships no CA store at all, so anything doing HTTPS inside the
# container cannot verify a certificate.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && update-ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# Not in the stock image. Kept on the host at /opt/freeswitch-mods/ and copied
# in at build time. Without it live transcripts come back empty.
COPY mod_audio_stream.so /usr/lib/freeswitch/mod/mod_audio_stream.so

# Proves at build time that both made it in, rather than finding out on a live
# call that transcription is dead.
RUN test -s /usr/lib/freeswitch/mod/mod_audio_stream.so \
 && test -s /etc/ssl/certs/ca-certificates.crt \
 && echo "mod_audio_stream and CA store present"
