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
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { invalidateGlobalUsersDirectory } from '@/lib/invalidate-global-users-directory';
import { dndIsOn, mergeCallForwarding } from '@/lib/call-forwarding-record';
import '@/components/mcm/mcm-page.css';
import MyDeskPhones from './my-desk-phones';
import { useUser } from '@/hooks/use-user';
import { useQuery } from '@tanstack/react-query';
import { listMyDeskPhones, MY_DESK_PHONES_QUERY_KEY } from '@/pages/admin-settings/people/desk-phones/desk-phones-api';
import { deskRowPayload, isDeskRowKey, mergeDeskPhoneRows, outsideNumberDigits, storedRowKey } from '@/lib/desk-phone-device-rows';
import { useCompanyPolicy } from '@/lib/company-policy';
import { describeRestored, guardLockedFields } from '@/lib/locked-field-guard';
import { FIELD_NOUN } from '@/lib/policy-instruction';
import { GovernedField } from '@/components/mcm/setting-source';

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
import { RequiredFieldsProvider } from '@/components/ui/required-fields';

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
    defaultValues: { callRules: { doNotDisturb: false } },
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
    <section
      /* The page scrolls here. It used to be `overflow-y-hidden`, which clipped
        everything below the fold with no way to reach it. The sticky footer is
        `position: sticky; bottom: 0`, so it pins to this container rather than
        scrolling away with the content. */
      /* `min-w-0` matters as much as `min-h-0` above it. This section is a flex
         child, and a flex child's default `min-width: auto` refuses to shrink
         below its content. Call Rules below holds blocks pinned to
         `min-w-[720px]`, so on a narrower window this section was being pushed
         out to that width and the cards ran off the right-hand edge of the
         page. With `min-w-0` the section shrinks to the space it is given and
         those blocks scroll inside their own boxes, which is what their
         `overflow-x-auto` wrappers were always there to do. */
      className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-x-auto overflow-y-auto bg-gray-200/15"
    >
      <div className="flex min-h-[65px] items-center justify-between gap-3 border-b border-gray-200 bg-white px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className="flex size-9 flex-none items-center justify-center rounded-xl bg-blue-50 text-blue-600"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              className="size-5"
            >
              <path
                d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.24c1.1.37 2.3.57 3.5.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.2.2 2.4.57 3.5a1 1 0 0 1-.25 1l-2.22 2.3Z"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="text-lg font-semibold leading-tight text-gray-900">My Phone</h1>
              {/* The one-line explanation and the "what works today" note both
                  moved in here. Between them they filled the top of the screen
                  with text a person reads once and then scrolls past every day
                  after. Under the mark, they are one hover away. */}
              <Tooltip>
                <TooltipTrigger
                  type="button"
                  aria-label="About this page"
                  className="flex cursor-pointer items-center text-gray-400 transition-colors hover:text-gray-600"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    className="size-4"
                  >
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 16v-4M12 8h.01" strokeLinecap="round" />
                  </svg>
                </TooltipTrigger>
                {/* One line. A tooltip that covers the page it explains is worse
                    than the paragraph it replaced. */}
                <TooltipContent side="bottom" align="start" className="mcm-infotip">
                  Your devices, forwarding rules, and missed calls.
                </TooltipContent>
              </Tooltip>
            </div>
          </div>
        </div>
      </div>
      <FormProvider {...methods}>
        <form onSubmit={handleSubmit(onSubmit)} className="flex min-w-0 flex-col gap-4 p-4">
          <SaveBlockedNote reason={gate.reason} show={loadFailed} />
          <RequiredFieldsProvider schema={phoneSettingsSchema} context={{ schemaContext }}>
          {/* `justify-between min-h-full` used to sit here so the Save button
              would land at the bottom of the viewport even when the page's
              own content was short - the same trick that, combined with
              CallRules' own fixed-height inner scroll box below, was making
              the button read as pinned to that box rather than to the actual
              end of the page. Plain flow now: the button is simply the last
              thing on the page, wherever that ends up being. */}
          {/* What the switch reads from this page, as of the patch of 3 Sep
              2026 (proven by offline tests and by reading the running switch,
              not yet by a real call), for a call dialled straight to the
              person's extension:
                - Forward All Calls (`call_forwarding.forward_calls`).
                - Do not disturb (`call_forwarding.dnd`), the switch below,
                  added 15 Sep 2026. Before that no screen had a control for
                  it: the admin drawer under People carried the value through
                  but never offered a switch, and this comment wrongly said it
                  did. Stored as a plain boolean; the router sends a direct
                  call to the person's own voicemail when it is true
                  (person_call_plan rule 2), after Forward All Calls has had
                  its turn (rule 1). Queue and menu calls are not judged by
                  that function, so they still reach the person.
                - Presence, set from the avatar menu, which writes `status` on
                  this same record. Live since 7 Sep 2026: Do not disturb sends
                  every caller to voicemail, Busy sends colleagues to voicemail
                  and still lets outside callers ring. Until then the switch
                  read `dnd` and ignored `status`, and this notice said so -
                  it was correct when written and is not any more.
                - Ring time: the person's own device timeout, and the shorter
                  of theirs and the company's wins.
                - What happens after ringing (`incoming_calls.failure_action`):
                  voicemail, an extension, an outside number, a queue, a menu
                  or hang up. Until 10 Sep 2026 only the first two and hang-up
                  were followed and this notice said so; the router now allows
                  all six (dialplan_service.py PERSON_AFTER_RING_TYPES), with
                  the outside-number branch behind the toll-fraud guard.
                - Default Caller ID, under Outgoing Calls: it becomes
                  `users.caller_id`, which the dialplan puts on every outbound
                  call.
              Which devices ring, and in what order, is read too
              (person_endpoints.py: a switched-off row does not ring; order is
              the row order; "sequential" rings them one after another). The
              shared editor below carries no badge of its own, so what is live
              is stated here, first. */}
          <div className="mcm-callsummary" role="status">
            <span className="mcm-callsummary-l">What works today</span>
            <p>
              Live for direct calls: Do Not Disturb (set here or from your avatar menu), Forward
              All, presence, ring time, device order, Caller ID, and after-ring to voicemail, an
              extension, an outside number, a queue, a menu, or hang up.
            </p>
          </div>
          {/* WHICH LEVEL DECIDED THIS, for the two rules that reach a person
              through this page. Shown whether or not they are locked: "your
              opening hours come from your company" is worth knowing even when
              you may change them, and it is the question §3.3 says no platform
              in this market answers.

              Locked rows stay VISIBLE and say who locked it and when. The
              editable control for Default Caller ID lives inside the shared
              Call Rules editor below; since the audit it is handed the same
              resolved lock and greys its own select, so the lock is drawn where
              the control is as well as being stated here and enforced in the
              payload. It used to be stated here and nowhere else, which made
              the screen say a value was locked while the select that changed it
              stayed live. */}
          {companyPolicy.isActive ? (
            <section className="mcm-fsec">
              <div className="mcm-fsec-h">
                <div className="mcm-fsec-t">Set by your company</div>
                <div className="mcm-fsec-d">
                  Where these two rules come from, and whether you may change them here.
                </div>
              </div>
              <div className="px-4 pb-3">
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
          <div className="mcm-rule">
            <div className="mcm-rule-h">
              <div className="mcm-rule-t">
                <span className={`mcm-dot ${dndOn ? 'bad' : ''}`} />
                <label htmlFor="doNotDisturb" className="cursor-pointer truncate">
                  Do Not Disturb
                </label>
                <span className={`mcm-rule-rank ${dndOn ? 'off' : ''}`}>
                  {isSavingDnd ? 'Saving…' : dndOn ? 'Saved · On' : 'Off'}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <Switch
                  id="doNotDisturb"
                  className="cursor-pointer"
                  checked={dndOn}
                  disabled={isSavingDnd || isPendingUpdateMember || !userDetails}
                  onCheckedChange={(checked) => saveDnd(checked === true)}
                />
              </div>
            </div>
            <div className="mcm-rule-b">
              <p className="text-xs leading-relaxed text-gray-600">
                  Saves immediately. When on, every call dialled straight to you goes to your
                  voicemail without ringing any of your devices. Calls from a queue or a menu still
                  reach you. If Forward All Calls is also on, that rule is checked first and wins.
                  Setting Do not disturb from your avatar menu does the same thing and also shows
                  colleagues you are unavailable.
              </p>
            </div>
          </div>
          {/* CallRules normally scrolls inside its own fixed-height box
              (`customClass` default `h-[calc(100vh_-_17rem)]`) - its own
              little panel, independent of this page's scroll. Overridden to
              flow as plain content here, so it is part of the one scroll the
              rest of the page and the Save button are already in, not a
              second scrollbar of its own. */}
          {/* C5 D-4: the Default Caller ID lives inside this shared editor, so
              the lock is handed down to it rather than restated here. The admin
              drawer renders the same editor with no lock and is unchanged. */}
          <CallRules
            customClass="!h-auto !overflow-visible"
            displayNumberLock={companyPolicy.resolve('display_number')}
            officeName={companyPolicy.officeName}
          />
          {/* Plain flow, not `mcm-stickyfoot` - the button sits at the true
              bottom of the form instead of floating over it while scrolling,
              same fix as Preferences and Profile. The border/spacing
              `mcm-stickyfoot` used to supply is kept here directly so the
              button does not lose its separation from the content above. */}
          <div className="flex justify-end border-t border-gray-200 mt-3 pt-4">
            {/* As on Preferences and Greetings: saving before the company rule
                has arrived could write a value the company does not allow, so
                the button waits for it. One request long either way. */}
            <Button
              variant={'primary'}
              type="submit"
              disabled={gate.disabled || isSavingDnd || companyPolicy.isLoading}
              title={gate.reason || undefined}
            >
              {isPendingUpdateMember ? 'Please wait...' : 'Save call handling'}
            </Button>
          </div>
          </RequiredFieldsProvider>
        </form>
      </FormProvider>
    </section>
  );
};

export default IncomingCalls;
