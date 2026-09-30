import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, Trash2, AlertTriangle, Check, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import CsatSurveyRulePicker from '@/components/custom/csat-survey-rule-picker';
import { csatSurveyRuleFromConfig, csatSurveyRuleToConfig } from '@/lib/channels/csat-survey-rules';
import RichTextField from '@/pages/admin-settings/captain/rich-text-field';
import TimezoneCombobox from '@/pages/admin-settings/captain/timezone-combobox';
import AgentTagInput from '@/pages/admin-settings/captain/agent-tag-input';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import InboxAvatar from '@/components/custom/inbox-avatar';
import AlertConfirm from '@/components/custom/alert-confirm';
import { handleAlert } from '@/lib/utils';
import Loader from '@/components/custom/loader';
import {
  RCS_LOGO_SPEC,
  RCS_BANNER_SPEC,
  checkRcsImageFile,
  readImageDimensions,
  dimensionsAdvice,
  uploadRcsImage,
} from '@/lib/rcs-sender-images';
import {
  getInboxApiInbox,
  updateInboxApiInbox,
  deleteInboxApiInbox,
  setInboxApiMembers,
  submitInboxApiRcsSender,
  getInboxApiRcsInfobipStatus,
  type InboxApiInbox,
  type InboxApiRcsInfobipStatus,
} from '@/services/api/inbox-api';

/**
 * /channels/inboxes/:inboxId/settings/:tab? — Channel::RcsInfobip inbox
 * settings, opened either from the settings icon on the Channels page
 * (channels/index.tsx) or straight after creating a new RCS inbox
 * (add-agents-step.tsx's post-submit redirect). See project docs
 * rcs-inbox-settings-and-create-flow-build.md (the original name-only
 * create -> settings flow) and rcs-sender-registration-wizard-build.md
 * (this file's own "RCS Sender" tab, added afterward to match
 * Floatchat-web-app's real 3-step brand/sender registration wizard).
 *
 * Two independent concerns live in this file, deliberately kept apart:
 *  - "Settings" tab: InfobipRcsService's *technical* credentials --
 *    an optional per-inbox Base URL/API Key override, falling back to
 *    a platform-wide INFOBIP_API_KEY env var (API key only -- the base
 *    URL's fallback is a hardcoded default, no env var). Same hybrid
 *    Floatchat-web-app's own reference uses, matched exactly at the
 *    user's explicit "same as Floatchat-web-app" -- see
 *    Channel::RcsInfobip#resolved_base_url/#resolved_api_key's own
 *    comment and rcs-sender-registration-approval-build.md's follow-up
 *    section (a brief platform-wide-only pass in between is reversed by
 *    this). The API key is write-only -- getInboxApiRcsInfobipStatus
 *    reports the platform fallback, `infobip_api_key_set` says whether
 *    this inbox has its own override without ever exposing it. Also
 *    shows the read-only Sender ID, which is set on the RCS Sender tab
 *    (Channel::RcsInfobip#configured?, exposed as `inbox.channel.configured`).
 *  - "RCS Sender" tab: the *business/compliance* sender-registration
 *    profile Floatchat-web-app's own wizard collects (brand, hosting
 *    region, billing category, use case, public display profile,
 *    contact info, submit for review) — this is presentation/metadata
 *    only in this build; nothing here calls a real Infobip
 *    sender-registration API or gates outbound sending (that's what
 *    `configured?` on the Settings tab already does). No super-admin
 *    approval step exists in this codebase (deliberately out of scope,
 *    see rcs-infobip-channel-analysis.md §2), so `status` stays
 *    "pending" once submitted until/unless that's built later.
 *
 * Same tab set / duplication approach as social-inbox-settings.tsx
 * (Facebook/Instagram): Collaborators/Business Hours/CSAT are close
 * copies of website-inbox-settings.tsx's own (same channel-agnostic
 * inbox-api endpoints) — duplicated rather than shared, to avoid
 * touching any of the other already-working settings pages.
 */

type DaySchedule = { enabled: boolean; open: string; close: string };
type WorkingHourRow = {
  day_of_week: number;
  closed_all_day: boolean;
  open_all_day: boolean;
  open_hour: number | null;
  open_minutes: number | null;
  close_hour: number | null;
  close_minutes: number | null;
};

type CsatConfig = {
  display_type?: 'emoji' | 'star';
  message?: string;
  survey_rules?: { operator: 'contains' | 'does_not_contain'; values: string[] };
};

const DAY_ORDER: { key: string; dayOfWeek: number; label: string }[] = [
  { key: 'sun', dayOfWeek: 0, label: 'Sunday' },
  { key: 'mon', dayOfWeek: 1, label: 'Monday' },
  { key: 'tue', dayOfWeek: 2, label: 'Tuesday' },
  { key: 'wed', dayOfWeek: 3, label: 'Wednesday' },
  { key: 'thu', dayOfWeek: 4, label: 'Thursday' },
  { key: 'fri', dayOfWeek: 5, label: 'Friday' },
  { key: 'sat', dayOfWeek: 6, label: 'Saturday' },
];

const TABS = [
  { key: 'settings', label: 'Settings' },
  { key: 'collaborators', label: 'Collaborators' },
  { key: 'business-hours', label: 'Business Hours' },
  { key: 'csat', label: 'CSAT' },
  { key: 'rcs-sender', label: 'RCS Sender' },
];

const TIME_OPTIONS: { value: string; label: string }[] = Array.from({ length: 48 }, (_, i) => {
  const h24 = Math.floor(i / 2);
  const m = i % 2 === 0 ? '00' : '30';
  const value = `${String(h24).padStart(2, '0')}:${m}`;
  const ampm = h24 < 12 ? 'AM' : 'PM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return { value, label: `${h12}:${m} ${ampm}` };
});

const isAllDay = (s: DaySchedule) => s.open === '00:00' && (s.close === '23:59' || s.close === '24:00');

const hoursBetween = (open: string, close: string) => {
  const [oh, om] = open.split(':').map(Number);
  const [ch, cm] = close.split(':').map(Number);
  const diff = (ch * 60 + cm - (oh * 60 + om)) / 60;
  return diff > 0 ? `${Math.round(diff * 10) / 10}h` : '';
};

const pad2 = (n: number) => String(n).padStart(2, '0');

const workingHoursToSchedule = (rows: WorkingHourRow[]): Record<string, DaySchedule> => {
  const schedule: Record<string, DaySchedule> = {};
  DAY_ORDER.forEach(({ key, dayOfWeek }) => {
    const row = rows.find((r) => r.day_of_week === dayOfWeek);
    if (!row || row.closed_all_day) {
      schedule[key] = { enabled: false, open: '09:00', close: '17:00' };
    } else if (row.open_all_day) {
      schedule[key] = { enabled: true, open: '00:00', close: '23:59' };
    } else {
      schedule[key] = {
        enabled: true,
        open: `${pad2(row.open_hour ?? 9)}:${pad2(row.open_minutes ?? 0)}`,
        close: `${pad2(row.close_hour ?? 17)}:${pad2(row.close_minutes ?? 0)}`,
      };
    }
  });
  return schedule;
};

const scheduleToWorkingHours = (schedule: Record<string, DaySchedule>): WorkingHourRow[] =>
  DAY_ORDER.map(({ key, dayOfWeek }) => {
    const s = schedule[key] || { enabled: false, open: '09:00', close: '17:00' };
    if (!s.enabled) {
      return {
        day_of_week: dayOfWeek,
        closed_all_day: true,
        open_all_day: false,
        open_hour: null,
        open_minutes: null,
        close_hour: null,
        close_minutes: null,
      };
    }
    if (isAllDay(s)) {
      return {
        day_of_week: dayOfWeek,
        closed_all_day: false,
        open_all_day: true,
        open_hour: null,
        open_minutes: null,
        close_hour: null,
        close_minutes: null,
      };
    }
    const [oh, om] = s.open.split(':').map(Number);
    const [ch, cm] = s.close.split(':').map(Number);
    return {
      day_of_week: dayOfWeek,
      closed_all_day: false,
      open_all_day: false,
      open_hour: oh,
      open_minutes: om,
      close_hour: ch,
      close_minutes: cm,
    };
  });

// ── RCS Sender wizard reference data (copy matches Floatchat-web-app's
// own Step 1 cards verbatim) ────────────────────────────────────────────
const HOSTING_REGIONS = [
  { value: 'ASIA_PACIFIC', label: 'Asia Pacific' },
  { value: 'NORTH_AMERICA', label: 'North America' },
  { value: 'EUROPE', label: 'Europe' },
  { value: 'SOUTH_AMERICA', label: 'South America' },
];

const BILLING_CATEGORIES = [
  {
    value: 'non_conversational',
    label: 'Non-conversational',
    desc: 'Send one-way messages like OTPs, alerts, and promotions. Billed per message.',
  },
  {
    value: 'conversational',
    label: 'Conversational',
    desc: 'Engage in back-and-forth exchanges for tasks like product finding, troubleshooting or ticket booking. Billed per conversation within a 24-hour window, with unlimited messages.',
  },
];

const USE_CASES = [
  {
    value: 'otp',
    label: 'One-time password (OTP)',
    desc: 'Used for account authentication or secure transaction confirmation.',
    note: 'product updates, offers, or promotions.',
  },
  {
    value: 'transactional',
    label: 'Transactional',
    desc: "Send notifications and updates related to customer's products or services (e.g., alerts, confirmations, account updates).",
    note: 'offers, promotions, discounts, or upgrades.',
  },
  {
    value: 'promotional',
    label: 'Promotional',
    desc: 'Used for offers, promotions, and marketing messages to increase sales, including reminders for incomplete transactions.',
    note: 'OTPs, 2FA, or urgent transactional notifications.',
  },
  {
    value: 'multi_use',
    label: 'Multi-use',
    desc: 'Interactive two-way conversations covering multiple use cases within a 24-hour session window.',
    note: 'one-off broadcast blasts outside an active session.',
  },
];

const isValidHexColor = (v: string) => !v || /^#[0-9A-Fa-f]{6}$/.test(v);
const isValidUrl = (v: string) => !v || /^https?:\/\/\S+$/.test(v);
const isValidHttpsUrl = (v: string) => !v || /^https:\/\/\S+$/.test(v);
const SENDER_NAME_FORMAT = /^[a-zA-Z0-9_-]{1,40}$/;

const RcsInboxSettings = () => {
  const navigate = useNavigate();
  const { inboxId, tab: routeTab } = useParams<{ inboxId: string; tab?: string }>();
  const activeTab = routeTab && TABS.some((t) => t.key === routeTab) ? routeTab : 'settings';
  const setActiveTab = (tab: string) => navigate(`/channels/inboxes/${inboxId}/settings/${tab}`, { replace: true });

  const [inbox, setInbox] = useState<InboxApiInbox | null>(null);
  const [schedule, setSchedule] = useState<Record<string, DaySchedule>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);


  const [senderId, setSenderId] = useState('');
  // Hybrid credentials again, matching Floatchat-web-app's own reference
  // exactly (Channel::RcsInfobip#resolved_base_url/#resolved_api_key) --
  // an optional per-inbox override (these two), falling back to the
  // platform-wide status below when left blank. infobipApiKey is
  // write-only: never pre-filled from the loaded inbox (the backend
  // never sends the real value back), only sent on save if the admin
  // actually types a new one -- see saveInfobipCredentials.
  const [infobipBaseUrl, setInfobipBaseUrl] = useState('');
  const [infobipApiKey, setInfobipApiKey] = useState('');
  // The platform-wide fallback a channel gets when it has no override of
  // its own (Api::InboxesController#rcs_infobip_status).
  const [rcsInfobipStatus, setRcsInfobipStatus] = useState<InboxApiRcsInfobipStatus | null>(null);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const directory = useUsersDirectory();
  const [selectedAgents, setSelectedAgents] = useState<Set<string>>(new Set());

  // ── RCS Sender wizard state ───────────────────────────────────────
  const [rcsStep, setRcsStep] = useState<1 | 2 | 3>(1);
  const [rSaving, setRSaving] = useState(false);
  const [rError, setRError] = useState<string | null>(null);
  const [step1Touched, setStep1Touched] = useState(false);
  const [step2Touched, setStep2Touched] = useState(false);

  // Step 1 — sender details
  const [rSenderName, setRSenderName] = useState(''); // Channel::RcsInfobip#sender_name — the API `sender` slug
  const [rBrandName, setRBrandName] = useState('');
  const [rHostingRegion, setRHostingRegion] = useState('ASIA_PACIFIC');
  const [rBillingCategory, setRBillingCategory] = useState('non_conversational');
  const [rUseCase, setRUseCase] = useState('promotional');

  // Step 2 — public profile
  const [rDisplayName, setRDisplayName] = useState('');
  const [rDescription, setRDescription] = useState('');
  const [rBrandColor, setRBrandColor] = useState('#000000');
  const [rLogoUrl, setRLogoUrl] = useState('');
  const [rBannerUrl, setRBannerUrl] = useState('');
  const [rPhoneNumber, setRPhoneNumber] = useState('');
  const [rPhoneLabel, setRPhoneLabel] = useState('Support');
  const [rEmailAddress, setREmailAddress] = useState('');
  const [rEmailLabel, setREmailLabel] = useState('Support');
  const [rWebsiteUrl, setRWebsiteUrl] = useState('');
  const [rWebsiteLabel, setRWebsiteLabel] = useState('Website');
  const [rPrivacyUrl, setRPrivacyUrl] = useState('');
  const [rTosUrl, setRTosUrl] = useState('');

  // Direct upload for Step 2's Logo/Banner fields (lib/rcs-sender-images.ts)
  // — replaces the earlier "paste an already-hosted URL, direct upload
  // isn't supported yet" placeholder. Uploading still fills rLogoUrl/
  // rBannerUrl, the same state the manual URL field below already reads
  // from and validates (isValidHttpsUrl in step2Errors) — pasting a URL
  // by hand still works too, this just adds a second way to fill it in.
  const [logoUploading, setLogoUploading] = useState(false);
  const [bannerUploading, setBannerUploading] = useState(false);

  const handleRcsImageUpload = async (
    spec: typeof RCS_LOGO_SPEC,
    file: File | undefined,
    setUrl: (url: string) => void,
    setBusy: (busy: boolean) => void,
  ) => {
    if (!file) return;

    const check = checkRcsImageFile(file);
    if (!check.ok) {
      handleAlert({ type: 'error', text: check.reason || 'That file cannot be used.' });
      return;
    }

    // Recommended, not required — advisory only, never blocks the upload.
    const dims = await readImageDimensions(file);
    const advice = dimensionsAdvice(spec, dims);
    if (advice) handleAlert({ type: 'info', text: advice });

    setBusy(true);
    try {
      const url = await uploadRcsImage({
        inboxId: inboxId as string,
        spec,
        file,
      });
      setUrl(url);
      handleAlert({ type: 'success', text: `${spec.label} uploaded.` });
    } catch (err: any) {
      handleAlert({
        type: 'error',
        text: err?.message || 'That did not upload. Check your connection and try again — nothing has changed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const filteredUseCases = USE_CASES.filter((u) =>
    rBillingCategory === 'conversational' ? u.value === 'multi_use' : u.value !== 'multi_use'
  );
  useEffect(() => {
    if (!filteredUseCases.some((u) => u.value === rUseCase)) {
      setRUseCase(filteredUseCases[0]?.value || 'promotional');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rBillingCategory]);

  const load = async () => {
    if (!inboxId) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await getInboxApiInbox(inboxId);
      const raw = res.data?.data as InboxApiInbox;
      setInbox(raw);
      setSelectedAgents(new Set(raw.member_uuids || []));
      const wh = Array.isArray(raw.working_hours) ? (raw.working_hours as WorkingHourRow[]) : [];
      setSchedule(workingHoursToSchedule(wh));

      const c: any = raw.channel || {};
      setSenderId(c.sender_name || '');
      setInfobipBaseUrl(c.base_url || '');
      // infobipApiKey deliberately NOT set here -- write-only, see this
      // field's own declaration comment above.

      setRSenderName(c.sender_name || '');
      setRBrandName(c.brand_name || raw.name || '');
      setRHostingRegion(c.hosting_region || 'ASIA_PACIFIC');
      setRBillingCategory(c.billing_category || 'non_conversational');
      setRUseCase(c.use_case || 'promotional');

      setRDisplayName(c.display_name || '');
      setRDescription(c.description || '');
      setRBrandColor(c.brand_color || '#000000');
      setRLogoUrl(c.logo_url || '');
      setRBannerUrl(c.banner_url || '');
      setRPhoneNumber(c.phone_number || '');
      setRPhoneLabel(c.phone_label || 'Support');
      setREmailAddress(c.email_address || '');
      setREmailLabel(c.email_label || 'Support');
      setRWebsiteUrl(c.website_url || '');
      setRWebsiteLabel(c.website_label || 'Website');
      setRPrivacyUrl(c.privacy_policy_url || '');
      setRTosUrl(c.terms_of_service_url || '');

      const step = c.setup_step ?? 1;
      setRcsStep(step >= 3 ? 3 : step >= 2 ? 2 : 1);
    } catch (err: any) {
      setLoadError(err?.response?.data?.error?.message || err?.message || 'Failed to load this inbox.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load();
    getInboxApiRcsInfobipStatus()
      .then((res) => setRcsInfobipStatus((res.data?.data as InboxApiRcsInfobipStatus) || null))
      .catch(() => setRcsInfobipStatus(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inboxId]);

  const patch = (changes: Partial<InboxApiInbox>) => setInbox((prev) => (prev ? { ...prev, ...changes } : prev));

  /** `toast: false` is for callers with their own more specific inline
   * feedback (the RCS Sender wizard's step 1/2 forms, which already show
   * a step-scoped `rError` banner) -- so a save failure there doesn't
   * surface both a generic "Failed to save changes." toast AND that
   * more specific message at once. Every other caller gets the toast. */
  const save = async (body: Record<string, any>, options: { toast?: boolean; successMessage?: string } = {}) => {
    if (!inboxId) return;
    const { toast = true, successMessage = 'Changes saved.' } = options;
    setIsSaving(true);
    try {
      const res = await updateInboxApiInbox(inboxId, { inbox: body });
      const raw = res.data?.data as InboxApiInbox;
      setInbox(raw);
      if (toast) handleAlert({ type: 'success', text: successMessage });
      return raw;
    } catch (err: any) {
      if (toast) {
        handleAlert({
          type: 'error',
          text: err?.response?.data?.error?.message || err?.message || 'Failed to save changes.',
        });
      }
      throw err;
    } finally {
      setIsSaving(false);
    }
  };

  // Restored alongside infobipBaseUrl/infobipApiKey above -- see those
  // fields' own comment for why this hybrid came back. api_key
  // is only included in the payload if the admin actually typed a new
  // one, so leaving the field blank never wipes out an existing
  // override (same "blank means unchanged" convention as any other
  // write-only secret field). Use clearInfobipApiKeyOverride below to
  // explicitly drop back to the platform-wide fallback instead.
  const saveInfobipCredentials = () => {
    const channel_attributes: Record<string, any> = { base_url: infobipBaseUrl.trim() || '' };
    if (infobipApiKey.trim()) channel_attributes.api_key = infobipApiKey.trim();
    save({ name: inbox?.name, channel_attributes }, { successMessage: 'Infobip credentials saved.' })
      .then((raw) => {
        const c: any = (raw as any)?.channel || {};
        setInfobipBaseUrl(c.base_url || '');
        setInfobipApiKey('');
      })
      .catch(() => {
        // save() above already showed the error toast.
      });
  };

  // Explicit clear, separate from just saving a blank field -- typing
  // nothing into a write-only password field and hitting Save must NOT
  // silently wipe an existing key (see saveInfobipCredentials' own
  // comment), so dropping back to the platform-wide fallback needs its
  // own unambiguous action.
  const clearInfobipApiKeyOverride = () => {
    save(
      { name: inbox?.name, channel_attributes: { api_key: '' } },
      { successMessage: 'Infobip API key override cleared.' },
    )
      .then(() => {
        setInfobipApiKey('');
      })
      .catch(() => {
        // save() above already showed the error toast.
      });
  };

  const saveCollaborators = async () => {
    if (!inboxId) return;
    setIsSaving(true);
    try {
      await setInboxApiMembers(inboxId, Array.from(selectedAgents));
      await save(
        { enable_auto_assignment: inbox?.enable_auto_assignment ?? false },
        { successMessage: 'Collaborators updated.' },
      );
    } catch (err: any) {
      handleAlert({
        type: 'error',
        text: err?.response?.data?.error?.message || err?.message || 'Failed to save collaborators.',
      });
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!inboxId) return;
    setIsDeleting(true);
    try {
      await deleteInboxApiInbox(inboxId);
      handleAlert({ type: 'success', text: 'Inbox deleted.' });
      setConfirmDelete(false);
      navigate('/channels');
    } catch (err: any) {
      handleAlert({
        type: 'error',
        text: err?.response?.data?.error?.message || err?.message || 'Failed to delete this inbox.',
      });
      setIsDeleting(false);
    }
  };

  // ── RCS Sender wizard: step 1 ─────────────────────────────────────
  // Locked once Step 1 is saved (setup_step >= 2) -- EXCEPT when the
  // sender was rejected: a rejection may be about the sender name,
  // brand, or hosting region themselves, and there was previously no
  // way back into these fields to fix that and resubmit. See
  // rcs-infobip-channel-analysis.md's "resubmit after rejection"
  // follow-up.
  const step1Locked =
    (inbox?.channel as any)?.setup_step >= 2 && (inbox?.channel as any)?.status !== 'rejected';
  const step1Valid = SENDER_NAME_FORMAT.test(rSenderName.trim()) && !!rBrandName.trim();

  const submitStep1 = async () => {
    setStep1Touched(true);
    setRError(null);
    if (!step1Valid) return;
    setRSaving(true);
    try {
      const raw = await save(
        {
          channel_attributes: {
            sender_name: rSenderName.trim(),
            brand_name: rBrandName.trim(),
            hosting_region: rHostingRegion,
            billing_category: rBillingCategory,
            use_case: rUseCase,
            setup_step: 2,
          },
        },
        { toast: false },
      );
      setSenderId((raw as any)?.channel?.sender_name || rSenderName.trim());
      setRcsStep(2);
      handleAlert({ type: 'success', text: 'Sender details saved.' });
    } catch (err: any) {
      const message = err?.response?.data?.error?.message || err?.message || 'Could not save sender details.';
      setRError(message);
      handleAlert({ type: 'error', text: message });
    } finally {
      setRSaving(false);
    }
  };

  // ── RCS Sender wizard: step 2 ─────────────────────────────────────
  const step2Errors = () => {
    const errs: string[] = [];
    if (!rDisplayName.trim()) errs.push('Display name is required.');
    if (!rDescription.trim()) errs.push('Description is required.');
    if (!rLogoUrl.trim()) errs.push('Logo image URL is required.');
    else if (!isValidHttpsUrl(rLogoUrl.trim())) errs.push('Logo image URL must start with https://.');
    if (!rBannerUrl.trim()) errs.push('Banner image URL is required.');
    else if (!isValidHttpsUrl(rBannerUrl.trim())) errs.push('Banner image URL must start with https://.');
    if (!rPrivacyUrl.trim()) errs.push('Privacy policy URL is required.');
    else if (!isValidUrl(rPrivacyUrl.trim())) errs.push('Privacy policy URL must be a valid http(s) URL.');
    if (!rTosUrl.trim()) errs.push('Terms of service URL is required.');
    else if (!isValidUrl(rTosUrl.trim())) errs.push('Terms of service URL must be a valid http(s) URL.');
    if (!isValidHexColor(rBrandColor.trim())) errs.push('Color must be a hex value like #2563EB.');
    if (!rPhoneNumber.trim() && !rEmailAddress.trim() && !rWebsiteUrl.trim()) {
      errs.push('At least one contact (phone, email, or website) is required.');
    }
    return errs;
  };

  const submitStep2 = async () => {
    setStep2Touched(true);
    setRError(null);
    const errs = step2Errors();
    if (errs.length) return;
    setRSaving(true);
    try {
      await save(
        {
          channel_attributes: {
            display_name: rDisplayName.trim(),
            description: rDescription.trim(),
            brand_color: rBrandColor.trim() || null,
            logo_url: rLogoUrl.trim(),
            banner_url: rBannerUrl.trim(),
            phone_number: rPhoneNumber.trim() || null,
            phone_label: rPhoneLabel.trim() || null,
            email_address: rEmailAddress.trim() || null,
            email_label: rEmailLabel.trim() || null,
            website_url: rWebsiteUrl.trim() || null,
            website_label: rWebsiteLabel.trim() || null,
            privacy_policy_url: rPrivacyUrl.trim(),
            terms_of_service_url: rTosUrl.trim(),
            setup_step: 2,
          },
        },
        { toast: false },
      );
      setRcsStep(3);
      handleAlert({ type: 'success', text: 'Public profile saved.' });
    } catch (err: any) {
      const message = err?.response?.data?.error?.message || err?.message || 'Could not save the public profile.';
      setRError(message);
      handleAlert({ type: 'error', text: message });
    } finally {
      setRSaving(false);
    }
  };

  // ── RCS Sender wizard: step 3 ─────────────────────────────────────
  const submitForReview = async () => {
    if (!inboxId) return;
    setRSaving(true);
    setRError(null);
    try {
      const res = await submitInboxApiRcsSender(inboxId);
      const raw = res.data?.data as InboxApiInbox;
      setInbox(raw);
      handleAlert({ type: 'success', text: 'Sender submitted for review.' });
    } catch (err: any) {
      const message = err?.response?.data?.error?.message || err?.message || 'Could not submit for review.';
      setRError(message);
      handleAlert({ type: 'error', text: message });
    } finally {
      setRSaving(false);
    }
  };

  const agents = (directory.users || []).map((u: any) => ({
    uuid: u.uuid as string,
    name: `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.email || u.uuid,
    email: u.email || '',
  }));
  const toggleAgent = (uuid: string) => {
    setSelectedAgents((prev) => {
      const next = new Set(prev);
      if (next.has(uuid)) next.delete(uuid);
      else next.add(uuid);
      return next;
    });
  };

  const csat: CsatConfig = (inbox?.csat_config as CsatConfig) || {};

  if (isLoading) {
    return (
      <div className="flex h-full w-full items-center justify-center" role="status" aria-label="Loading">
        <Loader variant="blue" size="md" />
      </div>
    );
  }

  if (loadError || !inbox) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-gray-500">{loadError || 'This inbox could not be found.'}</p>
        <Button type="button" variant="outline" onClick={() => navigate('/channels')}>
          Back to Inboxes
        </Button>
      </div>
    );
  }

  const isConfigured = !!inbox.channel?.configured;
  const rcsChannel: any = inbox.channel || {};
  const setupStep = rcsChannel.setup_step || 1;
  const registrationStatus = (rcsChannel.status || 'pending').toLowerCase();
  const statusBadge =
    registrationStatus === 'approved'
      ? { text: 'Approved', cls: 'bg-green-100 text-green-700 dark:bg-green-950/40 dark:text-green-300' }
      : registrationStatus === 'rejected'
        ? { text: 'Rejected', cls: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300' }
        : setupStep >= 3
          ? { text: 'Pending review', cls: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300' }
          : { text: 'Draft · in progress', cls: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300' };

  return (
    <div className="flex h-full min-h-0 w-full flex-col gap-5 overflow-y-auto p-6">
      <div className="flex flex-col gap-1">
        <button
          type="button"
          onClick={() => navigate('/channels')}
          className="flex w-fit items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-800"
        >
          <ChevronLeft className="size-3.5" />
          Inboxes
        </button>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-gray-950 dark:text-white">{inbox.name}</h2>
        </div>
      </div>

      {!isConfigured && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
          <AlertTriangle className="size-4 shrink-0" />
          <span>
            This RCS inbox isn't configured yet — enter a Sender name on the RCS Sender tab, and set an Infobip API
            Key (see the Settings tab), either on this inbox directly or as the platform-wide default.
          </span>
        </div>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex min-h-0 flex-1 flex-col gap-4">
        <TabsList className="h-auto w-full flex-nowrap justify-start gap-3 overflow-x-auto rounded-none border-b border-gray-200 bg-white p-0 dark:border-gray-700 dark:bg-transparent">
          {TABS.map((t) => (
            <TabsTrigger
              key={t.key}
              value={t.key}
              className="shrink-0 rounded-none border-b-2 border-transparent bg-transparent px-0.5 pb-2 text-xs font-medium text-gray-500 shadow-none data-[state=active]:border-b-primary data-[state=active]:bg-transparent data-[state=active]:text-primary data-[state=active]:shadow-none dark:text-gray-400 dark:data-[state=active]:text-white"
            >
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>

        <div className="min-h-0 flex-1 overflow-y-auto pb-6 pr-1">
          {/* ---------------- Settings ---------------- */}
          <TabsContent value="settings" className="flex max-w-xl flex-col gap-5 pt-4">
            <div className="flex flex-col gap-1.5">
              <Label>Channel Avatar</Label>
              <InboxAvatar
                inboxId={inboxId as string}
                name={inbox.name}
                avatarUrl={inbox.avatar_url}
                fallbackIcon="ChatLine"
                size={64}
                allowUpload
                roundedFull
                onChange={(url) => patch({ avatar_url: url })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Inbox Name</Label>
              <Input type="text" value={inbox.name} onChange={(e) => patch({ name: e.target.value })} />
            </div>

            <div className="flex flex-col gap-4 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
              <div className="flex items-center justify-between">
                <Label>Infobip Credentials</Label>
                {isConfigured && (
                  <span className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-semibold text-green-700 dark:bg-green-950/40 dark:text-green-300">
                    Configured
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-400">
                The technical credentials InfobipRcsService uses to actually send and receive RCS messages. Leave
                either blank to use the platform default below — same as Floatchat-web-app's own setup. The
                sender's public profile (brand, display name, contact info, etc.) is on the RCS Sender tab.
              </p>
              <div className="flex flex-col gap-1.5">
                <Label>Sender ID</Label>
                <Input
                  type="text"
                  value={senderId}
                  onChange={(e) => setSenderId(e.target.value)}
                  placeholder="Set on the RCS Sender tab"
                  disabled
                />
                <p className="text-[11px] text-gray-400">Set the sender name on the RCS Sender tab — it's the same value.</p>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>Base URL</Label>
                <Input
                  type="text"
                  value={infobipBaseUrl}
                  onChange={(e) => setInfobipBaseUrl(e.target.value)}
                  placeholder={rcsInfobipStatus?.base_url || 'https://api.infobip.com'}
                />
                <p className="text-[11px] text-gray-400">
                  Leave blank to use the default ({rcsInfobipStatus?.base_url || 'https://api.infobip.com'}).
                </p>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>API Key</Label>
                <Input
                  type="password"
                  value={infobipApiKey}
                  onChange={(e) => setInfobipApiKey(e.target.value)}
                  placeholder={
                    (inbox.channel as any)?.infobip_api_key_set
                      ? '•••••••• (set on this inbox — leave blank to keep it)'
                      : rcsInfobipStatus?.configured
                        ? 'Not set — falls back to the platform key'
                        : 'Not set — no platform key configured either'
                  }
                />
                {(inbox.channel as any)?.infobip_api_key_set && (
                  <button
                    type="button"
                    className="w-fit text-[11px] text-red-600 underline hover:text-red-700 dark:text-red-400"
                    onClick={clearInfobipApiKeyOverride}
                    disabled={isSaving}
                  >
                    Clear override — use the platform key instead
                  </button>
                )}
              </div>
              <Button type="button" variant="primary" className="w-fit" disabled={isSaving} onClick={saveInfobipCredentials}>
                {isSaving ? 'Saving...' : 'Save credentials'}
              </Button>
              {isConfigured ? (
                <div className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2.5 text-xs text-green-700 dark:border-green-900 dark:bg-green-950/30 dark:text-green-300">
                  This inbox is configured to send
                  {(inbox.channel as any)?.infobip_api_key_set ? ' — using its own API key' : ' — using the platform key'}.
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-700 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
                  Not configured yet — set a Sender ID (RCS Sender tab) and an API key, here or platform-wide
                  {rcsInfobipStatus && !rcsInfobipStatus.configured ? ' (no platform key is set either)' : ''}.
                </div>
              )}
            </div>

            <div className="mt-2 flex flex-col gap-2 rounded-xl border border-red-200 p-4 dark:border-red-900">
              <Label className="text-red-700 dark:text-red-300">Delete this inbox</Label>
              <p className="text-xs text-gray-400">
                This permanently removes the inbox and every conversation in it. This can't be undone.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-fit border-red-300 text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 className="mr-1.5 size-3.5" />
                Delete inbox
              </Button>
            </div>

            <AlertConfirm
              open={confirmDelete}
              setOpen={setConfirmDelete}
              headerText="Delete this inbox?"
              descriptionTextComp={
                <div className="text-sm text-gray-600 dark:text-gray-300">
                  This permanently removes <strong>{inbox.name}</strong> and every conversation in it. This
                  can&apos;t be undone.
                </div>
              }
              confirmBtnText="Yes, delete this inbox"
              closeBtnText="Cancel"
              apiLoading={isDeleting}
              onConfirm={handleDelete}
            />
          </TabsContent>

          {/* ---------------- Collaborators ---------------- */}
          <TabsContent value="collaborators" className="flex max-w-xl flex-col gap-4 pt-4">
            <Label>Agents</Label>
            <p className="text-xs text-gray-400">Add or remove agents from this inbox. Leave empty to allow every agent.</p>
            <AgentTagInput agents={agents} selectedIds={selectedAgents} onToggle={toggleAgent} />
            <Button type="button" variant="primary" className="w-fit" disabled={isSaving} onClick={saveCollaborators}>
              {isSaving ? 'Saving...' : 'Update'}
            </Button>

            <div className="mt-4 flex flex-col gap-3 border-t border-gray-100 pt-4 dark:border-gray-700">
              <Label>Conversation Assignment</Label>
              <div className="flex items-center justify-between rounded-xl border border-gray-200 p-4 dark:border-gray-700">
                <div>
                  <div className="text-sm font-medium text-gray-800 dark:text-gray-200">
                    Enable automatic conversation assignment
                  </div>
                  <p className="text-xs text-gray-400">Automatically assign incoming conversations to available agents.</p>
                </div>
                <Switch
                  checked={!!inbox.enable_auto_assignment}
                  onCheckedChange={(c) => {
                    patch({ enable_auto_assignment: c === true });
                    save({ enable_auto_assignment: c === true });
                  }}
                />
              </div>
            </div>
          </TabsContent>

          {/* ---------------- Business Hours ---------------- */}
          <TabsContent value="business-hours" className="flex max-w-3xl flex-col gap-5 pt-4">
            <div className="flex items-start justify-between gap-4 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
              <div>
                <div className="text-sm font-medium text-gray-800 dark:text-gray-200">
                  Enable business availability for this inbox
                </div>
                <p className="mt-1 text-xs text-gray-400">
                  Outside available hours, contacts see the message below instead of an active agent.
                </p>
              </div>
              <Switch checked={!!inbox.working_hours_enabled} onCheckedChange={(c) => patch({ working_hours_enabled: c === true })} />
            </div>

            {inbox.working_hours_enabled && (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label>Unavailable message for contacts</Label>
                  <RichTextField
                    value={inbox.out_of_office_message || ''}
                    onChange={(html) => patch({ out_of_office_message: html })}
                    maxLength={300}
                    placeholder="We are unavailable at the moment. Leave a message and we'll get back to you."
                    minHeight={100}
                  />
                </div>

                <div className="grid gap-2 sm:grid-cols-[10rem_1fr] sm:items-center sm:gap-4">
                  <Label>Select timezone</Label>
                  <TimezoneCombobox value={inbox.timezone || 'UTC'} onChange={(iana) => patch({ timezone: iana })} className="w-full" />
                </div>

                <div className="overflow-hidden rounded-xl border border-gray-200 dark:border-gray-700">
                  <div className="grid grid-cols-[8rem_1fr_4rem] gap-4 border-b border-gray-200 bg-gray-50 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:border-gray-700 dark:bg-gray-800">
                    <span>Day</span>
                    <span>Availability</span>
                    <span className="text-right">Hours</span>
                  </div>
                  <div className="flex flex-col divide-y divide-gray-100 dark:divide-gray-700">
                    {DAY_ORDER.map((d) => {
                      const sched: DaySchedule = schedule[d.key] || { enabled: false, open: '09:00', close: '17:00' };
                      const setDay = (chg: Partial<DaySchedule>) =>
                        setSchedule((prev) => ({ ...prev, [d.key]: { ...sched, ...chg } }));
                      const allDay = isAllDay(sched);
                      return (
                        <div key={d.key} className="grid grid-cols-[8rem_1fr_4rem] items-center gap-4 px-4 py-3.5 text-sm">
                          <label className="flex items-center gap-2.5">
                            <Checkbox checked={sched.enabled} onCheckedChange={(c) => setDay({ enabled: c === true })} />
                            <span className={sched.enabled ? 'font-medium text-gray-800 dark:text-gray-200' : 'text-gray-500'}>
                              {d.label}
                            </span>
                          </label>
                          {sched.enabled ? (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                              <label className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-400">
                                <Checkbox
                                  checked={allDay}
                                  onCheckedChange={(c) =>
                                    setDay(c === true ? { open: '00:00', close: '23:59' } : { open: '09:00', close: '17:00' })
                                  }
                                />
                                All-Day
                              </label>
                              <select
                                value={sched.open}
                                disabled={allDay}
                                onChange={(e) => setDay({ open: e.target.value })}
                                className="min-h-8 rounded-lg border border-gray-300 bg-white px-2 text-xs text-gray-700 outline-none focus:border-primary disabled:bg-gray-50 disabled:text-gray-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200"
                              >
                                {TIME_OPTIONS.map((t) => (
                                  <option key={t.value} value={t.value}>
                                    {t.label}
                                  </option>
                                ))}
                              </select>
                              <span className="text-gray-400">—</span>
                              <select
                                value={sched.close}
                                disabled={allDay}
                                onChange={(e) => setDay({ close: e.target.value })}
                                className="min-h-8 rounded-lg border border-gray-300 bg-white px-2 text-xs text-gray-700 outline-none focus:border-primary disabled:bg-gray-50 disabled:text-gray-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200"
                              >
                                {TIME_OPTIONS.map((t) => (
                                  <option key={t.value} value={t.value}>
                                    {t.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ) : (
                            <span className="text-xs italic text-gray-400">Unavailable</span>
                          )}
                          <span className="justify-self-end">
                            {sched.enabled && (
                              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                                {hoursBetween(sched.open, allDay ? '24:00' : sched.close)}
                              </span>
                            )}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            <Button
              type="button"
              variant="primary"
              className="w-fit self-end"
              disabled={isSaving}
              onClick={() =>
                save({
                  working_hours_enabled: inbox.working_hours_enabled,
                  out_of_office_message: inbox.out_of_office_message,
                  timezone: inbox.timezone,
                  working_hours: scheduleToWorkingHours(schedule),
                })
              }
            >
              {isSaving ? 'Saving...' : 'Update business hours settings'}
            </Button>
          </TabsContent>

          {/* ---------------- CSAT ---------------- */}
          <TabsContent value="csat" className="flex max-w-xl flex-col gap-5 pt-4">
            <div className="flex items-start justify-between gap-4 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
              <div>
                <div className="text-sm font-medium text-gray-800 dark:text-gray-200">Enable CSAT</div>
                <p className="mt-1 text-xs text-gray-400">
                  Automatically trigger a satisfaction survey at the end of conversations.
                </p>
              </div>
              <Switch checked={!!inbox.csat_survey_enabled} onCheckedChange={(c) => patch({ csat_survey_enabled: c === true })} />
            </div>

            {inbox.csat_survey_enabled && (
              <>
                <div className="flex flex-col gap-2">
                  <Label>Display type</Label>
                  <div className="flex flex-wrap gap-3">
                    {(['emoji', 'star'] as const).map((opt) => {
                      const selected = (csat.display_type || 'emoji') === opt;
                      const faces = opt === 'emoji' ? ['😞', '😕', '😐', '🙂', '😍'] : ['★', '★', '★', '★', '★'];
                      return (
                        <div
                          key={opt}
                          role="radio"
                          aria-checked={selected}
                          tabIndex={0}
                          onClick={() => patch({ csat_config: { ...csat, display_type: opt } })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              patch({ csat_config: { ...csat, display_type: opt } });
                            }
                          }}
                          className={`relative flex cursor-pointer select-none items-center gap-2 rounded-xl border-2 px-5 py-3 text-2xl transition-all ${
                            selected
                              ? 'border-blue-500 bg-blue-50 ring-2 ring-blue-500/25 dark:bg-blue-950/30'
                              : 'border-gray-200 hover:border-gray-300 dark:border-gray-600'
                          }`}
                        >
                          {faces.map((f, i) => (
                            <span key={i} className={opt === 'star' ? 'text-amber-400' : ''}>
                              {f}
                            </span>
                          ))}
                          {selected && (
                            <span className="absolute -right-2 -top-2 flex size-5 items-center justify-center rounded-full bg-blue-500 text-white">
                              <Check className="size-3" />
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Message</Label>
                  <RichTextField
                    value={csat.message || ''}
                    onChange={(html) => patch({ csat_config: { ...csat, message: html } })}
                    maxLength={200}
                    placeholder="Please enter a message to show users with the form"
                    minHeight={110}
                  />
                </div>
                <CsatSurveyRulePicker
                  value={csatSurveyRuleFromConfig(csat)}
                  onChange={(rule) => patch({ csat_config: { ...csat, survey_rules: csatSurveyRuleToConfig(rule) } })}
                  disabled={isSaving}
                />
                <p className="text-xs italic text-gray-400">Note: CSAT surveys are sent only once per conversation.</p>
              </>
            )}

            <Button
              type="button"
              variant="primary"
              className="w-fit self-end"
              disabled={isSaving}
              onClick={() =>
                save({
                  csat_survey_enabled: inbox.csat_survey_enabled,
                  csat_config: csat,
                })
              }
            >
              {isSaving ? 'Saving...' : 'Update CSAT settings'}
            </Button>
          </TabsContent>

          {/* ---------------- RCS Sender (registration wizard) ---------------- */}
          <TabsContent value="rcs-sender" className="pt-4">
            <div className="mx-auto max-w-4xl">
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_260px] lg:items-start">
                {/* ── Left column: step content ── */}
                <div className="min-w-0">
                  {rError && (
                    <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
                      {rError}
                    </div>
                  )}

                  {/* ── Step 1: Sender details ── */}
                  {rcsStep === 1 && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        submitStep1();
                      }}
                    >
                      <h3 className="mb-1 text-xl font-bold text-gray-950 dark:text-white">Sender details</h3>
                      <p className="mb-8 text-sm text-gray-400">Start by entering basic information about your RCS sender (agent).</p>

                      <div className="mb-6">
                        <div className="mb-2 flex items-center justify-between">
                          <Label>Sender name</Label>
                          <span className="text-xs text-gray-400">{rSenderName.length}/40</span>
                        </div>
                        <Input
                          type="text"
                          value={rSenderName}
                          onChange={(e) => setRSenderName(e.target.value)}
                          disabled={step1Locked}
                          maxLength={40}
                          placeholder="e.g. acme-support"
                          className="font-mono"
                        />
                        <p className="mt-2 text-xs text-gray-400">
                          Must be unique, contain no spaces. Cannot be changed after sender creation, unless this sender was rejected -- then you can fix it here and resubmit.
                        </p>
                        {step1Touched && !SENDER_NAME_FORMAT.test(rSenderName.trim()) && (
                          <p className="mt-1 text-xs text-red-600">Letters, numbers, dashes, and underscores only (max 40).</p>
                        )}
                      </div>

                      <div className="mb-6">
                        <Label className="mb-2 block">Brand</Label>
                        <Input
                          type="text"
                          value={rBrandName}
                          onChange={(e) => setRBrandName(e.target.value)}
                          disabled={step1Locked}
                          placeholder="e.g. Acme Inc"
                        />
                        <p className="mt-2 text-xs text-gray-400">
                          Cannot be changed after sender creation, unless this sender was rejected --
                          then you can fix it here and resubmit.
                        </p>
                        {step1Touched && !rBrandName.trim() && <p className="mt-1 text-xs text-red-600">Brand is required.</p>}
                      </div>

                      <div className="mb-6">
                        <Label className="mb-2 block">Hosting region</Label>
                        <select
                          value={rHostingRegion}
                          onChange={(e) => setRHostingRegion(e.target.value)}
                          disabled={step1Locked}
                          className="w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm text-gray-900 outline-none focus:border-primary disabled:bg-gray-50 disabled:text-gray-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                        >
                          {HOSTING_REGIONS.map((r) => (
                            <option key={r.value} value={r.value}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                        <p className="mt-2 text-xs text-gray-400">
                          Cannot be changed after sender creation, unless this sender was rejected --
                          then you can fix it here and resubmit.
                        </p>
                      </div>

                      <div className="my-6 h-px bg-gray-100 dark:bg-gray-800" />

                      <div className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">Select billing category</div>
                      <p className="mb-4 text-xs text-gray-400">
                        Choose a billing category based on your messaging needs. Select non-conversational for one-way
                        messages or conversational for interactive exchanges.
                      </p>
                      <div className="mb-6 flex flex-col gap-3">
                        {BILLING_CATEGORIES.map((b) => (
                          <div
                            key={b.value}
                            role="radio"
                            aria-checked={rBillingCategory === b.value}
                            tabIndex={0}
                            onClick={() => setRBillingCategory(b.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') setRBillingCategory(b.value);
                            }}
                            className={`flex cursor-pointer gap-3 rounded-lg border p-4 transition-all ${
                              rBillingCategory === b.value
                                ? 'border-primary bg-primary/5 shadow-sm'
                                : 'border-gray-200 bg-white hover:border-gray-300 dark:border-gray-700'
                            }`}
                          >
                            <span
                              className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-2 ${
                                rBillingCategory === b.value ? 'border-primary' : 'border-gray-300'
                              }`}
                            >
                              <span
                                className={`size-2.5 rounded-full bg-primary ${rBillingCategory === b.value ? 'scale-100' : 'scale-0'}`}
                              />
                            </span>
                            <span>
                              <p className="mb-1 text-sm font-semibold text-gray-900 dark:text-gray-100">{b.label}</p>
                              <p className="text-xs leading-relaxed text-gray-400">{b.desc}</p>
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className="my-6 h-px bg-gray-100 dark:bg-gray-800" />

                      <div className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">Select use case</div>
                      <p className="mb-4 text-xs text-gray-400">
                        Use case examples must be provided for sender to be launched. Please ensure you select the
                        appropriate use case, as this will determine the sender's configuration and capabilities.
                      </p>
                      <div className="mb-8 flex flex-col gap-3">
                        {filteredUseCases.map((u) => (
                          <div
                            key={u.value}
                            role="radio"
                            aria-checked={rUseCase === u.value}
                            tabIndex={0}
                            onClick={() => setRUseCase(u.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') setRUseCase(u.value);
                            }}
                            className={`flex cursor-pointer gap-3 rounded-lg border p-4 transition-all ${
                              rUseCase === u.value
                                ? 'border-primary bg-primary/5 shadow-sm'
                                : 'border-gray-200 bg-white hover:border-gray-300 dark:border-gray-700'
                            }`}
                          >
                            <span
                              className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-2 ${
                                rUseCase === u.value ? 'border-primary' : 'border-gray-300'
                              }`}
                            >
                              <span className={`size-2.5 rounded-full bg-primary ${rUseCase === u.value ? 'scale-100' : 'scale-0'}`} />
                            </span>
                            <span className="flex-1">
                              <p className="mb-1 text-sm font-semibold text-gray-900 dark:text-gray-100">{u.label}</p>
                              <p className="mb-1 text-xs leading-relaxed text-gray-400">{u.desc}</p>
                              <p className="text-xs text-gray-400">
                                <span className="font-semibold">Not permitted:</span> {u.note}
                              </p>
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className="flex justify-end gap-3">
                        <Button type="submit" variant="primary" disabled={rSaving}>
                          {rSaving ? 'Saving...' : 'Next Step'}
                        </Button>
                      </div>
                    </form>
                  )}

                  {/* ── Step 2: Public profile ── */}
                  {rcsStep === 2 && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        submitStep2();
                      }}
                    >
                      <h3 className="mb-1 text-xl font-bold text-gray-950 dark:text-white">Public profile</h3>
                      <p className="mb-8 text-sm text-gray-400">
                        Customize how your sender appears to end users, including visual identity and business details.
                      </p>

                      <div className="mb-6">
                        <div className="mb-2 flex items-center justify-between">
                          <Label>Display name</Label>
                          <span className="text-xs text-gray-400">{rDisplayName.length}/40</span>
                        </div>
                        <Input
                          type="text"
                          value={rDisplayName}
                          onChange={(e) => setRDisplayName(e.target.value.slice(0, 40))}
                          placeholder="e.g. Acme Support"
                        />
                      </div>

                      <div className="mb-6">
                        <div className="mb-2 flex items-center justify-between">
                          <Label>Description</Label>
                          <span className="text-xs text-gray-400">{rDescription.length}/100</span>
                        </div>
                        <textarea
                          value={rDescription}
                          onChange={(e) => setRDescription(e.target.value.slice(0, 100))}
                          placeholder="Short description of your brand"
                          rows={3}
                          className="w-full rounded-lg border border-gray-300 bg-white px-4 py-3 text-sm text-gray-900 outline-none focus:border-primary dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                        />
                      </div>

                      <div className="mb-6">
                        <Label className="mb-2 block">Color</Label>
                        <div className="flex items-center gap-2">
                          <span className="text-sm text-gray-400">#</span>
                          <Input
                            type="text"
                            value={rBrandColor.replace('#', '')}
                            onChange={(e) => setRBrandColor(`#${e.target.value.replace(/[^0-9A-Fa-f]/g, '').slice(0, 6)}`)}
                            className="font-mono"
                          />
                          <input
                            type="color"
                            value={/^#[0-9A-Fa-f]{6}$/.test(rBrandColor) ? rBrandColor : '#000000'}
                            onChange={(e) => setRBrandColor(e.target.value)}
                            className="h-10 w-14 cursor-pointer rounded-md border border-gray-300 dark:border-gray-600"
                          />
                        </div>
                        <p className="mt-2 text-xs text-gray-400">The contrast ratio must be at least 4.5:1 for white.</p>
                      </div>

                      <div className="mb-6 flex items-start gap-2 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-xs text-blue-800 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-300">
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                        We recommend you provide all contact information. At least one is required.
                      </div>

                      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="flex flex-col gap-1.5">
                          <Label>Label for phone</Label>
                          <Input type="text" value={rPhoneLabel} onChange={(e) => setRPhoneLabel(e.target.value)} />
                        </div>
                        <div className="flex flex-col gap-1.5">
                          <Label>Primary phone number</Label>
                          <Input type="text" value={rPhoneNumber} onChange={(e) => setRPhoneNumber(e.target.value)} placeholder="7506573138" />
                        </div>
                      </div>

                      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="flex flex-col gap-1.5">
                          <Label>Label for email</Label>
                          <Input type="text" value={rEmailLabel} onChange={(e) => setREmailLabel(e.target.value)} />
                        </div>
                        <div className="flex flex-col gap-1.5">
                          <Label>Primary email</Label>
                          <Input
                            type="email"
                            value={rEmailAddress}
                            onChange={(e) => setREmailAddress(e.target.value)}
                            placeholder="info@example.com"
                          />
                        </div>
                      </div>

                      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="flex flex-col gap-1.5">
                          <Label>Label for website</Label>
                          <Input type="text" value={rWebsiteLabel} onChange={(e) => setRWebsiteLabel(e.target.value)} />
                        </div>
                        <div className="flex flex-col gap-1.5">
                          <Label>Primary website</Label>
                          <Input
                            type="text"
                            value={rWebsiteUrl}
                            onChange={(e) => setRWebsiteUrl(e.target.value)}
                            placeholder="https://www.example.com"
                          />
                        </div>
                      </div>

                      <div className="mb-6 flex flex-col gap-1.5">
                        <Label>Banner image URL</Label>
                        <label
                          htmlFor="rcs-banner-upload"
                          className={`flex cursor-pointer items-center gap-2 rounded-lg border border-dashed px-4 py-3 text-xs transition-colors ${
                            bannerUploading
                              ? 'border-gray-300 text-gray-400 dark:border-gray-600'
                              : 'border-gray-300 text-gray-500 hover:border-primary hover:text-primary dark:border-gray-600 dark:text-gray-400'
                          }`}
                        >
                          <Upload className="size-4 shrink-0" />
                          {bannerUploading ? 'Uploading…' : 'Click to upload, or paste an already-hosted image URL below.'}
                        </label>
                        <input
                          id="rcs-banner-upload"
                          type="file"
                          accept="image/png,image/jpeg"
                          className="hidden"
                          disabled={bannerUploading}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            handleRcsImageUpload(RCS_BANNER_SPEC, file, setRBannerUrl, setBannerUploading);
                          }}
                        />
                        <Input
                          type="text"
                          value={rBannerUrl}
                          onChange={(e) => setRBannerUrl(e.target.value)}
                          placeholder="https://example.com/banner.png"
                        />
                        <p className="text-[11px] text-gray-400">
                          Supported: .jpg, .jpeg, .png. Recommended dimensions: 1440 × 448 px. Max size: 1 MB. Must use https://.
                        </p>
                      </div>

                      <div className="mb-6 flex flex-col gap-1.5">
                        <Label>Logo image URL</Label>
                        <label
                          htmlFor="rcs-logo-upload"
                          className={`flex cursor-pointer items-center gap-2 rounded-lg border border-dashed px-4 py-3 text-xs transition-colors ${
                            logoUploading
                              ? 'border-gray-300 text-gray-400 dark:border-gray-600'
                              : 'border-gray-300 text-gray-500 hover:border-primary hover:text-primary dark:border-gray-600 dark:text-gray-400'
                          }`}
                        >
                          <Upload className="size-4 shrink-0" />
                          {logoUploading ? 'Uploading…' : 'Click to upload, or paste an already-hosted image URL below.'}
                        </label>
                        <input
                          id="rcs-logo-upload"
                          type="file"
                          accept="image/png,image/jpeg"
                          className="hidden"
                          disabled={logoUploading}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            handleRcsImageUpload(RCS_LOGO_SPEC, file, setRLogoUrl, setLogoUploading);
                          }}
                        />
                        <Input
                          type="text"
                          value={rLogoUrl}
                          onChange={(e) => setRLogoUrl(e.target.value)}
                          placeholder="https://example.com/logo.png"
                        />
                        <p className="text-[11px] text-gray-400">
                          Supported: .jpg, .jpeg, .png. Recommended dimensions: 224 × 224 px. Max size: 1 MB. Must use https://.
                        </p>
                      </div>

                      <div className="mb-6 flex flex-col gap-1.5">
                        <Label>Privacy policy URL</Label>
                        <Input
                          type="text"
                          value={rPrivacyUrl}
                          onChange={(e) => setRPrivacyUrl(e.target.value)}
                          placeholder="https://example.com/privacy"
                        />
                        <p className="text-[11px] text-gray-400">Must be a valid HTTP or HTTPS URL.</p>
                      </div>

                      <div className="mb-8 flex flex-col gap-1.5">
                        <Label>Terms of service URL</Label>
                        <Input
                          type="text"
                          value={rTosUrl}
                          onChange={(e) => setRTosUrl(e.target.value)}
                          placeholder="https://example.com/terms"
                        />
                        <p className="text-[11px] text-gray-400">Must be a valid HTTP or HTTPS URL.</p>
                      </div>

                      {step2Touched && step2Errors().length > 0 && (
                        <div className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
                          <ul className="list-inside list-disc space-y-0.5">
                            {step2Errors().map((e) => (
                              <li key={e}>{e}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-3">
                        <Button type="button" variant="outline" onClick={() => setRcsStep(1)}>
                          Back
                        </Button>
                        <Button type="submit" variant="primary" disabled={rSaving}>
                          {rSaving ? 'Saving...' : 'Save & Continue'}
                        </Button>
                      </div>
                    </form>
                  )}

                  {/* ── Step 3: Submit for review ── */}
                  {rcsStep === 3 && (
                    <div>
                      <h3 className="mb-1 text-xl font-bold text-gray-950 dark:text-white">Submit for review</h3>
                      <p className="mb-8 text-sm text-gray-400">
                        Review your sender details below, then submit. A company admin approves or rejects it from
                        this same tab once it's submitted — there's no automated carrier registration in this build.
                      </p>

                      <div className="mb-6 grid grid-cols-1 gap-4 rounded-xl border border-gray-200 p-4 text-sm sm:grid-cols-2 dark:border-gray-700">
                        <div>
                          <p className="text-xs text-gray-400">Sender name</p>
                          <p className="font-mono font-medium text-gray-900 dark:text-gray-100">{rSenderName || '—'}</p>
                        </div>
                        <div>
                          <p className="text-xs text-gray-400">Brand</p>
                          <p className="font-medium text-gray-900 dark:text-gray-100">{rBrandName || '—'}</p>
                        </div>
                        <div>
                          <p className="text-xs text-gray-400">Hosting region</p>
                          <p className="font-medium text-gray-900 dark:text-gray-100">
                            {HOSTING_REGIONS.find((r) => r.value === rHostingRegion)?.label || rHostingRegion}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-gray-400">Billing / use case</p>
                          <p className="font-medium text-gray-900 dark:text-gray-100">
                            {BILLING_CATEGORIES.find((b) => b.value === rBillingCategory)?.label} ·{' '}
                            {USE_CASES.find((u) => u.value === rUseCase)?.label}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-gray-400">Display name</p>
                          <p className="font-medium text-gray-900 dark:text-gray-100">{rDisplayName || '—'}</p>
                        </div>
                        <div>
                          <p className="text-xs text-gray-400">Contact</p>
                          <p className="font-medium text-gray-900 dark:text-gray-100">
                            {[rPhoneNumber, rEmailAddress, rWebsiteUrl].filter(Boolean).join(' · ') || '—'}
                          </p>
                        </div>
                      </div>

                      {registrationStatus === 'rejected' && (
                        <div className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
                          {rcsChannel.rejection_reason && (
                            <p>
                              <span className="font-semibold">Rejected:</span> {rcsChannel.rejection_reason}
                            </p>
                          )}
                          <p className={rcsChannel.rejection_reason ? 'mt-1' : ''}>
                            Fix the details above (including Step 1, if needed) and resubmit for review below.
                          </p>
                        </div>
                      )}

                      {/* approve_rcs_sender now actually calls Infobip (InfobipRcsSenderRegistrationService)
                          and can come back still "pending" if Infobip itself hasn't reached a verdict yet --
                          this is that in-between state, shown so a click on Approve doesn't look like it did
                          nothing. See that service's own header comment for why this isn't forced into
                          approved/rejected. */}
                      {rcsChannel.infobip_sender_status && registrationStatus === 'pending' && setupStep >= 3 && (
                        <div className="mb-6 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-700 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-300">
                          <span className="font-semibold">Infobip status:</span> {rcsChannel.infobip_sender_status} — Infobip has not reached a final
                          verdict yet. Press Approve again later to re-check.
                        </div>
                      )}

                      {setupStep >= 3 && registrationStatus === 'pending' && (
                        <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
                          {/* Approval moved to the platform Super Admin review queue
                              (rcs-sender-super-admin-only.md) -- no per-inbox
                              Approve/Reject here anymore, company admins included. */}
                          Submitted for review. Approving/rejecting an RCS sender is now
                          handled by platform admins, not from this page.
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-3">
                        <Button type="button" variant="outline" onClick={() => setRcsStep(2)}>
                          Back
                        </Button>
                        <Button
                          type="button"
                          variant="primary"
                          disabled={rSaving || (setupStep >= 3 && registrationStatus !== 'rejected')}
                          onClick={submitForReview}
                        >
                          {rSaving
                            ? 'Submitting...'
                            : registrationStatus === 'rejected'
                              ? 'Resubmit for review'
                              : setupStep >= 3
                                ? 'Already submitted'
                                : 'Submit for review'}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>

                {/* ── Right column: sidebar + live preview ── */}
                <div className="flex flex-col gap-4">
                  <div className="rounded-xl border border-gray-200 p-4 dark:border-gray-700">
                    <p className="mb-3 text-sm font-bold text-gray-900 dark:text-gray-100">Sender setup</p>
                    <ol className="flex flex-col gap-3">
                      {[
                        { n: 1, label: 'Enter sender details' },
                        { n: 2, label: 'Create public profile' },
                        { n: 3, label: 'Submit for review' },
                      ].map((s) => (
                        <li key={s.n} className="flex items-center gap-2.5">
                          <span
                            className={`flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                              rcsStep > s.n || (s.n < 3 && setupStep > s.n)
                                ? 'bg-green-500 text-white'
                                : rcsStep === s.n
                                  ? 'bg-primary text-white'
                                  : 'bg-gray-100 text-gray-400 dark:bg-gray-800'
                            }`}
                          >
                            {rcsStep > s.n || (s.n < 3 && setupStep > s.n) ? <Check className="size-3" /> : s.n}
                          </span>
                          <span
                            className={`text-sm ${rcsStep === s.n ? 'font-bold text-gray-900 dark:text-gray-100' : 'text-gray-400'}`}
                          >
                            {s.label}
                          </span>
                        </li>
                      ))}
                    </ol>
                    <div className="my-4 h-px bg-gray-100 dark:bg-gray-800" />
                    <p className="mb-1.5 text-xs font-semibold text-gray-500">Status</p>
                    <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold ${statusBadge.cls}`}>
                      {statusBadge.text}
                    </span>
                  </div>

                  {rcsStep === 2 && (
                    <div className="rounded-xl border border-gray-200 p-4 dark:border-gray-700">
                      <div className="mx-auto flex max-w-[220px] flex-col items-center rounded-2xl border border-gray-200 bg-white px-4 py-6 text-center shadow-sm dark:border-gray-700 dark:bg-gray-900">
                        <div
                          className="mb-3 flex size-20 items-center justify-center overflow-hidden rounded-full text-2xl font-bold text-white"
                          style={{
                            background: /^#[0-9A-Fa-f]{6}$/.test(rBrandColor) ? rBrandColor : '#2563eb',
                            backgroundImage: rLogoUrl.trim() ? `url('${rLogoUrl.trim()}')` : undefined,
                            backgroundSize: 'cover',
                            backgroundPosition: 'center',
                          }}
                        >
                          {!rLogoUrl.trim() && (rDisplayName.trim()[0] || '?').toUpperCase()}
                        </div>
                        <p className="text-sm font-bold text-gray-900 dark:text-gray-100">{rDisplayName || 'Display name'}</p>
                        <p className="mt-0.5 text-xs text-gray-400">{rDescription || 'Description'}</p>
                        <div className="mt-4 flex gap-2">
                          {rPhoneNumber && (
                            <span className="flex size-8 items-center justify-center rounded-full bg-gray-100 text-[10px] text-gray-500 dark:bg-gray-800">
                              Call
                            </span>
                          )}
                          {rWebsiteUrl && (
                            <span className="flex size-8 items-center justify-center rounded-full bg-gray-100 text-[10px] text-gray-500 dark:bg-gray-800">
                              Web
                            </span>
                          )}
                          {rEmailAddress && (
                            <span className="flex size-8 items-center justify-center rounded-full bg-gray-100 text-[10px] text-gray-500 dark:bg-gray-800">
                              Mail
                            </span>
                          )}
                        </div>
                      </div>
                      <p className="mt-2 text-center text-[11px] text-gray-400">Live preview updates as you type</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
};

export default RcsInboxSettings;
