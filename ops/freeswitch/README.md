# FreeSWITCH: how it is actually built and run

Read from the live container on **104.131.68.96** on 29 September 2026. The same
shape runs on 695 (45.58.113.194) and Acepeak (206.221.176.179).

## The short answer to "where is the Dockerfile"

**There wasn't one.** The container runs the stock public image
`safarov/freeswitch:latest` — pulled, never built here. There was no
Dockerfile and no compose file. The files in this folder are the first ones,
written from `docker inspect` of the running container.

## How it runs today

```
docker run -d --name mcm-freeswitch \
  --restart unless-stopped \
  --network host \
  -v /etc/freeswitch:/etc/freeswitch \
  -v /opt/call-recordings:/opt/call-recordings \
  safarov/freeswitch
```

That is the whole thing: stock image, host networking, two bind mounts, no
custom environment variables, not privileged, entrypoint `/docker-entrypoint.sh`
from the image.

## The trap that matters most

**Two things were added by hand to the running container and are NOT in the
stock image.** Recreating the container loses both, silently:

| What | Where it is now | If lost |
|---|---|---|
| `mod_audio_stream.so` | inside the container, backed up on the host at `/opt/freeswitch-mods/` | live transcripts come back **empty**, with no error |
| CA certificate store | inside the container (122 certs) | nothing inside can verify an HTTPS certificate |

Proven by running the stock image: neither file exists in it. It is the only
non-stock module — the rest of the module directory matches the image exactly.

The `Dockerfile` here folds both into the image so a rebuild can no longer drop
them, and fails the build if either is missing.

## Changing FreeSWITCH configuration — no rebuild needed

`/etc/freeswitch` is bind-mounted from the host. Edit it on the host, then:

```
docker exec mcm-freeswitch fs_cli -x "reloadxml"
# a dialplan or directory change usually needs nothing more; for sofia:
docker exec mcm-freeswitch fs_cli -x "sofia profile internal rescan"
```

Most day-to-day changes need no restart at all, and certainly no rebuild.

## Changing the image itself — rebuild

Only when you need a different FreeSWITCH build or another module.

```
cd ops/freeswitch
cp /opt/freeswitch-mods/mod_audio_stream.so .    # build context needs it
docker compose build
```

Then, in a quiet moment, because this drops every call in progress:

```
docker compose up -d
```

`restart: unless-stopped` brings it back on reboot, matching the live policy.

## After ANY rebuild or recreate, check these three

A green container is not proof. On 181 this exact module went missing after a
recreate and nobody noticed until transcripts were empty.

```
docker exec mcm-freeswitch fs_cli -x "module_exists mod_audio_stream"   # true
docker exec mcm-freeswitch test -s /etc/ssl/certs/ca-certificates.crt   # exit 0
docker exec mcm-freeswitch fs_cli -x "sofia status"                     # 3 profiles RUNNING
```

Then make a real call. The switch answering `status` does not mean it is
routing.

## Ports, for reference

Host networking, so these are the host's own ports:

| Port | What |
|---|---|
| 5060 | **Kamailio**, not FreeSWITCH |
| 4066 | sofia profile `inbound` |
| 5066 | sofia profile `internal` |
| 5080 | sofia profile `external-carrier` |
| 16384-32768 | RTP |

LiveKit SIP sits on 6060 precisely because Kamailio holds 5060.

## What is NOT in here

Recordings go to `/opt/call-recordings` on the host and are uploaded to Wasabi
by **media-api**, not by FreeSWITCH. `mod_http_cache` is not loaded and
`mod_xml_cdr` has no `url`, so FreeSWITCH itself posts nothing outward.
