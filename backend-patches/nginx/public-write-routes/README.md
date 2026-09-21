# Edge block for the six unauthenticated write routes — REVIEWED, NOT APPLIED

**Nothing in this directory has been applied. nginx has not been reloaded.**
This is defence in depth *behind* the app-level guard in
`backend-patches/default-api/public-write-guard/`, not instead of it.

## Why the app guard comes first

If only the edge blocked these paths, anything that could reach `127.0.0.1:3000`
— any process on 181, any container on the docker bridge — would still write
unauthenticated. The app guard closes that. The edge block narrows the blast
radius to zero from the public internet even if default-api is rolled back.

## Where it goes

`/etc/nginx/conf.d/ucaas-lb.conf`, inside the
`server { server_name api2.mycountrymobile.com; ... }` block that begins at
line 164. Place it **above** `location /` (line 294), because nginx prefers the
longest matching prefix and a regex `location` beats a prefix one; putting it
after would change nothing.

The file already contains a working control for both mechanisms:

- line 291: `location ~* ^/api/(purchase-did|didw/order)/?$ { return 403; }`
- line 281: `location ~* ^/api-docs(/|$) { if ($apidocs_allowed = 0) { return 404; } ... }`

So this is the existing pattern, applied where it was not.

## The snippet

See `api2-public-write-routes.conf` in this directory. It returns 403 at the
edge for all six paths. They are all class (a) internal machine-to-machine with
**zero legitimate external callers** — the evidence is in the package README —
so the edge needs to allow nothing at all from outside for them.

Case-insensitive (`~*`) and tolerant of a trailing slash, for the same reason
the `purchase-did` rule is: `/API/Video/Save-Recording` would otherwise walk
straight past a case-sensitive rule.

## Order of operations

1. App guard applied and reloaded, in **report** mode. Watch a business day.
2. App guard flipped to `enforce`. Verify with the pair test in the package
   README.
3. **Only then** this edge block, `nginx -t`, then reload.

Doing 3 first would hide the evidence step 1 exists to collect: an edge 403
never reaches default-api, so `would-refuse` would never be logged and a
legitimate caller nobody knows about would fail silently.

## Test and rollback

```
nginx -t                      # must pass before any reload
systemctl reload nginx        # a deploy step; needs the owner's approval
```

Rollback is removing the `include` line (or the block) and reloading. Keep a
dated copy of `ucaas-lb.conf` first.

### Verify, with its control

- `curl -s -o /dev/null -w '%{http_code}' -X POST https://api2.mycountrymobile.com/api/video/save-recording -d '{}'`
  → expect **403**, served by nginx, with nothing in default-api's request log.
- **Control, same shape, must still work:**
  `curl -s -o /dev/null -w '%{http_code}' -X POST https://api2.mycountrymobile.com/api/v1/meeting/validate -d '{}'`
  → must **not** be 403 from nginx. If it is, the regex is too broad.
- **Control that the block is the reason:** the internal call from 181 to
  `http://127.0.0.1:3000/api/video/save-recording` with the Bearer secret still
  returns 200, because it never passes through nginx.
