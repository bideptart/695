# Unified Jitsi recording service

The Unified meeting client requests Jitsi file recordings. The Meet2 deployment
therefore needs a Jibri recorder in `JibriBrewery` plus a finalizer that sends
the completed MP4 to the existing company-scoped media storage and records its
metadata in video-api.

Live deployment on `104.194.8.181`:

- Jibri config: `/etc/jitsi/jibri/jibri.conf`
- Completed-recording hook: `/usr/local/sbin/mcm-finalize-jibri-recording`
- Temporary recordings: `/srv/jibri/recordings`
- Upload credential: `/etc/jitsi/jibri/upload.env` (generated from the live
  default-api internal secret; never commit its value)
- Control MUC: `JibriBrewery@internal.auth.meet2.mycountrymobile.com`

The finalizer extracts the application meeting ID from Jibri's `meeting_url`,
requests a signed `video_recording` upload URL from default-api, uploads the MP4,
and calls video-api's existing `meeting/save-recording` endpoint. That final
metadata call is what makes the file appear on `/video/recordings/*`.

The template deliberately contains password placeholders. Generate separate
random passwords for the `jibri@auth.meet2.mycountrymobile.com` and
`recorder@recorder.meet2.mycountrymobile.com` Prosody accounts during deployment.

