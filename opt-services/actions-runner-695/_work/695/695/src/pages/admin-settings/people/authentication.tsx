/* Admin › People › Authentication (People module stage 2, 11 Sep 2026).
 *
 * How people sign in and how they are provisioned, on one owner-only page:
 *   - Single sign-on: the status of the SAML setup (the details live on
 *     Company › Security, which the live sign-in code reads).
 *   - Sessions: the inactivity timeout. It used to be a browser-only script;
 *     the gateway now enforces it on every request.
 *   - Allowed e-mail domains: a new person must be on one of them.
 *   - Provisioning (SCIM 2.0): the bearer token an identity provider uses to
 *     create, update and deactivate people through /scim/v2.
 *
 * All four live in the company_security section of the company defaults; the
 * page merges into it and never replaces it (lib/authentication-settings). */
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Clock, Mail, Plug, ShieldCheck } from 'lucide-react';
import Loader from '@/components/custom/loader';
import { PkHead, PkNote, PkPage } from '@/components/mcm/people-kit';
import { Switch } from '@/components/ui/switch';
import { PaxCard, PaxRow } from '@/pages/admin-settings/roles/access-control/access-parts';
import { getEnv, handleAlert } from '@/lib/utils';
import { useUser } from '@/hooks/use-user';
import { COMPANY_DEFAULTS_QUERY_KEY, fetchCompanyDefaults, saveCompanyDefaults } from '@/lib/company-defaults';
import {
  generateScimSecret,
  invalidDomains,
  isIdleMinutesValid,
  IDLE_MAX_MINUTES,
  IDLE_MIN_MINUTES,
  normaliseDomains,
  readAuthSettings,
  scimBaseUrl,
  scimTokenFor,
  settingsObject,
  sha256Hex,
  withAuthSettings,
} from '@/lib/authentication-settings';

const SECURITY_KEY = 'company_security';

/* Where the provider details are really kept and changed. This page only shows
   whether single sign-on is on; it never switches it. */
const COMPANY_SECURITY_PATH = '/admin-settings/company/security';

const toGreetingsObject = (raw: any): Record<string, any> => {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) || {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' ? raw : {};
};

const AuthenticationPage = () => {
  const queryClient: any = useQueryClient();
  const { user } = useUser();
  const companyUuid = String(user?.company_info?.uuid || user?.user_info?.company_uuid || '');
  const apiBase = String(getEnv().VITE_API_BASE_URL || '');

  const { data: template = null, isLoading, isError } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
  });
  const savedSettings = useMemo(() => settingsObject(template?.settings), [template]);
  const current = useMemo(() => readAuthSettings(savedSettings[SECURITY_KEY]), [savedSettings]);

  const [idleEnabled, setIdleEnabled] = useState(false);
  const [idleMinutes, setIdleMinutes] = useState('30');
  const [domainsText, setDomainsText] = useState('');
  const [freshToken, setFreshToken] = useState<string | null>(null);

  useEffect(() => {
    setIdleEnabled(current.idleEnabled);
    setIdleMinutes(String(current.idleSeconds ? Math.round(current.idleSeconds / 60) : 30));
    setDomainsText(current.allowedDomains.join(', '));
  }, [current]);

  const { mutateAsync: save, isPending: isSaving } = useMutation({
    mutationFn: async (nextSection: Record<string, any>) =>
      saveCompanyDefaults({
        uuid: template?.uuid,
        settings: { ...savedSettings, [SECURITY_KEY]: nextSection },
        greetings: toGreetingsObject(template?.greetings),
        only: [SECURITY_KEY],
      } as any),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: COMPANY_DEFAULTS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ['userTemplateList'] });
    },
    onError: (e: any) => handleAlert({ type: 'error', text: e?.response?.data?.message || 'Could not save.' }),
  });

  const badDomains = invalidDomains(domainsText);
  const idleValid = !idleEnabled || isIdleMinutesValid(idleMinutes);

  const saveSessionsAndDomains = async () => {
    if (!idleValid || badDomains.length) return;
    await save(
      withAuthSettings(savedSettings[SECURITY_KEY], {
        idleEnabled,
        idleMinutes: idleEnabled ? Number(idleMinutes) : null,
        allowedDomains: normaliseDomains(domainsText),
      }),
    );
    handleAlert({ type: 'success', text: 'Saved. The gateway applies it within half a minute.' });
  };

  const issueToken = async () => {
    if (!companyUuid) return;
    const secret = generateScimSecret();
    const tokenHash = await sha256Hex(secret);
    await save(
      withAuthSettings(savedSettings[SECURITY_KEY], {
        scim: { enabled: true, token_hash: tokenHash, token_hint: secret.slice(-4), created_at: new Date().toISOString() },
      }),
    );
    setFreshToken(scimTokenFor(companyUuid, secret));
    handleAlert({ type: 'success', text: 'Provisioning token issued. Copy it now; it is not shown again.' });
  };

  const revokeToken = async () => {
    await save(withAuthSettings(savedSettings[SECURITY_KEY], { scim: null }));
    setFreshToken(null);
    handleAlert({ type: 'success', text: 'Provisioning switched off. The old token no longer works.' });
  };

  if (isLoading) {
    return (
      <PkPage testId="authentication-page">
        <div className="pax-loading">
          <Loader />
        </div>
      </PkPage>
    );
  }
  if (isError) {
    return (
      <PkPage testId="authentication-page">
        <PkNote tone="bad">Could not load the company settings. Try again.</PkNote>
      </PkPage>
    );
  }

  const metadataUrl = `${apiBase.replace(/\/+$/, '')}/api/auth/sso/saml/${companyUuid}/metadata`;

  return (
    <PkPage testId="authentication-page">
      <PkHead
        eyebrow="People"
        title="Authentication"
        sub="How people sign in and how they are provisioned. Every rule here applies to the whole company."
      />

      <PaxCard
        icon={<ShieldCheck aria-hidden="true" />}
        title="Single sign-on"
        sub="Sign in through your identity provider. The provider details (entity id, sign-in URL, certificate) are on Company › Security; the sign-in code reads them from there."
      >
        {/* A status, not a switch: the prototype draws a switch here, but SSO is
            turned on and off on Company › Security, and a switch on this page
            that did nothing would be a fake save. */}
        <PaxRow
          label="Status"
          desc={current.ssoEnabled ? 'On. People can sign in with the provider; passwords still work unless you also require SSO there.' : 'Off. People sign in with a password and a code.'}
          control={
            <>
              <span className={`pk-tag${current.ssoEnabled ? ' ok' : ''}`}>{current.ssoEnabled ? 'On' : 'Off'}</span>
              <Link className="pk-btn sm" to={COMPANY_SECURITY_PATH}>
                Change on Company › Security
              </Link>
            </>
          }
        />
        <PaxRow
          label="Metadata for your provider"
          desc="Give this to the identity provider when you set the application up."
          control={<code className="pax-mono">{metadataUrl}</code>}
        />
      </PaxCard>

      <PaxCard
        icon={<Clock aria-hidden="true" />}
        title="Sessions"
        sub="How long a signed-in session may sit idle. The gateway now enforces this on every request (a tab left open elsewhere is signed out too); the browser also warns before it happens."
      >
        <PaxRow
          label="Inactivity timeout"
          desc={
            <>
              <p>{`Between ${IDLE_MIN_MINUTES} minutes and ${IDLE_MAX_MINUTES / 60} hours. Background requests count as activity, the way established platforms count them.`}</p>
              {!idleValid && (
                <p className="pax-err" role="alert">
                  Enter a whole number of minutes between {IDLE_MIN_MINUTES} and {IDLE_MAX_MINUTES}.
                </p>
              )}
            </>
          }
          control={
            <>
              <Switch checked={idleEnabled} onCheckedChange={(v) => setIdleEnabled(Boolean(v))} aria-label="Inactivity timeout" />
              <input
                className="pax-inp short"
                inputMode="numeric"
                value={idleMinutes}
                disabled={!idleEnabled}
                aria-invalid={!idleValid}
                onChange={(e) => setIdleMinutes(e.target.value)}
                aria-label="Minutes"
              />
              <span className="pax-unit">minutes</span>
            </>
          }
        />
        <PaxRow
          label="Sign out everywhere"
          desc="An administrator can end every session of one person from Admin › People (row menu). Suspending or removing a person does the same automatically."
        />
      </PaxCard>

      {/* Corrected 20 Sep 2026 against the running default-api on 181
          (104.194.8.181). This card said the rule applied to people added by
          hand, by CSV and by provisioning. It applies to provisioning only:
          `allowed_domains` is read in exactly one file, services/ScimService.js
          (allowedDomainsFor), and the by-hand path — UserController.addMember,
          behind POST /api/user/add-member — reads `company_security` zero
          times. The control for that zero: eight other modules in the same dist
          tree do read `company_security`, ScimService among them, and an
          invented marker finds nothing in any of them. In this app,
          `isAllowedEmail` in lib/authentication-settings.ts is exported and
          called by no screen, while `normaliseDomains` from the same file is
          called by the save above.
          So the words are narrowed to what is true, rather than the field being
          hidden: the rule is real, it works, and it covers one of the three
          ways a person arrives. Widening it to the other two is a server change
          and is on the board as its own row. */}
      <PaxCard
        icon={<Mail aria-hidden="true" />}
        title="Allowed e-mail domains"
        sub="A person created by your identity provider must have an e-mail address on one of these domains. Leave empty to allow any address. It does not yet stop an administrator adding somebody by hand or by CSV with an address outside the list."
      >
        <div className="pax-row">
          <label className="pax-label" htmlFor="pax-auth-domains">
            Domains
          </label>
          <input
            id="pax-auth-domains"
            className="pax-inp"
            value={domainsText}
            onChange={(e) => setDomainsText(e.target.value)}
            placeholder="mycompany.com"
            aria-label="Allowed domains"
            aria-invalid={badDomains.length > 0}
            aria-describedby="pax-auth-domains-hint"
          />
          <p className="pax-hint" id="pax-auth-domains-hint">
            Comma or space separated, e.g. mycompany.com, mycompany.co.uk
          </p>
          {badDomains.length > 0 && (
            <p className="pax-err" role="alert">
              Not a domain: {badDomains.join(', ')}
            </p>
          )}
          {/* One save for this card and the Sessions card above, as today: both
              live in the same company_security section. */}
          <div className="pax-actions">
            <button
              type="button"
              className="pk-btn primary sm"
              onClick={saveSessionsAndDomains}
              disabled={isSaving || !idleValid || badDomains.length > 0}
            >
              Save sessions and domains
            </button>
          </div>
        </div>
      </PaxCard>

      <PaxCard
        icon={<Plug aria-hidden="true" />}
        title="Provisioning (SCIM 2.0)"
        sub="Let your identity provider create, update and deactivate people automatically. Works with any provider that speaks SCIM 2.0 (Okta, Entra ID, JumpCloud, OneLogin). A person created this way gets an invite and the Agent role unless the provider sends another; the owner role can never be provisioned."
      >
        <PaxRow
          label="Base URL"
          desc="Enter this in the provider's provisioning settings."
          control={<code className="pax-mono">{scimBaseUrl(apiBase)}</code>}
        />
        <PaxRow
          label="Token"
          desc={current.scimEnabled ? `Issued ${current.scimCreatedAt ? current.scimCreatedAt.slice(0, 10) : ''} · ends in …${current.scimTokenHint}. Issuing a new one replaces it.` : 'No token issued. Provisioning is off until one is.'}
          control={
            <>
              <button type="button" className="pk-btn sm" onClick={issueToken} disabled={isSaving || !companyUuid}>
                {current.scimEnabled ? 'Issue a new token' : 'Issue a token'}
              </button>
              {current.scimEnabled && (
                <button type="button" className="pk-btn sm danger" onClick={revokeToken} disabled={isSaving}>
                  Switch off
                </button>
              )}
            </>
          }
        >
          {freshToken && (
            <div className="pax-reveal" role="status">
              <b>Copy this token now. It is shown once and stored only as a hash.</b>
              <code>{freshToken}</code>
            </div>
          )}
        </PaxRow>
        <PaxRow
          label="What the provider may do"
          desc="Create a person (invite sent, next free extension picked), change name or e-mail, deactivate (suspend: sessions ended, queues left) and reactivate, remove (72-hour restore applies). Everything goes through the same checks as Admin › People."
        />
      </PaxCard>
    </PkPage>
  );
};

export default AuthenticationPage;
