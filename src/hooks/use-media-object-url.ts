import { useEffect, useRef, useState } from 'react';

/**
 * Loads a remote media URL via fetch() and exposes it as a local
 * `blob:` object URL, instead of pointing an <img>/<audio>/<video> tag
 * straight at the remote URL.
 *
 * Why this exists (found 2026-09-15 debugging Instagram outbound
 * image/audio attachments not rendering in the chat thread, even though
 * the exact same URL opened fine in a new tab): a plain `<img src>` /
 * `<audio src>` / `<video src>` tag can't set custom request headers.
 * This app's dev setup serves the backend (inbox-api) through an ngrok
 * free-tier tunnel so Meta can reach Attachment#file_url's signed URLs
 * for outbound media delivery (see instagram-channel-build-plan.md's
 * webhook/redirect-uri sections for the same tunnel requirement
 * elsewhere in this build). ngrok's free-tier browser-warning
 * interstitial intercepts any request that doesn't carry the
 * `ngrok-skip-browser-warning` header and returns its own HTML "click
 * through to continue" page instead of the real file — the browser
 * can't render that HTML as an image or play it as audio, so the tag
 * just shows a broken-image icon / a 0:00 duration player. Opening the
 * same URL directly in a new tab works because that's a one-time manual
 * top-level visit: clicking ngrok's "Visit Site" sets a cookie, and
 * that cookie (SameSite=Lax) rides along on further top-level
 * navigations but is NOT sent on cross-origin embedded subresource
 * requests like an <img>/<audio> tag's — so the workaround has to be a
 * request that can set headers. fetch() can; a plain src attribute
 * can't. In production (a real domain instead of an ngrok tunnel) the
 * header is simply ignored by every other server, so this is safe to
 * apply unconditionally rather than special-casing ngrok URLs.
 *
 * Requires the target endpoint to allow CORS for this origin — already
 * true here (inbox-api's config/initializers/cors.rb covers /api/*,
 * which is what Attachment#file_url points at).
 */
export const useMediaObjectUrl = (remoteUrl: string | undefined, cacheKey?: string) => {
  const [objectUrl, setObjectUrl] = useState<string | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  // Always fetches the LATEST remoteUrl, but the effect below only
  // re-runs when `cacheKey` changes -- see this param's own doc comment.
  const remoteUrlRef = useRef(remoteUrl);
  remoteUrlRef.current = remoteUrl;

  // Attachment#file_url (inbox-api) mints a freshly-signed token on
  // every call (an expiring MessageVerifier token, tied to the *time of
  // the call*, not the attachment), so the SAME attachment can arrive
  // with a different `url` string on every conversation re-fetch/poll --
  // even though the underlying file never changes. Keying the fetch
  // effect on the raw url (as this hook originally did) re-fetched and
  // re-created the blob: URL every single time that happened, which is
  // what caused the flicker (placeholder <-> loaded, over and over) on
  // the dashboard. Attachments are immutable once created, so the right
  // cache key is the attachment's own stable id -- pass it as
  // `cacheKey` (falling back to `remoteUrl` for any caller that doesn't
  // have a more stable id handy) so a pure URL/signature rotation for
  // an attachment already loaded is a no-op instead of a re-fetch.
  const key = cacheKey ?? remoteUrl;

  useEffect(() => {
    setObjectUrl(undefined);
    setFailed(false);
    const urlToFetch = remoteUrlRef.current;
    if (!urlToFetch) return undefined;

    let cancelled = false;
    let createdUrl: string | undefined;

    fetch(urlToFetch, { headers: { 'ngrok-skip-browser-warning': 'true' } })
      .then((response) => {
        if (!response.ok) throw new Error(`media fetch failed with status ${response.status}`);
        return response.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);
      })
      .catch((error) => {
        if (cancelled) return;
        /* The address is not printed: it names a company and one of its documents. */
        console.error('useMediaObjectUrl: failed to load', (error as Error)?.message || 'unknown error');
        setFailed(true);
      });

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally keyed on `key`, not `remoteUrl`; see comment above.
  }, [key]);

  return { objectUrl, failed };
};
