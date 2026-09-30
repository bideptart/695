import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, AlertTriangle, Trash2, Check } from 'lucide-react';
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
import AlertConfirm from '@/components/custom/alert-confirm';
import {
  getInboxApiInbox,
  updateInboxApiInbox,
  deleteInboxApiInbox,
  setInboxApiMembers,
  type InboxApiInbox,
} from '@/services/api/inbox-api';
import InboxAvatar from '@/components/custom/inbox-avatar';
import Loader from '@/components/custom/loader';

/**
 * /channels/inboxes/:inboxId/settings/:tab? — Channel::Email inbox
 * settings, opened from the settings icon on the Channels page
 * (src/pages/channels/index.tsx), same route website-inbox-settings.tsx
 * owns for Channel::WebWidget and social-inbox-settings.tsx owns for
 * Facebook/Instagram (see inbox-settings-route.tsx's dispatcher).
 *
 * Scoped to the same tab set Floatchat-web-app's Settings.vue shows for
 * an email inbox: Settings, Collaborators, Business Hours, CSAT (not
 * Pre-Chat Form / Configuration — those are Website-only). The
 * Collaborators/Business Hours/CSAT tabs below are close copies of
 * social-inbox-settings.tsx's own (same channel-agnostic inbox-api
 * endpoints) — duplicated rather than extracted, matching that file's
 * own stated convention.
 *
 * The Settings tab is channel-specific:
 *   - provider 'google' / 'microsoft' (OAuth-connected mailbox, see
 *     email-step.tsx's OAuth branch): read-only "Connected as <email>
 *     via Google/Microsoft" card. There is no reconnect action here yet
 *     — the OAuth login flow only runs from the Add Inbox wizard today
 *     (Channel::Email#oauth_provider?, EmailOauthTokenRefreshService),
 *     so when reauthorization_required flips true the only fix is to
 *     delete this inbox and add the mailbox again.
 *   - provider 'other' (manual IMAP/SMTP, see email-step.tsx's manual
 *     form): the same editable IMAP/SMTP fields used at creation.
 *     imap_password/smtp_password are write-only — left blank, they're
 *     never sent, so saving other fields never clobbers a stored
 *     password (Api::InboxesController#update_channel_attributes!
 *     only updates keys actually present in the request).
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

type EmailChannelFields = {
  email: string;
  forward_to_email: string;
  imap_enabled: boolean;
  imap_address: string;
  imap_port: string;
  imap_login: string;
  imap_enable_ssl: boolean;
  smtp_enabled: boolean;
  smtp_address: string;
  smtp_port: string;
  smtp_login: string;
  smtp_domain: string;
  smtp_enable_starttls_auto: boolean;
};

const EMPTY_CHANNEL_FIELDS: EmailChannelFields = {
  email: '',
  forward_to_email: '',
  imap_enabled: false,
  imap_address: '',
  imap_port: '',
  imap_login: '',
  imap_enable_ssl: true,
  smtp_enabled: false,
  smtp_address: '',
  smtp_port: '',
  smtp_login: '',
  smtp_domain: '',
  smtp_enable_starttls_auto: true,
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

const EmailInboxSettings = () => {
  const navigate = useNavigate();
  const { inboxId, tab: routeTab } = useParams<{ inboxId: string; tab?: string }>();
  const activeTab = routeTab && TABS.some((t) => t.key === routeTab) ? routeTab : 'settings';
  const setActiveTab = (tab: string) => navigate(`/channels/inboxes/${inboxId}/settings/${tab}`, { replace: true });

  const [inbox, setInbox] = useState<InboxApiInbox | null>(null);
  const [schedule, setSchedule] = useState<Record<string, DaySchedule>>({});
  const [channelFields, setChannelFields] = useState<EmailChannelFields>(EMPTY_CHANNEL_FIELDS);
  const [imapPassword, setImapPassword] = useState('');
  const [smtpPassword, setSmtpPassword] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const directory = useUsersDirectory();
  const [selectedAgents, setSelectedAgents] = useState<Set<string>>(new Set());

  const provider = inbox?.channel?.provider || 'other';
  const isOauth = provider === 'google' || provider === 'microsoft';
  const providerLabel = provider === 'google' ? 'Google' : provider === 'microsoft' ? 'Microsoft' : 'IMAP/SMTP';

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

      const ch = raw.channel || {};
      setChannelFields({
        email: ch.email || '',
        forward_to_email: ch.forward_to_email || '',
        imap_enabled: !!ch.imap_enabled,
        imap_address: ch.imap_address || '',
        imap_port: ch.imap_port ? String(ch.imap_port) : '',
        imap_login: ch.imap_login || '',
        imap_enable_ssl: ch.imap_enable_ssl !== false,
        smtp_enabled: !!ch.smtp_enabled,
        smtp_address: ch.smtp_address || '',
        smtp_port: ch.smtp_port ? String(ch.smtp_port) : '',
        smtp_login: ch.smtp_login || '',
        smtp_domain: ch.smtp_domain || '',
        smtp_enable_starttls_auto: ch.smtp_enable_starttls_auto !== false,
      });
      setImapPassword('');
      setSmtpPassword('');
    } catch (err: any) {
      setLoadError(err?.response?.data?.error?.message || err?.message || 'Failed to load this inbox.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [inboxId]);

  const patch = (changes: Partial<InboxApiInbox>) => setInbox((prev) => (prev ? { ...prev, ...changes } : prev));

  const patchChannelField = <K extends keyof EmailChannelFields>(key: K, value: EmailChannelFields[K]) =>
    setChannelFields((prev) => ({ ...prev, [key]: value }));

  const save = async (body: Record<string, any>) => {
    if (!inboxId) return;
    setIsSaving(true);
    try {
      const res = await updateInboxApiInbox(inboxId, { inbox: body });
      const raw = res.data?.data as InboxApiInbox;
      setInbox(raw);
      handleAlert({ type: 'success', text: 'Changes saved.' });
      return raw;
    } catch (err: any) {
      handleAlert({
        type: 'error',
        text: err?.response?.data?.error?.message || err?.message || 'Failed to save changes.',
      });
      throw err;
    } finally {
      setIsSaving(false);
    }
  };

  const saveEmailSettings = async () => {
    if (!inbox) return;
    const attrs: Record<string, any> = {
      forward_to_email: channelFields.forward_to_email || channelFields.email,
      imap_enabled: channelFields.imap_enabled,
      imap_address: channelFields.imap_address,
      imap_port: channelFields.imap_port ? Number(channelFields.imap_port) : 993,
      imap_login: channelFields.imap_login,
      imap_enable_ssl: channelFields.imap_enable_ssl,
      smtp_enabled: channelFields.smtp_enabled,
      smtp_address: channelFields.smtp_address,
      smtp_port: channelFields.smtp_port ? Number(channelFields.smtp_port) : 587,
      smtp_login: channelFields.smtp_login,
      smtp_domain: channelFields.smtp_domain,
      smtp_enable_starttls_auto: channelFields.smtp_enable_starttls_auto,
    };
    if (imapPassword) attrs.imap_password = imapPassword;
    if (smtpPassword) attrs.smtp_password = smtpPassword;

    try {
      await save({ name: inbox.name, channel_attributes: attrs });
      setImapPassword('');
      setSmtpPassword('');
    } catch {
      // save() above already showed the error toast.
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

      {isOauth && needsReauth && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          <AlertTriangle className="size-4 shrink-0" />
          <span>
            This mailbox's {providerLabel} connection was lost. Reconnecting isn't available from here yet — delete
            this inbox and add the mailbox again from Channels → Add Inbox → Email.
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
                fallbackIcon="Letter"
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

            <div className="flex flex-col gap-1.5">
              <Label>Email Address</Label>
              <Input type="email" value={channelFields.email} disabled className="opacity-70" />
              <p className="text-xs text-gray-400">Set when this inbox was created — it can't be changed here.</p>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>Forward replies to</Label>
              <Input
                type="email"
                value={channelFields.forward_to_email}
                onChange={(e) => patchChannelField('forward_to_email', e.target.value)}
                placeholder={channelFields.email}
              />
            </div>

            {isOauth ? (
              <div className="flex flex-col gap-2 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
                <Label>Connected Mailbox</Label>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm text-gray-700 dark:text-gray-200">{channelFields.email}</span>
                  {!needsReauth && (
                    <span className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-semibold text-green-700 dark:bg-green-950/40 dark:text-green-300">
                      Connected via {providerLabel}
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-400">
                  This mailbox is authenticated with {providerLabel} — IMAP/SMTP credentials aren't used.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-col gap-3 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
                  <div className="flex items-center justify-between">
                    <Label>Fetch incoming emails with IMAP</Label>
                    <Switch
                      checked={channelFields.imap_enabled}
                      onCheckedChange={(c) => patchChannelField('imap_enabled', c === true)}
                    />
                  </div>
                  {channelFields.imap_enabled && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Input
                        value={channelFields.imap_address}
                        onChange={(e) => patchChannelField('imap_address', e.target.value)}
                        placeholder="IMAP host, e.g. imap.example.com"
                      />
                      <Input
                        type="number"
                        value={channelFields.imap_port}
                        onChange={(e) => patchChannelField('imap_port', e.target.value)}
                        placeholder="Port (993)"
                      />
                      <Input
                        value={channelFields.imap_login}
                        onChange={(e) => patchChannelField('imap_login', e.target.value)}
                        placeholder="Username"
                      />
                      <Input
                        type="password"
                        autoComplete="new-password"
                        value={imapPassword}
                        onChange={(e) => setImapPassword(e.target.value)}
                        placeholder="Leave blank to keep current password"
                      />
                      <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400 sm:col-span-2">
                        <Checkbox
                          checked={channelFields.imap_enable_ssl}
                          onCheckedChange={(c) => patchChannelField('imap_enable_ssl', c === true)}
                        />
                        Use SSL
                      </label>
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-3 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
                  <div className="flex items-center justify-between">
                    <Label>Send replies with SMTP</Label>
                    <Switch
                      checked={channelFields.smtp_enabled}
                      onCheckedChange={(c) => patchChannelField('smtp_enabled', c === true)}
                    />
                  </div>
                  {channelFields.smtp_enabled && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Input
                        value={channelFields.smtp_address}
                        onChange={(e) => patchChannelField('smtp_address', e.target.value)}
                        placeholder="SMTP host, e.g. smtp.example.com"
                      />
                      <Input
                        type="number"
                        value={channelFields.smtp_port}
                        onChange={(e) => patchChannelField('smtp_port', e.target.value)}
                        placeholder="Port (587)"
                      />
                      <Input
                        value={channelFields.smtp_login}
                        onChange={(e) => patchChannelField('smtp_login', e.target.value)}
                        placeholder="Username"
                      />
                      <Input
                        type="password"
                        autoComplete="new-password"
                        value={smtpPassword}
                        onChange={(e) => setSmtpPassword(e.target.value)}
                        placeholder="Leave blank to keep current password"
                      />
                      <Input
                        className="sm:col-span-2"
                        value={channelFields.smtp_domain}
                        onChange={(e) => patchChannelField('smtp_domain', e.target.value)}
                        placeholder="SMTP domain (optional)"
                      />
                      <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400 sm:col-span-2">
                        <Checkbox
                          checked={channelFields.smtp_enable_starttls_auto}
                          onCheckedChange={(c) => patchChannelField('smtp_enable_starttls_auto', c === true)}
                        />
                        Use STARTTLS when available
                      </label>
                    </div>
                  )}
                </div>
              </>
            )}

            <Button type="button" variant="primary" className="w-fit" disabled={isSaving} onClick={saveEmailSettings}>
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
        </div>
      </Tabs>
    </div>
  );
};

export default EmailInboxSettings;
