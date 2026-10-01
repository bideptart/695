# esl-manager — snapshot of the deployed bundle

`index.js` is `/opt/esl-manager/lib/index.js` from **104.194.8.181** (`reliablesite`), copied read-only
on **21 September 2026**. On the server: 215,054 bytes, modified 15 Sep 16:41.
md5 `b32471afe45c1d8a20d3d6c269627cc8`.

Patches in this folder edit that minified bundle by anchor string, so they can only be written and
tested against the real thing. Until this snapshot existed there was no copy of it on 215 at all.
`patch_park_lots.py` records `fe0d45b1…` as the bundle it validated on 14 Sep — the live one has moved
on since, which is exactly why a snapshot has to be dated and re-taken, never trusted.

Checked before committing: no literal credentials in it (pattern search, counts only). **Re-fetch
before relying on it** — compare the md5 first.
