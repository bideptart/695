import { updateUserSettings } from '@/services/api';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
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

type NotificationEvent = (typeof NOTIFICATION_TYPES_LIST)[number]['value'];
type NotificationChannel = 'email' | 'socket' | 'sms' | 'push';

const FORM_ID = 'account-notifications-form';
const CHANNELS = NOTIFICATION_SETTINGS_LIST;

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
      handleAlert({ text: 'Notification settings saved.', type: 'success' });
    },
    onRefused: (reason) => handleAlert({ text: reason, type: 'error' }),
    queryClient,
  });
  const isPending = saving;

  useEffect(() => {
    if (userInfoData) {
      /* The column is flat now: {voicemail, missed, sms, forgot_password}. Older
         saves wrapped it one level deeper, so that shape is still read. */
      const stored = userInfoData?.notification_settings;
      reset(stored?.notification_settings ?? stored);
    }
  }, [userInfoData]);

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

      void save(proposed);
    },
    [loadFailed, save, userInfoData],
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
      <form id={FORM_ID} onSubmit={handleSubmit(onSubmit)} className="acct-body narrow">
        <SaveBlockedNote reason={gate.reason} show={loadFailed} />
        <ChangedElsewhereNote
          keys={dismissedNote ? [] : changedElsewhere}
          onDismiss={() => setDismissedNote(true)}
        />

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
                  togglable.length > 0 && togglable.every((item) => !!watch(`${item.value}.${channel}`));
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
                        onClick={() => togglable.forEach((item) => setCell(item.value, channel, !allOn))}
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
              const silent = !item.settingsType.some(({ value }) => watch(`${item.value}.${value}`));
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
                              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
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
                      <div key={channel} className="acct-mx-c" role="cell">
                        <Switch
                          disabled={isCellDisabled(item.id, channel)}
                          className="cursor-pointer"
                          aria-label={`${display.label} by ${label}`}
                          onCheckedChange={(checked) => setCell(item.value, channel, checked)}
                          checked={watch(`${item.value}.${channel}`)}
                        />
                        {state !== columnState(channel) ? <DeliveryBadge label={label} state={state} /> : null}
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
      </form>
    </AccountPage>
  );
};

export default SettingsNotification;
