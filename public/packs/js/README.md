# sdk.js — the website chat widget

Built from `captain-frontend/src/sdk/`, not hand-edited.

    cd captain-frontend
    VITE_INBOX_API_BASE_URL=https://inbox-api.mycountrymobile.com npm run build:sdk
    cp public/packs/js/sdk.js ../public/packs/js/sdk.js

`VITE_INBOX_API_BASE_URL` is baked in at build time. Build without it and the
widget silently refuses to load; build on a dev box and `localhost:3002` ships.
Check the built file for the right host before copying it here.

`widget/inbox-widget.html` is the chat panel the SDK opens; it must ship too.
