import { createContext, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
// import { getEnv } from '@/lib/utils';
import { getMainSiteInfo } from '@/services/api';
import ServerMaintenance from '@/components/custom/server-maintenance';
import { getEnv } from '@/lib/utils';
import FullPageLoader from '@/components/custom/full-page-loader';
import { loadStripe } from '@stripe/stripe-js';
import { Elements } from '@stripe/react-stripe-js';
import { SESSION_NAME } from '@/lib/utils';
import { chooseStripeKey, useCompanyStripe } from '@/lib/company-stripe';

const NO_ORGANIZATION_PATH = '/no-organization';

const getFirstNonEmptyString = (...values: unknown[]) => {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
};

const getAbsoluteAssetUrl = (path: unknown) => {
  const assetPath = getFirstNonEmptyString(path);
  if (!assetPath) return '';
  if (/^https?:\/\//i.test(assetPath)) return assetPath;

  const baseUrl = (getEnv() as { VITE_API_BASE_URL?: string }).VITE_API_BASE_URL || '';
  return `${baseUrl.replace(/\/$/, '')}/${assetPath.replace(/^\//, '')}`;
};

const setMetaContent = (attribute: 'name' | 'property', key: string, content: string) => {
  if (!content) return;

  let meta = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute(attribute, key);
    document.head.appendChild(meta);
  }
  meta.content = content;
};

export interface MainSiteInfo {
  [key: string]: unknown;
}

interface OrganizationContextType {
  mainSiteInfo: MainSiteInfo | null;
  isLoading: boolean;
  error: Error | null;
}

export const OrganizationContext = createContext<OrganizationContextType>({
  mainSiteInfo: null,
  isLoading: true,
  error: null,
});

/** Domain is taken from the current route (window.location.origin). */
const getDomain = () => window.location.origin;

/**
 * The branding answer, remembered between loads.
 *
 * This provider holds the WHOLE app behind a full-page loader until
 * `get-meta-data` returns, and that call was measured at 15.5s on a cold load
 * — every page, every time, not just the slow-looking ones. What it carries is
 * branding: colours, logo, title, the publishable Stripe key. None of it
 * changes between two page loads, so there is no reason to make somebody wait
 * for it twice.
 *
 * So: paint from the last answer straight away, then re-fetch in the
 * background and update if anything moved. Keyed by origin, because a
 * different tenant on a different domain must never be painted with this
 * one's colours.
 */
const SITE_INFO_CACHE_PREFIX = 'mcm-site-info:';

const cacheKeyFor = (domain: string) => `${SITE_INFO_CACHE_PREFIX}${domain}`;

const readCachedSiteInfo = (domain: string): MainSiteInfo | null => {
  try {
    const raw = localStorage.getItem(cacheKeyFor(domain));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    /* Only trust it if it carries the one field the app blocks on. A partial
       answer would trade the wait for a broken boot. */
    return parsed && typeof parsed.stripe_publish_key === 'string' ? parsed : null;
  } catch {
    return null;
  }
};

const writeCachedSiteInfo = (domain: string, info: MainSiteInfo | null) => {
  try {
    if (info) localStorage.setItem(cacheKeyFor(domain), JSON.stringify(info));
  } catch {
    /* Private windows and full quotas both throw. Losing the cache costs a
       slow load, not a broken one. */
  }
};

export const OrganizationProvider = ({ children }: { children: ReactNode }) => {
  const [mainSiteInfo, setMainSiteInfo] = useState<MainSiteInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [isNoOrgPage, setIsNoOrgPage] = useState(false);

  /* The organisation's key, or - once the signed-in record has said so - the
     company's own (per-company Stripe modes, lib/company-stripe). A signed-in
     tab waits a moment for that record rather than loading the wrong mode. */
  const orgStripeKey =
    typeof mainSiteInfo?.stripe_publish_key === 'string'
      ? mainSiteInfo.stripe_publish_key.trim()
      : '';
  const companyStripe = useCompanyStripe();
  const signedIn = typeof window !== 'undefined' && Boolean(window.localStorage.getItem(SESSION_NAME));
  const [waitedTooLong, setWaitedTooLong] = useState(false);
  useEffect(() => {
    if (!signedIn || companyStripe.status === 'known') return undefined;
    const timer = window.setTimeout(() => setWaitedTooLong(true), 8000);
    return () => window.clearTimeout(timer);
  }, [signedIn, companyStripe.status]);
  const rawStripeKey = chooseStripeKey({ orgKey: orgStripeKey, company: companyStripe, signedIn, waitedTooLong }) ?? '';

  /* An unknown *.mycountrymobile.com host falls back to the live organisation,
     so a missing dev-local row would hand localhost the live Stripe key and a
     card add would be a real charge. Refuse it rather than fail quietly. */
  const onLocalhost =
    typeof window !== 'undefined' &&
    ['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]'].includes(window.location.hostname);
  if (onLocalhost && rawStripeKey.startsWith('pk_live_')) {
    console.error(
      'Billing disabled: refusing a live Stripe key on localhost. ' +
        'The dev-local organisation is missing, so the lookup fell back to production.',
    );
  }
  const wantedStripeKey = onLocalhost && rawStripeKey.startsWith('pk_live_') ? '' : rawStripeKey;
  /* Stripe's Elements takes its Stripe once (from nothing to one); changing it
     afterwards would mean remounting the whole app, the phone included. So the
     first key settles for this tab; a company moved between test and live
     while the tab is open gets its new key at the next page load. */
  const settledStripeKey = useRef('');
  if (!settledStripeKey.current && wantedStripeKey) settledStripeKey.current = wantedStripeKey;
  const stripePublishableKey = settledStripeKey.current;
  const stripePromise = useMemo(
    () => (stripePublishableKey ? loadStripe(stripePublishableKey) : null),
    [stripePublishableKey],
  );
  const appearance = { theme: 'stripe', hidePostalCode: true };

  const options: any = {
    currency: 'usd',
    appearance,
    fonts: [
      {
        cssSrc: 'https://fonts.googleapis.com/css?family=Montserrat:300,300i,400,500,600',
      },
    ],
  };

  const fetchMainSiteInfo = useCallback(async () => {
    const domain = getDomain().includes('localhost')
      ? 'https://dev-local.mcmbpo.com'
      : getDomain();

    /* Paint from the last answer first. With one in hand the app boots now and
       the request below becomes a background refresh rather than a gate. */
    const cached = readCachedSiteInfo(domain);
    if (cached) {
      setMainSiteInfo(cached);
      setIsLoading(false);
    } else {
      setIsLoading(true);
    }

    try {
      setError(null);
      const res = await getMainSiteInfo({ domain }, { hideToastOnError: true });
      const result = res?.data?.data?.result ?? res?.data?.result ?? res?.data ?? null;
      setMainSiteInfo(result);
      writeCachedSiteInfo(domain, result);
    } catch (err) {
      /* A cached answer on screen is worth more than a maintenance page: the
         branding is already right and every other call has its own error
         handling. Only surface this when there is nothing to show. */
      if (!cached) {
        setError(err instanceof Error ? err : new Error('Failed to load organization'));
      }
      return;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.pathname === NO_ORGANIZATION_PATH) {
      setIsNoOrgPage(true);
      setIsLoading(false);
      return;
    }
    // Clear title so it doesn't show until org data (fav_title) arrives
    document.title = '';
    fetchMainSiteInfo();
  }, [fetchMainSiteInfo]);
  // Apply mainSiteInfo colors to CSS variables: --primary, --color-ucass-primary-200, --color-ucass-active
  useEffect(() => {
    if (!mainSiteInfo || typeof document === 'undefined') return;
    const root = document.documentElement;
    const primary = mainSiteInfo.primary_color;
    const secondary = mainSiteInfo.secondary_color;
    const activeSidebar = mainSiteInfo.active_sidebar_color;
    const activeSidebarbg = mainSiteInfo.active_sidebar_bg_color;
    const loginBgColor = mainSiteInfo.login_page_bg_color;
    if (typeof primary === 'string' && primary) {
      root.style.setProperty('--primary', primary);
    }
    if (typeof secondary === 'string' && secondary) {
      root.style.setProperty('--color-ucass-primary-200', secondary);
    }
    if (typeof activeSidebar === 'string' && activeSidebar) {
      root.style.setProperty('--color-ucass-active', activeSidebar);
    }
    if (typeof activeSidebarbg === 'string' && activeSidebarbg) {
      root.style.setProperty('--color-ucass-active-bg', activeSidebarbg);
    }
    if (typeof loginBgColor === 'string' && loginBgColor) {
      root.style.setProperty('--color-ucass-login-bg', loginBgColor);
    }
  }, [mainSiteInfo]);

  // Apply organization branding to the document and social-sharing metadata.
  useEffect(() => {
    if (!mainSiteInfo || typeof document === 'undefined') return;
    const organizationName = getFirstNonEmptyString(
      mainSiteInfo.source_name,
      mainSiteInfo.organization_name,
      mainSiteInfo.organisation_name,
      mainSiteInfo.company_name,
      mainSiteInfo.fav_title,
    );
    const title = getFirstNonEmptyString(mainSiteInfo.fav_title, organizationName);
    const description = getFirstNonEmptyString(
      mainSiteInfo.meta_description,
      mainSiteInfo.description,
      organizationName,
      title,
    );
    const shareImageUrl = getAbsoluteAssetUrl(
      mainSiteInfo.large_logo || mainSiteInfo.small_logo || mainSiteInfo.fav_icon,
    );
    const favIconPath = mainSiteInfo.fav_icon;
    const pageUrl = window.location.href;

    document.title = title;
    setMetaContent('name', 'description', description);
    setMetaContent('property', 'og:type', 'website');
    setMetaContent('property', 'og:title', organizationName || title);
    setMetaContent('property', 'og:site_name', organizationName || title);
    setMetaContent('property', 'og:description', description);
    setMetaContent('property', 'og:url', pageUrl);
    setMetaContent('name', 'twitter:card', shareImageUrl ? 'summary_large_image' : 'summary');
    setMetaContent('name', 'twitter:title', organizationName || title);
    setMetaContent('name', 'twitter:description', description);

    if (shareImageUrl) {
      setMetaContent('property', 'og:image', shareImageUrl);
      setMetaContent('property', 'og:image:secure_url', shareImageUrl);
      setMetaContent('property', 'og:image:alt', organizationName || title);
      setMetaContent('name', 'twitter:image', shareImageUrl);
      setMetaContent('name', 'twitter:image:alt', organizationName || title);
    }

    if (typeof favIconPath === 'string' && favIconPath) {
      const trimmedPath = favIconPath.trim();
      const iconUrl = getAbsoluteAssetUrl(trimmedPath);
      const iconType = /\.svg($|\?)/i.test(trimmedPath)
        ? 'image/svg+xml'
        : /\.png($|\?)/i.test(trimmedPath)
          ? 'image/png'
          : /\.jpe?g($|\?)/i.test(trimmedPath)
            ? 'image/jpeg'
            : 'image/x-icon';
      let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }
      link.href = iconUrl;
      link.type = iconType;
    }
  }, [mainSiteInfo]);

  const value: OrganizationContextType = {
    mainSiteInfo,
    isLoading,
    error,
  };

  /* Wait for the key only while the organisation answer is on its way. An
     organisation whose answer carries no publishable key would otherwise hold
     every page, the login included, on this loader forever (8 Oct 2026); the
     app runs without Stripe and the card forms say so themselves. */
  if (!stripePublishableKey && isLoading) {
    return <FullPageLoader />;
  }

  if (isNoOrgPage) {
    return (
      <OrganizationContext.Provider value={{ ...value, isLoading: false }}>
        <Elements stripe={stripePromise} options={options}>
          {children}
        </Elements>
      </OrganizationContext.Provider>
    );
  }

  if (isLoading) {
    return <FullPageLoader />;
  }

  if (error) {
    return <ServerMaintenance onRefresh={fetchMainSiteInfo} />;
  }

  return (
    <OrganizationContext.Provider value={value}>
      <Elements stripe={stripePromise} options={options}>
        {children}
      </Elements>
    </OrganizationContext.Provider>
  );
};
