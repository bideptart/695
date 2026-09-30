/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_TURNSTILE_SITE_KEY?: string;
  // inbox-api's own absolute origin -- src/services/api/inbox-axios.tsx's
  // authenticated client already read this before this change (its own
  // header comment documents the "different backend service on its own
  // host/port" convention); it was just missing from this declaration,
  // which made `tsc -b` fail there already (TS2551, pre-existing, not
  // introduced by the website-widget-consolidation work). Website-widget-
  // consolidation Phase 1 -- src/pages/channels/inboxes/done-step.tsx now
  // reads it too, for the embed snippet's `inboxApiUrl`, surfacing the
  // same pre-existing gap a second time -- fixed once here instead of
  // working around it in both call sites.
  readonly VITE_INBOX_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
