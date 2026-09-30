import { updateUserSettings } from '@/services/api';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  NOTIFICATION_DELIVERY,
  NOTIFICATION_DELIVERY_LABEL,
  NOTIFICATION_SETTINGS_INITIAL,
  NOTIFICATION_TYPES_LIST,
  notificationDeliverySummary,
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
// import Breadcrumb from '@/components/custom/breadcrumb';

const SettingsNotification = () => {
  // const breadcrumbData = [{ label: 'Settings' }, { label: 'Notification' }];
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

  return (
    <section
      /* `overflow-y-hidden` with a scrolling box inside it gave this page a
         scrollbar of its own, separate from the rest of the app, and pinned the
         Save button to that box rather than to the end of the page. One scroll
         now, on the page itself - the same fix My Phone already had. `min-w-0`
         lets the section shrink inside the admin layout instead of being pushed
         wider than the window by its own content. */
      className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-x-auto overflow-y-auto bg-gray-200/15"
    >
      {/* <Breadcrumb breadcrumbs={breadcrumbData} /> */}
      <div className="flex min-h-[65px] items-center justify-between gap-3 border-b border-gray-200 bg-white px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className="flex size-9 flex-none items-center justify-center rounded-xl bg-blue-50 text-blue-600"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-5">
              <path
                d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="text-lg font-semibold leading-tight text-gray-900">Notifications</h1>
              <Tooltip>
                <TooltipTrigger
                  type="button"
                  aria-label="About this page"
                  className="flex cursor-pointer items-center text-gray-400 transition-colors hover:text-gray-600"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-4">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 16v-4M12 8h.01" strokeLinecap="round" />
                  </svg>
                </TooltipTrigger>
                <TooltipContent side="bottom" align="start" className="mcm-infotip">
                  What you get alerted about, and how it reaches you.
                </TooltipContent>
              </Tooltip>
            </div>
          </div>
        </div>
      </div>
      <form
        onSubmit={handleSubmit(onSubmit)}
        className="flex min-w-0 flex-col gap-4 p-4"
      >
        {/* "Notification Settings / Manage how you receive notifications across
            different channels" stood here and said what the page header two
            inches above already says. Two titles for one screen, so the second
            is gone. */}
        <div className="flex min-w-0 flex-col gap-3">
          <SaveBlockedNote reason={gate.reason} show={loadFailed} />
          <ChangedElsewhereNote
            keys={dismissedNote ? [] : changedElsewhere}
            onDismiss={() => setDismissedNote(true)}
          />

          {/* One line, computed from NOTIFICATION_DELIVERY in constant.ts - the
              same map that paints the badge in every channel box - so the
              summary and the badges cannot disagree. The amber "have stopped"
              notice that stood here is gone with the server work that makes the
              three events real (staged 15 Sep 2026); the map says which cells
              are live, which switch on when the owner applies it, and which
              have no delivery at all. Flip the words there, not the wording here. */}
          <p className="mb-1 text-[13px] leading-relaxed text-gray-600">{notificationDeliverySummary()}</p>
          <div className="w-full flex flex-col gap-3">
            {NOTIFICATION_TYPES_LIST.map((item) => (
              <div className="border border-gray-200 bg-white rounded-xl" key={item?.id}>
                <div className="w-full flex items-center gap-3 border-b border-gray-200 px-4 py-3">
                  {/* All three sections carry a real icon now, so the old
                      `iconType === 'circle'` branch - a bordered empty span,
                      which is what made these look like radio buttons - has
                      nothing left to draw. */}
                  <Icon name={item?.iconName} className={item?.iconClass} />
                  {/* The one-line description used to sit under each title. It
                      says the obvious - a voicemail notification is for when
                      somebody leaves a voicemail - and repeating it three times
                      down the page made every card two lines taller for nothing.
                      Behind the mark, for whoever wants it. */}
                  <div className="flex min-w-0 items-center gap-1.5">
                    <p className="truncate text-md font-semibold text-gray-900">{item?.name}</p>
                    {(item as any)?.description && (
                      <Tooltip>
                        <TooltipTrigger
                          type="button"
                          aria-label={`About ${item?.name}`}
                          className="flex flex-none cursor-pointer items-center text-gray-400 transition-colors hover:text-gray-600"
                        >
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-4">
                            <circle cx="12" cy="12" r="9" />
                            <path d="M12 16v-4M12 8h.01" strokeLinecap="round" />
                          </svg>
                        </TooltipTrigger>
                        <TooltipContent side="bottom" align="start" className="mcm-infotip">
                          {(item as any).description}
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </div>
                  {/* Every channel off means this event reaches the person nowhere.
                      Nothing said so, so it looked configured rather than silent. */}
                  {!item?.settingsType?.some(({ value }) => watch(`${item?.value}.${value}`)) && (
                    <span className="ml-auto shrink-0 rounded-md bg-amber-50 px-2 py-1 text-xs font-medium text-amber-700">
                      You will not be told
                    </span>
                  )}
                </div>
                {/* A grid, not a squeezed row. As four flex children the boxes
                    took whatever width their text needed, and because one hint
                    wraps to two lines and another does not, they ended up
                    different heights and different widths on the same row. Four
                    equal columns that fall to two, then one, on narrow screens. */}
                <div className="grid w-full grid-cols-[repeat(auto-fit,minmax(196px,1fr))] gap-3 px-4 py-3">
                  {item?.settingsType?.map(({ label, value, hint }: any) => {
                    return (
                      <div key={value} className="w-full flex flex-col gap-2">
                        <div
                          /* Natural height, NOT `h-full`. Switching SMS on opens a
                             phone-number field beneath it, which makes that grid
                             cell taller - and `h-full` passed the extra height on
                             to the box next to it, leaving Mobile Alert stretched
                             tall with its text stranded in the middle. The four
                             hints are written to the same length instead, so the
                             boxes line up without being forced to. */
                          className={`flex w-full items-center justify-between gap-2 ${watch(`${item?.value}.${value}`) ? 'bg-ucass-primary-200/50 border-primary/15' : 'border-gray-200 bg-gray-100'}  border  rounded-md p-3`}
                        >
                          <div className="min-w-0">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <Label className="text-gray-700 text-sm">{label}</Label>
                              {/* What this cell really does, from the one map in
                                  constant.ts. Live is quiet (a green dot); the
                                  other two states say so in words, because a
                                  toggle that looks on but delivers nothing is the
                                  fault this page had for weeks. */}
                              {(() => {
                                const state = NOTIFICATION_DELIVERY[item.value][value as 'email' | 'socket' | 'sms' | 'push'];
                                const text = NOTIFICATION_DELIVERY_LABEL[state];
                                const tone =
                                  state === 'live'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : state === 'staged'
                                      ? 'bg-amber-50 text-amber-700'
                                      : 'bg-gray-200/70 text-gray-600';
                                return (
                                  <Tooltip>
                                    <TooltipTrigger
                                      type="button"
                                      aria-label={`${label}: ${text.badge}. ${text.hint}`}
                                      className={`shrink-0 cursor-default rounded px-1.5 py-0.5 text-[10px] font-medium leading-none ${tone}`}
                                    >
                                      {text.badge}
                                    </TooltipTrigger>
                                    <TooltipContent side="top" align="start" className="mcm-infotip">
                                      {text.hint}
                                    </TooltipContent>
                                  </Tooltip>
                                );
                              })()}
                            </div>
                            {hint && (
                              <p className="text-[11px] leading-tight text-gray-500">{hint}</p>
                            )}
                          </div>
                          <Switch
                            disabled={item?.id === 3 && value === 'sms'}
                            className="cursor-pointer"
                            onCheckedChange={(checked) => {
                              setValue(`${item?.value}.${value}`, checked);
                              if (checked && value === 'sms' && !watch(`${item?.value}.phone`)) {
                                setValue(
                                  `${item?.value}.phone`,
                                  userInfoData?.user_info?.phone || '',
                                );
                              }
                            }}
                            checked={watch(`${item?.value}.${value}`)}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                {/* The number field used to sit inside the SMS box's own grid
                    cell, so it was squeezed into a quarter of the row while the
                    rest of the row sat empty, and its note wrapped. It belongs to
                    the row, not to one column: below the four boxes, full width,
                    where a phone number has room to be read. */}
                {watch(`${item?.value}.sms`) && (
                  <div className="border-t border-gray-100 px-4 py-3">
                    <Label className="text-sm text-gray-700">Text messages go to</Label>
                    <div className="mt-1.5 max-w-xs">
                      <PhoneInput
                        country={'us'}
                        value={watch(`${item?.value}.phone`) || ''}
                        onChange={(value) => setValue(`${item?.value}.phone`, value)}
                      />
                    </div>
                    {/* Texts go out from the platform's alert number and are
                        charged per message once this channel is live (see the
                        badge on the SMS box). */}
                    <p className="mt-1.5 text-xs text-gray-500">
                      Note: text alerts are charged per message once this channel is live.
                    </p>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
        {/* Plain flow, not `mcm-stickyfoot`. Floating over the page, the button
            sat on top of the card behind it; at the end of the form it is
            simply the last thing you reach, same as My Phone and Preferences. */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 pt-4">
          <Button
            variant={'primary'}
            type="submit"
            disabled={gate.disabled}
            title={gate.reason || undefined}
          >
            {isPending ? 'Submitting...' : 'Save notifications'}
          </Button>
        </div>
      </form>
    </section>
  );
};

export default SettingsNotification;
