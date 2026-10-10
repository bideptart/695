import CallRules from '@/pages/admin-settings/people/update-forwarding/call-rules';
import { buildBusyActionPayload, readBusyActionForm } from '@/lib/busy-action';
import { getUserDetails, updateUserSettings } from '@/services/api';
import { saveConfirmedDnd } from '@/lib/save-confirmed-dnd';
import { yupResolver } from '@hookform/resolvers/yup';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  accountLoadState,
  accountSaveGate,
  buildAccountColumnSave,
} from '@/lib/account-record-save';
import { SaveBlockedNote } from '@/components/mcm/save-blocked-note';
import { useUserDetails, invalidateUserDetails } from '@/hooks/use-user-details';
import { useEffect, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { phoneSettingsSchema } from './schema';
import { handleAlert } from '@/lib/utils';
import { RING_TYPE_LABELS, RINGING_OPTIONS } from '@/constants/forwarding-consts';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { invalidateGlobalUsersDirectory } from '@/lib/invalidate-global-users-directory';
import { dndIsOn, mergeCallForwarding } from '@/lib/call-forwarding-record';
import '@/components/mcm/mcm-page.css';
import { AccountPage } from '@/pages/settings/account-shell/account-page';
import MyDeskPhones from './my-desk-phones';
import { useUser } from '@/hooks/use-user';
import { useQuery } from '@tanstack/react-query';
import { listMyDeskPhones, MY_DESK_PHONES_QUERY_KEY } from '@/pages/admin-settings/people/desk-phones/desk-phones-api';
import { deskRowPayload, isDeskRowKey, mergeDeskPhoneRows, outsideNumberDigits, storedRowKey } from '@/lib/desk-phone-device-rows';
import { useCompanyPolicy } from '@/lib/company-policy';
import { describeRestored, guardLockedFields } from '@/lib/locked-field-guard';
import { FIELD_NOUN } from '@/lib/policy-instruction';
import { GovernedField } from '@/components/mcm/setting-source';
import {
  buildDndExtrasPayload,
  defaultDndSchedule,
  defaultPriorityCallers,
  normaliseDndSchedule,
  normalisePriorityCallers,
  validateDndSchedule,
} from '@/lib/phone-dnd-extras';
import { DndScheduleSection, PriorityCallersCard } from './dnd-extras';
import { useMyDnd } from '@/hooks/use-my-dnd';
import { clockLabel } from '@/lib/my-dnd-state';

/* C5 / §10.4: the two rules that reach a person through THIS screen's column.
 *
 * `business_hours` is the one that was leaking. The switch reads a person's
 * closed-hours destination from `settings.operational_hours.closed_hour_action`
 * and falls back to `call_forwarding.incoming_calls.closed_hour_action`
 * (dialplan_service.py:2891-2892, read on 181 on 21 Sep 2026). Preferences
 * writes the first and has honoured the lock since it was built; this page
 * writes the second and never checked. `display_number` is the Default Caller
 * ID under Outgoing Calls, inside the shared Call Rules editor.
 *
 * Both are read off the feature table rather than listed by hand where they
 * are used — see src/lib/settings-features.ts. */
const PHONE_GOVERNED = ['business_hours', 'display_number'] as const;

/* The Save button sits in the page head, outside the form, and is tied to it
   by this id. */
const MY_PHONE_FORM_ID = 'my-phone-call-handling';

const IncomingCalls = () => {
  const { user: me } = useUser();
  const isAdmin = me?.user_info?.role === 'ADMIN';
  /* Only ever on the signed-in person's own phone. The admin drawer that edits
     a colleague is a different screen and passes `enabled: false`, exactly as
     Preferences and Greetings already do. */
  const companyPolicy = useCompanyPolicy({ enabled: true });
  const [schemaContext, setSchemaContext] = useState(null);
  const queryClient: any = useQueryClient();
  /* The whole query. This page's protection against deleting what it does not
     edit is `mergeCallForwarding(userDetails?.call_forwarding, ...)`, and that
     merge degrades to a plain overwrite when the record never arrived:
     `mergeCallForwarding(undefined, written)` is `{ ...{}, ...written }`. So a
     failed read turns the safe save into the unsafe one, silently. */
  const userDetailsQuery = useUserDetails();
  const { data: userDetails } = userDetailsQuery;
  const { loadFailed } = accountLoadState(userDetailsQuery);
  const methods = useForm<any>({
    mode: 'all',
    /* `dndSchedule` and `priorityCallers` (round 2, 5 Oct 2026) sit beside
       `callRules`, not inside it, so the shared Call Rules editor never sees
       them. */
    defaultValues: {
      callRules: { doNotDisturb: false },
      dndSchedule: defaultDndSchedule(),
      priorityCallers: defaultPriorityCallers(),
    },
    resolver: yupResolver(phoneSettingsSchema),
    context: { schemaContext },
  });

  const { setValue, watch } = methods;

  useEffect(() => {
    const subscription = watch((value) => {
      setSchemaContext(value);
    });
    return () => subscription.unsubscribe();
  }, [watch]);

  const { handleSubmit } = methods;
  const dndOn = watch('callRules.doNotDisturb') === true;
  /* What applies to a call right now, from the SAVED record: the schedule in
     force, or Do not disturb chosen as your status, also hold calls back
     while this switch is off - so the card says so instead of "Off". */
  const myDnd = useMyDnd();
  const dndOtherwise = !dndOn && myDnd.on ? myDnd.source : null;

  const { mutate: saveDnd, isPending: isSavingDnd } = useMutation({
    mutationFn: (enabled: boolean) => saveConfirmedDnd(enabled, getUserDetails, updateUserSettings),
    onSuccess: (enabled) => {
      setValue('callRules.doNotDisturb', enabled, { shouldDirty: false });
      // Do not refetch this form while it has unsaved device/routing edits.
      queryClient.invalidateQueries({ queryKey: ['getUsersDetails'] });
      queryClient.invalidateQueries({ queryKey: ['userInfo'], refetchType: 'none' });
      handleAlert({
        text: enabled ? 'Do Not Disturb saved.' : 'Do Not Disturb turned off.',
        type: 'success',
      });
    },
    onError: () => {
      handleAlert({ text: 'Do Not Disturb was not saved. Please try again.', type: 'error' });
    },
  });

  const { mutate: mutateUpdateMember, isPending: isPendingUpdateMember } = useMutation({
    mutationFn: updateUserSettings,
    onSuccess: (data) => {
      invalidateUserDetails(queryClient);
      invalidateGlobalUsersDirectory(queryClient);
      handleAlert({
        text: data?.data?.message || 'Settings updated successfully!',
        type: 'success',
      });
    },
  });

  const gate = accountSaveGate(userDetailsQuery, { saving: isPendingUpdateMember });

  const onSubmit = () => {
    const callRules = watch('callRules');
    /* Round 2: the DND schedule must name a day and two different times
       before it may be stored. The same sentence is already shown inline. */
    const scheduleError = validateDndSchedule(watch('dndSchedule'));
    if (scheduleError) {
      handleAlert({ text: `Do Not Disturb schedule: ${scheduleError}`, type: 'error' });
      return;
    }
    const settings =
      typeof userDetails?.settings === 'string'
        ? JSON.parse(userDetails?.settings || '{}')
        : userDetails?.settings;

    const is24Hours = settings?.operational_hours?.type === '24_hours';
    const deviceOptionsSorted = Object.entries(callRules?.incomingCall?.deviceOptions || {})
      .map(([key, value]) => ({ key, ...(value as { order: number }) }))
      .sort((a, b) => a.order - b.order);

    const selectedUser = {
      name: `${userDetails?.user_info?.first_name}${userDetails?.user_info?.last_name ? ` ${userDetails?.user_info?.last_name}` : ''}`,
      extension: userDetails?.user_info?.extension || '',
    };
    const callRuleRequest = {
      forward_calls: {
        enabled: callRules?.forwardCall?.enabled,
        type: callRules?.forwardCall?.type?.value,
        type_label: callRules?.forwardCall?.type?.label,
        value_label: callRules?.forwardCall?.value?.label || 'Select',
        value:
          callRules?.forwardCall?.type?.value === 'VOICEMAIL' && callRules?.forwardCall?.personal
            ? selectedUser?.extension
            : callRules?.forwardCall?.value?.value,
        name:
          callRules?.forwardCall?.type?.value === 'VOICEMAIL' && callRules?.forwardCall?.personal
            ? selectedUser?.name
            : callRules?.forwardCall?.value?.name || selectedUser?.name,
        personal: callRules?.forwardCall?.personal,
      },
      /* No `status` here. Presence is not edited on this screen, and it used to
         be posted anyway - to the record and to update-status, which moves the
         person's queue rows to On Break whenever the stored status is not
         "online". Saving a ring time could log an agent out of their queues.
         The stored presence is carried through untouched by the merge below. */
      /* Do Not Disturb, the switch above Call Rules. Stored as a plain boolean
         because that is what the router tests: dialplan_service.py
         person_call_plan reads `forwarding.get("dnd")` and treats it as on when
         it `is True` (or is an {enabled: true} block, which no screen writes).
         The admin call-rules drawer writes the same key the same way. */
      dnd: callRules?.doNotDisturb === true,
      incoming_calls: {
        enabled: callRules?.incomingCall?.enabled,
        device_options: transformPayloadNew(deviceOptionsSorted),
        type: callRules?.incomingCall?.deviceOptionValue?.value,
        failure_action: {
          enabled: true,
          type: callRules?.failureAction?.type?.value,
          type_label: callRules?.failureAction?.type?.label,
          value_label: callRules?.failureAction?.value?.label || 'Select',
          value:
            callRules?.failureAction?.type?.value === 'VOICEMAIL' &&
            callRules?.failureAction?.personal
              ? selectedUser?.extension || ''
              : callRules?.failureAction?.value?.value,
          name:
            callRules?.failureAction?.type?.value === 'VOICEMAIL' &&
            callRules?.failureAction?.personal
              ? selectedUser?.name
              : callRules?.failureAction?.value?.name || selectedUser?.name,
          personal: callRules?.failureAction?.personal,
        },
        ...(!is24Hours && {
          closed_hour_action: {
            enabled: true,
            type: callRules?.closedHoursAction?.type?.value,
            type_label: callRules?.closedHoursAction?.type?.label,
            value_label: callRules?.closedHoursAction?.value?.label || 'Select',
            value:
              callRules?.closedHoursAction?.type?.value === 'VOICEMAIL' &&
              callRules?.closedHoursAction?.personal
                ? selectedUser?.extension || ''
                : callRules?.closedHoursAction?.value?.value,
            name:
              callRules?.closedHoursAction?.type?.value === 'VOICEMAIL' &&
              callRules?.closedHoursAction?.personal
                ? selectedUser?.name
                : callRules?.closedHoursAction?.value?.name || selectedUser?.name,
            personal: callRules?.closedHoursAction?.personal,
          },
        }),
      },
      /* When already on a call: call waiting (off) or send it somewhere (on).
         Same shape as failure_action; the router reads it as rule 3.5. */
      busy_action: buildBusyActionPayload(callRules?.busyAction, selectedUser),
      /* Round 2 (5 Oct 2026): `dnd_schedule` and `priority_callers`. Stored
         as sent; the switch follows both (apply-dnd-priority.sh). Left out while untouched and never stored, so a save does not add
         two empty blocks to somebody's record. */
      ...buildDndExtrasPayload(
        userDetails?.call_forwarding,
        watch('dndSchedule'),
        watch('priorityCallers'),
      ),
      outgoing_calls: {
        enabled: callRules?.outgoingCall?.enabled,
        default_caller_id: callRules?.outgoingCall?.defaultCallerId?.value || '',
        default_fax_id: callRules?.outgoingCall?.defaultFaxId,
        default_text_id: callRules?.outgoingCall?.defaultTextId,
        ring_out: callRules?.outgoingCall?.ringOut,
        region: callRules?.outgoingCall?.region,
      },
    };
    /* Only the keys above belong to this screen. Everything else already on the
       record — the person's presence (`status`) among them — is carried through,
       so saving here does not delete what another screen owns. */
    const merged = mergeCallForwarding(userDetails?.call_forwarding, callRuleRequest);

    /* C5: and a locked rule is put back exactly as stored before it is sent.
       This endpoint replaces the whole column, so the merge above still carries
       a locked value out of the browser; once the C5 patch is on the server
       that would refuse the ENTIRE save, losing the ring order as well. */
    const guarded = guardLockedFields(
      userDetails?.call_forwarding,
      merged,
      companyPolicy.lockedLocations('call_forwarding', [...PHONE_GOVERNED]),
    );

    const built = buildAccountColumnSave({
      loaded: userDetails,
      loadFailed,
      column: 'call_forwarding',
      value: guarded.value,
    });
    if (!built.ok) {
      handleAlert({ text: built.reason, type: 'error' });
      return;
    }

    const heldBack = describeRestored(guarded.restored, FIELD_NOUN);
    if (heldBack) handleAlert({ text: heldBack, type: 'info' });
    mutateUpdateMember(built.payload);
  };

  function transformPayloadNew(res: any) {
    return res.map((item: any) =>
      isDeskRowKey(item?.key)
        ? deskRowPayload(item.key, item, userDetails?.user_info?.extension || '')
        : {
      type: item?.type || 'web',
      ...(item?.type === 'pstn' ? { number: outsideNumberDigits(item?.number) } : {}),
      status: item.status ?? false,
      label: item.value.label || '',
      value:
              item?.key === 'web'
                ? userDetails?.user_info?.extension || ''
                : item.option?.value || '',
      name:
        item?.key === 'web'
          ? `${userDetails?.user_info?.first_name}${userDetails?.user_info?.last_name ? ` ${userDetails?.user_info?.last_name}` : ''}` ||
            ''
          : item.option?.label || '',
      timeout: item.value.value,
          },
    );
  }

  /* The person's real desk phones, one row each. Waited for before the form is
     seeded so a late answer cannot wipe an edit in progress. */
  const myPhones = useQuery({
    queryKey: MY_DESK_PHONES_QUERY_KEY,
    queryFn: listMyDeskPhones,
    retry: false,
  });
  const phonesSettled = myPhones.isFetched || myPhones.isError;
  const phoneRows = myPhones.data?.kind === 'ok' ? myPhones.data.phones : [];

  useEffect(() => {
    if (!phonesSettled) return;
    if (userDetails?.call_forwarding) {
      const callHandlingData =
        typeof userDetails?.call_forwarding === 'string'
          ? JSON.parse(userDetails?.call_forwarding || '{}')
          : userDetails?.call_forwarding;
      const { incoming_calls = {}, outgoing_calls = {}, forward_calls = {} } = callHandlingData;

      const deviceOptionsArray = incoming_calls?.device_options || [];

      const deviceOptionsObject: any = {};

      if (deviceOptionsArray.length > 0) {
        deviceOptionsArray.forEach((item: any) => {
          const type = item?.type || 'web';
          const typeKey = storedRowKey(item, userDetails?.user_info?.extension || '');

          deviceOptionsObject[typeKey] = {
            status: item?.status,
            isDefault: item?.isDefault,
            type,
            device: item?.device,
            number: item?.number || '',
            suggested: type === 'pstn' ? userDetails?.user_info?.phone || '' : undefined,
            value: {
              label: item?.label,
              value: item?.timeout,
            },
            option: {
              label: item?.name,
              value: item?.value,
            },
          };
        });

        if (!deviceOptionsObject.mobile) {
          deviceOptionsObject.mobile = {
            status: true,
            value: RINGING_OPTIONS?.[0],
            type: 'mobile',
            option: {
              label: `${userDetails?.user_info?.first_name}${userDetails?.user_info?.last_name ? ` ${userDetails?.user_info?.last_name}` : ''}`,
              value: userDetails?.user_info?.extension || '',
            },
          };
        }

        if (!deviceOptionsObject.pstn) {
          deviceOptionsObject.pstn = {
            status: true,
            value: RINGING_OPTIONS?.[0],
            type: 'pstn',
            suggested: userDetails?.user_info?.phone || '',
            option: {
              label: `${userDetails?.user_info?.first_name}${userDetails?.user_info?.last_name ? ` ${userDetails?.user_info?.last_name}` : ''}`,
              value: userDetails?.user_info?.extension || '',
            },
          };
        }
      } else {
        deviceOptionsObject.web = {
          status: true,
          value: RINGING_OPTIONS?.[0],
          type: 'web',
          option: {
            label: `${userDetails?.user_info?.first_name}${userDetails?.user_info?.last_name ? ` ${userDetails?.user_info?.last_name}` : ''}`,
            value: userDetails?.user_info?.extension || '',
          },
        };

        deviceOptionsObject.mobile = {
          status: true,
          value: RINGING_OPTIONS?.[0],
          type: 'mobile',
          option: {
            label: `${userDetails?.user_info?.first_name}${userDetails?.user_info?.last_name ? ` ${userDetails?.user_info?.last_name}` : ''}`,
            value: userDetails?.user_info?.extension || '',
          },
        };

        deviceOptionsObject.pstn = {
          status: true,
          value: RINGING_OPTIONS?.[0],
          type: 'pstn',
          suggested: userDetails?.user_info?.phone || '',
          option: {
            label: `${userDetails?.user_info?.first_name}${userDetails?.user_info?.last_name ? ` ${userDetails?.user_info?.last_name}` : ''}`,
            value: userDetails?.user_info?.extension || '',
          },
        };
      }

      /* Same test as the router, so what the switch shows is what the switch
         does. A never-set record reads as off. */
      setValue('callRules.doNotDisturb', dndIsOn(callHandlingData?.dnd));
      /* Round 2: safe defaults for an absent or malformed stored value. */
      setValue('dndSchedule', normaliseDndSchedule(callHandlingData?.dnd_schedule));
      setValue('priorityCallers', normalisePriorityCallers(callHandlingData?.priority_callers));

      setValue('callRules.forwardCall', {
        enabled: forward_calls?.enabled || false,
        type: {
          label: forward_calls?.type_label || 'Send to Voicemail',
          value: forward_calls?.type || 'VOICEMAIL',
        },
        value: {
          label: forward_calls?.value_label || 'Select',
          value: forward_calls?.value || userDetails?.user_info?.extension,
        },
        personal: forward_calls?.personal ?? true,
      });

      const deviceOptionsWithPhones = mergeDeskPhoneRows(
        deviceOptionsObject,
        phoneRows,
        userDetails?.user_info?.extension || '',
        RINGING_OPTIONS?.[0],
      );

      setValue('callRules.incomingCall', {
        enabled: true,
        deviceOptions: deviceOptionsWithPhones,
        deviceOptionValue: {
          label: RING_TYPE_LABELS[incoming_calls?.type as keyof typeof RING_TYPE_LABELS],
          value: incoming_calls?.type || 'sequential',
        },
        type: 'number',
        number: '',
        name: '',
        extension: Object.keys(deviceOptionsObject)
          .filter(
            (key: any) =>
              deviceOptionsObject?.[key]?.option?.value !== userDetails?.user_info?.extension,
          )
          .map((key: any) => ({
            label: deviceOptionsObject?.[key]?.option?.label || '',
            value: deviceOptionsObject?.[key]?.option?.value || '',
          })),
      });

      setValue('basic.extension', userDetails?.user_info?.extension);
      setValue('callRules.outgoingCall', {
        enabled: outgoing_calls?.enabled || false,
        defaultCallerId: {
          label: outgoing_calls?.default_caller_id
            ? callHandlingData?.outgoing_calls?.default_caller_id.startsWith('+')
              ? `${callHandlingData?.outgoing_calls?.default_caller_id}`
              : `+${callHandlingData?.outgoing_calls?.default_caller_id}`
            : '',
          value: outgoing_calls?.default_caller_id || '',
        },
        defaultFaxId: outgoing_calls?.default_fax_id || '',
        defaultTextId: outgoing_calls?.default_text_id || '',
        ringOut: outgoing_calls?.ring_out || false,
        region: outgoing_calls?.region || '',
      });

      setValue('callRules.failureAction', {
        enabled: incoming_calls?.failure_action?.enabled || false,
        type: {
          label: incoming_calls?.failure_action?.type_label || 'Send to Voicemail',
          value: incoming_calls?.failure_action?.type || 'VOICEMAIL',
        },
        value: {
          label: incoming_calls?.failure_action?.value_label || 'Select',
          value: incoming_calls?.failure_action?.value || userDetails?.user_info?.extension,
        },
        personal: incoming_calls?.failure_action?.personal ?? true,
      });

      setValue(
        'callRules.busyAction',
        readBusyActionForm(callHandlingData?.busy_action, userDetails?.user_info?.extension || ''),
      );

      setValue('callRules.closedHoursAction', {
        enabled: incoming_calls?.closed_hour_action?.enabled || false,
        type: {
          label: incoming_calls?.closed_hour_action?.type_label || 'Send to Voicemail',
          value: incoming_calls?.closed_hour_action?.type || 'VOICEMAIL',
        },
        value: {
          label: incoming_calls?.closed_hour_action?.value_label || 'Select',
          value: incoming_calls?.closed_hour_action?.value || '',
        },
        personal: incoming_calls?.closed_hour_action?.personal ?? true,
      });
    } else {
      const fallbackLabel = `${userDetails?.user_info?.first_name}${userDetails?.user_info?.last_name ? ` ${userDetails?.user_info?.last_name}` : ''}`;
      const fallbackValue = userDetails?.user_info?.extension;

      setValue('callRules.doNotDisturb', false);
      setValue('dndSchedule', defaultDndSchedule());
      setValue('priorityCallers', defaultPriorityCallers());
      setValue('callRules.incomingCall', {
        enabled: true,
        deviceOptions: {
          web: {
            status: true,
            value: RINGING_OPTIONS?.[0],
            option: {
              label: fallbackLabel || '',
              value: fallbackValue || '',
            },
          },
        },
        deviceOptionValue: {
          label: RING_TYPE_LABELS?.sequential,
          value: 'sequential',
        },
        type: 'number',
        number: '',
        name: '',
        extension: [],
      });

      setValue('callRules.failureAction.value', {
        label: fallbackLabel,
        value: fallbackValue,
      });
      setValue('callRules.failureAction.type', { label: 'Send to Voicemail', value: 'VOICEMAIL' });
      setValue('callRules.failureAction.personal', true);
      setValue('callRules.forwardCall.value', {
        label: fallbackLabel,
        value: fallbackValue,
      });
      setValue('callRules.forwardCall.type', { label: 'Send to Voicemail', value: 'VOICEMAIL' });
    }
  }, [userDetails, phonesSettled]);

  return (
    /* My Account redesign (3 Oct 2026): the shared account frame. It scrolls
       (one scroll for the whole page, as before) and is `min-width: 0`, so Call
       Rules' `min-w-[720px]` device tables scroll inside their own
       `overflow-x-auto` boxes instead of pushing the page wider than the
       window. The Save button moved into the frame's sticky head; it is the
       same button, tied to the form below by `form=`. */
    <AccountPage
      title="My Phone"
      description="How calls reach you: your devices, forwarding rules and what happens when you do not answer."
      actions={
        /* As on Preferences and Greetings: saving before the company rule
           has arrived could write a value the company does not allow, so
           the button waits for it. One request long either way. */
        <Button
          variant={'primary'}
          type="submit"
          form={MY_PHONE_FORM_ID}
          disabled={gate.disabled || isSavingDnd || companyPolicy.isLoading}
          title={gate.reason || undefined}
        >
          {isPendingUpdateMember ? 'Please wait...' : 'Save call handling'}
        </Button>
      }
    >
      <FormProvider {...methods}>
        <form
          id={MY_PHONE_FORM_ID}
          onSubmit={handleSubmit(onSubmit)}
          className="acct-body narrow acct-phone"
        >
          <SaveBlockedNote reason={gate.reason} show={loadFailed} />
          {/* What the switch reads from this page, as of the patch of 3 Sep
              2026 (proven by offline tests and by reading the running switch,
              not yet by a real call), for a call dialled straight to the
              person's extension:
                - Forward All Calls (`call_forwarding.forward_calls`).
                - Do not disturb (`call_forwarding.dnd`), the switch below,
                  added 15 Sep 2026. Stored as a plain boolean; the router
                  sends a direct call to the person's own voicemail when it is
                  true (person_call_plan rule 2), after Forward All Calls has
                  had its turn (rule 1). Queue and menu calls are not judged by
                  that function, so they still reach the person.
                - Presence, set from the avatar menu, which writes `status` on
                  this same record. Live since 7 Sep 2026: Do not disturb sends
                  every caller to voicemail, Busy sends colleagues to voicemail
                  and still lets outside callers ring.
                - Ring time: the person's own device timeout, and the shorter
                  of theirs and the company's wins.
                - What happens after ringing (`incoming_calls.failure_action`):
                  voicemail, an extension, an outside number, a queue, a menu
                  or hang up (dialplan_service.py PERSON_AFTER_RING_TYPES), with
                  the outside-number branch behind the toll-fraud guard.
                - Default Caller ID, under Outgoing Calls: it becomes
                  `users.caller_id`, which the dialplan puts on every outbound
                  call.
              Which devices ring, and in what order, is read too
              (person_endpoints.py: a switched-off row does not ring; order is
              the row order; "sequential" rings them one after another). The
              shared editor below carries no badge of its own, so what is live
              is stated here, first. */}
          <div className="acct-note" role="status">
            <span className="acct-note-l">What works today</span>
            <p>
              Live for direct calls: Do Not Disturb (set here, from your avatar menu, or on a
              schedule), priority callers, Forward All, presence, ring time, device order, Caller ID, and after-ring to voicemail, an
              extension, an outside number, a queue, a menu, or hang up.
            </p>
          </div>
          {/* WHICH LEVEL DECIDED THIS, for the two rules that reach a person
              through this page. Shown whether or not they are locked: "your
              opening hours come from your company" is worth knowing even when
              you may change them. Locked rows stay VISIBLE and say who locked
              it and when. The editable control for Default Caller ID lives
              inside the shared Call Rules editor below, which is handed the
              same resolved lock and greys its own select. */}
          {companyPolicy.isActive ? (
            <section className="acct-card">
              <h3 className="acct-card-title">Set by your company</h3>
              <p className="acct-card-sub">
                Where these two rules come from, and whether you may change them here.
              </p>
              <div className="acct-phone-governed">
                {PHONE_GOVERNED.map((key) => {
                  const resolved = companyPolicy.resolve(key);
                  return (
                    <GovernedField
                      key={key}
                      label={key === 'business_hours' ? 'Opening hours' : 'Default Caller ID'}
                      resolved={resolved}
                      officeName={companyPolicy.officeName}
                    >
                      {key === 'business_hours'
                        ? 'Where calls go when you are closed.'
                        : 'The number people see when you call them.'}
                    </GovernedField>
                  );
                })}
              </div>
            </section>
          ) : null}
          <MyDeskPhones isAdmin={isAdmin} role={me?.user_info?.role} />
          {/* Do Not Disturb. The person's own switch for `call_forwarding.dnd`,
              saved immediately and confirmed by reading it back -
              never through update-status, which would move their queue rows
              to On Break. The shared CallRules editor below has no control for
              this key (its summary line only reports `callRules.doNotDisturb`,
              which this switch drives), so the control lives here, above it,
              styled as one more rule. What it says is what the router does
              with a plain `true`: own voicemail, no ring, direct calls only. */}
          <div className="acct-mcard">
            <div className="acct-mch">
              <span
                className={`acct-dot${dndOn || dndOtherwise ? ' crit' : ''}`}
                aria-hidden="true"
              />
              <h4>
                <label htmlFor="doNotDisturb" className="cursor-pointer">
                  Do Not Disturb
                </label>
              </h4>
              <span className={`acct-chip${dndOn || dndOtherwise ? ' warn' : ''}`}>
                {isSavingDnd
                  ? 'Saving…'
                  : dndOn
                    ? 'Saved · On'
                    : dndOtherwise === 'schedule'
                      ? `On now · schedule until ${clockLabel(myDnd.until)}`
                      : dndOtherwise === 'status'
                        ? 'On · set as your status'
                        : 'Off'}
              </span>
              <div className="acct-push">
                <Switch
                  id="doNotDisturb"
                  className="cursor-pointer"
                  checked={dndOn}
                  disabled={isSavingDnd || isPendingUpdateMember || !userDetails}
                  onCheckedChange={(checked) => saveDnd(checked === true)}
                />
              </div>
            </div>
            <div className="acct-mcb">
              <p>
                Saves immediately. When on, every call dialled straight to you goes to your
                voicemail without ringing any of your devices. Calls from a queue or a menu still
                reach you. If Forward All Calls is also on, that rule is checked first and wins.
                Setting Do not disturb from your avatar menu does the same thing and also shows
                colleagues you are unavailable.
              </p>
              <DndScheduleSection />
            </div>
          </div>
          <PriorityCallersCard />
          {/* C5 D-4: the Default Caller ID lives inside this shared editor, so
              the lock is handed down to it rather than restated here. The admin
              drawer renders the same editor with no lock and no variant, and is
              unchanged. `variant="account"` lays the same controls out as this
              screen's cards and flows as plain page content (no inner scroll
              box of its own). */}
          <CallRules
            variant="account"
            displayNumberLock={companyPolicy.resolve('display_number')}
            officeName={companyPolicy.officeName}
          />
        </form>
      </FormProvider>
    </AccountPage>
  );
};

export default IncomingCalls;
