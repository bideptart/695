import { ChevronIcon, LandlineOutlined, MobileOutlined, Monitor, PhoneLine } from '@/assets/icons';
import CustomSelect from '@/components/custom/custom-select';
import ForwardingActions from '@/components/custom/forwarding-actions';
import { Switch } from '@/components/ui/switch';
import { RING_MODE_OPTIONS, RINGING_OPTIONS } from '@/constants/forwarding-consts';
import { useGetAssignedDIDNumbers } from '@/hooks/common';
import { useUser } from '@/hooks/use-user';
import { ISELECTVALUE } from '@/interfaces/api-interfaces';
import { FC, useEffect, useState, type KeyboardEvent } from 'react';
import { useFormContext } from 'react-hook-form';
import DeviceOptionsList from './device-options';
import { deskPhoneStateLabel, outsideNumberDigits, ringsToday, rowRings } from '@/lib/desk-phone-device-rows';
import AddCoworkerModal from './add-coworker';
import { useLocation } from 'react-router-dom';
import ErrorTooltip from '@/components/custom/error-tooltip';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { DEVICE_TYPE_NAME_CONST } from '../../../constants';
import { describeBusyAction, readBusyActionForm } from '@/lib/busy-action';
import { LockedFieldNote, SettingSource } from '@/components/mcm/setting-source';
import type { ResolvedSetting } from '@/lib/settings-resolver';

/* The order person_call_plan (dialplan_service.py) checks them in. */
const RULE_ORDER_HELP =
  'Do Not Disturb set from the status menu is checked first, then Forward All Calls, then the ' +
  'Do Not Disturb switch, then opening hours and When Already On A Call. Only if none applies ' +
  'do the devices ring. Whatever is still unanswered falls to the last rule.';

const collapseInitialState = {
  forwardCall: false,
  incomingCall: false,
  outgoingCall: false,
  failureAction: false,
  busyAction: false,
};

const returnTrimValue = (val: string) => val?.trim();

interface DeviceOption {
  status: boolean;
  value: { label: string; value: string };
  option: { label: string; value: string };
  order?: number; // keep if you sort later
}

interface IncomingCall {
  type?: 'number' | 'extension';
  name?: string;
  number?: string;
  extension?: { label: string; value: string };
  deviceOptions?: Record<string, DeviceOption>;
}

interface CallRulesProps {
  UUID?: string;
  userData?: any;
  customClass?: any;
  /* C5 D-4. The Default Caller ID is a home of the governed `display_number`
     rule, and this editor is where it is edited. Null — the default, and what
     every admin screen passes — draws exactly what it always drew: an admin
     configuring a colleague is not governed by the company's own lock. */
  displayNumberLock?: ResolvedSetting | null;
  officeName?: string | null;
  /* My Account redesign (3 Oct 2026). 'default' — and every admin screen,
     which never passes it — draws exactly the markup it always drew. 'account'
     is My Phone only: the same controls, handlers and rules, laid out as the
     account screens' cards (`acct-*` classes from account-shell/account.css).
     It flows as plain page content, so `customClass` is not used there. */
  variant?: 'default' | 'account';
}

const CallRules: FC<CallRulesProps> = ({
  UUID,
  userData,
  customClass = 'h-[calc(100vh_-_17rem)]',
  displayNumberLock = null,
  officeName = null,
  variant = 'default',
}) => {
  const [collapse, setCollapse] = useState(collapseInitialState);
  const [isOpenModal, setIsOpenModal] = useState(false);
  const [selectedObjKey, setSelectedObjKey] = useState<string | null>(null);
  const { data: assignedDIDList = [] } = useGetAssignedDIDNumbers(UUID);
  const { user } = useUser();
  const { user_info } = user;
  const { state: locationState } = useLocation();
  const user_extension = userData?.extension || user_info?.extension || '';
  const {
    watch,
    setValue,
    formState: { errors },
  } = useFormContext();

  const { incomingCall = {} } = watch('callRules') || {};

  const handleEditDevice = (objKey: any) => {
    setIsOpenModal(true);
    setSelectedObjKey(objKey);
    const selectedObj = incomingCall?.deviceOptions?.[objKey];
    const deviceOptionType = selectedObj?.option?.value?.length > 4 ? 'number' : 'coworker';
    setValue('callRules.incomingCall.type', deviceOptionType);
    if (deviceOptionType === 'number') {
      setValue('callRules.incomingCall.name', selectedObj?.option?.label || '');
      setValue('callRules.incomingCall.number', selectedObj?.option?.value || '');
    } else {
      setValue('callRules.incomingCall.extension', {
        label: selectedObj?.option?.label,
        value: selectedObj?.option?.value,
      });
    }
  };

  useEffect(() => {
    const { callRules = {} } = watch();
    if (callRules?.forwardCall?.enabled) {
      setCollapse((prev) => ({ ...prev, forwardCall: true }));
    }
    if (locationState) {
      if (locationState?.outgoing_calls === 'open') {
        setCollapse((prev) => ({ ...prev, outgoingCall: true }));
      }
    }
  }, []);

  const handleAddDeviceOptions = () => {
    const { extension = [], deviceOptions = {} }: any = incomingCall as IncomingCall;

    const updatedOptionsMap: Record<string, DeviceOption> = {};

    const userExtensionStillPresent = extension.some((ext: any) => ext.value === user_extension);

    let expectedIndex = -1;

    const extensionValues = extension.map((ext: any) => ext.value);
    const oldExtensionList = Object.values(deviceOptions).map((opt: any) => opt?.option?.value);

    const filteredOldList = oldExtensionList.filter(
      (val) => val === user_extension || extensionValues.includes(val),
    );
    expectedIndex = filteredOldList.findIndex((val) => val === user_extension);

    // Step 1: Create updated map from extension
    extension.forEach((ext: any) => {
      const key = returnTrimValue(ext.label);
      updatedOptionsMap[key] = {
        ...(deviceOptions[key] ?? {}),
        status: true,
        value: { label: '6 times / 30 secs', value: '30' },
        option: {
          label: key,
          value: ext.value,
        },
      };
    });

    // Step 2: Preserve the person's own device rows (web, mobile, pstn and
    // every desk phone) if they existed earlier; only colleague rows are rebuilt.
    Object.keys(deviceOptions).forEach((key) => {
      const own = (deviceOptions[key] as any)?.option?.value === user_extension;
      if (own && !updatedOptionsMap[key]) {
        updatedOptionsMap[key] = deviceOptions[key];
      }
    });

    // Step 3: Reconstruct newDeviceOptions in original order
    const newDeviceOptions: Record<string, DeviceOption> = {};
    Object.keys(deviceOptions).forEach((key) => {
      if (updatedOptionsMap[key]) {
        newDeviceOptions[key] = updatedOptionsMap[key];
        delete updatedOptionsMap[key]; // So we don't re-add
      }
    });

    // Step 4: Add any remaining (new) entries
    Object.entries(updatedOptionsMap).forEach(([key, value]) => {
      newDeviceOptions[key] = value;
    });

    // Step 5: Reinsert removed user_extension at previous index if needed
    if (!userExtensionStillPresent) {
      const originalKey = Object.keys(deviceOptions).find(
        (key) => deviceOptions[key]?.option?.value === user_extension,
      );

      if (originalKey) {
        const originalDeviceOption = deviceOptions[originalKey];
        const entries = Object.entries(newDeviceOptions);
        const insertIndex = expectedIndex >= 0 ? expectedIndex : entries.length;

        entries.splice(insertIndex, 0, [originalKey, originalDeviceOption]);

        const reorderedDeviceOptions = Object.fromEntries(entries);
        setSelectedObjKey(null);
        setValue('callRules.incomingCall.deviceOptions', reorderedDeviceOptions);
        setValue('callRules.incomingCall.type', 'number');
        return;
      }
    }

    // Step 6: Final update
    setSelectedObjKey(null);
    setValue('callRules.incomingCall.deviceOptions', newDeviceOptions);
    setValue('callRules.incomingCall.type', 'number');
  };

  /* These three sections read as independent settings but are actually a
     precedence chain: Do Not Disturb wins, then Forward All Calls, and only if
     both are off do the devices ring. Someone who turns on Forward All Calls
     while tuning ring times has silently stopped their phone ringing, and
     nothing on the page said so. This states the outcome in one sentence. */
  const describeTarget = (rule: any): string => {
    const type = String(rule?.type?.value || '');
    if (!type) return 'nowhere — the call is ended';
    if (type === 'VOICEMAIL') return rule?.personal ? 'your voicemail' : 'another voicemail';
    if (type === 'HANGUP') return 'nowhere — the call is ended';
    if (type === 'EXTENSION') return `extension ${rule?.value?.value || ''}`.trim();
    if (type === 'PHONE') return `the number ${rule?.value?.value || ''}`.trim();
    if (type === 'QUEUE') return 'a call queue';
    if (type === 'DEPARTMENT') return 'a group';
    if (type === 'IVR') return 'a menu';
    return String(rule?.type?.label || 'another destination').toLowerCase();
  };

  const summaryRules: any = watch('callRules') || {};
  const forwardingAll = Boolean(summaryRules?.forwardCall?.enabled);
  const dndOn = Boolean(summaryRules?.doNotDisturb);
  const activeDevices = Object.values(summaryRules?.incomingCall?.deviceOptions || {}).filter(
    (device: any) => rowRings(device),
  ).length;
  const outsideNumberOn = Object.values(summaryRules?.incomingCall?.deviceOptions || {}).some(
    (device: any) => String(device?.type) === 'pstn' && rowRings(device),
  );

  /* This summary used to describe what happens to a caller: devices ringing,
     callers going straight to voicemail, rules being skipped. None of it
     happens. Nothing in the call path reads these rules — the directory
     service hands back a dial-string that rings whatever device is registered,
     and an inbound call takes its route from the number, not from the person.
     So the summary now describes what is SAVED, and says once, plainly, that it
     is not applied. Every branch keeps its own wording, because which rule an
     admin has chosen is still worth reading back to them.
     Restore the "what a caller gets" wording when the rules are honoured. */
  const savedIntent = forwardingAll
    ? `All calls forward to ${describeTarget(summaryRules?.forwardCall)}.`
    : dndOn
      ? 'Do Not Disturb sends direct calls to your own voicemail without ringing.'
      : activeDevices
        ? `${activeDevices} ${activeDevices === 1 ? 'device rings' : 'devices ring'}; fallback ${describeTarget(summaryRules?.failureAction)}.`
        : `No device rings; fallback ${describeTarget(summaryRules?.failureAction)}.`;

  /* Since 8 September 2026 the switch reads the device list on calls straight
     to this person: each switch, the drag order, "in order" versus "all at
     once" and each ring time. Mobile and outside-number rows are still saved
     only; the switch dials the desktop app and the desk phones. */
  const summary = dndOn || forwardingAll ? savedIntent : `${savedIntent} Order and ring times are live.${
    outsideNumberOn ? ' Outside number rings too (press 1).' : ''
  } On a call: ${describeBusyAction(summaryRules?.busyAction)}.`;

  const summaryTone = dndOn || forwardingAll || !activeDevices ? 'warn' : 'ok';

  const rulesTooltip = (
    <Tooltip>
      <TooltipTrigger
        type="button"
        aria-label="What these rules do today"
        className="flex cursor-pointer items-center text-gray-400 transition-colors hover:text-gray-600"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-4">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 16v-4M12 8h.01" strokeLinecap="round" />
        </svg>
      </TooltipTrigger>
      {/* About these rules, not about the product. It used to list the
          same features as the "What works today" bar on My Phone, so
          hovering told you nothing you had not just read. What belongs
          here is how the rules below behave: that the first match wins,
          and which destinations a rule can actually send a call to. */}
      <TooltipContent side="bottom" align="start" className="mcm-infotip">
        The first rule that applies wins. The rest are skipped.
        <span className="mcm-infotip-sub">
          Queues, menus and outside numbers save, but are not followed yet.
        </span>
      </TooltipContent>
    </Tooltip>
  );

  const forwardError = (
    (errors.callRules as any)?.forwardCall?.value?.value?.message && (
      <ErrorTooltip
        text={(errors.callRules as any)?.forwardCall?.value?.value?.message}
      />
    )
  );

  const forwardSwitch = (
    <Switch
      id="forwardCall"
      className="cursor-pointer"
      onCheckedChange={(checked) => {
        setValue(
          'callRules.forwardCall',
          {
            enabled: checked,
            type: { label: 'Send to Voicemail', value: 'VOICEMAIL' },
            value: { label: 'Select', value: user_info?.extension },
            personal: true,
          },
          { shouldValidate: true },
        );
      }}
      checked={watch('callRules.forwardCall.enabled')}
    />
  );

  const forwardActions = (
    <ForwardingActions
      setValue={setValue}
      watch={watch}
      errors={errors}
      forwardState="callRules.forwardCall"
      description="Every call goes here immediately — your devices are not rung at all. Use it when you are away; switch it off to go back to normal ringing."
      isUser={true}
      SITE_UUID={watch('basic.site.value')}
      selectedUserExt={watch('basic.extension')}
    />
  );

  const busyError = (
    (errors.callRules as any)?.busyAction?.value?.value?.message && (
      <ErrorTooltip
        text={(errors.callRules as any)?.busyAction?.value?.value?.message}
      />
    )
  );

  const busySwitch = (
    <Switch
      id="busyAction"
      className="cursor-pointer"
      onCheckedChange={(checked) => {
        setValue(
          'callRules.busyAction',
          { ...readBusyActionForm(undefined, user_extension), enabled: checked },
          { shouldValidate: true },
        );
      }}
      checked={Boolean(watch('callRules.busyAction.enabled'))}
    />
  );

  const busyActions = (
    <ForwardingActions
      setValue={setValue}
      watch={watch}
      errors={errors}
      forwardState="callRules.busyAction"
      description="Where a call goes when it reaches you while you are already talking on any of your devices. Switch this off to get call waiting instead: the second call rings you, and answering it puts the first on hold."
      unsupportedTypes={['DEPARTMENT', 'MESSAGE']}
      isUser={true}
      SITE_UUID={watch('basic.site.value')}
      selectedUserExt={watch('basic.extension')}
    />
  );

  const failureError = (
    (errors.callRules as any)?.failureAction?.value?.value?.message && (
      <ErrorTooltip
        text={(errors.callRules as any)?.failureAction?.value?.value?.message}
      />
    )
  );

  const ringModeSelect = (
    <CustomSelect
      options={RING_MODE_OPTIONS}
      handleChange={(e: ISELECTVALUE | null) => {
        setValue('callRules.incomingCall.deviceOptionValue', e, {
          shouldValidate: true,
        });
        if (e?.value === 'simultaneously') {
          const deviceOptions = incomingCall?.deviceOptions || {};
          const firstActiveKey = Object.keys(deviceOptions).find(
            (key) => deviceOptions[key]?.status,
          );
          if (firstActiveKey) {
            const syncValue = deviceOptions[firstActiveKey].value;
            Object.keys(deviceOptions).forEach((key) => {
              if (deviceOptions[key]?.status) {
                setValue(
                  `callRules.incomingCall.deviceOptions.${key}.value`,
                  syncValue,
                  { shouldValidate: true },
                );
              }
            });
          }
        }
      }}
      value={watch('callRules.incomingCall.deviceOptionValue')}
    />
  );

  const simultaneousTable = (
    <div className="overflow-x-auto">
      <div className="flex min-w-[720px] flex-col rounded-xl border border-gray-200">
        <div className="flex justify-between rounded-t-xl bg-gray-100 p-2">
          <p className="w-10 flex-none font-medium text-sm">&nbsp;</p>
          <p className="w-full font-medium text-sm">Active</p>
          <p className="w-full font-medium text-sm">Name</p>
          <p className="w-full font-medium text-sm">Ring For</p>
          <p className="w-10 flex-none font-medium text-sm">&nbsp;</p>
          {/* <p className="w-1/4 font-medium text-sm">Action</p> */}
        </div>
        <div className="border-b-0 border-gray-200">
          {incomingCall?.deviceOptions &&
            Object.keys(incomingCall?.deviceOptions)
              ?.filter((objKey) => ringsToday(incomingCall?.deviceOptions?.[objKey]))
              .map((objKey) => {
              return (
                <div
                  key={objKey}
                  /* `items-start`, not `items-center`. The outside-number cell
                     stacks a label, an input and a hint, so it is three times the
                     height of a plain row - and centring made the switch and the
                     ring-time dropdown float halfway down it, level with nothing.
                     Aligned to the top they sit on the same line as the device
                     name they belong to. */
                  className="flex min-w-[720px] items-start justify-between gap-2 border-b border-gray-200 p-2 last:border-b-0"
                >
                  <p className="w-10 flex-none font-medium text-sm">&nbsp;</p>
                  <p className="w-full text-sm">
                    <Switch
                      className="cursor-pointer"
                      onCheckedChange={(checked: boolean) => {
                        setValue(
                          `callRules.incomingCall.deviceOptions.${objKey}.status`,
                          checked,
                        );
                        if (!checked) {
                          setValue(
                            `callRules.incomingCall.deviceOptions.${objKey}.value`,
                            {
                              label: '6 times / 30 secs',
                              value: '30',
                            },
                          );

                          if (objKey === 'phone') {
                            setValue(
                              `callRules.incomingCall.deviceOptions.${objKey}.phone`,
                              '',
                            );
                          }
                        }
                      }}
                      checked={watch(
                        `callRules.incomingCall.deviceOptions.${objKey}.status`,
                      )}
                    />
                  </p>
                  <p className="w-full text-sm">
                    {incomingCall?.deviceOptions?.[objKey]?.option?.value ===
                    user_extension ? (
                      /* `items-start`: the outside-number cell stacks a label, an
                         input and a hint, and centring pushed the device icon down
                         beside the input box while the label it names sat above it.
                         Top-aligned, every icon sits on the same line as its own
                         label, and the two rows line up with each other. */
                      <div className="flex items-start gap-3">
                        <span className="mt-0.5 flex-none">
                          {incomingCall?.deviceOptions?.[objKey].type === 'mobile' ? (
                            <MobileOutlined className="w-5 h-5" />
                          ) : incomingCall?.deviceOptions?.[objKey].type ===
                            'pstn' ? (
                            <LandlineOutlined className="w-5 h-5" />
                          ) : incomingCall?.deviceOptions?.[objKey].type ===
                            'desk' ? (
                            <PhoneLine className="w-5 h-5" />
                          ) : (
                            <Monitor className="w-5 h-5" />
                          )}
                        </span>
                        {incomingCall?.deviceOptions?.[objKey].type === 'desk' ? (
                          <span className="flex flex-col">
                            <span className="flex items-center gap-2">
                              {incomingCall?.deviceOptions?.[objKey]?.option?.label ||
                                DEVICE_TYPE_NAME_CONST.desk}
                              <span
                                className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                                  deskPhoneStateLabel(incomingCall?.deviceOptions?.[objKey]?.state).live
                                    ? 'bg-green-50 text-green-700'
                                    : 'bg-amber-50 text-amber-800'
                                }`}
                              >
                                {deskPhoneStateLabel(incomingCall?.deviceOptions?.[objKey]?.state).text}
                              </span>
                            </span>
                            <span className="text-xs text-gray-500">
                              {incomingCall?.deviceOptions?.[objKey]?.detail ||
                                DEVICE_TYPE_NAME_CONST.desk}
                            </span>
                          </span>
                        ) : incomingCall?.deviceOptions?.[objKey].type === 'pstn' ? (
                          <span className="flex flex-col gap-1">
                            <span>{DEVICE_TYPE_NAME_CONST.pstn}</span>
                            <input
                              type="tel"
                              className="w-56 rounded border border-gray-300 px-2 py-1 text-sm"
                              placeholder={
                                incomingCall?.deviceOptions?.[objKey]?.suggested
                                  ? `e.g. ${incomingCall?.deviceOptions?.[objKey]?.suggested}`
                                  : 'Mobile or other number'
                              }
                              value={
                                watch(
                                  `callRules.incomingCall.deviceOptions.${objKey}.number`,
                                ) || ''
                              }
                              onChange={(e) =>
                                setValue(
                                  `callRules.incomingCall.deviceOptions.${objKey}.number`,
                                  e.target.value,
                                )
                              }
                            />
                            <span className="text-xs text-gray-500">
                              {outsideNumberDigits(
                                watch(
                                  `callRules.incomingCall.deviceOptions.${objKey}.number`,
                                ),
                              )
                                ? 'Rings with the other devices; press 1 on that phone to take the call.'
                                : 'Add a number to ring it. Until then this row does nothing.'}
                            </span>
                          </span>
                        ) : (
                          <span>
                            {
                              DEVICE_TYPE_NAME_CONST[
                                incomingCall?.deviceOptions?.[objKey]
                                  .type as keyof typeof DEVICE_TYPE_NAME_CONST
                              ]
                            }
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="flex flex-col text-sm">
                        <span>
                          <div className="flex items-center gap-3">
                            <span>{/* <FaRegUser className="text-xl" /> */}</span>
                            <div className="flex flex-col">
                              <span className="capitalize font-bold">{objKey}</span>
                              <span className="flex items-center gap-2">
                                {`(${incomingCall?.deviceOptions[objKey]?.option?.value})`}
                              </span>
                            </div>
                          </div>
                        </span>
                      </span>
                    )}
                  </p>
                  <p className="w-full">
                    {incomingCall?.deviceOptions?.[objKey]?.status && (
                      <CustomSelect
                        className="w-64"
                        options={RINGING_OPTIONS}
                        handleChange={(e: ISELECTVALUE | null) => {
                          if (
                            incomingCall?.deviceOptionValue?.value ===
                            'simultaneously'
                          ) {
                            Object.keys(incomingCall?.deviceOptions || {}).forEach(
                              (key) => {
                                if (incomingCall?.deviceOptions?.[key]?.status) {
                                  setValue(
                                    `callRules.incomingCall.deviceOptions.${key}.value`,
                                    e,
                                    { shouldValidate: true },
                                  );
                                }
                              },
                            );
                          } else {
                            setValue(
                              `callRules.incomingCall.deviceOptions.${objKey}.value`,
                              e,
                              {
                                shouldValidate: true,
                              },
                            );
                          }
                        }}
                        value={incomingCall?.deviceOptions?.[objKey]?.value}
                      />
                    )}
                  </p>
                  <p className="w-10 flex-none font-medium text-sm">&nbsp;</p>
                </div>
              );
            })}
        </div>
      </div>
    </div>
  );

  const sequentialTable = (
    <div className="overflow-x-auto">
      <div className="flex min-w-[720px] flex-col rounded-xl border border-gray-200">
        <div className="flex justify-between rounded-t-xl bg-gray-100 p-2">
          <p className="w-10 flex-none font-medium text-sm">&nbsp;</p>
          <p className="w-full font-medium text-sm">Active</p>
          <p className="w-full font-medium text-sm">Name</p>
          <p className="w-full font-medium text-sm">Ring For</p>
          <p className="w-10 flex-none font-medium text-sm">&nbsp;</p>
          {/* <p className="w-1/4 font-bold">Action</p> */}
        </div>
        <div className="w-full">
          <DeviceOptionsList
            {...{
              incomingCall,
              setValue,
              RINGING_OPTIONS,
              handleEditDevice,
              user_extension,
              watch,
            }}
          />
        </div>
      </div>
    </div>
  );

  const failureActions = (
    <ForwardingActions
      setValue={setValue}
      watch={watch}
      errors={errors}
      forwardState="callRules.failureAction"
      label="If Busy / Unanswered / Unreachable"
      /* Three lines cut to one. The warning that matters is what
         happens when this is left unset - the caller hears
         silence - so that is what it now says. */
      description="The last stop for a call: rejected, unanswered, or every device offline. Keep it on voicemail — left unset, the call simply ends and the caller hears silence."
      /* Verified in the call switch: only voicemail, an extension
         and hang-up can run once the ring has already failed. A
         queue or a menu needs an answer-and-script sequence of its
         own and an outside number needs a carrier lookup, neither
         of which can start from inside the extension that has just
         finished ringing. The other three saved perfectly and did
         nothing, with nothing on this screen saying so. */
      unsupportedTypes={['PHONE', 'QUEUE', 'IVR', 'DEPARTMENT', 'MESSAGE']}
      isUser={true}
      SITE_UUID={watch('basic.site.value')}
      selectedUserExt={watch('basic.extension')}
    />
  );

  const callerIdRow = (
    <label>
      <span className="block max-h-36 transition-all duration-300 peer-checked/showLabel:max-h-72">
        {/* `flex-wrap` and no fixed width: at 375px the label
            column, the source tag and the select stack instead
            of overflowing, and the lock note runs full width
            underneath. */}
        <div
          className="flex sm:flex-row flex-col sm:items-center justify-between gap-2 min-h-16 cursor-pointer p-3"
          aria-disabled={displayNumberLock?.locked ? true : undefined}
          aria-describedby={
            displayNumberLock?.locked ? 'call-rules-caller-id-note' : undefined
          }
        >
          <div className="flex flex-col gap-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-semibold truncate text-md text-gray-900">
                Default Caller ID
              </p>
              {displayNumberLock ? (
                <SettingSource resolved={displayNumberLock} officeName={officeName} />
              ) : null}
            </div>
            <p className="text-gray-800 text-sm">
              Select the number that will be displayed to the people that you called
            </p>
            {displayNumberLock ? (
              <LockedFieldNote
                resolved={displayNumberLock}
                officeName={officeName}
                id="call-rules-caller-id-note"
              />
            ) : null}
          </div>

          <div className="flex items-center gap-3 sm:w-1/5 w-full">
            <CustomSelect
              isDisabled={displayNumberLock?.locked === true}
              options={
                assignedDIDList && assignedDIDList?.length
                  ? assignedDIDList.map((item: { did_number: string }) => ({
                      label: item?.did_number?.startsWith('+')
                        ? item?.did_number
                        : `+${item?.did_number}`,
                      value: item?.did_number,
                    }))
                  : []
              }
              handleChange={(e: ISELECTVALUE | null) => {
                /* Belt as well as braces: a locked select is
                   disabled, and if anything ever renders it
                   enabled the change still does not land. */
                if (displayNumberLock?.locked) return;
                setValue(`callRules.outgoingCall.defaultCallerId`, e, {
                  shouldValidate: true,
                });
              }}
              value={watch('callRules.outgoingCall.defaultCallerId') || {}}
            />
          </div>
        </div>
      </span>
    </label>
  );

  const addCoworkerModal = (
    <AddCoworkerModal
      modalState={isOpenModal}
      setModalState={() => setIsOpenModal(false)}
      selectedObjKey={selectedObjKey}
      onSubmit={() => {
        handleAddDeviceOptions();
        setIsOpenModal(false);
      }}
      user_extension={user_extension}
    />
  );

  /* My Phone's layout of this editor (variant="account"). Every control in it
     is one of the elements above, the same ones the default layout below
     places, so the account screen and the admin drawer cannot drift apart in
     behaviour - only the frame around the controls differs. The collapse
     state, its defaults and the summary are shared too. */
  if (variant === 'account') {
    const forwardOn = Boolean(watch('callRules.forwardCall.enabled'));
    const busyOn = Boolean(watch('callRules.busyAction.enabled'));
    const callerIdSet = Boolean(watch('callRules.outgoingCall.defaultCallerId')?.value);
    const toggleIncoming = () =>
      setCollapse((prev) => ({ ...prev, incomingCall: !prev.incomingCall }));
    const toggleOutgoing = () =>
      setCollapse((prev) => ({ ...prev, outgoingCall: !prev.outgoingCall }));
    /* The collapsible heads are whole-row buttons, so they open from the
       keyboard as well. Keys pressed on something inside the head (the error
       mark) are left to it. */
    const onHeadKey = (toggle: () => void) => (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        toggle();
      }
    };

    return (
      <div className="acct-rules">
        <div className="acct-group-h acct-rules-h">
          <h3>
            Call Rules
            {rulesTooltip}
          </h3>
          <p>
            {RULE_ORDER_HELP}
          </p>
        </div>

        <div className={`acct-note${summaryTone === 'warn' ? ' warn' : ''}`} role="status">
          <span className="acct-note-l">When someone calls you now</span>
          <p>{summary}</p>
        </div>

        <div className="acct-mcard">
          <div className="acct-mch">
            <span className={`acct-dot${forwardOn ? ' on' : ''}`} aria-hidden="true" />
            <h4>
              <label htmlFor="forwardCall" className="cursor-pointer">
                Forward All Calls
              </label>
            </h4>
            <span className="acct-chip">Checked first</span>
            {forwardError}
            <div className="acct-push">{forwardSwitch}</div>
          </div>
          {forwardOn ? <div className="acct-mcb">{forwardActions}</div> : null}
        </div>

        <div className="acct-mcard">
          <div className="acct-mch">
            <span className={`acct-dot${busyOn ? ' on' : ''}`} aria-hidden="true" />
            <h4>
              <label htmlFor="busyAction" className="cursor-pointer">
                When Already On A Call
              </label>
            </h4>
            <span className="acct-chip">{busyOn ? 'Second calls sent away' : 'Call waiting'}</span>
            {busyError}
            <div className="acct-push">{busySwitch}</div>
          </div>
          {busyOn ? <div className="acct-mcb">{busyActions}</div> : null}
        </div>

        <div className={`acct-mcard${collapse?.incomingCall ? '' : ' closed'}`}>
          <div
            className="acct-mch click"
            role="button"
            tabIndex={0}
            aria-expanded={Boolean(collapse?.incomingCall)}
            onClick={toggleIncoming}
            onKeyDown={onHeadKey(toggleIncoming)}
          >
            <span className="acct-dot on" aria-hidden="true" />
            <h4 className={errors?.callRules ? 'is-error' : undefined}>Incoming Calls</h4>
            <span className="acct-chip on">Live for direct calls</span>
            {failureError}
            <span className="acct-mchv" aria-hidden="true">
              <ChevronIcon className="w-5 h-5" />
            </span>
          </div>
          {collapse?.incomingCall ? (
            <div className="acct-mcb acct-rule-body">
              <div className="acct-rule-ring">
                <p>
                  Which of your devices ring, in what order, and for how long before the call is
                  treated as missed.
                </p>
                <div className="acct-rule-ringsel">{ringModeSelect}</div>
              </div>
              {incomingCall?.deviceOptionValue?.value === 'simultaneously' && simultaneousTable}
              {incomingCall?.deviceOptionValue?.value === 'sequential' && sequentialTable}
              <div>{failureActions}</div>
            </div>
          ) : null}
        </div>

        <div className={`acct-mcard${collapse?.outgoingCall ? '' : ' closed'}`}>
          <div
            className="acct-mch click"
            role="button"
            tabIndex={0}
            aria-expanded={Boolean(collapse?.outgoingCall)}
            onClick={toggleOutgoing}
            onKeyDown={onHeadKey(toggleOutgoing)}
          >
            <span className={`acct-dot${callerIdSet ? ' on' : ''}`} aria-hidden="true" />
            <h4>Outgoing Calls</h4>
            <span className="acct-mchv" aria-hidden="true">
              <ChevronIcon className="w-5 h-5" />
            </span>
          </div>
          {collapse?.outgoingCall ? (
            <div className="acct-mcb">
              <div className="acct-rule-inset">{callerIdRow}</div>
            </div>
          ) : null}
        </div>
        {isOpenModal && addCoworkerModal}
      </div>
    );
  }

  return (
    <div className={`flex flex-col gap-4 overflow-y-auto pr-1 pt-2 ${customClass}`}>
      <div className="flex flex-col gap-3">
        <div className="mcm-fsec-h">
          <div className="flex items-center gap-1.5">
            <div className="mcm-fsec-t">Call Rules</div>
            {/* The blue paragraph that used to sit under the summary is in here.
                It is reference material - read once, then in the way every day
                after - so it hangs off the section title rather than occupying
                the page above the first control. */}
            {rulesTooltip}
          </div>
          <div className="mcm-fsec-d">
            {RULE_ORDER_HELP}
          </div>
        </div>

        <div className={`mcm-callsummary ${summaryTone}`} role="status">
          <span className="mcm-callsummary-l">When someone calls you now</span>
          <p>{summary}</p>
        </div>
        {/* <div className="border border-gray-200 rounded-xl flex flex-col"> */}
        {/* <div className="divide-y divide-gray-200"> */}
        {/* Said once, above the whole list. Nothing in the call path reads these
            rules - the service that decides which device to ring dials whatever
            is registered, with no rule evaluation at all - so the order below
            describes an intention, not what happens to a caller today. Saying
            "checked first" without this reads as a working precedence order.
            Delete this in the same change that makes the rules real. */}
        {/* The two-line note that stood here is now behind the mark beside the
            "Call Rules" title above. It is the same words; it simply no longer
            sits between the summary and the first control. */}
        <div className="mcm-rule">
          <span className="block">
            <div className="mcm-rule-h">
              <div className="mcm-rule-t">
                <span className="mcm-dot ok" />
                {/* <CallForward className="w-6 h-6 text-green-400" /> */}
                <label htmlFor="forwardCall" className="cursor-pointer truncate">
                  Forward All Calls
                </label>
                <span className="mcm-rule-rank">Checked first</span>
                {forwardError}
              </div>
              <div className="flex items-center gap-3">
                {forwardSwitch}
              </div>
            </div>
          </span>
          {watch('callRules.forwardCall.enabled') && (
            <div className="mcm-rule-b">
              {forwardActions}
            </div>
          )}
        </div>

        {/* Do Not Disturb (`call_forwarding.dnd`). The switch sends direct
            calls to the person's own voicemail; Forward All Calls, when on,
            is checked before it. */}
        <div className="mcm-rule">
          <span className="block">
            <div className="mcm-rule-h">
              <div className="mcm-rule-t">
                <span className={`mcm-dot${dndOn ? ' bad' : ''}`} />
                <label htmlFor="doNotDisturb" className="cursor-pointer truncate">
                  Do Not Disturb
                </label>
                <span className="mcm-rule-rank">{dndOn ? 'On · straight to voicemail' : 'Off'}</span>
              </div>
              <div className="flex items-center gap-3">
                <Switch
                  id="doNotDisturb"
                  className="cursor-pointer"
                  checked={dndOn}
                  onCheckedChange={(checked) => setValue('callRules.doNotDisturb', checked === true)}
                />
              </div>
            </div>
          </span>
          {dndOn ? (
            <div className="mcm-rule-b">
              <p className="text-sm leading-relaxed text-gray-700">
                Direct calls go to voicemail without ringing any device. Forward All Calls, when
                it is on, still takes the call first.
              </p>
            </div>
          ) : null}
        </div>

        {/* <div className="border border-gray-200 bg-white rounded-xl p-3">
          <span className="block max-h-14 overflow-hidden transition-all duration-300 peer-checked/showLabel:max-h-fit">
            <div className="flex items-center justify-between gap-2 h-14 px-3">
              <div className="flex gap-3 items-center">
                <span className="block w-4 h-4 border border-red-500 rounded-full"></span>
                <label htmlFor='busy' className="cursor-pointer font-semibold truncate text-md text-gray-900 ">Busy</label>
              </div>
              <div className="flex items-center gap-3">
                <Switch
                id='busy'
                  className="cursor-pointer"
                  checked={watch('callRules.busy')}
                  onCheckedChange={(checked) => {
                    setValue('callRules.busy', checked);

                    if (checked) {
                      setValue('callRules.doNotDisturb', false);
                    }
                  }}
                />
              </div>
            </div>
          </span>
        </div> */}
        {/* Call waiting (10 Sep 2026). Off: a second call rings this person's
            devices as a second call, the way every device here always did. On:
            the switch checks its live channels when a call reaches this person
            and, if they are already talking on any device, sends it to the
            chosen destination instead (rule 3.5 in person_call_plan). Do not
            disturb and Forward All Calls are judged before it; the after-ring
            rule below is not involved, because the call never rings. */}
        <div className="mcm-rule">
          <span className="block">
            <div className="mcm-rule-h">
              <div className="mcm-rule-t">
                <span className="mcm-dot acc" />
                <label htmlFor="busyAction" className="cursor-pointer truncate">
                  When Already On A Call
                </label>
                <span className="mcm-rule-rank">
                  {watch('callRules.busyAction.enabled') ? 'Second calls sent away' : 'Call waiting'}
                </span>
                {busyError}
              </div>
              <div className="flex items-center gap-3">
                {busySwitch}
              </div>
            </div>
          </span>
          {watch('callRules.busyAction.enabled') ? (
            <div className="mcm-rule-b">
              {busyActions}
            </div>
          ) : null}
          {/* Switched off, this card used to carry three lines explaining call
              waiting - while the four cards around it show nothing at all when
              they are off. The chip on its own title line already reads "Call
              waiting", which is the same answer in two words and consistent
              with how every other rule states its state. */}
        </div>
        <div className="mcm-rule">
          <span className="block">
            <div
              onClick={() =>
                setCollapse((prev) => ({
                  ...prev,
                  incomingCall: !prev.incomingCall,
                }))
              }
              className="mcm-rule-h tap"
            >
              <div className="mcm-rule-t">
                <span className="mcm-dot acc" />
                {/* <CallIncoming className="w-6 h-6 text-primary" /> */}
                <span className={`truncate${errors?.callRules ? ' text-red' : ''}`}>
                  Incoming Calls
                </span>
                {/* These used to read "Bypassed by Do Not Disturb" / "Bypassed by
                    Forward All Calls" / "Used when nothing above applies" — a
                    precedence order that does not exist. The call path reads none
                    of these rules: the directory service returns a dial-string
                    that rings whatever device is registered, and inbound calls
                    take their route from the number rather than from the person.
                    So nothing is bypassed, because nothing is applied.
                    Restore the three labels when the rules are honoured. */}
                <span className="mcm-rule-rank">Live for direct calls</span>
                {failureError}
                {/* {errors.callRules && <ErrorTooltip text="Failure actions are required" />} */}
              </div>

              <div className="flex items-center gap-3">
                <div
                  role="button"
                  className="mcm-chev"
                  style={{ transform: `rotate(${collapse?.incomingCall ? 0 : -90}deg)` }}
                >
                  <ChevronIcon className="w-5 h-5" />
                </div>
              </div>
            </div>

            {collapse?.incomingCall && (
              <div className="flex flex-col gap-4">
                <div className="flex flex-col items-start gap-5 px-3 sm:flex-row sm:items-center">
                  <p className="text-gray-800 text-sm w-full">
                    Which of your devices ring, in what order, and for how long before the call is
                    treated as missed.{' '}
                  </p>
                  <div className="pl-1 w-full max-w-60">
                    {ringModeSelect}
                  </div>
                </div>

                {incomingCall?.deviceOptionValue?.value === 'simultaneously' && simultaneousTable}
                {incomingCall?.deviceOptionValue?.value === 'sequential' && sequentialTable}

                {/* {!isDisabledAddNumberCoworker && (
                      <div className="px-3">
                        <p
                          className="text-primary hover:text-primary/90 flex items-center gap-1 cursor-pointer text-sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            setIsOpenModal(true);
                          }}
                        >
                          <Plus className="w-3 h-3" />
                          Add Coworker
                        </p>
                      </div>
                    )} */}

                <div>
                  <div className="p-3">
                    {failureActions}
                  </div>
                </div>
              </div>
            )}
          </span>
        </div>
        <div className="border border-gray-200 bg-white rounded-xl p-3">
          <span className={`block transition-all duration-300 `}>
            <div
              className="flex items-center justify-between gap-2 h-14 cursor-pointer px-3"
              onClick={() =>
                setCollapse((prev) => ({
                  ...prev,
                  outgoingCall: !prev.outgoingCall,
                }))
              }
            >
              <div className="mcm-rule-t">
                <span className="mcm-dot acc" />
                <span className="truncate">Outgoing Calls</span>
              </div>
              <div className="flex items-center gap-3">
                <div
                  className="mcm-chev"
                  style={{ transform: `rotate(${collapse?.outgoingCall ? 0 : -90}deg)` }}
                >
                  <ChevronIcon className="w-5 h-5" />
                </div>
              </div>
            </div>

            {collapse?.outgoingCall && (
              <div className="flex flex-col gap-5 px-3 pb-3">
                <div className="border border-gray-200 rounded-xl">
                  <div className="flex flex-col divide-gray-200">
                    {callerIdRow}
                  </div>
                </div>
              </div>
            )}
          </span>
        </div>
      </div>
      {isOpenModal && addCoworkerModal}
    </div>
  );
};

export default CallRules;
