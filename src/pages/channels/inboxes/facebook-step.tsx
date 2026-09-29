import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  fetchInboxApiFacebookPages,
  getInboxApiFacebookStatus,
  type InboxApiFacebookPage,
} from '@/services/api/inbox-api';
import { loadMetaSdk } from '@/lib/channels/facebook-sdk';
import { useWizard } from './wizard-context';

/** Same scope list Chatwoot's own Facebook.vue requests — pages_show_list/
 * pages_read_engagement/pages_messaging/pages_manage_metadata are what
 * actually let /me/accounts return page tokens usable for Messenger;
 * business_management widens page discovery to Business Manager-owned
 * pages; the two instagram_* scopes are requested so a later "link this
 * page's Instagram" step (Channel::FacebookPage#instagram_id — not built
 * by this wizard step yet) doesn't need the agent to log in a second
 * time. Requesting them now costs nothing if unused. */
const FACEBOOK_LOGIN_SCOPE =
  'pages_manage_metadata,business_management,pages_messaging,instagram_basic,pages_show_list,pages_read_engagement,instagram_manage_messages';

type Status = 'loading' | 'configured' | 'not_configured' | 'error';

/**
 * /channels/inboxes/new/facebook — "login with Facebook, pick a Page"
 * step, matching Chatwoot's own Facebook.vue flow (see
 * Api::FacebookPagesController/FacebookPagesLookupService on the
 * inbox-api side, and that Vue file's header comment for the pattern
 * this mirrors) rather than the old manual page_id/page_access_token
 * text-field form (still used by every other generic channel — see
 * create-inbox-step.tsx).
 *
 * Gated on GET /api/facebook_pages/status the same way
 * whatsapp-embedded-step.tsx gates on its own status endpoint: that
 * reports whether META_APP_ID/META_APP_SECRET are set in inbox-api's
 * environment. As of this build those are still blank placeholders (see
 * FacebookPagesLookupService's header comment), so the login button
 * stays disabled with an explanation until real credentials are
 * configured — same documented, not-yet-live state as WhatsApp Embedded
 * Signup.
 */
const FacebookStep = () => {
  const navigate = useNavigate();
  const { draft, setDraft, setChannelField } = useWizard();

  const [status, setStatus] = useState<Status>('loading');
  const [appId, setAppId] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [pages, setPages] = useState<InboxApiFacebookPage[] | null>(null);
  const [userAccessToken, setUserAccessToken] = useState<string | null>(null);
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);

  useEffect(() => {
    setDraft((prev) => ({ ...prev, channelType: 'facebook' }));
  }, []);

  useEffect(() => {
    let cancelled = false;
    getInboxApiFacebookStatus()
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

  const selectedPage = pages?.find((p) => p.id === selectedPageId) || null;

  const handleSelectPage = (pageId: string) => {
    setSelectedPageId(pageId);
    const page = pages?.find((p) => p.id === pageId);
    // Pre-fills the inbox name from the page name, same as Chatwoot's own
    // picker (setPageName) — still a plain editable input below, so the
    // agent can rename it before continuing.
    if (page) setDraft((prev) => ({ ...prev, name: page.name }));
  };

  const handleLogin = async () => {
    if (!appId) return;
    setIsLoggingIn(true);
    setLoginError(null);
    setPages(null);
    setSelectedPageId(null);
    try {
      await loadMetaSdk(appId);
      if (!window.FB) throw new Error('Meta SDK failed to load.');

      window.FB.login(
        (response) => {
          const accessToken = response.authResponse?.accessToken;
          if (response.status !== 'connected' || !accessToken) {
            setLoginError(
              response.status === 'not_authorized'
                ? "You're logged into Facebook but haven't authorized this app yet."
                : 'Facebook login was cancelled or did not complete.',
            );
            setIsLoggingIn(false);
            return;
          }

          fetchInboxApiFacebookPages(accessToken)
            .then((res) => {
              const result = res.data?.data;
              setPages(result?.page_details || []);
              setUserAccessToken(result?.user_access_token || null);
            })
            .catch((err) => {
              setLoginError(
                err?.response?.data?.error?.message ||
                  err?.message ||
                  'Could not fetch your Facebook Pages.',
              );
            })
            .finally(() => setIsLoggingIn(false));
        },
        { scope: FACEBOOK_LOGIN_SCOPE },
      );
    } catch (err: any) {
      setLoginError(err?.message || 'Could not load the Facebook SDK.');
      setIsLoggingIn(false);
    }
  };

  const handleContinue = () => {
    if (!selectedPage || !userAccessToken) return;
    setChannelField('page_id', selectedPage.id);
    setChannelField('page_access_token', selectedPage.access_token);
    setChannelField('user_access_token', userAccessToken);
    // page_name: display-only (see Inbox#channel_summary /
    // social-inbox-settings.tsx) — lets the Settings tab show "Connected
    // Page: <name>" instead of just the raw numeric page_id.
    setChannelField('page_name', selectedPage.name);
    navigate('/channels/inboxes/new/agents');
  };

  const selectablePages = (pages || []).filter((p) => !p.exists);
  const canContinue = Boolean(selectedPage) && draft.name.trim().length > 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-6">
        <div className="text-base font-bold text-gray-950 dark:text-white">Facebook Page</div>
        <p className="text-xs text-gray-500">
          Log in with Facebook to list the Pages you manage, then pick the one to connect.
        </p>

        {status === 'loading' && (
          <p className="flex items-center gap-1.5 text-xs text-gray-400">
            <Loader2 className="size-3 shrink-0 animate-spin" />
            Checking configuration…
          </p>
        )}

        {status === 'error' && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
            Couldn't check whether Facebook login is configured. Please try again.
          </div>
        )}

        {status === 'not_configured' && (
          <div className="rounded-xl border border-yellow-200 bg-yellow-50 px-3 py-2.5 text-xs text-yellow-800 dark:border-yellow-900 dark:bg-yellow-950/30 dark:text-yellow-300">
            Facebook login isn't configured yet — inbox-api's{' '}
            <code className="font-mono">META_APP_ID</code>/
            <code className="font-mono">META_APP_SECRET</code> are still blank. Set those in{' '}
            <code className="font-mono">mcm-repos/inbox-api/.env</code> (reuse the same Meta App
            default-api already uses) and restart inbox-api to enable this.
          </div>
        )}

        {status === 'configured' && !pages && (
          <div className="flex flex-col gap-3">
            <Button type="button" variant="outline" onClick={handleLogin} disabled={isLoggingIn}>
              {isLoggingIn ? 'Connecting…' : 'Log in with Facebook'}
            </Button>
            {loginError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
                {loginError}
              </div>
            )}
          </div>
        )}

        {pages && (
          <div className="flex flex-col gap-4">
            {selectablePages.length === 0 ? (
              <div className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-xs text-gray-500 dark:border-gray-700 dark:bg-gray-800">
                {pages.length === 0
                  ? "No Facebook Pages found for this account — make sure you're an admin of at least one Page."
                  : 'Every Page you manage is already connected to this company.'}
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <Label>Choose a Page</Label>
                <RadioGroup value={selectedPageId ?? undefined} onValueChange={handleSelectPage}>
                  <div className="flex flex-col gap-1 rounded-xl border border-gray-200 dark:border-gray-700">
                    {pages.map((page) => (
                      <label
                        key={page.id}
                        className={`flex cursor-pointer items-center gap-2.5 border-b border-gray-50 px-3 py-2.5 last:border-0 dark:border-gray-800 ${
                          page.exists
                            ? 'cursor-not-allowed opacity-50'
                            : 'hover:bg-gray-50 dark:hover:bg-gray-800'
                        }`}
                      >
                        <RadioGroupItem value={page.id} disabled={page.exists} />
                        <div className="min-w-0">
                          <div className="truncate text-sm text-gray-800 dark:text-gray-200">
                            {page.name}
                          </div>
                          <div className="truncate text-xs text-gray-400">
                            {page.exists
                              ? 'Already connected'
                              : page.category || 'Facebook Page'}
                          </div>
                        </div>
                      </label>
                    ))}
                  </div>
                </RadioGroup>
              </div>
            )}

            {selectedPage && (
              <div className="flex flex-col gap-1.5">
                <Label>Inbox Name</Label>
                <Input
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="e.g. Facebook Support"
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

export default FacebookStep;
