import { updateUserSettings } from '@/services/api';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useForm } from 'react-hook-form';
import {
  NOTIFICATION_DELIVERY,
  NOTIFICATION_DELIVERY_LABEL,
  NOTIFICATION_SETTINGS_INITIAL,
  NOTIFICATION_SETTINGS_LIST,
  NOTIFICATION_TYPES_LIST,
  notificationDeliverySummary,
  type NotificationDelivery,
} from '../constant';
import { handleAlert } from '@/lib/utils';
import { invalidateGlobalUsersDirectory } from '@/lib/invalidate-global-users-directory';
import {
  accountLoadState,
  accountSaveGate,
  buildAccountColumnSave,
} from '@/lib/account-record-save';
import { SaveBlockedNote } from '@/components/mcm/save-blocked-note';
import { ChangedElsewhereNote } from '@/components/mcm/changed-elsewhere-note';
import { useRebasedSave } from '@/hooks/use-rebased-save';
import { useUserDetails } from '@/hooks/use-user-details';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Icon } from '@/assets/icons/icon';
import PhoneInput from 'react-phone-input-2';
import { AccountPage } from '../account-shell/account-page';
import { useUser } from '@/hooks/use-user';
import { asObject, deepEqual } from '@/lib/account-section-isolation';
import {
  buildPersonalVoicemailNotify,
  readVoicemailEmailForm,
  voicemailEmailProblem,
  type VoicemailEmailForm,
} from '@/lib/personal-voicemail-notify';
import { VoicemailEmailCard } from './voicemail-email-card';
import { SoundsPopupsTab } from './sounds-popups-tab';
import {
  AlertsTab,
  breachesInLastDay,
  canSeeQueueAlerts,
  historyRows,
  useQueueAlertHistory,
} from './alerts-tab';

type NotificationEvent = (typeof NOTIFICATION_TYPES_LIST)[number]['value'];
type NotificationChannel = 'email' | 'socket' | 'sms' | 'push';

const FORM_ID = 'account-notifications-form';
const CHANNELS = NOTIFICATION_SETTINGS_LIST;

/* Round 2 (5 Oct 2026): the prototype's three tabs. Delivery is the account's
   own settings and is what the head Save button saves; Sounds and pop-ups is
   per browser and saves as it changes; Alerts is the company's queue alert
   rules, read-only, for people who can see queue analytics. */
type TabId = 'delivery' | 'browser' | 'alerts';
const TAB_LABEL: Record<TabId, string> = {
  delivery: 'Delivery',
  browser: 'Sounds and pop-ups',
  alerts: 'Alerts',
};

/* Shorter row names for the matrix: its first column already says "Tell me
   about", so "Voicemail Notifications" would say "notifications" twice. The
   full names stay in constant.ts. */
const EVENT_DISPLAY: Record<NotificationEvent, { label: string; tone: 'blue' | 'red' | 'teal' }> = {
  voicemail: { label: 'Voicemail', tone: 'blue' },
  missed: { label: 'Missed calls', tone: 'red' },
  sms: { label: 'Text messages', tone: 'teal' },
};

/* The one disabled cell, unchanged: nobody wants a text about a text. */
const isCellDisabled = (eventId: number, channel: NotificationChannel) =>
  eventId === 3 && channel === 'sms';

/* The badge a column head shows: the delivery state every switchable cell in
   that column shares. If they ever disagree there is no honest single word,
   so the head shows none and each cell shows its own. */
const columnState = (channel: NotificationChannel): NotificationDelivery | null => {
  const states = NOTIFICATION_TYPES_LIST.filter((item) => !isCellDisabled(item.id, channel)).map(
    (item) => NOTIFICATION_DELIVERY[item.value][channel],
  );
  return states.length > 0 && states.every((state) => state === states[0]) ? states[0] : null;
};

/* What a cell really does, in words, from the one map in constant.ts - the
   same badge text, tone, tooltip and aria wording the channel boxes had. A
   toggle that looks on but delivers nothing is the fault this page had for
   weeks, so the badge stays next to every switch it describes. */
const DeliveryBadge = ({ label, state }: { label: string; state: NotificationDelivery }) => {
  const text = NOTIFICATION_DELIVERY_LABEL[state];
  const tone = state === 'live' ? ' live' : state === 'staged' ? ' warn' : '';
  return (
    <Tooltip>
      <TooltipTrigger
        type="button"
        aria-label={`${label}: ${text.badge}. ${text.hint}`}
        className={`acct-tag${tone} cursor-default`}
      >
        {text.badge}
      </TooltipTrigger>
      <TooltipContent side="top" align="center" className="mcm-infotip">
        {text.hint}
      </TooltipContent>
    </Tooltip>
  );
};

const SettingsNotification = () => {
  /* The whole query. `reset(stored)` below only runs when the record arrived,
     so a read that failed leaves the form holding NOTIFICATION_SETTINGS_INITIAL
     with Save live - and this column is what the voicemail e-mail sender reads,
     so writing the defaults over it silently stops a person's alerts. */
  const userDetailsQuery = useUserDetails();
  const { data: userInfoData } = userDetailsQuery;
  const { loadFailed } = accountLoadState(userDetailsQuery);

  const queryClient: any = useQueryClient();
  const { setValue, watch, handleSubmit, reset } = useForm<any>({
    mode: 'all',
    defaultValues: NOTIFICATION_SETTINGS_INITIAL,
  });

  const [dismissedNote, setDismissedNote] = useState(false);

  /* ---- Round 2: "Email me my voicemails" -------------------------------
     Its own value on its own column (`settings.voicemail_notify`), saved by
     a second rebased save after the notification column, and only when it
     changed. See lib/personal-voicemail-notify.ts for why it cannot live in
     `notification_settings`. */
  const accountEmail = String(userInfoData?.user_info?.email || '').trim();
  const storedNotify = useMemo(
    () => asObject(userInfoData?.settings ?? userInfoData?.user_info?.settings)?.voicemail_notify,
    [userInfoData],
  );
  const [vmForm, setVmForm] = useState<VoicemailEmailForm>(() =>
    readVoicemailEmailForm(undefined, '', false),
  );
  const [vmInitial, setVmInitial] = useState<VoicemailEmailForm>(vmForm);
  const [vmError, setVmError] = useState<string | null>(null);
  const vmAddressRef = useRef<HTMLInputElement>(null);
  /* Set from Save until the voicemail save has finished, so the refetch the
     first save triggers does not put the old card values back on screen
     while the second save is still on its way. */
  const vmInFlightRef = useRef(false);
  /* Set when both saves run, so one toast says so instead of two. */
  const vmPendingRef = useRef(false);
  const firstSavedRef = useRef(false);

  const [tab, setTab] = useState<TabId>('delivery');
  const tabRefs = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({});
  const { user = {} }: any = useUser();
  const role = user?.user_info?.role ?? userInfoData?.user_info?.role;
  const showAlerts = canSeeQueueAlerts(role);
  const tabs: TabId[] = showAlerts ? ['delivery', 'browser', 'alerts'] : ['delivery', 'browser'];
  const historyQuery = useQueueAlertHistory(showAlerts);
  const breaches = showAlerts ? breachesInLastDay(historyRows(historyQuery.data)) : 0;

  /* MA-1 and MA-5 together. The record is re-read here, this screen's four
     keys are laid onto what comes back, and the isolation check runs on the
     value that is actually going out. Before this, a save wrote the
     notification column as it looked when the tab was opened - so a preference
     set on a phone five minutes earlier was quietly put back. */
  const { save, saving, changedElsewhere } = useRebasedSave({
    page: 'notifications',
    loaded: userInfoData,
    send: updateUserSettings,
    buildBody: (value, version) => ({
      key: 'notification_settings',
      value,
      /* Only when the server gave us one. A body with no version is today's
         behaviour on every build, which is what keeps this backward
         compatible - see backend-patches/account-people-truth/README.md, step
         `version`. */
      ...(version ? { if_updated_at: version } : {}),
    }),
    onSaved: () => {
      setDismissedNote(false);
      invalidateGlobalUsersDirectory(queryClient);
      /* When the voicemail card is saved next, its toast speaks for both. */
      if (vmPendingRef.current) firstSavedRef.current = true;
      else handleAlert({ text: 'Notification settings saved.', type: 'success' });
    },
    onRefused: (reason) => handleAlert({ text: reason, type: 'error' }),
    queryClient,
  });

  /* The second save: one key of `settings`, rebased onto the record as it is
     at the moment of sending, exactly like the first. ACCOUNT_PAGES gives it
     `voicemail_notify` and nothing else, so it cannot touch a Preferences key. */
  const {
    save: saveVm,
    saving: vmSaving,
    changedElsewhere: vmChangedElsewhere,
  } = useRebasedSave({
    page: 'notificationsVoicemailEmail',
    loaded: userInfoData,
    send: updateUserSettings,
    buildBody: (value, version) => ({
      key: 'settings',
      value,
      ...(version ? { if_updated_at: version } : {}),
    }),
    onSaved: () => {
      setDismissedNote(false);
      handleAlert({
        text: firstSavedRef.current
          ? 'Notification settings saved.'
          : 'Voicemail email choice saved.',
        type: 'success',
      });
    },
    onRefused: (reason) => handleAlert({ text: reason, type: 'error' }),
    queryClient,
  });
  const isPending = saving || vmSaving;

  useEffect(() => {
    if (userInfoData) {
      /* The column is flat now: {voicemail, missed, sms, forgot_password}. Older
         saves wrapped it one level deeper, so that shape is still read. */
      const stored = userInfoData?.notification_settings;
      reset(stored?.notification_settings ?? stored);
      if (!vmInFlightRef.current) {
        const column = asObject(stored?.notification_settings ?? stored);
        const next = readVoicemailEmailForm(
          asObject(userInfoData?.settings ?? userInfoData?.user_info?.settings)?.voicemail_notify,
          String(userInfoData?.user_info?.email || ''),
          column?.voicemail?.email === true,
        );
        setVmForm(next);
        setVmInitial(next);
        setVmError(null);
      }
    }
  }, [userInfoData]);

  const vmValue = buildPersonalVoicemailNotify(vmForm, accountEmail, storedNotify);
  const vmChanged = !deepEqual(
    vmValue,
    buildPersonalVoicemailNotify(vmInitial, accountEmail, storedNotify),
  );

  const gate = accountSaveGate(userDetailsQuery, { saving: isPending });

  const onSubmit = useCallback(
    (data: any) => {
      const formattedData = { ...data };

      Object.keys(formattedData).forEach((key) => {
        if (formattedData[key] && typeof formattedData[key] === 'object') {
          if (formattedData[key].sms === false) {
            formattedData[key].phone = '';
          }
        }
      });

      /* Flat, one level: the voicemail sender reads `column[type]` and used to
         find the wrapper instead of the event, which is why no voicemail email
         went out after 24 Aug. */
      const proposed = {
        ...formattedData,
        forgot_password: {
          email: true,
          socket: false,
          sms: true,
          push: false,
        },
      };

      /* The failed-load gate still runs first and still refuses first. It is
         about a record that never arrived; the rebase below is about a record
         that arrived and then moved. Two different faults, both fatal to a
         save, and the older one has the older sentence. */
      const built = buildAccountColumnSave({
        loaded: userInfoData,
        loadFailed,
        column: 'notification_settings',
        value: proposed,
      });
      if (!built.ok) {
        handleAlert({ text: built.reason, type: 'error' });
        return;
      }

      /* The voicemail card is only checked, and only sent, when it changed.
         A bad address stops the whole save, so nothing half-saves. */
      if (vmChanged) {
        const problem = voicemailEmailProblem(vmForm);
        if (problem) {
          setVmError(problem);
          setTab('delivery');
          window.setTimeout(() => vmAddressRef.current?.focus(), 0);
          handleAlert({ text: `Voicemail email: ${problem}`, type: 'error' });
          return;
        }
        const builtVm = buildAccountColumnSave({
          loaded: userInfoData,
          loadFailed,
          column: 'settings',
          value: { voicemail_notify: vmValue },
        });
        if (!builtVm.ok) {
          handleAlert({ text: builtVm.reason, type: 'error' });
          return;
        }
      }

      const sendVm = vmChanged;
      const vmBody = { voicemail_notify: vmValue };
      vmPendingRef.current = sendVm;
      firstSavedRef.current = false;
      vmInFlightRef.current = sendVm;
      void (async () => {
        try {
          await save(proposed);
          if (sendVm) await saveVm(vmBody);
        } finally {
          vmPendingRef.current = false;
          vmInFlightRef.current = false;
        }
      })();
    },
    [loadFailed, save, saveVm, userInfoData, vmChanged, vmForm, vmValue],
  );

  /* One switch, one rule - the rule each channel switch has always had.
     Turning SMS on fills the number from the profile when the event has none
     yet. The "Turn on for all" links call exactly this, cell by cell. */
  const setCell = (event: NotificationEvent, channel: NotificationChannel, checked: boolean) => {
    setValue(`${event}.${channel}`, checked);
    if (checked && channel === 'sms' && !watch(`${event}.phone`)) {
      setValue(`${event}.phone`, userInfoData?.user_info?.phone || '');
    }
  };

  const smsOnEvents = NOTIFICATION_TYPES_LIST.filter((item) => watch(`${item.value}.sms`));

  /* Both saves' "changed elsewhere" lists, said once. */
  const changedKeys = Array.from(new Set([...changedElsewhere, ...vmChangedElsewhere])).sort();

  /* A tab that is no longer offered (the role changed) falls back to Delivery. */
  const activeTab: TabId = tabs.includes(tab) ? tab : 'delivery';

  /* Arrow keys move between tabs and select, Home and End jump to the ends -
     the WAI-ARIA tabs pattern, with one tab in the Tab order. */
  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = tabs.indexOf(activeTab);
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    const id = tabs[next];
    setTab(id);
    tabRefs.current[id]?.focus();
  };

  return (
    <AccountPage
      title="Notifications"
      description="What you get alerted about, and whether it reaches you by email, in the browser or by text."
      actions={
        /* Same button as before; it sits in the page head now, outside the
           form, so it names the form it submits. */
        <Button
          variant={'primary'}
          type="submit"
          form={FORM_ID}
          disabled={gate.disabled}
          title={gate.reason || undefined}
        >
          {isPending ? 'Submitting...' : 'Save notifications'}
        </Button>
      }
    >
      <div className="acct-body narrow">
        <SaveBlockedNote reason={gate.reason} show={loadFailed} />
        <ChangedElsewhereNote
          keys={dismissedNote ? [] : changedKeys}
          onDismiss={() => setDismissedNote(true)}
        />

        <div className="acct-tabs acct-nt-tabs" role="tablist" aria-label="Notification settings">
          {tabs.map((id) => (
            <button
              key={id}
              ref={(el) => {
                tabRefs.current[id] = el;
              }}
              type="button"
              role="tab"
              id={`acct-nt-tab-${id}`}
              aria-selected={activeTab === id}
              aria-controls={id === 'delivery' ? FORM_ID : `acct-nt-panel-${id}`}
              tabIndex={activeTab === id ? 0 : -1}
              onClick={() => setTab(id)}
              onKeyDown={onTabKeyDown}
            >
              {TAB_LABEL[id]}
              {id === 'alerts' && breaches > 0 ? (
                <span
                  className="acct-nt-badge"
                  aria-label={`${breaches} breached in the last 24 hours`}
                >
                  {breaches}
                </span>
              ) : null}
            </button>
          ))}
        </div>

        {/* The form stays mounted while another tab shows, so the head Save
          button (form={FORM_ID}) saves the Delivery settings from any tab. */}
        <form
          id={FORM_ID}
          onSubmit={handleSubmit(onSubmit)}
          className="acct-nt-panel"
          role="tabpanel"
          aria-labelledby="acct-nt-tab-delivery"
          hidden={activeTab !== 'delivery'}
          tabIndex={0}
        >
          {/* Events down, channels across. Each column head carries the delivery
            badge from NOTIFICATION_DELIVERY in constant.ts - the one map that
            says which cells really deliver. A cell whose own state differs
            from its column (a text about a text) shows its own badge. */}
          <div className="acct-matrix" role="table" aria-label="Notifications by event and channel">
            <div className="acct-mx-scroll">
              <div className="acct-mx-h" role="row">
                <div className="acct-mx-l" role="columnheader">
                  Tell me about
                </div>
                {CHANNELS.map(({ label, value, hint }) => {
                  const channel = value as NotificationChannel;
                  const headState = columnState(channel);
                  const togglable = NOTIFICATION_TYPES_LIST.filter(
                    (item) => !isCellDisabled(item.id, channel),
                  );
                  const allOn =
                    togglable.length > 0 &&
                    togglable.every((item) => !!watch(`${item.value}.${channel}`));
                  return (
                    <div key={channel} className="acct-mx-ch" role="columnheader">
                      <div className="acct-mx-chh">
                        <b>{label}</b>
                        {headState ? <DeliveryBadge label={label} state={headState} /> : null}
                      </div>
                      {hint ? <p>{hint}</p> : null}
                      {/* Only flips the switches below, exactly as clicking each
                        one would; nothing is saved until Save. Left off a
                        channel that delivers nothing at all. */}
                      {headState !== 'never' && togglable.length > 0 ? (
                        <button
                          type="button"
                          className="acct-mx-all"
                          aria-label={`${allOn ? 'Turn off' : 'Turn on'} ${label} for every event`}
                          onClick={() =>
                            togglable.forEach((item) => setCell(item.value, channel, !allOn))
                          }
                        >
                          {allOn ? 'Turn off for all' : 'Turn on for all'}
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
              {NOTIFICATION_TYPES_LIST.map((item) => {
                const display = EVENT_DISPLAY[item.value];
                /* Every channel off means this event reaches the person nowhere.
                 Nothing said so, so it looked configured rather than silent. */
                const silent = !item.settingsType.some(({ value }) =>
                  watch(`${item.value}.${value}`),
                );
                return (
                  <div key={item.id} className="acct-mx-r" role="row">
                    <div className="acct-mx-l acct-mx-ev" role="rowheader">
                      <span className={`acct-icon ${display.tone}`} aria-hidden="true">
                        <Icon name={item.iconName} />
                      </span>
                      <div className="acct-mx-evt">
                        <div className="acct-mx-evn">
                          <span>{display.label}</span>
                          {item.description && (
                            <Tooltip>
                              <TooltipTrigger
                                type="button"
                                aria-label={`About ${display.label}`}
                                className="acct-mx-info"
                              >
                                <svg
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                >
                                  <circle cx="12" cy="12" r="9" />
                                  <path d="M12 16v-4M12 8h.01" strokeLinecap="round" />
                                </svg>
                              </TooltipTrigger>
                              <TooltipContent side="bottom" align="start" className="mcm-infotip">
                                {item.description}
                              </TooltipContent>
                            </Tooltip>
                          )}
                        </div>
                        {silent && <span className="acct-chip warn">You will not be told</span>}
                      </div>
                    </div>
                    {item.settingsType.map(({ label, value }) => {
                      const channel = value as NotificationChannel;
                      const state = NOTIFICATION_DELIVERY[item.value][channel];
                      return (
                        <div
                          key={channel}
                          className="acct-mx-c"
                          role="cell"
                          data-channel={label}
                        >
                          <Switch
                            disabled={isCellDisabled(item.id, channel)}
                            className="cursor-pointer"
                            aria-label={`${display.label} by ${label}`}
                            onCheckedChange={(checked) => setCell(item.value, channel, checked)}
                            checked={watch(`${item.value}.${channel}`)}
                          />
                          {state !== columnState(channel) ? (
                            <DeliveryBadge label={label} state={state} />
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>

          {/* One line, computed from the same map that paints the badges, so the
            summary and the badges cannot disagree. Flip the words in
            constant.ts, not here. */}
          <p className="acct-lead">{notificationDeliverySummary()}</p>

          {/* The number each event texts, one block per event with SMS on. It
            belongs to the event, not to one column of the matrix, so it sits
            below it where a phone number has room to be read. Same fields as
            before: `<event>.phone`. */}
          {smsOnEvents.length > 0 && (
            <div className="acct-card">
              <h3 className="acct-card-title">Where text alerts go</h3>
              <div className="acct-nt-phones">
                {smsOnEvents.map((item) => (
                  <div key={item.id} className="acct-nt-phone">
                    <Label className="text-sm text-gray-700">
                      {EVENT_DISPLAY[item.value].label}: text messages go to
                    </Label>
                    <div className="mt-1.5 max-w-xs">
                      <PhoneInput
                        country={'us'}
                        value={watch(`${item.value}.phone`) || ''}
                        onChange={(value) => setValue(`${item.value}.phone`, value)}
                      />
                    </div>
                  </div>
                ))}
              </div>
              {/* Texts go out from the platform's alert number and are charged
                per message once this channel is live (see the SMS badge). */}
              <p className="acct-card-sub">
                Note: text alerts are charged per message once this channel is live.
              </p>
            </div>
          )}

          <VoicemailEmailCard
            ref={vmAddressRef}
            form={vmForm}
            onChange={(next) => {
              setVmForm(next);
              if (vmError) setVmError(voicemailEmailProblem(next));
            }}
            error={vmError}
            accountEmail={accountEmail}
            liveEmailOn={!!watch('voicemail.email')}
            disabled={!userInfoData || loadFailed}
          />
        </form>

        <div
          className="acct-nt-panel"
          role="tabpanel"
          id="acct-nt-panel-browser"
          aria-labelledby="acct-nt-tab-browser"
          hidden={activeTab !== 'browser'}
          tabIndex={0}
        >
          {activeTab === 'browser' ? <SoundsPopupsTab /> : null}
        </div>

        {showAlerts ? (
          <div
            className="acct-nt-panel"
            role="tabpanel"
            id="acct-nt-panel-alerts"
            aria-labelledby="acct-nt-tab-alerts"
            hidden={activeTab !== 'alerts'}
            tabIndex={0}
          >
            {activeTab === 'alerts' ? <AlertsTab role={role} historyQuery={historyQuery} /> : null}
          </div>
        ) : null}
      </div>
    </AccountPage>
  );
};

export default SettingsNotification;
