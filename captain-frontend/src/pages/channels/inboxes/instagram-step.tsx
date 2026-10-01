import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  exchangeInboxApiInstagramCode,
  getInboxApiInstagramStatus,
  reauthorizeInboxApiInstagram,
  type InboxApiInstagramLoginResult,
} from '@/services/api/inbox-api';
import {
  buildInstagramAuthorizeUrl,
  buildInstagramRedirectUri,
  consumeStoredInstagramOauthState,
  generateInstagramOauthState,
  INSTAGRAM_REAUTHORIZE_INBOX_ID_KEY,
  readInstagramCallbackParams,
} from '@/lib/channels/instagram-oauth';
import { useWizard } from './wizard-context';

type Status = 'loading' | 'configured' | 'not_configured' | 'error';

/**
 * /channels/inboxes/new/instagram — "Log in with Instagram, connect the
 * professional account" step, matching Chatwoot's own Instagram
 * connect flow in spirit (see Api::InstagramAuthController/
 * InstagramLoginService on the inbox-api side) rather than the old
 * manual instagram_id/access_token text-field form (still used by
 * every other generic channel — see create-inbox-step.tsx).
 *
 * Structurally the inverse of facebook-step.tsx: Facebook Login is a
 * client-side JS SDK popup that hands this page a token directly, with
 * no navigation away from the wizard. Instagram Business Login is a
 * full-page redirect — clicking "Log in with Instagram" leaves this
 * page entirely, and Instagram redirects the browser back to this exact
 * URL (buildInstagramRedirectUri()) with `?code=...&state=...` in the
 * query string. So this component does double duty: on a fresh visit it
 * shows the login button; on the redirect-back visit (this same
 * component, remounted fresh) it notices the `code` param and drives
 * the server-side exchange instead. The `useRef` guard below stops that
 * exchange from firing twice (React 18 StrictMode / fast-refresh can
 * mount effects twice in dev).
 *
 * Gated on GET /api/instagram_auth/status the same way facebook-step.tsx
 * gates on its own status endpoint — reports whether
 * INSTAGRAM_APP_ID/INSTAGRAM_APP_SECRET are set in inbox-api's
 * environment.
 */
const InstagramStep = () => {
  const navigate = useNavigate();
  const { draft, setDraft, setChannelField } = useWizard();

  const [status, setStatus] = useState<Status>('loading');
  const [appId, setAppId] = useState<string | null>(null);
  // Computed once per mount, not per render -- it's only used for the
  // copy-pasteable diagnostic text below the login button and doesn't need
  // to be an effect dependency anywhere.
  const redirectUri = useMemo(() => buildInstagramRedirectUri(), []);

  const [isExchanging, setIsExchanging] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [account, setAccount] = useState<InboxApiInstagramLoginResult | null>(null);
  const exchangeStarted = useRef(false);

  useEffect(() => {
    setDraft((prev) => ({ ...prev, channelType: 'instagram' }));
  }, []);

  useEffect(() => {
    let cancelled = false;
    getInboxApiInstagramStatus()
      .then((res) => {
        if (cancelled) return;
        const data = res.data?.data;
        if (data?.configured) {
          setStatus('configured');
          setAppId(data.app_id);
        } else {
          setStatus('not_configured');
        }
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Runs once per page load, independent of the status check above —
  // this only needs to notice a `code`/`error` Instagram's redirect put
  // on the URL, not the app id. Clears the query string as soon as it's
  // read so a refresh doesn't resend an already-used authorization code
  // (Instagram's token endpoint only accepts each code once).
  useEffect(() => {
    if (exchangeStarted.current) return;
    const { code, state, error, errorDescription } = readInstagramCallbackParams();
    if (!code && !error) return;

    exchangeStarted.current = true;
    window.history.replaceState({}, '', window.location.pathname);

    if (error) {
      setLoginError(
        errorDescription || 'Instagram login was cancelled or did not complete.',
      );
      return;
    }

    const expectedState = consumeStoredInstagramOauthState();
    if (!expectedState || expectedState !== state) {
      setLoginError('Login session expired or did not match — please try again.');
      return;
    }

    // Reauthorize mode: the settings page's "Reconnect" button
    // (social-inbox-settings.tsx) kicks off this exact same OAuth
    // redirect — same buildInstagramAuthorizeUrl/generateInstagramOauthState
    // as a brand-new connect below — but first stamps a target inbox id
    // into sessionStorage, since Instagram's `state` param is already
    // spoken for by the CSRF check just above and can't also carry it.
    // On the redirect back here, that flag means "apply this login to
    // an EXISTING inbox" instead of continuing the add-inbox wizard.
    const reauthorizeInboxId = sessionStorage.getItem(INSTAGRAM_REAUTHORIZE_INBOX_ID_KEY);
    if (reauthorizeInboxId) {
      sessionStorage.removeItem(INSTAGRAM_REAUTHORIZE_INBOX_ID_KEY);
      setIsExchanging(true);
      reauthorizeInboxApiInstagram(reauthorizeInboxId, code!, buildInstagramRedirectUri())
        .then(() => {
          navigate(`/channels/inboxes/${reauthorizeInboxId}/settings?reconnected=1`);
        })
        .catch((err: any) => {
          const message =
            err?.response?.data?.error?.message || err?.message || 'Could not reconnect this Instagram account.';
          navigate(`/channels/inboxes/${reauthorizeInboxId}/settings?reconnect_error=${encodeURIComponent(message)}`);
        });
      return;
    }

    setIsExchanging(true);
    setLoginError(null);
    exchangeInboxApiInstagramCode(code!, buildInstagramRedirectUri())
      .then((res) => {
        const result = res.data?.data;
        if (!result) throw new Error('Instagram did not return account details.');
        setAccount(result);
        setDraft((prev) => ({ ...prev, name: prev.name || result.name || `@${result.username}` }));
      })
      .catch((err: any) => {
        setLoginError(
          err?.response?.data?.error?.message ||
            err?.message ||
            'Could not connect your Instagram account.',
        );
      })
      .finally(() => setIsExchanging(false));
  }, []);

  const handleLogin = () => {
    if (!appId) return;
    const state = generateInstagramOauthState();
    window.location.href = buildInstagramAuthorizeUrl(appId, state);
  };

  const handleContinue = () => {
    if (!account || account.exists) return;
    setChannelField('instagram_id', account.instagram_id);
    setChannelField('access_token', account.access_token);
    // username/name/profile_picture_url: display-only (see
    // Inbox#channel_summary / social-inbox-settings.tsx) — lets the
    // Settings tab show "Connected as @username" instead of just the
    // raw numeric instagram_id.
    setChannelField('username', account.username ?? '');
    setChannelField('name', account.name ?? '');
    setChannelField('profile_picture_url', account.profile_picture_url ?? '');
    navigate('/channels/inboxes/new/agents');
  };

  const canContinue = Boolean(account) && !account?.exists && draft.name.trim().length > 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-6">
        <div className="text-base font-bold text-gray-950 dark:text-white">Instagram</div>
        <p className="text-xs text-gray-500">
          Log in with Instagram to connect your professional (Business or Creator) account.
        </p>

        {status === 'loading' && (
          <p className="flex items-center gap-1.5 text-xs text-gray-400">
            <Loader2 className="size-3 shrink-0 animate-spin" />
            Checking configuration…
          </p>
        )}

        {status === 'error' && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
            Couldn't check whether Instagram login is configured. Please try again.
          </div>
        )}

        {status === 'not_configured' && (
          <div className="rounded-xl border border-yellow-200 bg-yellow-50 px-3 py-2.5 text-xs text-yellow-800 dark:border-yellow-900 dark:bg-yellow-950/30 dark:text-yellow-300">
            Instagram login isn't configured yet — inbox-api's{' '}
            <code className="font-mono">INSTAGRAM_APP_ID</code>/
            <code className="font-mono">INSTAGRAM_APP_SECRET</code> are still blank. Set those in{' '}
            <code className="font-mono">mcm-repos/inbox-api/.env</code> (from your Meta App's
            Instagram &gt; API setup with Instagram business login page) and restart inbox-api to
            enable this.
          </div>
        )}

        {status === 'configured' && !account && (
          <div className="flex flex-col gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={handleLogin}
              disabled={isExchanging}
            >
              {isExchanging ? 'Connecting…' : 'Log in with Instagram'}
            </Button>

            {/* Diagnostic helper, not a normal end-user affordance: Instagram
             * rejects the login outright ("Invalid redirect_uri") if this
             * exact string isn't on the Instagram product's OAuth redirect
             * URI allow-list in the Meta App dashboard -- byte-for-byte,
             * including scheme/host/path, no trailing slash. Shown here so
             * it can be copy-pasted rather than retyped/guessed (an ngrok
             * subdomain is long and easy to mistype), and so it's obvious
             * when it doesn't match what's already registered. */}
            <div className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-xs text-gray-500 dark:border-gray-700 dark:bg-gray-800">
              <div className="mb-1 font-medium text-gray-600 dark:text-gray-400">
                Redirect URI to register in the Meta App dashboard
              </div>
              <div className="break-all font-mono text-gray-500 dark:text-gray-400">
                {redirectUri}
              </div>
              <div className="mt-1 text-gray-400">
                Meta App Dashboard → Instagram → API setup with Instagram business login → OAuth
                redirect URIs. Must match exactly — scheme, host, and path, no trailing slash.
              </div>
            </div>

            {loginError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
                {loginError}
              </div>
            )}
          </div>
        )}

        {account && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-3 rounded-xl border border-gray-200 px-3 py-2.5 dark:border-gray-700">
              {account.profile_picture_url && (
                // eslint-disable-next-line jsx-a11y/alt-text -- alt is dynamic below, the rule can't see it
                <img
                  src={account.profile_picture_url}
                  alt={account.username || 'Instagram account'}
                  className="size-9 shrink-0 rounded-full object-cover"
                />
              )}
              <div className="min-w-0">
                <div className="truncate text-sm text-gray-800 dark:text-gray-200">
                  {account.name || account.username}
                </div>
                <div className="truncate text-xs text-gray-400">
                  {account.username ? `@${account.username}` : 'Instagram account'}
                </div>
              </div>
            </div>

            {account.exists ? (
              <div className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-xs text-gray-500 dark:border-gray-700 dark:bg-gray-800">
                This Instagram account is already connected to this company.
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <Label>Inbox Name</Label>
                <Input
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="e.g. Instagram Support"
                />
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex justify-end gap-2 border-t border-gray-100 p-4 dark:border-gray-700">
        <Button type="button" variant="outline" onClick={() => navigate('/channels/inboxes/new')}>
          Back
        </Button>
        <Button type="button" variant="primary" disabled={!canContinue} onClick={handleContinue}>
          Continue
        </Button>
      </div>
    </div>
  );
};

export default InstagramStep;
