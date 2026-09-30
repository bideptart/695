import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, Trash2, AlertTriangle, Check, RefreshCw, Copy } from 'lucide-react';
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
import { getEnv, handleAlert } from '@/lib/utils';
import AlertConfirm from '@/components/custom/alert-confirm';
import { getInboxApiInbox, updateInboxApiInbox, deleteInboxApiInbox, setInboxApiMembers, syncWhatsappTemplates, type InboxApiInbox } from '@/services/api/inbox-api';
import Loader from '@/components/custom/loader';

/**
 * /channels/inboxes/:inboxId/settings/:tab? — WhatsApp inbox settings.
 * Covers all three WhatsApp-capable backends this build has (told apart
 * by `channel_type` + `channel.medium` — see inbox-settings-route.tsx and
 * channel-type-mapping.ts's getChannelTypeKeyForInbox):
 *   - Channel::Whatsapp        — Meta Cloud API or 360dialog (`provider`)
 *   - Channel::WhatsappInfobip — a dedicated Infobip WhatsApp integration
 *   - Channel::TwilioSms (medium: 'whatsapp') — WhatsApp via Twilio
 *
 * Gap-audit build: WhatsApp had no settings screen at all before this
 * (every WhatsApp-backed inbox routed to a disabled "coming soon"
 * button — see channels/index.tsx's SETTINGS_SUPPORTED_CHANNEL_TYPES),
 * so Business Hours and CSAT couldn't be configured for it even though
 * the backend already handles both the same way for every channel type.
 * Collaborators/Business Hours/CSAT tabs below are close copies of
 * social-inbox-settings.tsx's own (same inbox-api endpoints) —
 * duplicated rather than extracted into a shared component, matching
 * this codebase's existing convention for these settings screens.
 *
 * The Settings tab branches on which of the three backends this inbox
 * actually is, since each has different identity/credential columns
 * (see Inbox#channel_summary's Channel::Whatsapp/WhatsappInfobip/
 * TwilioSms cases). Every secret column (access_token/d360_api_key/
 * infobip_api_key/auth_token/api_key_secret) is write-only here, same
 * "only touch it when the client actually typed a new value" rule
 * email-inbox-settings.tsx's IMAP/SMTP password fields already use —
 * the backend never sends these back (see Api::InboxesController#
 * update_channel_attributes!'s new Channel::Whatsapp/WhatsappInfobip/
 * TwilioSms branches), only a `*_set` boolean saying whether one is
 * currently stored.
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
  { key: 'configuration', label: 'Configuration' },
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
      return { day_of_week: dayOfWeek, closed_all_day: true, open_all_day: false, open_hour: null, open_minutes: null, close_hour: null, close_minutes: null };
    }
    if (isAllDay(s)) {
      return { day_of_week: dayOfWeek, closed_all_day: false, open_all_day: true, open_hour: null, open_minutes: null, close_hour: null, close_minutes: null };
    }
    const [oh, om] = s.open.split(':').map(Number);
    const [ch, cm] = s.close.split(':').map(Number);
    return { day_of_week: dayOfWeek, closed_all_day: false, open_all_day: false, open_hour: oh, open_minutes: om, close_hour: ch, close_minutes: cm };
  });

const WhatsappInboxSettings = () => {
  const navigate = useNavigate();
  const { inboxId, tab: routeTab } = useParams<{ inboxId: string; tab?: string }>();
  const activeTab = routeTab && TABS.some((t) => t.key === routeTab) ? routeTab : 'settings';
  const setActiveTab = (tab: string) => navigate(`/channels/inboxes/${inboxId}/settings/${tab}`, { replace: true });

  const [inbox, setInbox] = useState<InboxApiInbox | null>(null);
  const [schedule, setSchedule] = useState<Record<string, DaySchedule>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Infobip is still write-only (out of scope for the 2026-09-18 "show
  // the live key" request below -- Infobip stays on the old "currently
  // set, blank to keep" convention).
  const [infobipApiKey, setInfobipApiKey] = useState('');
  const [infobipBaseUrl, setInfobipBaseUrl] = useState('');

  // Cloud/360dialog's single "API Key" and Twilio's Auth Token are now
  // returned decrypted by Inbox#channel_summary (user request,
  // 2026-09-18), so the Configuration tab shows the live value (Copy
  // button) instead of a write-only password field -- matching
  // Floatchat-web-app's own Configuration tab exactly. Each still has
  // its own separate "Update" input/button, same as that reference.
  const [cloudApiKeyInput, setCloudApiKeyInput] = useState('');
  const [twilioAuthTokenInput, setTwilioAuthTokenInput] = useState('');
  const [copiedWebhookToken, setCopiedWebhookToken] = useState(false);
  const [copiedCloudApiKey, setCopiedCloudApiKey] = useState(false);
  const [copiedTwilioAuthToken, setCopiedTwilioAuthToken] = useState(false);

  // Static, org-wide webhook URL to paste into Twilio's console for this
  // number's status callbacks -- resolved purely from
  // Channel::TwilioSms.find_by(phone_number:/messaging_service_sid:) on
  // the incoming payload (see TwilioWebhookProcessing#resolve_channel),
  // not a per-inbox route, so no inbox id belongs in the path. Built
  // client-side from the same VITE_INBOX_API_BASE_URL inbox-axios.tsx
  // already points every inbox-api call at -- routes.rb nests every
  // webhooks/* route (including this one) under `namespace :api, path:
  // "api"`, same as every other inbox-api endpoint the frontend calls
  // (e.g. /api/inboxes), so the path needs the /api prefix too (a bug
  // in the first version of this line -- caught 2026-09-18 debugging
  // "messages aren't arriving"). (The "A message comes in" callback URL
  // isn't shown here -- user request, 2026-09-18.)
  const twilioStatusCallbackUrl = `${getEnv().VITE_INBOX_API_BASE_URL}/api/webhooks/twilio/status`;
  const [copiedTwilioStatusCallback, setCopiedTwilioStatusCallback] = useState(false);
  const copyTwilioStatusCallback = () => {
    navigator.clipboard.writeText(twilioStatusCallbackUrl).then(() => {
      setCopiedTwilioStatusCallback(true);
      setTimeout(() => setCopiedTwilioStatusCallback(false), 2000);
    });
  };

  // Infobip's single unified webhook (inbound messages + delivery reports) --
  // Api::WebhooksController#whatsapp_infobip. Paste into the Infobip portal's
  // WhatsApp sender "Incoming message / Delivery report" URL. Must be publicly
  // reachable, so in local dev swap the host for your tunnel (e.g. ngrok).
  const infobipWebhookUrl = `${getEnv().VITE_INBOX_API_BASE_URL}/api/webhooks/whatsapp-infobip`;
  const [copiedInfobipWebhook, setCopiedInfobipWebhook] = useState(false);
  const copyInfobipWebhook = () => {
    navigator.clipboard.writeText(infobipWebhookUrl).then(() => {
      setCopiedInfobipWebhook(true);
      setTimeout(() => setCopiedInfobipWebhook(false), 2000);
    });
  };

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Auto_assignment_config.max_assignment_limit -- inbox-level, saved from
  // the Collaborators tab alongside enable_auto_assignment (only meaningful
  // once that's on). Kept as a string in state since it's a plain text
  // input; blank clears the limit (Inbox#ensure_valid_max_assignment_limit
  // treats blank as "no limit", see inbox.rb).
  const [maxAssignmentLimit, setMaxAssignmentLimit] = useState('');
  const [isSyncingTemplates, setIsSyncingTemplates] = useState(false);

  const directory = useUsersDirectory();
  const [selectedAgents, setSelectedAgents] = useState<Set<string>>(new Set());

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
      setInfobipBaseUrl(raw.channel?.infobip_base_url || '');
      setMaxAssignmentLimit(
        raw.auto_assignment_config?.max_assignment_limit != null ? String(raw.auto_assignment_config.max_assignment_limit) : '',
      );
    } catch (err: any) {
      setLoadError(err?.response?.data?.error?.message || err?.message || 'Failed to load this inbox.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inboxId]);

  const patch = (changes: Partial<InboxApiInbox>) => setInbox((prev) => (prev ? { ...prev, ...changes } : prev));

  const save = async (body: Record<string, any>) => {
    if (!inboxId) return;
    setIsSaving(true);
    try {
      const res = await updateInboxApiInbox(inboxId, { inbox: body });
      const raw = res.data?.data as InboxApiInbox;
      setInbox(raw);
      handleAlert({ type: 'success', text: 'Changes saved.' });
    } catch (err: any) {
      handleAlert({
        type: 'error',
        text: err?.response?.data?.error?.message || err?.message || 'Failed to save changes.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const saveCollaborators = async () => {
    if (!inboxId) return;
    setIsSaving(true);
    try {
      await setInboxApiMembers(inboxId, Array.from(selectedAgents));
      await save({ enable_auto_assignment: inbox?.enable_auto_assignment ?? false });
    } catch (err: any) {
      handleAlert({
        type: 'error',
        text: err?.response?.data?.error?.message || err?.message || 'Failed to save collaborators.',
      });
      setIsSaving(false);
    }
  };

  const channelType = inbox?.channel_type;
  const isCloud = channelType === 'Channel::Whatsapp';
  const isInfobip = channelType === 'Channel::WhatsappInfobip';
  const isTwilio = channelType === 'Channel::TwilioSms';

  const saveSettings = async () => {
    await save({
      name: inbox?.name,
      greeting_enabled: inbox?.greeting_enabled ?? false,
      greeting_message: inbox?.greeting_message,
      lock_to_single_conversation: inbox?.lock_to_single_conversation ?? false,
    });
  };

  const saveConfiguration = async () => {
    const channelAttrs: Record<string, any> = {};

    if (infobipBaseUrl.trim() !== (inbox?.channel?.infobip_base_url || '')) channelAttrs.infobip_base_url = infobipBaseUrl.trim();
    if (infobipApiKey.trim()) channelAttrs.infobip_api_key = infobipApiKey.trim();

    if (Object.keys(channelAttrs).length === 0) {
      handleAlert({ type: 'info', text: 'Nothing to update.' });
      return;
    }

    await save({ channel_attributes: channelAttrs });
    setInfobipApiKey('');
  };

  // Cloud/360dialog's one credential column is access_token for the Meta
  // Cloud API provider, d360_api_key for the 360dialog provider (see
  // Channel::Whatsapp#provider_service) -- never both at once.
  const cloudApiKeyField = inbox?.channel?.provider === 'whatsapp_360dialog' ? 'd360_api_key' : 'access_token';
  const currentCloudApiKey = inbox?.channel?.[cloudApiKeyField] || '';

  const updateCloudApiKey = async () => {
    if (!cloudApiKeyInput.trim()) return;
    await save({ channel_attributes: { [cloudApiKeyField]: cloudApiKeyInput.trim() } });
    setCloudApiKeyInput('');
  };

  const updateTwilioAuthToken = async () => {
    if (!twilioAuthTokenInput.trim()) return;
    await save({ channel_attributes: { auth_token: twilioAuthTokenInput.trim() } });
    setTwilioAuthTokenInput('');
  };

  const copyWebhookToken = () => {
    const token = inbox?.channel?.webhook_verify_token || '';
    if (!token) return;
    navigator.clipboard.writeText(token).then(() => {
      setCopiedWebhookToken(true);
      setTimeout(() => setCopiedWebhookToken(false), 2000);
    });
  };

  const copyCloudApiKey = () => {
    if (!currentCloudApiKey) return;
    navigator.clipboard.writeText(currentCloudApiKey).then(() => {
      setCopiedCloudApiKey(true);
      setTimeout(() => setCopiedCloudApiKey(false), 2000);
    });
  };

  const copyTwilioAuthToken = () => {
    const token = inbox?.channel?.auth_token || '';
    if (!token) return;
    navigator.clipboard.writeText(token).then(() => {
      setCopiedTwilioAuthToken(true);
      setTimeout(() => setCopiedTwilioAuthToken(false), 2000);
    });
  };

  const syncTemplates = async () => {
    if (!inboxId) return;
    setIsSyncingTemplates(true);
    try {
      await syncWhatsappTemplates(inboxId);
      handleAlert({ type: 'success', text: 'Template sync started -- approved templates will appear shortly.' });
    } catch (err: any) {
      handleAlert({
        type: 'error',
        text: err?.response?.data?.error?.message || err?.message || 'Failed to sync templates.',
      });
    } finally {
      setIsSyncingTemplates(false);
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

  const needsReauth = !!inbox.channel?.reauthorization_required;
  const providerLabel = isCloud
    ? inbox.channel?.provider === 'whatsapp_360dialog'
      ? '360dialog'
      : 'Meta Cloud API'
    : isInfobip
      ? 'Infobip'
      : 'Twilio';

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
          <span className="rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-semibold text-gray-600 dark:bg-gray-800 dark:text-gray-300">
            WhatsApp · {providerLabel}
          </span>
        </div>
      </div>

      {needsReauth && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          <AlertTriangle className="size-4 shrink-0" />
          <span>This channel's connection was lost — enter a fresh credential below to reconnect.</span>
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
                fallbackIcon="WhatsappIcon"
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

            <div className="flex flex-col gap-2 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
              <Label>Phone Number</Label>
              <div className="flex items-center gap-2">
                <span className="text-sm text-gray-700 dark:text-gray-200">{inbox.channel?.phone_number || 'Not available'}</span>
                {!needsReauth && (
                  <span className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-semibold text-green-700 dark:bg-green-950/40 dark:text-green-300">
                    Connected
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-400">This number is set at creation and can't be changed here.</p>
            </div>

            <div className="flex flex-col gap-2 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
              <div className="flex items-center justify-between">
                <Label>Enable channel greeting</Label>
                <Switch checked={!!inbox.greeting_enabled} onCheckedChange={(c) => patch({ greeting_enabled: c === true })} />
              </div>
              <p className="text-xs text-gray-400">Auto-send a greeting message when customers start a conversation.</p>
              {inbox.greeting_enabled && (
                <RichTextField
                  value={inbox.greeting_message || ''}
                  onChange={(html) => patch({ greeting_message: html })}
                  maxLength={500}
                  placeholder="Hi! Thanks for reaching out."
                  minHeight={90}
                />
              )}
            </div>

            <div className="flex items-center justify-between rounded-xl border border-gray-200 p-4 dark:border-gray-700">
              <div>
                <Label>Lock to a single conversation</Label>
                <p className="text-xs text-gray-400">Route every message from a contact into one open conversation instead of starting a new one each time.</p>
              </div>
              <Switch
                checked={!!inbox.lock_to_single_conversation}
                onCheckedChange={(c) => patch({ lock_to_single_conversation: c === true })}
              />
            </div>

            <Button type="button" variant="primary" className="w-fit" disabled={isSaving} onClick={saveSettings}>
              {isSaving ? 'Saving...' : 'Update'}
            </Button>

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
                  This permanently removes <strong>{inbox.name}</strong> and every conversation in it. This can&apos;t be undone.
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
                  <div className="text-sm font-medium text-gray-800 dark:text-gray-200">Enable automatic conversation assignment</div>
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

              {inbox.enable_auto_assignment && (
                <div className="flex flex-col gap-1.5 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
                  <Label>Max conversations per agent</Label>
                  <p className="text-xs text-gray-400">
                    Stop assigning new conversations to an agent once they're handling this many at once. Leave blank for no limit.
                  </p>
                  <Input
                    type="number"
                    min={1}
                    value={maxAssignmentLimit}
                    onChange={(e) => setMaxAssignmentLimit(e.target.value)}
                    placeholder="No limit"
                    className="max-w-[10rem]"
                  />
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    className="w-fit"
                    disabled={isSaving}
                    onClick={() =>
                      save({
                        auto_assignment_config: {
                          max_assignment_limit: maxAssignmentLimit.trim() === '' ? null : maxAssignmentLimit.trim(),
                        },
                      })
                    }
                  >
                    {isSaving ? 'Saving...' : 'Update'}
                  </Button>
                </div>
              )}
            </div>
          </TabsContent>

          {/* ---------------- Business Hours ---------------- */}
          <TabsContent value="business-hours" className="flex max-w-3xl flex-col gap-5 pt-4">
            <div className="flex items-start justify-between gap-4 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
              <div>
                <div className="text-sm font-medium text-gray-800 dark:text-gray-200">Enable business availability for this inbox</div>
                <p className="mt-1 text-xs text-gray-400">Outside available hours, contacts see the message below instead of an active agent.</p>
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
                      const setDay = (chg: Partial<DaySchedule>) => setSchedule((prev) => ({ ...prev, [d.key]: { ...sched, ...chg } }));
                      const allDay = isAllDay(sched);
                      return (
                        <div key={d.key} className="grid grid-cols-[8rem_1fr_4rem] items-center gap-4 px-4 py-3.5 text-sm">
                          <label className="flex items-center gap-2.5">
                            <Checkbox checked={sched.enabled} onCheckedChange={(c) => setDay({ enabled: c === true })} />
                            <span className={sched.enabled ? 'font-medium text-gray-800 dark:text-gray-200' : 'text-gray-500'}>{d.label}</span>
                          </label>
                          {sched.enabled ? (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                              <label className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-400">
                                <Checkbox
                                  checked={allDay}
                                  onCheckedChange={(c) => setDay(c === true ? { open: '00:00', close: '23:59' } : { open: '09:00', close: '17:00' })}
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
                <p className="mt-1 text-xs text-gray-400">Automatically trigger a satisfaction survey at the end of conversations.</p>
              </div>
              <Switch checked={!!inbox.csat_survey_enabled} onCheckedChange={(c) => patch({ csat_survey_enabled: c === true })} />
            </div>

            {inbox.csat_survey_enabled && (
              <>
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
                  WhatsApp only accepts free-form messages within 24 hours of the customer's last message. If a
                  conversation is resolved after that window closes, the survey is recorded as failed to send rather
                  than delivered — this build doesn't yet manage WhatsApp's approved message templates needed to
                  re-engage outside that window.
                </div>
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

          {/* ---------------- Configuration ---------------- */}
          <TabsContent value="configuration" className="flex max-w-xl flex-col gap-5 pt-4">
            {isCloud && (
              <>
                <div className="flex flex-col gap-1.5 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
                  <Label>Webhook Verification Token</Label>
                  <p className="text-xs text-gray-400">This token is used to verify the authenticity of the webhook endpoint.</p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 truncate rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-300">
                      {inbox.channel?.webhook_verify_token || ''}
                    </code>
                    <Button type="button" variant="outline" size="sm" onClick={copyWebhookToken}>
                      {copiedWebhookToken ? <Check className="size-3.5 text-green-600" /> : <Copy className="size-3.5" />}
                    </Button>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
                  <Label>API Key</Label>
                  <p className="text-xs text-gray-400">This API Key is used for the integration with the WhatsApp APIs.</p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 truncate rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-300">
                      {currentCloudApiKey || '—'}
                    </code>
                    <Button type="button" variant="outline" size="sm" disabled={!currentCloudApiKey} onClick={copyCloudApiKey}>
                      {copiedCloudApiKey ? <Check className="size-3.5 text-green-600" /> : <Copy className="size-3.5" />}
                    </Button>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
                  <Label>Update API Key</Label>
                  <p className="text-xs text-gray-400">Enter the new API Key to be used for the integration with the WhatsApp APIs.</p>
                  <div className="flex items-center gap-2">
                    <Input
                      type="text"
                      value={cloudApiKeyInput}
                      onChange={(e) => setCloudApiKeyInput(e.target.value)}
                      placeholder="Enter the new API Key here"
                      autoComplete="off"
                    />
                    <Button type="button" variant="primary" size="sm" disabled={isSaving || !cloudApiKeyInput.trim()} onClick={updateCloudApiKey}>
                      {isSaving ? 'Saving...' : 'Update'}
                    </Button>
                  </div>
                </div>
              </>
            )}

            {isInfobip && (
              <>
                <div className="flex flex-col gap-1.5 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
                  <Label>Webhook URL</Label>
                  <p className="text-xs text-gray-400">
                    Paste this into your Infobip WhatsApp sender's incoming-message and delivery-report URL. It must be
                    publicly reachable (use your tunnel host when running locally).
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 truncate rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-300">
                      {infobipWebhookUrl}
                    </code>
                    <Button type="button" variant="outline" size="sm" onClick={copyInfobipWebhook}>
                      {copiedInfobipWebhook ? <Check className="size-3.5 text-green-600" /> : <Copy className="size-3.5" />}
                    </Button>
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Infobip Base URL</Label>
                  <Input type="text" value={infobipBaseUrl} onChange={(e) => setInfobipBaseUrl(e.target.value)} placeholder="https://xxxx.api.infobip.com" />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Infobip API Key {inbox.channel?.infobip_api_key_set && <span className="text-gray-400">(currently set)</span>}</Label>
                  <Input
                    type="password"
                    value={infobipApiKey}
                    onChange={(e) => setInfobipApiKey(e.target.value)}
                    placeholder="Leave blank to keep the existing key"
                    autoComplete="off"
                  />
                </div>
                {inbox.channel?.status && (
                  <p className="text-xs text-gray-400">
                    Sender status: <span className="font-medium text-gray-600 dark:text-gray-300">{inbox.channel.status}</span>
                    {inbox.channel?.rejection_reason ? ` — ${inbox.channel.rejection_reason}` : ''}
                  </p>
                )}
              </>
            )}

            {isTwilio && (
              <>
                <div className="flex flex-col gap-1.5 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
                  <Label>Status Callback URL</Label>
                  <p className="text-xs text-gray-400">Optional — paste this into Twilio's "Status callback URL" to receive delivery and read receipts.</p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 truncate rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-300">
                      {twilioStatusCallbackUrl}
                    </code>
                    <Button type="button" variant="outline" size="sm" onClick={copyTwilioStatusCallback}>
                      {copiedTwilioStatusCallback ? <Check className="size-3.5 text-green-600" /> : <Copy className="size-3.5" />}
                    </Button>
                  </div>
                </div>
                <div className="flex flex-col gap-1.5 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
                  <Label>API Key</Label>
                  <p className="text-xs text-gray-400">This is the Twilio Auth Token used for the integration with Twilio.</p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 truncate rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-300">
                      {inbox.channel?.auth_token || '—'}
                    </code>
                    <Button type="button" variant="outline" size="sm" disabled={!inbox.channel?.auth_token} onClick={copyTwilioAuthToken}>
                      {copiedTwilioAuthToken ? <Check className="size-3.5 text-green-600" /> : <Copy className="size-3.5" />}
                    </Button>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
                  <Label>Update API Key</Label>
                  <p className="text-xs text-gray-400">Enter the new Auth Token to be used for the integration with Twilio.</p>
                  <div className="flex items-center gap-2">
                    <Input
                      type="text"
                      value={twilioAuthTokenInput}
                      onChange={(e) => setTwilioAuthTokenInput(e.target.value)}
                      placeholder="Enter the new Auth Token here"
                      autoComplete="off"
                    />
                    <Button type="button" variant="primary" size="sm" disabled={isSaving || !twilioAuthTokenInput.trim()} onClick={updateTwilioAuthToken}>
                      {isSaving ? 'Saving...' : 'Update'}
                    </Button>
                  </div>
                </div>
              </>
            )}

            {isInfobip && (
              <Button type="button" variant="primary" className="w-fit" disabled={isSaving} onClick={saveConfiguration}>
                {isSaving ? 'Saving...' : 'Save configuration'}
              </Button>
            )}

            {(isCloud || isTwilio) && (
              <div className="mt-2 flex flex-col gap-2 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
                <Label>Message Templates</Label>
                <p className="text-xs text-gray-400">
                  Pull this number's approved WhatsApp message templates from {isCloud ? 'Meta' : 'Twilio'} so they're
                  available to agents when starting new conversations.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-fit"
                  disabled={isSyncingTemplates}
                  onClick={syncTemplates}
                >
                  <RefreshCw className={`mr-1.5 size-3.5 ${isSyncingTemplates ? 'animate-spin' : ''}`} />
                  {isSyncingTemplates ? 'Syncing...' : 'Sync WhatsApp Templates'}
                </Button>
              </div>
            )}
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
};

export default WhatsappInboxSettings;
