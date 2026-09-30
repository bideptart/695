import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ChevronLeft, RefreshCw, Trash2, AlertTriangle, CheckCircle2, Check, Copy } from 'lucide-react';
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
import {
  getInboxApiInbox,
  getInboxApiInboxes,
  updateInboxApiInbox,
  deleteInboxApiInbox,
  setInboxApiMembers,
  getInboxApiFacebookStatus,
  getInboxApiInstagramStatus,
  reauthorizeInboxApiFacebook,
  type InboxApiInbox,
} from '@/services/api/inbox-api';
import { loadMetaSdk } from '@/lib/channels/facebook-sdk';
import { startInstagramReauthorize } from '@/lib/channels/instagram-oauth';
import Loader from '@/components/custom/loader';

/**
 * /channels/inboxes/:inboxId/settings/:tab? — Facebook Page / Instagram
 * inbox settings, opened from the settings icon on the Channels page
 * (src/pages/channels/index.tsx), same route website-inbox-settings.tsx
 * already owns for Channel::WebWidget (see src/router/index.tsx's
 * InboxSettingsRoute wrapper for how the two are told apart).
 *
 * Built at the user's request to bring these two channel types to the
 * same settings-page parity Floatchat-web-app's Settings.vue already
 * has (project doc facebook-instagram-inbox-settings-build.md). Scoped
 * to the tabs that actually apply there per that reference's own
 * `tabs()` computed property: Settings, Collaborators, Business Hours,
 * CSAT — NOT Pre-Chat Form, which stays Website/Twilio/voice-specific.
 * The Collaborators/Business Hours/CSAT tabs below are close copies of
 * website-inbox-settings.tsx's own (same inbox-api endpoints, which are
 * already channel-agnostic — see
 * Api::InboxesController#inbox_params/#update_inbox_working_hours) —
 * duplicated rather than extracted into a shared component, to avoid
 * touching that already-working file for this build.
 *
 * A Configuration tab WAS added, though, unlike the reference this was
 * built from (user request, 2026-09-23) — it shows the webhook URL Meta
 * calls for this channel (Api::FacebookWebhookController /
 * Api::InstagramWebhookController — GET does the one-time subscribe
 * handshake, POST delivers messages), the same "copy the URL out of the
 * app so nobody has to hand-type it" pattern whatsapp-inbox-settings.tsx's
 * own Configuration tab already uses for Infobip/Twilio. There is
 * nothing per-inbox to show beyond the URL: unlike WhatsApp Cloud's own
 * webhook_verify_token (a real Channel column), Facebook and Instagram
 * share ONE app-level META_WEBHOOK_VERIFY_TOKEN env var
 * (MetaWebhookVerification#verify_meta_webhook! on inbox-api) that isn't
 * exposed through the inbox API at all, so the tab explains that instead
 * of fabricating a field with nothing real behind it.
 *
 * The Settings tab itself is channel-specific: it shows which Page/
 * Instagram account is connected (by name, not just the raw numeric
 * page_id/instagram_id — see the migration that added page_name/
 * username/name/profile_picture_url) and a "Reconnect" action for when
 * Meta invalidates the stored token (Channel::FacebookPage/
 * Channel::Instagram's `Reauthorizable` concern flips
 * `reauthorization_required`) — mirrors Floatchat-web-app's
 * FacebookReauthorize.vue / InstagramReauthorize.vue, and for Instagram
 * also warns when another inbox is already connected to the same
 * instagram_id (Floatchat-web-app's DuplicateInboxBanner.vue).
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

// Same shared Facebook Login scope as facebook-step.tsx's initial
// connect step (FACEBOOK_LOGIN_SCOPE) — duplicated rather than
// imported, since that file's constant isn't exported and re-exporting
// it just for this one shared value isn't worth coupling the wizard
// step's module to this settings page's.
const FACEBOOK_LOGIN_SCOPE =
  'pages_manage_metadata,business_management,pages_messaging,instagram_basic,pages_show_list,pages_read_engagement,instagram_manage_messages';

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

const SocialInboxSettings = () => {
  const navigate = useNavigate();
  const { inboxId, tab: routeTab } = useParams<{ inboxId: string; tab?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = routeTab && TABS.some((t) => t.key === routeTab) ? routeTab : 'settings';
  const setActiveTab = (tab: string) => navigate(`/channels/inboxes/${inboxId}/settings/${tab}`, { replace: true });

  const [inbox, setInbox] = useState<InboxApiInbox | null>(null);
  const [schedule, setSchedule] = useState<Record<string, DaySchedule>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [hasDuplicateInstagram, setHasDuplicateInstagram] = useState(false);

  const [isReconnecting, setIsReconnecting] = useState(false);
  const [reconnectError, setReconnectError] = useState<string | null>(null);
  const [reconnectSuccess, setReconnectSuccess] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const directory = useUsersDirectory();
  const [selectedAgents, setSelectedAgents] = useState<Set<string>>(new Set());

  const isFacebook = inbox?.channel_type === 'Channel::FacebookPage';
  const isInstagram = inbox?.channel_type === 'Channel::Instagram';


  const webhookUrl = `${getEnv().VITE_INBOX_API_BASE_URL}/api/webhooks/${isInstagram ? 'instagram' : 'facebook'}`;
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState(false);
  const copyWebhookUrl = () => {
    navigator.clipboard.writeText(webhookUrl).then(() => {
      setCopiedWebhookUrl(true);
      setTimeout(() => setCopiedWebhookUrl(false), 2000);
    });
  };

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

      // Duplicate-inbox check (Floatchat-web-app: DuplicateInboxBanner.vue /
      // Settings.vue's hasDuplicateInstagramInbox) — only meaningful for
      // Instagram, and only once we know this inbox's own instagram_id.
      const instagramId = raw.channel?.instagram_id;
      if (raw.channel_type === 'Channel::Instagram' && instagramId) {
        try {
          const allRes = await getInboxApiInboxes();
          const all = allRes.data?.data || [];
          const duplicate = all.some(
            (other) =>
              other.id !== raw.id &&
              other.channel_type === 'Channel::Instagram' &&
              String(other.channel?.instagram_id) === String(instagramId),
          );
          setHasDuplicateInstagram(duplicate);
        } catch {
          // Non-critical — the banner just doesn't show if this lookup fails.
          setHasDuplicateInstagram(false);
        }
      } else {
        setHasDuplicateInstagram(false);
      }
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

  // instagram-step.tsx's reauthorize-mode branch redirects back here with
  // ?reconnected=1 or ?reconnect_error=<message> once Instagram's OAuth
  // round-trip finishes — Facebook's reconnect (a same-page JS SDK popup,
  // no redirect) sets the same two pieces of state directly instead, see
  // handleReconnectFacebook below.
  useEffect(() => {
    const reconnected = searchParams.get('reconnected');
    const err = searchParams.get('reconnect_error');
    if (!reconnected && !err) return;
    if (reconnected) {
      setReconnectSuccess(true);
      load();
    }
    if (err) setReconnectError(err);
    const next = new URLSearchParams(searchParams);
    next.delete('reconnected');
    next.delete('reconnect_error');
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  const handleReconnectFacebook = async () => {
    if (!inboxId) return;
    setIsReconnecting(true);
    setReconnectError(null);
    setReconnectSuccess(false);
    try {
      const statusRes = await getInboxApiFacebookStatus();
      const appId = statusRes.data?.data?.app_id;
      if (!appId) throw new Error('Facebook connect is not configured on this server.');
      await loadMetaSdk(appId);
      if (!window.FB) throw new Error('Meta SDK failed to load.');

      window.FB.login(
        (response) => {
          const accessToken = response.authResponse?.accessToken;
          if (response.status !== 'connected' || !accessToken) {
            setReconnectError(
              response.status === 'not_authorized'
                ? "You're logged into Facebook but haven't authorized this app yet."
                : 'Facebook login was cancelled or did not complete.',
            );
            setIsReconnecting(false);
            return;
          }
          reauthorizeInboxApiFacebook(inboxId, accessToken)
            .then((res) => {
              setInbox(res.data?.data as InboxApiInbox);
              setReconnectSuccess(true);
              handleAlert({ type: 'success', text: 'Facebook Page reconnected.' });
            })
            .catch((err: any) => {
              const message =
                err?.response?.data?.error?.message || err?.message || 'Could not reconnect this Facebook Page.';
              setReconnectError(message);
              handleAlert({ type: 'error', text: message });
            })
            .finally(() => setIsReconnecting(false));
        },
        // auth_type: 'reauthorize' forces Facebook's dialog to re-prompt
        // rather than silently reusing a cached (possibly still-stale)
        // session — see facebook-sdk.ts's own comment on this option.
        { scope: FACEBOOK_LOGIN_SCOPE, auth_type: 'reauthorize' },
      );
    } catch (err: any) {
      const message = err?.message || 'Could not start Facebook login.';
      setReconnectError(message);
      handleAlert({ type: 'error', text: message });
      setIsReconnecting(false);
    }
  };

  const handleReconnectInstagram = async () => {
    if (!inboxId) return;
    setIsReconnecting(true);
    setReconnectError(null);
    setReconnectSuccess(false);
    try {
      const statusRes = await getInboxApiInstagramStatus();
      const appId = statusRes.data?.data?.app_id;
      if (!appId) throw new Error('Instagram connect is not configured on this server.');
      startInstagramReauthorize(appId, inboxId); // full-page redirect — nothing runs after this
    } catch (err: any) {
      const message = err?.message || 'Could not start Instagram login.';
      setReconnectError(message);
      handleAlert({ type: 'error', text: message });
      setIsReconnecting(false);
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
  const connectedLabel = isFacebook
    ? inbox.channel?.page_name || (inbox.channel?.page_id ? `Page ${inbox.channel.page_id}` : null)
    : isInstagram
      ? inbox.channel?.username
        ? `@${inbox.channel.username}`
        : inbox.channel?.name || (inbox.channel?.instagram_id ? `Account ${inbox.channel.instagram_id}` : null)
      : null;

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

      {needsReauth && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          <div className="flex items-center gap-2">
            <AlertTriangle className="size-4 shrink-0" />
            <span>This channel's connection was lost — reconnect to keep messages flowing.</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isReconnecting}
            onClick={isFacebook ? handleReconnectFacebook : handleReconnectInstagram}
            className="shrink-0 border-red-300 text-red-700 hover:bg-red-100 dark:border-red-800 dark:text-red-300"
          >
            <RefreshCw className="mr-1.5 size-3.5" />
            {isReconnecting ? 'Reconnecting...' : 'Click to reconnect'}
          </Button>
        </div>
      )}

      {hasDuplicateInstagram && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
          <AlertTriangle className="size-4 shrink-0" />
          <span>Another inbox is already connected to this same Instagram account. Messages may be split between them.</span>
        </div>
      )}

      {reconnectSuccess && !needsReauth && (
        <div className="flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700 dark:border-green-900 dark:bg-green-950/30 dark:text-green-300">
          <CheckCircle2 className="size-4 shrink-0" />
          <span>Reconnected successfully.</span>
        </div>
      )}

      {reconnectError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          {reconnectError}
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
                fallbackIcon={isFacebook ? 'Messanger' : 'Instagram'}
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
              <Label>Connected {isFacebook ? 'Facebook Page' : 'Instagram Account'}</Label>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {isInstagram && inbox.channel?.profile_picture_url && (
                    <img
                      src={inbox.channel.profile_picture_url}
                      alt=""
                      className="size-8 rounded-full border border-gray-200 object-cover dark:border-gray-700"
                    />
                  )}
                  <span className="text-sm text-gray-700 dark:text-gray-200">
                    {connectedLabel || 'Not available'}
                  </span>
                  {!needsReauth && (
                    <span className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-semibold text-green-700 dark:bg-green-950/40 dark:text-green-300">
                      Connected
                    </span>
                  )}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isReconnecting}
                  onClick={isFacebook ? handleReconnectFacebook : handleReconnectInstagram}
                >
                  <RefreshCw className="mr-1.5 size-3.5" />
                  {isReconnecting ? 'Reconnecting...' : 'Reconnect'}
                </Button>
              </div>
              <p className="text-xs text-gray-400">
                {isFacebook
                  ? 'Reconnect if Facebook Messenger stops delivering messages for this Page.'
                  : 'Reconnect if Instagram DMs stop arriving for this account.'}
              </p>
            </div>

            <Button type="button" variant="primary" className="w-fit" disabled={isSaving} onClick={() => save({ name: inbox.name })}>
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

          <TabsContent value="configuration" className="flex max-w-xl flex-col gap-5 pt-4">
            <div className="flex flex-col gap-1.5 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
              <Label>Webhook URL</Label>
              <p className="text-xs text-gray-400">
                Paste this into the {isInstagram ? 'Instagram' : 'Facebook Page'} webhook subscription in the Meta App
                dashboard. It must be publicly reachable (use your tunnel host when running locally).
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 truncate rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-300">
                  {webhookUrl}
                </code>
                <Button type="button" variant="outline" size="sm" onClick={copyWebhookUrl}>
                  {copiedWebhookUrl ? <Check className="size-3.5 text-green-600" /> : <Copy className="size-3.5" />}
                </Button>
              </div>
            </div>
            <div className="flex flex-col gap-1.5 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
              <Label>Verify Token</Label>
              <p className="text-xs text-gray-400">
                Facebook and Instagram share a single app-level verify token (META_WEBHOOK_VERIFY_TOKEN), set on the
                inbox-api server rather than per inbox. Use whatever value is configured there when Meta asks for one
                during the webhook subscription handshake.
              </p>
            </div>
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
};

export default SocialInboxSettings;
