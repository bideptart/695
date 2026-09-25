# socket-auth-verify — portal sockets rejected with 401 (applied live 2026-09-25)

Host: 104.131.68.96 (`mcm-backend-new`). Applied directly on the host; recorded here after the fact.

## Fault
Portal sockets (`wss://socket2.mycountrymobile.com`) failed with 401 "Authentication error".
socket-api's 09:06 UTC build verifies each handshake token by calling
`${MAIN_API_URL}/socket-verify` on default-api. Two faults stacked:

1. `socket-api/.env` had `MAIN_API_URL=http://127.0.0.1:3000` (no `/api`), so every call hit
   `/socket-verify` -> Express 404 HTML -> logged as `Main server: undefined`. Same for
   `user/list/chat` and `ai/schedule/callback`. 58,137 rejections 10:00-13:53 UTC.
2. With the path fixed, all verify calls come from 127.0.0.1 and share default-api's
   AppRateLimit (140/min per IP, all of /api) -> 429 `{error:{message}}` -> also logged as
   `Main server: undefined`.

## Change
1. `socket-api/.env`: `MAIN_API_URL=http://127.0.0.1:3000/api` (13:53:16 UTC, `pm2 restart socket-api`).
2. `default-api/dist/app.js`: AppRateLimit skips `/api/socket-verify` only when the request is
   loopback AND has no `X-Forwarded-For` (nginx always sets it, so proxied traffic stays limited).
   Route still behind AuthMiddleware. Applied with `patch_app.py` (refuses unless the anchor
   occurs exactly once). 14:05:45 UTC, `pm2 restart default-api`.

Guard (md5 of default-api/dist/app.js):
- before: b6800fb0d8a92fe762ca11ecf2aa647d
- after:  6ff33a84e25060d422c36440285dd2d2

This lives only in the running dist — reconcile into default-api source before any rebuild,
or a rebuild will silently reopen the 429s.

## Verified
- Loopback without XFF: no RateLimit headers (exempt). With XFF, and other routes: limited (139 left).
- `Main server: undefined` rejections: 0 after 14:05:45. Remaining 401s are
  "session has been logged out" and "invalid signature" (tokens not issued by this backend;
  JWT_SECRET unchanged since 2026-09-07) — both need the user to log in again.
- socket2 nginx log: 0 successful handshakes 13:50-13:52; 200/101 from 13:53 on.

## Side effect
The default-api restart also activated `CAPTCHA_SIGNUP=on`, added to default-api/.env at
13:57:37 UTC by another session (backup `.env.bak-captcha-signup-on-20260925-135737`) but not yet
restarted into effect.

## Rollback
    cd /var/www/prod/socket-api && cp -p .env.bak-mainapi-prefix-20260925-135316 .env && pm2 restart socket-api
    cd /var/www/prod/default-api/dist && cp -p app.js.bak-socketverify-ratelimit-20260925-140512 app.js && pm2 restart default-api
