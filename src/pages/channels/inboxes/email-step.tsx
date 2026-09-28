import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Loader2, Mail, Server, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  exchangeInboxApiGoogleEmailCode,
  exchangeInboxApiMicrosoftEmailCode,
  getInboxApiGoogleEmailStatus,
  getInboxApiMicrosoftEmailStatus,
  type InboxApiEmailOauthLoginResult,
} from '@/services/api/inbox-api';
import {
  buildEmailOauthAuthorizeUrl,
  buildEmailOauthRedirectUri,
  consumeStoredEmailOauthState,
  generateEmailOauthState,
  readEmailOauthCallbackParams,
  type EmailOauthProvider,
} from '@/lib/channels/email-oauth';
import { useWizard } from './wizard-context';

type ProviderCardProps = {
  icon: ReactNode;
  title: string;
  description: string;
  disabled?: boolean;
  onClick?: () => void;
};

const ProviderCard = ({ icon, title, description, disabled = false, onClick }: ProviderCardProps) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className={`flex min-h-40 flex-col items-start gap-4 rounded-2xl border p-5 text-left transition-colors ${
      disabled
        ? 'cursor-not-allowed border-gray-100 bg-gray-50 text-gray-400 dark:border-gray-800 dark:bg-gray-900'
        : 'border-gray-200 bg-white hover:border-primary hover:shadow-sm dark:border-gray-700 dark:bg-gray-800'
    }`}
  >
    <span className="flex size-10 items-center justify-center rounded-full bg-gray-100 text-gray-500 dark:bg-gray-700">
      {icon}
    </span>
    <span>
      <span className="block text-sm font-semibold text-gray-900 dark:text-white">{title}</span>
      <span className="mt-1 block text-xs leading-5 text-gray-500 dark:text-gray-400">{description}</span>
    </span>
  </button>
);

const Toggle = ({ checked, onCheckedChange, label, hint }: { checked: boolean; onCheckedChange: (checked: boolean) => void; label: string; hint: string }) => (
  <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-gray-100 p-3 dark:border-gray-800">
    <Checkbox checked={checked} onCheckedChange={(value) => onCheckedChange(value === true)} className="mt-0.5" />
    <span>
      <span className="block text-sm font-medium text-gray-800 dark:text-gray-100">{label}</span>
      <span className="block text-xs text-gray-500 dark:text-gray-400">{hint}</span>
    </span>
  </label>
);

type OauthStatus = 'loading' | 'configured' | 'not_configured' | 'error';

const OAUTH_PROVIDER_LABEL: Record<EmailOauthProvider, string> = {
  google: 'Google',
  microsoft: 'Microsoft',
};

const OAUTH_ENV_VAR_NAMES: Record<EmailOauthProvider, string> = {
  google: 'GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET',
  microsoft: 'MICROSOFT_OAUTH_CLIENT_ID / MICROSOFT_OAUTH_CLIENT_SECRET',
};

/**
 * /channels/inboxes/new/email/:provider? — three ways to connect an
 * email inbox, matching Floatchat-web-app's own Email channel wizard:
 *
 *   - no :provider  -> provider picker (this file's default export's
 *     first branch)
 *   - :provider = 'google' | 'microsoft' -> "Sign in with ..." OAuth
 *     connect, structurally the Email-channel counterpart to
 *     instagram-step.tsx: a full-page redirect out to the provider and
 *     back to this SAME url (buildEmailOauthRedirectUri), which is why
 *     this component does double duty — on a fresh visit it shows the
 *     login button, on the redirect-back visit (remounted fresh) it
 *     notices `code`/`state` in the query string and drives the
 *     server-side exchange instead (GoogleEmailLoginService/
 *     MicrosoftEmailLoginService via Api::GoogleAuthController/
 *     Api::MicrosoftAuthController). See email-oauth.ts.
 *   - :provider = 'manual' -> the original IMAP/SMTP credentials form
 *     (Channel::Email's password-authenticated path, provider 'other').
 *
 * Google/Microsoft used to be permanently disabled here ("OAuth
 * connection is not available yet") because inbox-api had no OAuth
 * token exchange/refresh flow at all — that backend now exists (see the
 * services/controllers above), so this only stays disabled per-provider
 * when that provider's own client id/secret aren't configured in
 * inbox-api's environment yet (the same `/status` gate
 * facebook-step.tsx/instagram-step.tsx already use for their own
 * providers).
 */
const EmailStep = () => {
  const navigate = useNavigate();
  const { provider } = useParams<{ provider?: string }>();
  const { draft, setDraft, setChannelField } = useWizard();
  const isManual = provider === 'manual';
  const oauthProvider: EmailOauthProvider | null =
    provider === 'google' || provider === 'microsoft' ? provider : null;

  useEffect(() => {
    if (draft.channelType !== 'email') {
      setDraft((prev) => ({ ...prev, channelType: 'email', name: '', channelFields: {} }));
    }
  }, [draft.channelType, setDraft]);

  // ---- OAuth (Google / Microsoft) -------------------------------------
  const [oauthStatus, setOauthStatus] = useState<OauthStatus>('loading');
  const [oauthClientId, setOauthClientId] = useState<string | null>(null);
  const oauthRedirectUri = useMemo(
    () => (oauthProvider ? buildEmailOauthRedirectUri(oauthProvider) : ''),
    [oauthProvider],
  );
  const [isExchanging, setIsExchanging] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [oauthAccount, setOauthAccount] = useState<InboxApiEmailOauthLoginResult | null>(null);
  const exchangeStarted = useRef(false);

  useEffect(() => {
    if (!oauthProvider) return;
    let cancelled = false;
    setOauthStatus('loading');
    const statusFn = oauthProvider === 'google' ? getInboxApiGoogleEmailStatus : getInboxApiMicrosoftEmailStatus;
    statusFn()
      .then((res) => {
        if (cancelled) return;
        const data = res.data?.data;
        if (data?.configured) {
          setOauthStatus('configured');
          setOauthClientId(data.client_id);
        } else {
          setOauthStatus('not_configured');
        }
      })
      .catch(() => {
        if (!cancelled) setOauthStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [oauthProvider]);

  // Runs once per page load, independent of the status check above —
  // this only needs to notice a `code`/`error` the provider's redirect
  // put on the URL. Clears the query string as soon as it's read so a
  // refresh doesn't resend an already-used authorization code. The
  // `useRef` guard stops this from firing twice (React 18 StrictMode /
  // fast-refresh can mount effects twice in dev) — same shape as
  // instagram-step.tsx's own callback effect.
  useEffect(() => {
    if (!oauthProvider) return;
    if (exchangeStarted.current) return;
    const { code, state, error, errorDescription } = readEmailOauthCallbackParams();
    if (!code && !error) return;

    exchangeStarted.current = true;
    window.history.replaceState({}, '', window.location.pathname);

    if (error) {
      setOauthError(
        errorDescription || `${OAUTH_PROVIDER_LABEL[oauthProvider]} sign-in was cancelled or did not complete.`,
      );
      return;
    }

    const expectedState = consumeStoredEmailOauthState();
    if (!expectedState || expectedState !== state) {
      setOauthError('Login session expired or did not match — please try again.');
      return;
    }

    setIsExchanging(true);
    setOauthError(null);
    const exchangeFn = oauthProvider === 'google' ? exchangeInboxApiGoogleEmailCode : exchangeInboxApiMicrosoftEmailCode;
    exchangeFn(code!, buildEmailOauthRedirectUri(oauthProvider))
      .then((res) => {
        const result = res.data?.data;
        if (!result) throw new Error(`${OAUTH_PROVIDER_LABEL[oauthProvider]} did not return account details.`);
        setOauthAccount(result);
        setDraft((prev) => ({ ...prev, name: prev.name || result.name || result.email }));
      })
      .catch((err: any) => {
        setOauthError(
          err?.response?.data?.error?.message ||
            err?.message ||
            `Could not connect your ${OAUTH_PROVIDER_LABEL[oauthProvider]} account.`,
        );
      })
      .finally(() => setIsExchanging(false));
  }, [oauthProvider]);

  const handleOauthLogin = () => {
    if (!oauthProvider || !oauthClientId) return;
    const state = generateEmailOauthState();
    window.location.href = buildEmailOauthAuthorizeUrl(oauthProvider, oauthClientId, state);
  };

  const handleOauthContinue = () => {
    if (!oauthAccount || oauthAccount.exists || !oauthProvider) return;
    setChannelField('provider', oauthAccount.provider);
    setChannelField('email', oauthAccount.email);
    setChannelField('oauth_access_token', oauthAccount.access_token);
    setChannelField('oauth_refresh_token', oauthAccount.refresh_token);
    setChannelField(
      'oauth_token_expires_at',
      new Date(Date.now() + (oauthAccount.expires_in ?? 3600) * 1000).toISOString(),
    );
    setChannelField('imap_address', oauthAccount.imap_address);
    setChannelField('imap_port', String(oauthAccount.imap_port));
    setChannelField('smtp_address', oauthAccount.smtp_address);
    setChannelField('smtp_port', String(oauthAccount.smtp_port));
    navigate('/channels/inboxes/new/agents');
  };

  const canContinueOauth = Boolean(oauthAccount) && !oauthAccount?.exists && draft.name.trim().length > 0;

  // ---- Manual (IMAP/SMTP) ----------------------------------------------
  const field = (key: string) => draft.channelFields[key] || '';
  const setBoolean = (key: string, value: boolean) => setChannelField(key, String(value));
  const hasManualCredentials =
    Boolean(field('imap_address') && field('imap_login') && field('imap_password')) ||
    Boolean(field('smtp_address') && field('smtp_login') && field('smtp_password'));
  const enabledImapIsComplete =
    field('imap_enabled') !== 'true' ||
    Boolean(field('imap_address') && field('imap_login') && field('imap_password'));
  const enabledSmtpIsComplete =
    field('smtp_enabled') !== 'true' ||
    Boolean(field('smtp_address') && field('smtp_login') && field('smtp_password'));
  const canContinue =
    draft.name.trim().length > 0 &&
    /^\S+@\S+\.\S+$/.test(field('email')) &&
    enabledImapIsComplete &&
    enabledSmtpIsComplete;

  // ---- OAuth branch ------------------------------------------------------
  if (oauthProvider) {
    const providerLabel = OAUTH_PROVIDER_LABEL[oauthProvider];
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-6">
          <div className="text-base font-bold text-gray-950 dark:text-white">{providerLabel} Email</div>
          <p className="text-xs text-gray-500">
            Sign in with {providerLabel} to connect your mailbox. You'll be redirected to {providerLabel}'s
            sign-in page, and back here once you accept the requested permissions.
          </p>

          {oauthStatus === 'loading' && (
            <p className="flex items-center gap-1.5 text-xs text-gray-400">
              <Loader2 className="size-3 shrink-0 animate-spin" />
              Checking configuration…
            </p>
          )}

          {oauthStatus === 'error' && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
              Couldn't check whether {providerLabel} sign-in is configured. Please try again.
            </div>
          )}

          {oauthStatus === 'not_configured' && (
            <div className="rounded-xl border border-yellow-200 bg-yellow-50 px-3 py-2.5 text-xs text-yellow-800 dark:border-yellow-900 dark:bg-yellow-950/30 dark:text-yellow-300">
              {providerLabel} sign-in isn't configured yet — inbox-api's{' '}
              <code className="font-mono">{OAUTH_ENV_VAR_NAMES[oauthProvider]}</code> are still blank. Set those
              in <code className="font-mono">mcm-repos/inbox-api/.env</code> (see that file's own comment for
              where to get them) and restart inbox-api to enable this.
            </div>
          )}

          {oauthStatus === 'configured' && !oauthAccount && (
            <div className="flex flex-col gap-3">
              <Button type="button" variant="outline" onClick={handleOauthLogin} disabled={isExchanging}>
                {isExchanging ? 'Connecting…' : `Sign in with ${providerLabel}`}
              </Button>

              {/* Diagnostic helper, not a normal end-user affordance: the
               * provider rejects the login outright ("redirect_uri
               * mismatch") if this exact string isn't registered on the
               * OAuth client -- byte-for-byte, including scheme/host/path,
               * no trailing slash. Shown here so it can be copy-pasted
               * rather than retyped/guessed. */}
              <div className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-xs text-gray-500 dark:border-gray-700 dark:bg-gray-800">
                <div className="mb-1 font-medium text-gray-600 dark:text-gray-400">
                  Redirect URI to register with {providerLabel}
                </div>
                <div className="break-all font-mono text-gray-500 dark:text-gray-400">{oauthRedirectUri}</div>
                <div className="mt-1 text-gray-400">
                  {oauthProvider === 'google'
                    ? 'Google Cloud Console → APIs & Services → Credentials → your OAuth client → Authorized redirect URIs.'
                    : 'Azure Portal → App registrations → your app → Authentication → Web platform redirect URIs.'}{' '}
                  Must match exactly — scheme, host, and path, no trailing slash.
                </div>
              </div>

              {oauthError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
                  {oauthError}
                </div>
              )}
            </div>
          )}

          {oauthAccount && (
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-3 rounded-xl border border-gray-200 px-3 py-2.5 dark:border-gray-700">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-500 dark:bg-gray-700">
                  <Mail className="size-4" />
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm text-gray-800 dark:text-gray-200">
                    {oauthAccount.name || oauthAccount.email}
                  </div>
                  <div className="truncate text-xs text-gray-400">{oauthAccount.email}</div>
                </div>
              </div>

              {oauthAccount.exists ? (
                <div className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-xs text-gray-500 dark:border-gray-700 dark:bg-gray-800">
                  This {providerLabel} account is already connected to this company.
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <Label>Inbox Name</Label>
                  <Input
                    type="text"
                    value={draft.name}
                    onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="e.g. Support"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-gray-100 p-4 dark:border-gray-700">
          <Button type="button" variant="outline" onClick={() => navigate('/channels/inboxes/new/email')}>
            Back
          </Button>
          <Button type="button" variant="primary" disabled={!canContinueOauth} onClick={handleOauthContinue}>
            Continue
          </Button>
        </div>
      </div>
    );
  }

  // ---- Provider picker -----------------------------------------------
  if (!isManual) {
    return (
      <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-6">
        <div>
          <h2 className="text-xl font-bold text-gray-950 dark:text-white">Select your email provider</h2>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Select a provider to connect an email inbox. Other providers use your IMAP and SMTP credentials.
          </p>
        </div>
        <div className="grid max-w-3xl grid-cols-1 gap-4 sm:grid-cols-3">
          <ProviderCard
            icon={<Mail className="size-5" />}
            title="Microsoft"
            description="Sign in with Microsoft to connect Outlook / Microsoft 365."
            onClick={() => navigate('/channels/inboxes/new/email/microsoft')}
          />
          <ProviderCard
            icon={<Mail className="size-5" />}
            title="Google"
            description="Sign in with Google to connect Gmail / Google Workspace."
            onClick={() => navigate('/channels/inboxes/new/email/google')}
          />
          <ProviderCard
            icon={<Server className="size-5" />}
            title="Other Providers"
            description="Connect using IMAP and SMTP credentials."
            onClick={() => {
              setChannelField('provider', 'other');
              navigate('/channels/inboxes/new/email/manual');
            }}
          />
        </div>
        <p className="max-w-3xl text-xs text-gray-400">
          Google and Microsoft each stay disabled on their own step until inbox-api's matching OAuth client id/
          secret are configured — see that step for exactly which environment variables to set.
        </p>
      </div>
    );
  }

  // ---- Manual (IMAP/SMTP) form -----------------------------------------
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-6">
      <div className="max-w-2xl space-y-5">
        <div>
          <h2 className="text-xl font-bold text-gray-950 dark:text-white">Email Channel</h2>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Integrate an email inbox using your provider's IMAP and SMTP settings.</p>
        </div>

        <div className="space-y-1.5">
          <Label>Channel Name *</Label>
          <Input value={draft.name} onChange={(event) => setDraft((prev) => ({ ...prev, name: event.target.value }))} placeholder="e.g. Support email" autoFocus />
        </div>
        <div className="space-y-1.5">
          <Label>Email *</Label>
          <Input type="email" value={field('email')} onChange={(event) => setChannelField('email', event.target.value)} placeholder="support@example.com" />
          <p className="text-xs text-gray-500">The address where customers send support requests.</p>
        </div>
        <div className="space-y-1.5">
          <Label>Forward-to Email</Label>
          <Input type="email" value={field('forward_to_email')} onChange={(event) => setChannelField('forward_to_email', event.target.value)} placeholder="Defaults to the inbox email address" />
        </div>

        <section className="space-y-3 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
          <div className="flex items-center gap-2"><Server className="size-4 text-primary" /><h3 className="font-semibold text-gray-900 dark:text-white">Incoming mail (IMAP)</h3></div>
          <Toggle checked={field('imap_enabled') === 'true'} onCheckedChange={(value) => setBoolean('imap_enabled', value)} label="Fetch incoming emails with IMAP" hint="Enable this when inbox-api should poll this mailbox." />
          {field('imap_enabled') === 'true' && <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input value={field('imap_address')} onChange={(event) => setChannelField('imap_address', event.target.value)} placeholder="IMAP host, e.g. imap.example.com" />
            <Input type="number" value={field('imap_port') || '993'} onChange={(event) => setChannelField('imap_port', event.target.value)} placeholder="Port" />
            <Input value={field('imap_login')} onChange={(event) => setChannelField('imap_login', event.target.value)} placeholder="Username" />
            <Input type="password" autoComplete="new-password" value={field('imap_password')} onChange={(event) => setChannelField('imap_password', event.target.value)} placeholder="Password or app password" />
            <div className="sm:col-span-2"><Toggle checked={field('imap_enable_ssl') !== 'false'} onCheckedChange={(value) => setBoolean('imap_enable_ssl', value)} label="Use SSL" hint="Most providers use SSL on port 993." /></div>
          </div>}
        </section>

        <section className="space-y-3 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
          <div className="flex items-center gap-2"><ShieldCheck className="size-4 text-primary" /><h3 className="font-semibold text-gray-900 dark:text-white">Outgoing mail (SMTP)</h3></div>
          <Toggle checked={field('smtp_enabled') === 'true'} onCheckedChange={(value) => setBoolean('smtp_enabled', value)} label="Send replies with SMTP" hint="Enable this to deliver agents' replies to the customer." />
          {field('smtp_enabled') === 'true' && <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input value={field('smtp_address')} onChange={(event) => setChannelField('smtp_address', event.target.value)} placeholder="SMTP host, e.g. smtp.example.com" />
            <Input type="number" value={field('smtp_port') || '587'} onChange={(event) => setChannelField('smtp_port', event.target.value)} placeholder="Port" />
            <Input value={field('smtp_login')} onChange={(event) => setChannelField('smtp_login', event.target.value)} placeholder="Username" />
            <Input type="password" autoComplete="new-password" value={field('smtp_password')} onChange={(event) => setChannelField('smtp_password', event.target.value)} placeholder="Password or app password" />
            <Input className="sm:col-span-2" value={field('smtp_domain')} onChange={(event) => setChannelField('smtp_domain', event.target.value)} placeholder="SMTP domain (optional)" />
            <div className="sm:col-span-2"><Toggle checked={field('smtp_enable_starttls_auto') !== 'false'} onCheckedChange={(value) => setBoolean('smtp_enable_starttls_auto', value)} label="Use STARTTLS when available" hint="Recommended for SMTP port 587." /></div>
          </div>}
        </section>

        {!hasManualCredentials && <p className="text-xs text-amber-700 dark:text-amber-300">Without IMAP, incoming mail must be delivered through inbox-api's email webhook. Without SMTP, agent replies are stored but not sent by email.</p>}
        <Button type="button" variant="channelCreate" size="lg" className="w-fit" disabled={!canContinue} onClick={() => navigate('/channels/inboxes/new/agents')}>Create Email Channel</Button>
      </div>
    </div>
  );
};

export default EmailStep;
