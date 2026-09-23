# Recording control deployment

This helper is the authenticated bridge between the Phone UI and FreeSWITCH
for recording status, manual recording, and idempotent browser-leg cleanup.

## Source and runtime

- Reviewed source: `backend-patches/switch-live/opt/recording-control/recording_control.py`
- Runtime host: server 181 (`104.194.8.181`)
- Runtime file: `/opt/recording-control/recording_control.py`
- PM2 process: `recording-control`
- Listener: `127.0.0.1:9100`

## Release procedure

1. Run the normal test from the repository root:

   ```sh
   PYTHONDONTWRITEBYTECODE=1 python3 backend-patches/switch-live/opt/recording-control/tests/test_recording_control.py -v
   ```

2. Record the live file hash and process status. Copy the live file to a dated
   root-owned backup beside it.
3. Copy the reviewed source to a temporary file on server 181, run
   `python3 -m py_compile` on that temporary file, then atomically install it at
   the runtime path.
4. Restart only `recording-control` with PM2.
5. Confirm the PM2 process is online and a request without a bearer token still
   returns HTTP 401. During an authorized live call, verify status, locked
   automatic recording, manual start/stop when policy allows it, and hangup.

## Rollback

Atomically restore the dated backup over `/opt/recording-control/recording_control.py`,
restart only `recording-control`, and repeat the PM2 plus HTTP checks. Keep the
backup path and before/after hashes in the release record.
