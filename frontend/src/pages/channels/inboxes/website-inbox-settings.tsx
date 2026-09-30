import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, Copy, Check, RefreshCw, Eye, EyeOff, X, Codepen, SendHorizontal } from 'lucide-react';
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
import { handleAlert } from '@/lib/utils';
import {
  getInboxApiInbox,
  updateInboxApiInbox,
  setInboxApiMembers,
  regenerateInboxApiToken,
} from '@/services/api/inbox-api';
import InboxAvatar from '@/components/custom/inbox-avatar';
import Loader from '@/components/custom/loader';

/**
 * /channels/inboxes/:inboxId/settings/:tab? — Website (Channel::WebWidget)
 * inbox settings, opened from the settings icon on the Channels page
 * (src/pages/channels/index.tsx). Modeled directly on the Captain module's
 * own inbox settings screen (admin-settings/captain/inbox-detail.tsx) —
 * same tab set minus "AI Assist Configure" (inbox-api has no AI-assistant
 * concept at all, so there's nothing there to configure) — but every field
 * here is backed by a REAL inbox-api column/association rather than
 * captain-api's, and every save goes through inbox-api's single
 * `PATCH /api/inboxes/:id` (Api::InboxesController#update), not captain's
 * per-tab sub-routes.
 *
 * This intentionally works with the raw `InboxApiInbox` JSON shape rather
 * than the trimmed `Inbox` UI type (channel-interface.ts) the Channels list
 * uses — same split captain's own inbox-detail.tsx makes between its slim
 * `InboxSummary` (list) and rich local `Inbox` (detail) types. A settings
 * screen needs every field the backend actually stores; the list only
 * needs a handful.
 *
 * Scoped to Website inboxes only for now (see channels/index.tsx's
 * settings-button wiring) — every other channel type's settings screen is
 * still "coming soon" until their own channel_attributes update path is
 * wired up server-side the same way Channel::WebWidget's was here.
 */

type RawChannel = {
  website_url?: string | null;
  widget_color?: string | null;
  welcome_title?: string | null;
  welcome_tagline?: string | null;
  website_token?: string | null;
  hmac_token?: string | null;
  hmac_mandatory?: boolean | null;
  pre_chat_form_enabled?: boolean | null;
  pre_chat_form_options?: { message?: string; fields?: PreChatField[] } | null;
  reply_time?: string | null;
  continuity_via_email?: boolean | null;
  allowed_domains?: string | null;
  feature_flags?: Record<string, boolean> | null;
};

type PreChatField = {
  key: string;
  label: string;
  type: string;
  enabled: boolean;
  required: boolean;
  placeholder?: string;
};

type CsatConfig = {
  display_type?: 'emoji' | 'star';
  message?: string;
  survey_rules?: { operator: 'contains' | 'does_not_contain'; values: string[] };
};

type RawInbox = {
  id: number;
  name: string;
  channel_type: string;
  avatar_url?: string | null;
  sender_name_type?: 'friendly' | 'professional' | null;
  greeting_enabled?: boolean | null;
  greeting_message?: string | null;
  enable_email_collect?: boolean | null;
  allow_messages_after_resolved?: boolean | null;
  working_hours_enabled?: boolean | null;
  out_of_office_message?: string | null;
  timezone?: string | null;
  csat_survey_enabled?: boolean | null;
  csat_config?: CsatConfig | null;
  enable_auto_assignment?: boolean | null;
  captain_assistant_id?: number | null;
  member_uuids?: string[];
  channel?: RawChannel | null;
  [key: string]: any;
};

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
  { key: 'pre-chat-form', label: 'Pre Chat Form' },
  { key: 'configuration', label: 'Configuration' },
];

const DEFAULT_PRE_CHAT_FIELDS: PreChatField[] = [
  { key: 'emailAddress', label: 'Email Address', type: 'email', enabled: true, required: true, placeholder: 'you@example.com' },
  { key: 'name', label: 'Name', type: 'text', enabled: true, required: false, placeholder: 'Your name' },
  { key: 'phoneNumber', label: 'Phone Number', type: 'text', enabled: false, required: false, placeholder: '+1 (555) 000-0000' },
];

const fieldClass =
  'min-h-10 rounded-xl border border-gray-300 dark:border-border bg-white dark:bg-card px-3 text-sm text-gray-700 dark:text-foreground shadow-sm outline-none focus:border-primary dark:focus:border-primary focus:ring-4 focus:ring-primary/10';

// 30-minute steps, "HH:MM" (24h) values with "h:MM AM" labels.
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

/** WorkingHour rows (day_of_week 0-6, matching Rails' own wday convention
 * and this DAY_ORDER's index) -> captain-style {enabled, open, close} per
 * day-key, for the same grid UI captain's Business Hours tab already uses. */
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

/** Reverse of the above -- built to match Inbox::OFFISABLE_ATTRS exactly
 * (mcm-repos/inbox-api/app/models/inbox.rb), which is what
 * `working_hours_params` permits and `#update_working_hours` expects: a
 * full 7-row replace, one hash per day. */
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

const REPLY_TIME_LABELS: Record<string, string> = {
  in_a_few_minutes: 'in a few minutes',
  in_a_few_hours: 'in a few hours',
  in_a_day: 'in a day',
};

// Mirrors the Captain module's own widget builder preview
// (admin-settings/captain/inbox-detail.tsx's WidgetLivePreview): a live,
// client-rendered mock of the bubble -- reflects in-progress edits instantly,
// unlike an iframe pointed at /widget.html which only shows last-saved state.
const WidgetLivePreview = ({
  inbox,
  isChatOpen,
}: {
  inbox: RawInbox;
  isChatOpen: boolean;
}) => {
  const [chatState, setChatState] = useState<'active' | 'resolved' | 'csat'>('active');
  const [isClosed, setIsClosed] = useState(false);
  const [localChatMode, setLocalChatMode] = useState(isChatOpen);

  useEffect(() => {
    setLocalChatMode(isChatOpen);
    setIsClosed(false);
  }, [isChatOpen]);

  const channel = inbox.channel || {};
  const color = channel.widget_color || '#1f93ff';
  const cornerClass = 'right-3';
  const csat: CsatConfig = inbox.csat_config || {};

  const isOffline = !!inbox.working_hours_enabled;
  const offlineMessage =
    (inbox.out_of_office_message || '').replace(/<[^>]+>/g, '').trim() || 'We will be back online tomorrow';
  const replyTimeText = `Typically replies ${REPLY_TIME_LABELS[channel.reply_time || 'in_a_few_minutes'] || 'in a few minutes'}`;
  const headerSubtitle = isOffline ? offlineMessage : replyTimeText;

  const toggleWidget = () => {
    if (isClosed) {
      setIsClosed(false);
      setLocalChatMode(false);
    } else {
      setIsClosed(true);
      setLocalChatMode(false);
    }
  };

  const showCrossIcon = !isClosed && localChatMode;

  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden">
      {!isClosed && localChatMode && (
        <div className={`absolute bottom-[76px] ${cornerClass} w-[calc(100%-24px)] max-w-[320px] flex flex-col overflow-hidden rounded-2xl bg-white dark:bg-[#1c1c1e] shadow-2xl ring-1 ring-black/5 dark:ring-white/10 pointer-events-auto`} style={{ height: '480px', maxHeight: 'calc(100% - 88px)' }}>
          <div className="flex flex-col px-4 py-3" style={{ background: color }}>
            <div className="flex items-center gap-2">
              <div className="flex flex-col">
                <div className="flex items-center gap-1.5 truncate text-sm font-semibold text-white">
                  {inbox.name || 'Website'}
                  {!isOffline && <span className="size-1.5 rounded-full bg-green-400 shadow-[0_0_0_1px_rgba(255,255,255,0.2)]"></span>}
                </div>
                <div className="text-[10px] text-white/80">{headerSubtitle}</div>
              </div>
            </div>
          </div>
          <div className="flex flex-1 flex-col gap-3 overflow-y-auto bg-gray-50 dark:bg-[#1a1b1e] p-4 pointer-events-auto">
            {chatState === 'csat' ? (
              <div className="flex flex-col items-center justify-center h-full text-center text-sm text-gray-500 dark:text-muted-foreground">
                Thanks for your feedback!
              </div>
            ) : (
              <>
                {inbox.greeting_enabled && (
                  <div
                    className="max-w-[85%] self-start rounded-2xl rounded-bl-sm bg-white dark:bg-[#2c2c2e] px-4 py-2.5 text-sm text-gray-700 dark:text-gray-200 shadow-sm ring-1 ring-black/5 dark:ring-0 [&_a]:underline"
                    dangerouslySetInnerHTML={{ __html: inbox.greeting_message || 'Hi! Thanks for reaching out.' }}
                  />
                )}
                <div className="max-w-[85%] self-end rounded-2xl rounded-br-sm px-4 py-2.5 text-sm text-white shadow-sm" style={{ background: color }}>
                  Hi
                </div>
                <div className="max-w-[85%] self-start rounded-2xl rounded-bl-sm bg-white dark:bg-[#2c2c2e] px-4 py-2.5 text-sm text-gray-700 dark:text-gray-200 shadow-sm">
                  Hello
                </div>
                <div className="max-w-[85%] self-start rounded-2xl rounded-bl-sm bg-transparent px-3 py-2 text-[10px] text-gray-400 dark:text-muted-foreground mt-2 mx-auto text-center font-medium">
                  Assigned to human agent. Please wait.
                </div>

                {chatState === 'resolved' && inbox.csat_survey_enabled && (
                  <div className="mt-4 rounded-2xl bg-white dark:bg-[#2c2c2e] p-5 shadow-sm ring-1 ring-black/5 dark:ring-0">
                    <div
                      className="text-sm text-gray-700 dark:text-gray-200 mb-4 font-medium text-center [&_a]:underline"
                      dangerouslySetInnerHTML={{ __html: csat.message || 'Please rate your experience' }}
                    />
                    {(csat.display_type || 'emoji') === 'star' ? (
                      <div className="flex justify-center gap-2 text-3xl text-yellow-400">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button key={star} onClick={() => setChatState('csat')} className="hover:scale-125 transition-transform">★</button>
                        ))}
                      </div>
                    ) : (
                      <div className="flex justify-between text-2xl px-2">
                        {['😡', '😕', '😐', '🙂', '😍'].map((emoji, idx) => (
                          <button key={idx} onClick={() => setChatState('csat')} className="hover:scale-125 transition-transform">{emoji}</button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
          {chatState === 'active' && (
            <div className="flex flex-col bg-white dark:bg-[#1a1b1e]">
              <div className="flex items-center gap-2 px-4 py-3">
                <div className="flex-1 flex items-center bg-white dark:bg-black/20 rounded-lg px-3 border border-blue-500 shadow-[0_0_0_2px_rgba(59,130,246,0.1)] pointer-events-auto">
                  <input type="text" placeholder="Type your message" className="flex-1 text-[13px] bg-transparent py-2.5 outline-none text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-muted-foreground" />
                  <button className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 px-1.5 transition-colors">
                    <svg className="size-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                  </button>
                  <button className="text-gray-400 hover:text-blue-500 dark:hover:text-blue-400 pl-1.5 pr-1 transition-colors">
                    <SendHorizontal className="size-5" strokeWidth={1.5} />
                  </button>
                </div>
              </div>
              <div className="pb-4 pt-1"></div>
            </div>
          )}
        </div>
      )}
      {!isClosed && !localChatMode && (
        <div className={`absolute bottom-[76px] ${cornerClass} flex flex-col justify-between bg-white dark:bg-[#1c1c1e] rounded-[24px] shadow-2xl ring-1 ring-black/5 dark:ring-white/10 p-6 pointer-events-auto`} style={{ width: '320px', height: '480px', maxHeight: 'calc(100% - 88px)' }}>
          <div className="flex flex-col mb-5">
            {channel.welcome_title && <div className="text-[22px] font-bold text-gray-900 dark:text-white mb-1.5 leading-tight break-words">{channel.welcome_title}</div>}
            {channel.welcome_tagline && (
              <div className="text-sm text-gray-500 dark:text-gray-400 break-words" dangerouslySetInnerHTML={{ __html: channel.welcome_tagline }} />
            )}
          </div>
          <div className="rounded-[20px] bg-gray-50 dark:bg-[#2c2c2e] p-5 shadow-sm flex items-start justify-between gap-3 border border-gray-100 dark:border-white/5 pointer-events-auto">
            <div className="flex flex-col w-full">
              <div className="text-[13px] font-bold text-gray-900 dark:text-white">
                {isOffline ? 'We are away at the moment' : 'We are Online'}
              </div>
              <div className="text-xs text-gray-500 dark:text-gray-400 mb-3 mt-0.5">
                {headerSubtitle}
              </div>
              <button className="text-[11px] font-semibold text-gray-700 dark:text-gray-300 flex items-center justify-start gap-1 w-fit mt-1 cursor-default pointer-events-auto" title="Start conversation (dummy in preview)">
                Start Conversation <svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
              </button>
            </div>
          </div>
        </div>
      )}
      <div
        onClick={toggleWidget}
        className={`absolute bottom-3 ${cornerClass} flex size-14 cursor-pointer items-center justify-center rounded-full text-white shadow-xl transition-transform pointer-events-auto`}
        style={{ background: color }}
      >
        {showCrossIcon ? <X className="size-6" /> : (
          <svg viewBox="0 0 24 24" className="size-7 fill-current"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z"/></svg>
        )}
      </div>
    </div>
  );
};

const WebsiteInboxSettings = () => {
  const navigate = useNavigate();
  const { inboxId, tab: routeTab } = useParams<{ inboxId: string; tab?: string }>();
  const activeTab = routeTab && TABS.some((t) => t.key === routeTab) ? routeTab : 'settings';
  const setActiveTab = (tab: string) => navigate(`/channels/inboxes/${inboxId}/settings/${tab}`, { replace: true });

  const [inbox, setInbox] = useState<RawInbox | null>(null);
  const [schedule, setSchedule] = useState<Record<string, DaySchedule>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [showHmac, setShowHmac] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [previewTab, setPreviewTab] = useState<'preview' | 'script'>('preview');
  const [isPreviewChatOpen, setIsPreviewChatOpen] = useState(true);

  const directory = useUsersDirectory();
  const [selectedAgents, setSelectedAgents] = useState<Set<string>>(new Set());

  const load = async () => {
    if (!inboxId) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await getInboxApiInbox(inboxId);
      const raw: RawInbox = res.data?.data as RawInbox;
      setInbox(raw);
      setSelectedAgents(new Set(raw.member_uuids || []));
      const wh = Array.isArray(raw.working_hours) ? (raw.working_hours as WorkingHourRow[]) : [];
      setSchedule(workingHoursToSchedule(wh));
    } catch (err: any) {
      setLoadError(
        err?.response?.data?.error?.message || err?.message || 'Failed to load this inbox.',
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inboxId]);

  const patch = (changes: Partial<RawInbox>) =>
    setInbox((prev) => (prev ? { ...prev, ...changes } : prev));

  const patchChannel = (changes: Partial<RawChannel>) =>
    setInbox((prev) => (prev ? { ...prev, channel: { ...(prev.channel || {}), ...changes } } : prev));

  const save = async (body: Record<string, any>) => {
    if (!inboxId) return;
    setIsSaving(true);
    try {
      const res = await updateInboxApiInbox(inboxId, { inbox: body });
      const raw: RawInbox = res.data?.data as RawInbox;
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

  const regenerateHmac = async () => {
    if (!inboxId) return;
    setIsSaving(true);
    try {
      const res = await regenerateInboxApiToken(inboxId);
      const raw: RawInbox = res.data?.data as RawInbox;
      setInbox(raw);
      setShowHmac(true);
      handleAlert({ type: 'success', text: 'Secret key regenerated.' });
    } catch (err: any) {
      handleAlert({
        type: 'error',
        text: err?.response?.data?.error?.message || err?.message || 'Failed to regenerate the secret.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const embedOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  // Website-widget-consolidation (final) -- this screen only ever manages
  // NATIVE inbox-api Website inboxes (created through Api::InboxesController
  // via the channels wizard; Captain-widget inboxes have their own separate
  // screen, src/pages/admin-settings/captain/inbox-detail.tsx, untouched by
  // this file, and unreferenced from the router besides -- see
  // admin-settings/captain/inboxes.tsx's own header comment). sdk.js's
  // run() always talks to inbox-api now (see src/sdk/index.js's header
  // comment), so the snippet below doesn't need a `backend: 'inbox-api'`
  // flag anymore. `inboxApiUrl` doesn't need to be spelled out here either
  // -- sdk.js falls back to VITE_INBOX_API_BASE_URL (baked in at SDK build
  // time -- see src/sdk/index.js's DEFAULT_INBOX_API_URL) when a run() call
  // omits `inboxApiUrl`, so this deployment's backend URL isn't sitting in
  // plain text on every customer's site.
  const embedSnippet =
    inbox?.channel?.website_token
      ? `<script>
  (function(d,t) {
    var BASE_URL="${embedOrigin}";
    var g=d.createElement(t),s=d.getElementsByTagName(t)[0];
    g.src=BASE_URL+"/packs/js/sdk.js";
    g.async = true;
    s.parentNode.insertBefore(g,s);
    g.onload=function(){
      window.floatchatSDK.run({
        websiteToken: '${inbox.channel.website_token}',
        baseUrl: BASE_URL
      })
    }
  })(document,"script");
</script>`
      : '';

  const codepenData = JSON.stringify({
    title: `${inbox?.name || 'Website'} - Widget Test`,
    private: true,
    html: embedSnippet,
  });

  const copySnippet = () => {
    if (!embedSnippet) return;
    navigator.clipboard.writeText(embedSnippet).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const copySecret = () => {
    const secret = inbox?.channel?.hmac_token || '';
    if (!secret) return;
    navigator.clipboard.writeText(secret).then(() => {
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    });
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

  const csat: CsatConfig = inbox?.csat_config || {};
  const preChat = inbox?.channel?.pre_chat_form_options || {};
  const preChatFields: PreChatField[] = preChat.fields && preChat.fields.length ? preChat.fields : DEFAULT_PRE_CHAT_FIELDS;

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

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[1.5fr_1fr]">
      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex min-h-0 flex-col gap-4">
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
                fallbackIcon="WebChat"
                size={64}
                allowUpload
                roundedFull
                onChange={(url) => patch({ avatar_url: url })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Website Name</Label>
              <Input type="text" value={inbox.name} onChange={(e) => patch({ name: e.target.value })} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Website Domain</Label>
              <Input
                type="text"
                value={inbox.channel?.website_url || ''}
                onChange={(e) => patchChannel({ website_url: e.target.value })}
                placeholder="e.g. acme.com"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label>Sender name</Label>
              <div className="flex gap-3">
                {(
                  [
                    { key: 'friendly', title: 'Friendly', desc: "Use the agent's name in replies" },
                    { key: 'professional', title: 'Professional', desc: 'Use only the business name in replies' },
                  ] as const
                ).map((opt) => {
                  const selected = (inbox.sender_name_type || 'friendly') === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => patch({ sender_name_type: opt.key })}
                      className={`flex-1 rounded-xl border px-4 py-3 text-left transition-colors ${selected ? 'border-primary bg-primary/5' : 'border-gray-200 hover:border-gray-300 dark:border-gray-700'}`}
                    >
                      <div className="flex items-center gap-2">
                        <span className={`flex size-4 shrink-0 items-center justify-center rounded-full border-2 ${selected ? 'border-primary' : 'border-gray-300 dark:border-gray-600'}`}>
                          {selected && <span className="size-2 rounded-full bg-primary" />}
                        </span>
                        <span className="text-sm font-medium text-gray-800 dark:text-gray-200">{opt.title}</span>
                      </div>
                      <div className="mt-1 pl-6 text-xs text-gray-400">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Welcome Heading</Label>
              <Input
                type="text"
                value={inbox.channel?.welcome_title || ''}
                onChange={(e) => patchChannel({ welcome_title: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Welcome Tagline</Label>
              <RichTextField
                value={inbox.channel?.welcome_tagline || ''}
                onChange={(html) => patchChannel({ welcome_tagline: html })}
                maxLength={255}
              />
            </div>
            <div className="flex gap-4">
              <div className="flex flex-1 flex-col gap-1.5">
                <Label>Widget Color</Label>
                <input
                  type="color"
                  value={inbox.channel?.widget_color || '#1f93ff'}
                  onChange={(e) => patchChannel({ widget_color: e.target.value })}
                  style={{ width: 56, height: 28 }}
                  className="cursor-pointer appearance-none rounded-md border border-gray-300 p-0 dark:border-border [&::-webkit-color-swatch]:rounded-[5px] [&::-webkit-color-swatch]:border-none [&::-webkit-color-swatch-wrapper]:rounded-[5px] [&::-webkit-color-swatch-wrapper]:p-0"
                />
              </div>
              <div className="flex flex-1 flex-col gap-1.5">
                <Label>Reply time</Label>
                <select
                  value={inbox.channel?.reply_time || 'in_a_few_minutes'}
                  onChange={(e) => patchChannel({ reply_time: e.target.value })}
                  className={fieldClass}
                >
                  <option value="in_a_few_minutes">In a few minutes</option>
                  <option value="in_a_few_hours">In a few hours</option>
                  <option value="in_a_day">In a day</option>
                </select>
              </div>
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
                <Label>Enable email collect box</Label>
                <p className="text-xs text-gray-400">Enable or disable email collect box on new conversations.</p>
              </div>
              <Switch checked={!!inbox.enable_email_collect} onCheckedChange={(c) => patch({ enable_email_collect: c === true })} />
            </div>
            <div className="flex items-center justify-between rounded-xl border border-gray-200 p-4 dark:border-gray-700">
              <div>
                <Label>Allow messages after conversation resolved</Label>
                <p className="text-xs text-gray-400">Allow the end-user to send messages even after the conversation is resolved.</p>
              </div>
              <Switch
                checked={!!inbox.allow_messages_after_resolved}
                onCheckedChange={(c) => patch({ allow_messages_after_resolved: c === true })}
              />
            </div>
            <div className="flex items-center justify-between rounded-xl border border-gray-200 p-4 dark:border-gray-700">
              <div>
                <Label>Enable conversation continuity via email</Label>
                <p className="text-xs text-gray-400">Conversations continue over email if the contact's email address is known.</p>
              </div>
              <Switch
                checked={!!inbox.channel?.continuity_via_email}
                onCheckedChange={(c) => patchChannel({ continuity_via_email: c === true })}
              />
            </div>
            <Button
              type="button"
              variant="primary"
              className="w-fit"
              disabled={isSaving}
              onClick={() =>
                save({
                  name: inbox.name,
                  sender_name_type: inbox.sender_name_type,
                  greeting_enabled: inbox.greeting_enabled,
                  greeting_message: inbox.greeting_message,
                  enable_email_collect: inbox.enable_email_collect,
                  allow_messages_after_resolved: inbox.allow_messages_after_resolved,
                  channel_attributes: {
                    website_url: inbox.channel?.website_url,
                    widget_color: inbox.channel?.widget_color,
                    welcome_title: inbox.channel?.welcome_title,
                    welcome_tagline: inbox.channel?.welcome_tagline,
                    reply_time: inbox.channel?.reply_time,
                    continuity_via_email: inbox.channel?.continuity_via_email,
                  },
                })
              }
            >
              {isSaving ? 'Saving...' : 'Update'}
            </Button>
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
                  Outside available hours, visitors see the message below instead of being able to start a new
                  conversation.
                </p>
              </div>
              <Switch checked={!!inbox.working_hours_enabled} onCheckedChange={(c) => patch({ working_hours_enabled: c === true })} />
            </div>

            {inbox.working_hours_enabled && (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label>Unavailable message for visitors</Label>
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
              {isSaving ? 'Saving...' : 'Update'}
            </Button>
          </TabsContent>

          {/* ---------------- Pre Chat Form ---------------- */}
          <TabsContent value="pre-chat-form" className="flex max-w-3xl flex-col gap-5 pt-4">
            <div className="flex items-start justify-between gap-4 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
              <div>
                <div className="text-sm font-medium text-gray-800 dark:text-gray-200">Enable pre chat form</div>
                <p className="mt-1 text-xs text-gray-400">
                  Capture visitor information before they start a conversation with you.
                </p>
              </div>
              <Switch
                checked={!!inbox.channel?.pre_chat_form_enabled}
                onCheckedChange={(c) => patchChannel({ pre_chat_form_enabled: c === true })}
              />
            </div>

            {inbox.channel?.pre_chat_form_enabled && (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label>Pre chat message</Label>
                  <RichTextField
                    value={preChat.message || ''}
                    onChange={(html) => patchChannel({ pre_chat_form_options: { ...preChat, message: html } })}
                    maxLength={300}
                    placeholder="Share your queries or comments here."
                    minHeight={90}
                  />
                </div>

                <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-700">
                  <div className="min-w-[560px]">
                    <div className="grid grid-cols-[4rem_7rem_3.5rem_minmax(6rem,1fr)_minmax(6rem,1fr)] items-center gap-4 border-b border-gray-200 bg-gray-50 px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:border-gray-700 dark:bg-gray-800">
                      <span>On</span>
                      <span>Key</span>
                      <span>Required</span>
                      <span>Label</span>
                      <span>Placeholder</span>
                    </div>
                    <div className="flex flex-col divide-y divide-gray-100 dark:divide-gray-700">
                      {preChatFields.map((f, i) => {
                        const setField = (chg: Partial<PreChatField>) => {
                          const fields = [...preChatFields];
                          fields[i] = { ...fields[i], ...chg };
                          patchChannel({ pre_chat_form_options: { ...preChat, fields } });
                        };
                        return (
                          <div
                            key={f.key}
                            className="grid grid-cols-[4rem_7rem_3.5rem_minmax(6rem,1fr)_minmax(6rem,1fr)] items-center gap-4 px-4 py-3.5"
                          >
                            <Switch checked={f.enabled} onCheckedChange={(c) => setField({ enabled: c === true })} />
                            <span className="truncate font-mono text-xs text-gray-600">{f.key}</span>
                            <Checkbox checked={f.required} onCheckedChange={(c) => setField({ required: c === true })} />
                            <Input
                              type="text"
                              value={f.label}
                              disabled={!f.enabled}
                              onChange={(e) => setField({ label: e.target.value })}
                              placeholder="Label"
                            />
                            <Input
                              type="text"
                              value={f.placeholder || ''}
                              disabled={!f.enabled}
                              onChange={(e) => setField({ placeholder: e.target.value })}
                              placeholder={f.key}
                            />
                          </div>
                        );
                      })}
                    </div>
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
                  channel_attributes: {
                    pre_chat_form_enabled: inbox.channel?.pre_chat_form_enabled,
                    pre_chat_form_options: { message: preChat.message || '', fields: preChatFields },
                  },
                })
              }
            >
              {isSaving ? 'Saving...' : 'Update Pre Chat Form Settings'}
            </Button>
          </TabsContent>

          {/* AI Assistant used to be assigned here; that now happens
             directly in Captain (an assistant's own Inboxes tab —
             admin-settings/captain/inboxes.tsx — picks which inboxes it
             replies on), so this tab was a second, redundant place to set
             the same `captain_assistant_id`. Removed rather than left
             read-only, to avoid two screens disagreeing about where the
             real control lives. */}
          {/* ---------------- Configuration ---------------- */}
          {/* The embed script used to be repeated here — it now lives only in
             the Preview panel's "Script" tab (right-hand column below),
             which is the same snippet (see `embedSnippet`) plus the "Open in
             CodePen" test link, so this tab no longer duplicates it. */}
          <TabsContent value="configuration" className="flex max-w-xl flex-col gap-6 pt-4">
            <div className="flex flex-col gap-2 rounded-xl border border-gray-200 p-5 dark:border-gray-700">
              <div className="text-sm font-semibold text-gray-900 dark:text-gray-100">Allowed Domains</div>
              <p className="text-xs leading-relaxed text-gray-500 dark:text-gray-400">
                Restrict which websites can embed this widget. For security, only add domains you own and trust. Add one or more domains separated by commas. Leave blank to allow all domains (not recommended for production).
              </p>
              <textarea
                value={inbox.channel?.allowed_domains || ''}
                onChange={(e) => patchChannel({ allowed_domains: e.target.value })}
                placeholder="example.com, www.example.com, app.example.com"
                rows={3}
                className="mt-1 w-full resize-y rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 outline-none focus:border-primary dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
              />
              <Button
                type="button"
                variant="primary"
                size="sm"
                className="w-fit self-end"
                disabled={isSaving}
                onClick={() => save({ channel_attributes: { allowed_domains: inbox.channel?.allowed_domains } })}
              >
                {isSaving ? 'Saving...' : 'Update'}
              </Button>
            </div>

            <div className="flex flex-col gap-3 border-t border-gray-100 pt-5 dark:border-gray-800">
              <div className="flex items-center justify-between">
                <div className="pr-6">
                  <div className="text-sm font-semibold text-gray-900 dark:text-gray-100">Identity Validation</div>
                  <p className="mt-1 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
                    Verify user authenticity by generating secure tokens. This prevents unauthorized users from impersonating others in your chat.
                  </p>
                </div>
                <Switch
                  checked={!!inbox.channel?.hmac_mandatory}
                  onCheckedChange={(c) => {
                    const value = c === true;
                    patchChannel({ hmac_mandatory: value });
                    save({ channel_attributes: { hmac_mandatory: value } });
                  }}
                />
              </div>

              {inbox.channel?.hmac_mandatory && (
                <div className="flex flex-col gap-1.5">
                  <Label>Secret Key</Label>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 truncate rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-300">
                      {showHmac ? inbox.channel?.hmac_token || '' : '•'.repeat(32)}
                    </code>
                    <Button type="button" variant="outline" size="sm" onClick={copySecret}>
                      {copiedSecret ? <Check className="size-3.5 text-green-600" /> : 'Copy'}
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => setShowHmac((v) => !v)}>
                      {showHmac ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                    </Button>
                    <Button type="button" variant="outline" size="sm" disabled={isSaving} onClick={regenerateHmac}>
                      <RefreshCw className="size-3.5" />
                    </Button>
                  </div>
                  <p className="text-xs text-gray-400 dark:text-gray-500">With this key you can generate a secret token that can be used to verify the identity of your users.</p>
                </div>
              )}
            </div>
          </TabsContent>
        </div>
      </Tabs>

        <div className="flex w-full shrink-0 flex-col rounded-2xl bg-white dark:bg-[#1a1b1e] border border-gray-200 dark:border-white/10 p-5 text-gray-900 dark:text-white shadow-xl relative min-h-[500px]">
          <div className="flex items-center justify-between border-b border-gray-200 dark:border-gray-700">
            <div className="flex gap-4">
              <button
                type="button"
                onClick={() => setPreviewTab('preview')}
                className={`relative pb-2.5 text-xs font-medium ${previewTab === 'preview' ? 'text-gray-900 dark:text-white' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'}`}
              >
                Preview
                <span className={`absolute bottom-0 left-0 right-0 -mb-px h-0.5 ${previewTab === 'preview' ? 'bg-primary' : 'bg-transparent'}`} />
              </button>
              <button
                type="button"
                onClick={() => setPreviewTab('script')}
                className={`relative pb-2.5 text-xs font-medium ${previewTab === 'script' ? 'text-gray-900 dark:text-white' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'}`}
              >
                Script
                <span className={`absolute bottom-0 left-0 right-0 -mb-px h-0.5 ${previewTab === 'script' ? 'bg-primary' : 'bg-transparent'}`} />
              </button>
            </div>
            {previewTab === 'preview' && (
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-gray-500 dark:text-gray-400">Chat mode</span>
                <Switch
                  checked={isPreviewChatOpen}
                  onCheckedChange={(c) => setIsPreviewChatOpen(c === true)}
                  className="data-[state=checked]:bg-blue-600 data-[state=unchecked]:bg-gray-300 dark:data-[state=unchecked]:bg-gray-700 scale-75 origin-right"
                />
              </div>
            )}
          </div>

          <div className="mt-6 flex-1 relative flex flex-col">
            {previewTab === 'preview' ? (
              <WidgetLivePreview inbox={inbox} isChatOpen={isPreviewChatOpen} />
            ) : (
              <div className="flex flex-1 flex-col gap-4 overflow-y-auto">
                <p className="text-[10px] text-gray-500 dark:text-gray-400">Paste this before the closing &lt;/body&gt; tag of any page.</p>
                <div className="relative rounded-lg bg-gray-50 dark:bg-black/50 p-3 ring-1 ring-gray-200 dark:ring-white/10">
                  <code className="block text-[10px] text-gray-800 dark:text-gray-300 whitespace-pre-wrap break-all">{embedSnippet}</code>
                  <button
                    type="button"
                    onClick={copySnippet}
                    className="absolute top-2 right-2 rounded bg-white dark:bg-white/10 p-1 text-gray-500 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white ring-1 ring-gray-200 dark:ring-0"
                    title="Copy"
                  >
                    {copied ? <Check className="size-3 text-green-500 dark:text-green-400" /> : <Copy className="size-3" />}
                  </button>
                </div>
                <form action="https://codepen.io/pen/define" method="POST" target="_blank" className="w-fit">
                  <input type="hidden" name="data" value={codepenData} />
                  <Button type="submit" className="gap-1.5 h-7 text-xs bg-gray-100 hover:bg-gray-200 dark:bg-white/10 dark:hover:bg-white/20 text-gray-900 dark:text-white border-0 shadow-sm dark:shadow-none">
                    <Codepen className="size-3" />
                    Open in CodePen
                  </Button>
                </form>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default WebsiteInboxSettings;
