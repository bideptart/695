import { useEffect, useRef, useState, type FC } from 'react';
import { buildBusyActionPayload, readBusyActionForm } from '@/lib/busy-action';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import SkillsTab from './skills-tab';
import ProfileFieldsTab from './profile-fields-tab';
import { yupResolver } from '@hookform/resolvers/yup';
import {
  basicInitialState,
  ERROR_TYPES,
  ERROR_TYPES_MESSAGES,
  FORWARDING_TAB_CONSTANT,
  settingsInitialState,
  UPDATE_FORWARDING_INITIAL,
} from '../../constants';
import { FormProvider, useForm } from 'react-hook-form';
import { schemaForTab } from './schema';
import BasicInformation from './basic-information';
import GreetingNotification from './greetings';
import { roleDisplayName } from '@/pages/admin-settings/roles/role-names';
import CallRules from './call-rules';
import { RING_TYPE_LABELS } from '@/constants/forwarding-consts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getRoleList, updateMemberForwading } from '@/services/api';
import { useUser } from '@/hooks/use-user';
import { useDiscardConfirm } from '@/hooks/use-discard-confirm';
import AlertConfirm from '@/components/custom/alert-confirm';
import { getHolidaysFormVal, getHolidaysPayload, handleAlert } from '@/lib/utils';
import { COMPANY_DEFAULTS_QUERY_KEY, fetchCompanyDefaults } from '@/lib/company-defaults';
import { ringSeconds, seedDeviceRingTime } from '@/lib/company-ring-time';
import { getCompanyNewUserDefaults } from '@/lib/company-new-user-defaults';
import { readRuleFlags, ruleNodePath } from '@/lib/company-rule-flags';
import { CUSTOM_HOURS_SCHEDULE_OPTIONS } from '@/pages/admin-settings/numbers/set-number-forwarding/constants';
import Loader from '@/components/custom/loader';
import CustomAvatar from '@/components/custom/custom-avatar';
import CommonSettingPermission from '@/components/common-settings';
import { invalidateGlobalUsersDirectory } from '@/lib/invalidate-global-users-directory';
import { callerIdFromChoice, dndIsOn, mergeCallForwarding } from '@/lib/call-forwarding-record';
import {
  ROLE_TEMPLATES_KEY,
  describeStarterOffer,
  offerStarterOnRoleChange,
  readRoleTemplates,
  type StarterTemplate,
} from '@/lib/role-templates';
import { templateList } from '@/services/api';
import { AlertTriangle, ArrowLeft, Check } from 'lucide-react';
import '@/components/mcm/people-kit/people-kit.css';
import './edit-person.css';
import { listDeskPhones } from '@/pages/admin-settings/people/desk-phones/desk-phones-api';
import { deskRowPayload, isDeskRowKey, mergeDeskPhoneRows, outsideNumberDigits, storedRowKey } from '@/lib/desk-phone-device-rows';

// ========== Types =========
interface DeviceOption {
  type: string;
  name: string;
  status: boolean;
  label: string;
  timeout: string;
  value: string;
  isDefault: boolean;
}

interface GreetingValue {
  label: string;
  value: string;
  // Kept through save + hydrate so the switch can tell a stock default from a
  // custom recording (see greeting-select). Both are optional: a freshly
  // picked "Select" placeholder has neither.
  uuid?: string;
  is_default?: boolean | number;
}

interface GreetingState {
  enabled: boolean;
  value: GreetingValue;
}

interface Greetings {
  welcome_greeting: GreetingState;
  voicemail: GreetingState;
  ring_tone: GreetingState;
  on_hold_music: GreetingState;
}

interface FormValues {
  basic: {
    email: string;
    site: { label: string; value: string };
    extension: string;
    phone: string;
    caller_id: string;
    job_title: string;
    first_name: string;
    last_name: string;
  };
  settings: any;
  greetings: Greetings;
  callRules: any;
  templateName: string;
}

interface UpdateForwardingProps {
  drawerState: boolean;
  setDrawerState: (state: boolean) => void;
  data: any;
  setTabData?: any;
}

const TABS_ORDER = [
  FORWARDING_TAB_CONSTANT.BASIC_INFORMATION,
  FORWARDING_TAB_CONSTANT.SETTING_PERMISSIONS,
  FORWARDING_TAB_CONSTANT.GREETING_NOTIFICATION,
  FORWARDING_TAB_CONSTANT.SKILLS,
  FORWARDING_TAB_CONSTANT.PROFILE_FIELDS,
  FORWARDING_TAB_CONSTANT.CALL_RULES,
];

const UpdateForwarding: FC<UpdateForwardingProps> = ({ drawerState, setDrawerState, data, setTabData }) => {
  const [activeTab, setActiveTab] = useState<string>(FORWARDING_TAB_CONSTANT.BASIC_INFORMATION);
  /* Which steps have been opened, so the tab row can mark each one done (✓)
     or needing a fix (!) the way the prototype does - a step nobody has looked
     at keeps its number. */
  const [visited, setVisited] = useState<Set<string>>(
    () => new Set([FORWARDING_TAB_CONSTANT.BASIC_INFORMATION]),
  );
  useEffect(() => {
    setVisited((prev) => (prev.has(activeTab) ? prev : new Set(prev).add(activeTab)));
  }, [activeTab]);
  const queryClient: any = useQueryClient();
  const [chooseTemplate, setChooseTemplate] = useState<{
    isChooseTemplate: 'Yes' | 'No';
    selectedTemplate: { uuid: string; settings?: any; greetings?: any } | null;
  }>({
    isChooseTemplate: 'No',
    selectedTemplate: null,
  });

  const [schemaContext, setSchemaContext] = useState<any>(null);

  /* The form's extension, not the record's: "Save extension" changes it in
     place, and call rules saved afterwards must name the new number. */
  const [currentExtension, setCurrentExtension] = useState<string>(data?.extension || '');
  useEffect(() => {
    setCurrentExtension(data?.extension || '');
  }, [data?.uuid, data?.extension]);
  const selectedUser = {
    name: `${data?.first_name}${data?.last_name ? ` ${data?.last_name}` : ''}`,
    extension: currentExtension,
  };

  const { data: roleList = [], isFetched } = useQuery({
    queryKey: ['useRolesList', true],
    queryFn: () => getRoleList(true),
    select: (res) => res?.data?.data?.result?.rows,
  });

  /* Company policy, read once, used to seed a person the first time they are
     set up. Shares the cache key with every other company-level screen. */
  const { data: companyDefaults } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
    staleTime: 5 * 60 * 1000,
  });

  /* THE ROLE TEMPLATE, ON EDIT. `src/lib/role-templates.ts` has been wired to
     the Add person form since efc7fd93 and to nothing else, so moving somebody
     onto a role gave them the role and none of the settings that role is meant
     to start with. Offered here, never applied: explicit, previewed, and it
     never replaces a value the person chose. */
  const roleTemplates = readRoleTemplates((companyDefaults as any)?.settings?.[ROLE_TEMPLATES_KEY]);
  const { data: starterTemplates = [] } = useQuery({
    queryKey: ['templateListQuery'],
    queryFn: () => templateList({ page: 1, limit: 1000, filters: [], search: '' }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as StarterTemplate[],
    enabled: Object.keys(roleTemplates).length > 0,
  });
  /* Null until the admin accepts. The settings it holds are the person's own
     with only the unanswered keys added. */
  const [starterSettings, setStarterSettings] = useState<Record<string, unknown> | null>(null);

  const formInstance = useForm<FormValues>({
    defaultValues: UPDATE_FORWARDING_INITIAL,
    resolver: yupResolver(schemaForTab(activeTab)),
    mode: 'onChange',
    context: { activeTab, schemaContext },
  });

  /* What "unchanged" means: the form as it stood once it was filled in from
     the record. Values the screen fills in by itself before the admin touches
     anything move the baseline with them; only the admin's own edits count. */
  const formRef = useRef<HTMLFormElement>(null);
  const baselineRef = useRef<string | null>(null);
  const userEditedRef = useRef(false);
  const [formChanged, setFormChanged] = useState(false);
  const [skillsDirty, setSkillsDirty] = useState(false);
  const [profileFieldsDirty, setProfileFieldsDirty] = useState(false);
  const snapshot = (value: unknown) => {
    try {
      return JSON.stringify(value) ?? '';
    } catch {
      return '';
    }
  };

  useEffect(() => {
    const subscription = formInstance.watch((value) => {
      setSchemaContext(value);
      const now = snapshot(value);
      if (!userEditedRef.current || baselineRef.current === null) baselineRef.current = now;
      setFormChanged(now !== baselineRef.current);
    });
    return () => subscription.unsubscribe();
  }, [formInstance.watch]);

  /* A part that saved on its own button is no longer an unsaved change. */
  const acceptSaved = (path: string, value: unknown) => {
    try {
      const base = JSON.parse(baselineRef.current || '{}');
      const keys = path.split('.');
      let node = base;
      keys.slice(0, -1).forEach((key) => {
        node[key] = node[key] && typeof node[key] === 'object' ? node[key] : {};
        node = node[key];
      });
      node[keys[keys.length - 1]] = value;
      baselineRef.current = snapshot(base);
    } catch {
      /* leave the baseline as it was */
    }
    setValue(path as any, value as any);
    if (path === 'basic.extension') setCurrentExtension(String(value || ''));
  };

  const markUserEdit = (event: { target: EventTarget | null }) => {
    const el = event.target as HTMLElement | null;
    if (el?.closest?.('.mcm-userform-body')) userEditedRef.current = true;
  };

  const { user } = useUser();
  const { user_info, company_info, uuid } = user || {};
  const IS_ADMIN = user_info?.role === 'ADMIN';
  const isAdminAccount = IS_ADMIN && uuid === data?.uuid;
  const {
    setValue,
    formState: { errors },
    watch,
  } = formInstance;

  /* The offer, recomputed from the form rather than stored: the admin may
     change the role twice before saving, and a stale preview is worse than
     none. `storedRoleId` is what the person is on NOW, so an unchanged role
     offers nothing — a template is for a role CHANGE. */
  const storedRoleId = String(
    (data as any)?.custom_role_uuid || (data as any)?.role_uuid || (data as any)?.settings?.role?.value || '',
  ).trim();
  const chosenRoleId = String(watch('settings.role')?.value || '').trim();
  /* RE-AUDIT R-9. The offer used to know nothing about locks, and a valueless
     lock leaves the person with no value — which is exactly the condition the
     offer treated as safe to fill. So changing somebody's role offered to write
     a person-level value for a rule the company had locked, previewed it as an
     ordinary addition, and the save went through because the admin path is
     allowed by design.

     Read off the company rule this screen already holds. `ruleNodePath` is used
     so a feature stored somewhere other than its own name — `business_hours`
     lives at `operational_hours` — is read where the record really keeps it.

     OFFICE TIER NOT READ. This screen has the company record for the whole
     account but not the TARGET person's office rows, and fetching them is a
     separate query. So the check is declared `company-only` and the preview
     says so, rather than implying a completeness it does not have. No office
     has saved a policy yet (`site_policy_sections` held 0 rows against a
     control of 111 sites on 181, 21 Sep 2026), so nothing is missed today. */
  const isFeatureLocked = (key: string) =>
    readRuleFlags((companyDefaults as any)?.settings, ruleNodePath(key as any)).locked;
  const starterOffer =
    chosenRoleId && chosenRoleId !== storedRoleId
      ? offerStarterOnRoleChange({
          currentSettings: (data as any)?.settings,
          map: roleTemplates,
          roleId: chosenRoleId,
          templates: starterTemplates as StarterTemplate[],
          isLocked: isFeatureLocked,
          lockCheck: 'company-only',
        })
      : null;

  /* An accepted offer is dropped the moment the role moves again. */
  useEffect(() => {
    setStarterSettings(null);
  }, [chosenRoleId]);
  const isSelectedTemplate = !!chooseTemplate?.selectedTemplate?.uuid;

  /* U9. Which step stopped you and why, said in words above the step rather
     than only as a red mark on its tab. */
  const [stepError, setStepError] = useState<{ tab: string; messages: string[] } | null>(null);

  const templateMissing = () => {
    if (chooseTemplate?.isChooseTemplate === 'Yes' && !chooseTemplate?.selectedTemplate?.uuid) {
      formInstance.setError('basic.selectedTemplate' as any, {
        type: 'manual',
        message: 'Template is required',
      });
      setStepError({ tab: FORWARDING_TAB_CONSTANT.BASIC_INFORMATION, messages: ['Template is required'] });
      return true;
    }
    return false;
  };

  /* Validates the given steps in order; on the first that fails, marks its
     fields, lands on it, names the problem and moves to the first bad field. */
  const validateSteps = async (tabs: string[]): Promise<boolean> => {
    const values = formInstance.getValues();
    for (const tabKey of tabs) {
      try {
        await schemaForTab(tabKey).validate(values, {
          abortEarly: false,
          context: { activeTab: tabKey, schemaContext },
        });
      } catch (err: any) {
        const inner: any[] = Array.isArray(err?.inner) && err.inner.length ? err.inner : [err];
        const messages: string[] = [];
        const seenPaths = new Set<string>();
        inner.forEach((validationError: any) => {
          const errorPath = String(validationError?.path || '');
          /* One message per field: the first rule it broke. */
          if (errorPath && seenPaths.has(errorPath)) return;
          seenPaths.add(errorPath);
          if (errorPath) {
            formInstance.setError(errorPath as any, {
              type: 'manual',
              message: validationError.message,
            });
          }
          const text = String(validationError?.message || '').trim();
          if (text && !messages.includes(text)) messages.push(text);
        });
        setActiveTab(tabKey);
        setStepError({ tab: tabKey, messages: messages.length ? messages : ['Check the highlighted fields'] });
        const firstPath = inner.find((e: any) => e?.path)?.path;
        window.setTimeout(() => {
          try {
            if (firstPath) formInstance.setFocus(firstPath as any);
          } catch {
            /* not every field is a registered input */
          }
          const root = formRef.current;
          const target =
            (firstPath && root?.querySelector(`[name="${CSS.escape(firstPath)}"]`)) ||
            root?.querySelector('.mcm-steperr');
          (target as HTMLElement | null)?.scrollIntoView?.({ block: 'center' });
        }, 50);
        return false;
      }
    }
    setStepError(null);
    return true;
  };

  const handleTabChange = async (nextTab: string) => {
    const currentIndex = TABS_ORDER.indexOf(activeTab);
    const nextIndex = TABS_ORDER.indexOf(nextTab);

    if (nextIndex <= currentIndex) {
      setActiveTab(nextTab);
      return;
    }
    if (activeTab === FORWARDING_TAB_CONSTANT.BASIC_INFORMATION && templateMissing()) return;
    if (await validateSteps(TABS_ORDER.slice(currentIndex, nextIndex))) setActiveTab(nextTab);
  };

  const handleNext = () => {
    const currentIndex = TABS_ORDER.indexOf(activeTab);
    if (currentIndex < TABS_ORDER.length - 1) void handleTabChange(TABS_ORDER[currentIndex + 1]);
  };

  /**
   * Commit from any step. Every step is validated first — not just the one on
   * screen — because the resolver only ever carries the active step's schema,
   * so submitting straight from step 1 would otherwise send the others
   * unchecked. On failure it lands you on the first step that has a problem.
   */
  const handleSaveNow = async () => {
    if (templateMissing()) {
      setActiveTab(FORWARDING_TAB_CONSTANT.BASIC_INFORMATION);
      return;
    }
    if (await validateSteps(TABS_ORDER)) onSubmit();
  };

  /* E3. Closing with unsaved edits asks first, from Cancel and from the
     drawer's own X. Discarding puts the form back to the stored record, since
     the drawer stays mounted and would otherwise reopen with the edits. */
  const hasChanges = formChanged || starterSettings !== null;
  const closeDrawer = () => setDrawerState(false);
  const { attemptClose, discardConfirmProps } = useDiscardConfirm({
    isDirty: hasChanges || skillsDirty || profileFieldsDirty,
    onClose: closeDrawer,
    headerText: 'Discard your changes?',
    message: `Your changes to ${selectedUser.name.trim() || 'this person'} haven't been saved.`,
  });
  const attemptCloseRef = useRef(attemptClose);
  attemptCloseRef.current = attemptClose;

  useEffect(() => {
    const drawer = formRef.current?.closest('#drawer-example');
    if (!drawer) return;
    const onClick = (event: Event) => {
      const button = (event.target as HTMLElement | null)?.closest?.('button[aria-label="Close"]');
      if (!button || button.parentElement !== drawer) return;
      event.preventDefault();
      event.stopPropagation();
      attemptCloseRef.current();
    };
    drawer.addEventListener('click', onClick, true);
    return () => drawer.removeEventListener('click', onClick, true);
  }, [isFetched]);

  useEffect(() => {
    if (drawerState) return;
    if (baselineRef.current && formChanged) {
      try {
        formInstance.reset(JSON.parse(baselineRef.current));
      } catch {
        /* keep what is there */
      }
    }
    userEditedRef.current = false;
    setFormChanged(false);
    setStarterSettings(null);
    setStepError(null);
    setActiveTab(FORWARDING_TAB_CONSTANT.BASIC_INFORMATION);
    setVisited(new Set([FORWARDING_TAB_CONSTANT.BASIC_INFORMATION]));
  }, [drawerState]);

  const handlePrev = () => {
    const currentIndex = TABS_ORDER.indexOf(activeTab);
    if (currentIndex > 0) {
      setActiveTab(TABS_ORDER[currentIndex - 1]);
    }
  };

  const { mutate: mutateUpdateMember, isPending: isPendingUpdateMember } = useMutation({
    mutationFn: updateMemberForwading,
    onSuccess: (data) => {
      handleAlert({ text: data?.data?.message || 'Person updated', type: 'success' });
      queryClient.invalidateQueries({ queryKey: ['fetchUsersList'] });
      invalidateGlobalUsersDirectory(queryClient);
      baselineRef.current = snapshot(formInstance.getValues());
      userEditedRef.current = false;
      setFormChanged(false);
      setStarterSettings(null);
      setDrawerState(false);
      /* Optional prop: the People list opens this drawer without it. Calling it
         unconditionally threw "setTabData is not a function" on every save. */
      setTabData?.(data?.data?.data?.result);
    },
  });

  /* E10. Built-in or custom is a property of the role, not of its label. */
  const isCustomRole = (role: { label?: string; value?: string } | undefined) => {
    const value = String(role?.value || '');
    const isCustom = (item: any) => String(item?.type || '').toLowerCase() === 'custom';
    const match = roleList.find((item: any) =>
      isCustom(item) ? item?.uuid === value : item?.role_uuid === value,
    );
    if (match) return isCustom(match);
    return !['MANAGER', 'ADMIN', 'AGENT', 'SUB-ADMIN', 'SUPERVISOR'].includes(String(role?.label || ''));
  };

  const onSubmit = () => {
    const { basic = basicInitialState, greetings = {}, settings, callRules = {} } = watch();
    /* Hydration is wrapped in try/catch and only logs on failure, so `settings`
       can still be undefined here. Bail with a message instead of throwing on
       the destructure below. */
    if (!settings || typeof settings !== 'object') {
      handleAlert({
        text: 'Could not load this person’s settings. Close and reopen this panel, then try again.',
        type: 'error',
      });
      return;
    }
    const {
      display_number: { masking = {}, incoming = {}, show_number_if_blocked = 'NO' } = {},
      role = {},
      operational_hours = {},
      ...restSettings
    } = settings;
    const tempSettings = {
      ...restSettings,
      display_number: {
        incoming,
        masking: {
          type: masking?.type?.value,
          label: masking?.type?.label,
          value: masking?.value,
        },
        show_number_if_blocked,
      },
      role: {
        label: IS_ADMIN && isAdminAccount ? 'ADMIN' : role?.label,
        value: IS_ADMIN && isAdminAccount ? 'ADMIN' : role?.value,
      },

      operational_hours: {
        type: operational_hours?.type,
        value: operational_hours?.value || CUSTOM_HOURS_SCHEDULE_OPTIONS,
        holidays: operational_hours?.holidays?.length
          ? getHolidaysPayload(operational_hours.holidays)
          : [],

        regional: {
          country: operational_hours?.regional?.country,
          timezone: operational_hours?.regional?.timezone,
          time_format: operational_hours?.regional?.time_format,
          country_code: operational_hours?.regional?.country_code,
        },
        closed_hour_action: {
          type: operational_hours?.closed_hour_action?.type?.value,
          value: operational_hours?.closed_hour_action?.value?.value,
          enabled: operational_hours?.closed_hour_action?.enabled,
          personal: operational_hours?.closed_hour_action?.personal,
          type_label: operational_hours?.closed_hour_action?.type?.label,
          value_label: operational_hours?.closed_hour_action?.value?.label,
        },
      },
    };
    const deviceOptionsSorted = Object.entries(callRules?.incomingCall?.deviceOptions || {})
      .map(([key, value]) => {
        const typedValue = value as { order: number; [key: string]: any };
        return { key, ...typedValue };
      })
      .sort((a, b) => a.order - b.order);

    const callRuleRequest = {
      forward_calls: {
        enabled: callRules?.forwardCall?.enabled,
        type: callRules?.forwardCall?.type?.value,
        value:
          callRules?.forwardCall?.type?.value === 'VOICEMAIL' && callRules?.forwardCall?.personal
            ? selectedUser?.extension
            : callRules?.forwardCall?.value?.value,

        value_label: callRules?.forwardCall?.value?.label || 'Select',
        label:
          callRules?.forwardCall?.type?.value === 'VOICEMAIL' && callRules?.forwardCall?.personal
            ? selectedUser?.name
            : callRules?.forwardCall?.value?.name || selectedUser?.name,
        type_label: callRules?.forwardCall?.type?.label,
        personal: callRules?.forwardCall?.personal,
      },
      dnd: callRules?.doNotDisturb === true,
      incoming_calls: {
        enabled: callRules?.incomingCall?.enabled,
        device_options: transformPayloadNew(deviceOptionsSorted),
        type: callRules?.incomingCall?.deviceOptionValue?.value,
        failure_action: {
          enabled: true,
          type: callRules?.failureAction?.type?.value,
          value_label: callRules?.failureAction?.value?.label || 'Select',
          value:
            callRules?.failureAction?.type?.value === 'VOICEMAIL' &&
            callRules?.failureAction?.personal
              ? selectedUser?.extension || ''
              : callRules?.failureAction?.value?.value,
          label:
            callRules?.failureAction?.type?.value === 'VOICEMAIL' &&
            callRules?.failureAction?.personal
              ? selectedUser?.name
              : callRules?.failureAction?.value?.name || selectedUser?.name,
          type_label: callRules?.failureAction?.type?.label,
          personal: callRules?.failureAction?.personal,
        },
      },
      /* When already on a call: call waiting (off) or send it somewhere (on).
         Same shape as failure_action; the router reads it as rule 3.5. */
      busy_action: buildBusyActionPayload(callRules?.busyAction, selectedUser),
      outgoing_calls: {
        enabled: callRules?.outgoingCall?.enabled,
        default_caller_id: callRules?.outgoingCall?.defaultCallerId?.value,
        default_fax_id: callRules?.outgoingCall?.defaultFaxId,
        default_text_id: callRules?.outgoingCall?.defaultTextId,
        ring_out: callRules?.outgoingCall?.ringOut,
        region: callRules?.outgoingCall?.region,
      },
    };

    const greetingsRequest = {
      welcome_greeting: getGreetingConfig('welcome_greeting', greetings),
      voicemail: getGreetingConfig('voicemail', greetings),
      ring_tone: getGreetingConfig('ring_tone', greetings),
      on_hold_music: getGreetingConfig('on_hold_music', greetings),
    };

    const payload = {
      first_name: basic?.first_name,
      last_name: basic?.last_name,
      job_title: basic?.job_title,
      /* The switch dials out with users.caller_id, and this endpoint only
         writes it when sent. So the chosen Default Caller ID goes here too,
         as My Phone's own save does; no choice keeps the stored value. */
      caller_id:
        callerIdFromChoice(callRules?.outgoingCall?.defaultCallerId?.value) || basic?.caller_id,
      /* The photo, passed through exactly as stored. The server writes
         `profile = profile ?? null` on every update, so leaving it out of this
         payload wiped the person's photo on every save from this drawer. This
         drawer does not edit the photo; it only has to hand it back. */
      profile: data?.profile ?? null,
      /* No site_uuid: /api/user/update ignores it, and a location change is
         its own action (move-location.tsx). */
      /* Only the keys above belong to this drawer. Everything else already on
         the record — the person's own presence among them — is carried through,
         so saving here does not delete what another screen owns. */
      call_forwarding: mergeCallForwarding(data?.call_forwarding, callRuleRequest),
      [isCustomRole(role) ? 'custom_role_uuid' : 'role_uuid']: role?.value || null,
      greetings: greetingsRequest,
      /* An accepted starter template adds only the keys this person had no
         answer for; the form's own values win over it for everything else,
         which is why it is spread FIRST. */
      settings: removeOverride(
        starterSettings ? { ...starterSettings, ...tempSettings } : tempSettings,
      ),
      uuid: data?.uuid,
      userID: data?.uuid,
    };
    mutateUpdateMember(payload);
  };

  /* Presence is not editable here. It belongs to the person, and is set from
     their own avatar menu, which writes `call_forwarding.status` and broadcasts
     over the socket. The copy that used to live in this form posted
     `{ socket_status }` with no target user and emitted against the *admin's*
     extension, so saving someone else's call rules changed your own presence. */

  const getGreetingConfig = (
    key: string,
    greetings: Record<
      string,
      {
        enabled?: boolean;
        value?: { label?: string; value?: string; uuid?: string; is_default?: boolean | number };
      }
    >,
  ) => ({
    enabled: greetings?.[key]?.enabled,
    label: greetings?.[key]?.value?.label,
    value: greetings?.[key]?.value?.value,
    /* Without these two, a stock recording plays fine right after picking it
       and says "Unable to load this recording." the moment the page reloads -
       the player only knows to fetch from the shared default path (not this
       person's own folder, where a stock file does not exist) when it can see
       is_default or a recognised uuid. See greeting-select.tsx's own note. */
    uuid: greetings?.[key]?.value?.uuid,
    is_default: greetings?.[key]?.value?.is_default,
  });

  function transformPayloadNew(res: any[]) {
    const storedExtension = String(data?.extension || '');
    /* Whole seconds, as text like the shipped choices: the switch reads
       int(str(timeout)) and skips anything else. */
    const timeoutOf = (item: any) => {
      const seconds = ringSeconds(item?.value);
      return seconds === null ? '' : String(seconds);
    };
    return res.map((item) => {
      if (isDeskRowKey(item?.key)) {
        return { ...deskRowPayload(item.key, item, selectedUser?.extension || ''), timeout: timeoutOf(item) };
      }
      const own = item?.key === 'web' || (storedExtension && item.option?.value === storedExtension);
      return {
        type: item?.type || 'web',
        ...(item?.type === 'pstn' ? { number: outsideNumberDigits(item?.number) } : {}),
        status: item.status ?? false,
        label: item?.value?.label || '',
        value: own ? selectedUser?.extension || '' : item.option?.value || '',
        name: item?.key === 'web' ? selectedUser?.name || '' : item.option?.label || '',
        timeout: timeoutOf(item),
        isDefault: item.isDefault ?? false,
      };
    });
  }

  /* Company rule flags describe what the company does to a person; they are not
     part of that person's own settings. `override` was already stripped for that
     reason, and `apply`/`locked` are the same flag split in two, so all three go.
     Left in, a copied company value would arrive on the individual record still
     carrying its rule, and the lock would then be read back from the wrong level. */
  const RULE_FLAG_KEYS = ['override', 'apply', 'locked'];

  function removeOverride<T>(obj: T): T {
    if (Array.isArray(obj)) {
      return obj.map(removeOverride) as unknown as T;
    } else if (typeof obj === 'object' && obj !== null) {
      return Object.fromEntries(
        Object.entries(obj)
          .filter(([key]) => !RULE_FLAG_KEYS.includes(key))
          .map(([key, value]) => [key, removeOverride(value)]),
      ) as unknown as T;
    }
    return obj;
  }

  /* This person's desk phones (the list endpoint, filtered to their extension
     and owner). Waited for before the form is seeded. */
  const personPhones = useQuery({
    queryKey: ['admin', 'desk-phones', 'for-person', data?.uuid, data?.extension],
    queryFn: () => listDeskPhones({ search: String(data?.extension || ''), limit: 200, kind: 'user' }),
    enabled: Boolean(data?.uuid && data?.extension),
    retry: false,
  });
  const phonesSettled = !data?.extension || personPhones.isFetched || personPhones.isError;
  const phoneRows =
    personPhones.data?.kind === 'ok'
      ? personPhones.data.list.result.filter(
          (p) => p.owner?.uuid === data?.uuid || String(p.extension ?? p.sip_username ?? '') === String(data?.extension || ''),
        )
      : [];

  useEffect(() => {
    if (!data?.uuid || !roleList.length || isSelectedTemplate || !phonesSettled) return;
    try {
      if (data?.uuid) {
        const roleID = data?.custom_role_uuid || data?.role_uuid;
        const selectedRole = roleList.find(
          (item: { role_uuid: string; uuid: string }) =>
            item?.role_uuid === roleID || item?.uuid === roleID,
        );
        const settingsData =
          typeof data?.settings === 'string'
            ? JSON.parse(data?.settings || '{}')
            : data?.settings || {};

        const greetingsData =
          typeof data?.greetings === 'string' ? JSON.parse(data?.greetings) : data?.greetings || {};

        const callHandlingData =
          typeof data?.call_forwarding === 'string'
            ? JSON.parse(data.call_forwarding || '{}')
            : data?.call_forwarding;

        let tempObj: any = {};
        let tempDeviceOptions: DeviceOption[] = [];

        if (callHandlingData?.incoming_calls?.device_options?.length) {
          tempDeviceOptions = callHandlingData.incoming_calls.device_options;

          // Build initial tempObj
          tempDeviceOptions.forEach((item) => {
            const typeKey = storedRowKey(item, data?.extension || '');
            tempObj[typeKey] = {
              status: item?.status,
              isDefault: item?.isDefault,
              type: item?.type || 'web',
              device: (item as any)?.device,
              number: (item as any)?.number || '',
              suggested: item?.type === 'pstn' ? data?.phone || '' : undefined,
              /* One option object, never wrapped in another: the select shows
                 it and the save sends its seconds as `timeout`. */
              value: seedDeviceRingTime(
                { label: item?.label, value: ringSeconds(item?.timeout) ?? undefined },
                companyDefaults?.settings,
              ),
              option: {
                label: item?.name,
                value: item?.value,
              },
            };
          });

          // Ensure 'mobile' is added if not present
          if (!tempObj.mobile) {
            tempObj.mobile = {
              status: true,
              value: seedDeviceRingTime(undefined, companyDefaults?.settings),
              type: 'mobile',
              option: {
                label: selectedUser?.name || '',
                value: selectedUser?.extension || '',
              },
            };
          }

          // Ensure 'pstn' is added if not present
          if (!tempObj.pstn) {
            tempObj.pstn = {
              status: true,
              value: seedDeviceRingTime(undefined, companyDefaults?.settings),
              type: 'pstn',
              suggested: data?.phone || '',
              option: {
                label: selectedUser?.name || '',
                value: selectedUser?.extension || '',
              },
            };
          }
        } else {
          // Default case if no device_options
          tempObj = {
            web: {
              status: true,
              value: seedDeviceRingTime(undefined, companyDefaults?.settings),
              type: 'web',
              option: {
                label: selectedUser?.name || '',
                value: selectedUser?.extension || '',
              },
            },
            mobile: {
              status: true,
              value: seedDeviceRingTime(undefined, companyDefaults?.settings),
              type: 'mobile',
              option: {
                label: selectedUser?.name || '',
                value: selectedUser?.extension || '',
              },
            },
            pstn: {
              status: true,
              value: seedDeviceRingTime(undefined, companyDefaults?.settings),
              type: 'pstn',
              suggested: data?.phone || '',
              option: {
                label: selectedUser?.name || '',
                value: selectedUser?.extension || '',
              },
            },
          };
        }

        setValue('callRules.forwardCall', {
          enabled: callHandlingData?.forward_calls?.enabled || false,
          type: {
            label: callHandlingData?.forward_calls?.type_label || 'Send to Voicemail',
            value: callHandlingData?.forward_calls?.type || 'VOICEMAIL',
          },
          value: {
            label: callHandlingData?.forward_calls?.value_label || 'Select',
            value: callHandlingData?.forward_calls?.value || data?.extension || '',
          },
          personal: !!callHandlingData?.forward_calls?.personal,
        });

        tempObj = mergeDeskPhoneRows(
          tempObj,
          phoneRows,
          data?.extension || '',
          seedDeviceRingTime(undefined, companyDefaults?.settings),
        );

        setValue('callRules.incomingCall', {
          enabled: true,
          deviceOptions: tempObj,
          deviceOptionValue: {
            label:
              RING_TYPE_LABELS[
                callHandlingData?.incoming_calls?.type as keyof typeof RING_TYPE_LABELS
              ] || RING_TYPE_LABELS?.sequential,
            value: callHandlingData?.incoming_calls?.type || 'sequential',
          },
          type: 'number',
          number: '',
          name: '',
          extension: Object.keys(tempObj)
            .filter((key: any) => tempObj?.[key]?.option?.value !== data.extension)
            .map((key: any) => ({
              label: tempObj?.[key]?.option?.label || '',
              value: tempObj?.[key]?.option?.value || '',
            })),
        });

        setValue(`callRules.doNotDisturb`, dndIsOn(callHandlingData?.dnd));

        setValue('callRules.outgoingCall', {
          enabled: callHandlingData?.outgoing_calls?.enabled || false,
          defaultCallerId: {
            label: callHandlingData?.outgoing_calls?.default_caller_id
              ? `${`${callHandlingData?.outgoing_calls?.default_caller_id.startsWith('+') ? `${callHandlingData?.outgoing_calls?.default_caller_id}` : `+${callHandlingData?.outgoing_calls?.default_caller_id}`}`}`
              : '',
            value: callHandlingData?.outgoing_calls?.default_caller_id || '',
          },
          defaultFaxId: callHandlingData?.outgoing_calls?.default_fax_id || '',
          defaultTextId: callHandlingData?.outgoing_calls?.default_text_id || '',
          ringOut: callHandlingData?.outgoing_calls?.ring_out || false,
          region: callHandlingData?.outgoing_calls?.region || '',
        });

        {
          const key = 'failureAction';
          const action = callHandlingData?.incoming_calls?.failure_action;
          setValue(`callRules.${key}`, {
            enabled: action?.enabled || false,
            type: {
              label: action?.type_label || 'Send to Voicemail',
              value: action?.type || 'VOICEMAIL',
            },
            value: {
              label: action?.value_label || 'Select',
              value: action?.value || data?.extension || '',
            },
            /* `|| true` forced this to true even when the stored value was an
               explicit false; `?? true` keeps the default for a missing value. */
            personal: action?.personal ?? true,
          });
        }

        setValue(
          'callRules.busyAction',
          readBusyActionForm(callHandlingData?.busy_action, data?.extension || ''),
        );

        setValue('templateName', data?.name || '');

        /* A person with no saved timezone has never been configured, so this is
           their first-time setup rather than an edit. */
        const isFirstTimeSetup = !settingsData?.operational_hours?.regional?.timezone?.value;

        /* Starting from defaults is right for the fields this form owns, and
           destructive for anything else on the record. The same swap on the
           company record silently deleted the emergency address, holidays and
           policies until it was fixed; this is the same shape, one level down.
           Keys the defaults do not describe are carried through untouched. */
        const formOwnedKeys = new Set(Object.keys(settingsInitialState || {}));
        const carriedThrough: Record<string, any> = {};
        Object.keys(settingsData || {}).forEach((key) => {
          if (!formOwnedKeys.has(key)) carriedThrough[key] = (settingsData as any)[key];
        });

        setValue('settings', {
          ...(isFirstTimeSetup ? settingsInitialState : settingsData),
          ...carriedThrough,
        });

        /* Company policy decides what a new person starts with.
        
           This also fixes a real bug rather than only adding a feature:
           `settingsInitialState` hard-codes voicemail-to-text as ON, so a company
           whose policy said OFF still got every new person switched on. That 'YES'
           is a shipped placeholder, not anybody's answer, which is why it is safe
           to replace — a value the admin actually chose is left alone. */
        if (isFirstTimeSetup) {
          const seed = getCompanyNewUserDefaults({
            companySettings: companyDefaults?.settings,
            formValues: formInstance.getValues(),
            touchedPaths: Object.keys(formInstance.formState.dirtyFields || {}),
          });
          seed.values.forEach(({ path, value }) => setValue(path as any, value));
        }
        setValue('settings.role', {
          label: selectedRole?.name || '',
          value:
            String(selectedRole?.type || '').toLowerCase() === 'custom'
              ? selectedRole?.uuid
              : selectedRole?.role_uuid,
        });
        setValue('settings.display_number.masking.type', {
          label: settingsData?.display_number?.masking?.label || '',
          value: settingsData?.display_number?.masking?.type || '',
        });

        const holidays =
          settingsData?.operational_hours?.holidays &&
          settingsData?.operational_hours?.holidays?.length
            ? getHolidaysFormVal(settingsData?.operational_hours?.holidays)
            : [];

        setValue('settings.operational_hours.holidays', holidays);

        setValue('settings.operational_hours.closed_hour_action', {
          type: {
            label: settingsData?.operational_hours?.closed_hour_action?.type_label || '',
            value: settingsData?.operational_hours?.closed_hour_action?.type || '',
          },
          value: {
            label: settingsData?.operational_hours?.closed_hour_action?.value_label || '',
            value: settingsData?.operational_hours?.closed_hour_action?.value || '',
          },
          enabled: settingsData?.operational_hours?.closed_hour_action?.enabled,
          personal: settingsData?.operational_hours?.closed_hour_action?.personal,
        });

        const welcomeGreetingData = greetingsData?.welcome_greeting || greetingsData?.welcome;
        const onHoldMusicData = greetingsData?.on_hold_music || greetingsData?.hold;

        setValue('greetings', {
          welcome_greeting: {
            enabled: welcomeGreetingData?.enabled || false,
            value: {
              label: welcomeGreetingData?.label || 'Select',
              value: welcomeGreetingData?.value || '',
              uuid: welcomeGreetingData?.uuid,
              is_default: welcomeGreetingData?.is_default,
            },
          },
          voicemail: {
            enabled: greetingsData?.voicemail?.enabled || false,
            value: {
              label: greetingsData?.voicemail?.label || 'Select',
              value: greetingsData?.voicemail?.value || '',
              uuid: greetingsData?.voicemail?.uuid,
              is_default: greetingsData?.voicemail?.is_default,
            },
          },
          ring_tone: {
            enabled: greetingsData?.ring_tone?.enabled || false,
            value: {
              label: greetingsData?.ring_tone?.label || 'Select',
              value: greetingsData?.ring_tone?.value || '',
              uuid: greetingsData?.ring_tone?.uuid,
              is_default: greetingsData?.ring_tone?.is_default,
            },
          },
          on_hold_music: {
            enabled: onHoldMusicData?.enabled || false,
            value: {
              label: onHoldMusicData?.label || 'Select',
              value: onHoldMusicData?.value || '',
              uuid: onHoldMusicData?.uuid,
              is_default: onHoldMusicData?.is_default,
            },
          },
        });
        /* This is the person's own record, not a template, so the value shown is
           the value stored - in either of its two shapes, a bare boolean from the
           server's defaults or {enabled} from a later save. Gating it on the
           person's own apply flag turned a stored "on" into "off" on every page
           load, and the next save wrote that "off" back. */
        const storedToggle = (node: any): boolean =>
          typeof node === 'object' && node !== null ? !!node.enabled : !!node;
        setValue('settings.transcription', storedToggle(settingsData?.transcription));
        setValue('settings.ai_call_monitoring', storedToggle(settingsData?.ai_call_monitoring));

        setValue('basic', {
          email: data?.email || '',
          /* The user-list row carries `site: { name }`; only some responses
             also carry `site_uuid`. Reading just `site_uuid` left the select
             showing the site name with an empty value, which then saved as
             "no site" and wiped the person's location. Accept either shape. */
          site: {
            label: data?.site?.name || '',
            value: data?.site_uuid || data?.site?.uuid || '',
          },
          extension: data?.extension || '',
          phone: data?.phone || '',
          caller_id: data?.caller_id || '',
          job_title: data?.job_title || '',
          first_name: data?.first_name || '',
          last_name: data?.last_name || '',
        });
      }
    } catch (error: any) {
      console.error('Something went wrong', error?.message);
    }
  }, [data, roleList, isSelectedTemplate, phonesSettled]);

  useEffect(() => {
    if (!data?.uuid || !isSelectedTemplate) return;
    try {
      const settingsData =
        typeof chooseTemplate.selectedTemplate?.settings === 'string'
          ? JSON.parse(chooseTemplate.selectedTemplate.settings)
          : chooseTemplate.selectedTemplate?.settings;

      const greetingsData =
        typeof chooseTemplate.selectedTemplate?.greetings === 'string'
          ? JSON.parse(chooseTemplate.selectedTemplate.greetings || '{}')
          : chooseTemplate.selectedTemplate?.greetings;
      seSettingsData(settingsData);
      setGreetingsData(greetingsData);
    } catch (error: any) {
      console.error('Something went wrong', error?.message);
    }
  }, [isSelectedTemplate, chooseTemplate?.selectedTemplate]);

  /* Every test below asks the same question — should this company value be put onto
     the person — which is the `apply` half of the rule, not the `locked` half the raw
     `override` flag was also being used for. `readRuleFlags` reads a record that only
     carries the old flag exactly as this code read it before, so nothing changes for
     existing data; what it adds is the ability for a company to apply a value AND lock
     it, which one flag could never say. */
  const seSettingsData = (settingsData: any) => {
    if (readRuleFlags(settingsData, 'regional').apply)
      setValue('settings.operational_hours.regional', settingsData?.operational_hours?.regional);
    if (
      readRuleFlags(settingsData, 'display_number').apply ||
      chooseTemplate?.isChooseTemplate === 'Yes'
    ) {
      const maskingType = settingsData?.display_number?.masking?.type;
      const typeValue = typeof maskingType === 'object' ? maskingType?.value : maskingType;
      const typeLabel =
        typeof maskingType === 'object'
          ? maskingType?.label
          : settingsData?.display_number?.masking?.label;

      setValue('settings.display_number', {
        incoming: settingsData?.display_number?.incoming || { label: 'Yes', value: true },
        masking: {
          type: {
            label: typeLabel || 'None',
            value: typeValue || 'N',
          },
          value: settingsData?.display_number?.masking?.value || '',
        },
        show_number_if_blocked: settingsData?.display_number?.show_number_if_blocked || 'NO',
      });
    }
    if (readRuleFlags(settingsData, 'business_hours').apply) {
      setValue('settings.operational_hours', settingsData?.operational_hours);
      const holidays =
        settingsData?.operational_hours?.holidays &&
        settingsData?.operational_hours?.holidays?.length
          ? getHolidaysFormVal(settingsData?.operational_hours?.holidays)
          : [];
      setValue('settings.operational_hours.holidays', holidays);
      setValue('settings.operational_hours.closed_hour_action', {
        type: {
          label: settingsData?.operational_hours?.closed_hour_action?.type_label || '',
          value: settingsData?.operational_hours?.closed_hour_action?.type || '',
        },
        value: {
          label: settingsData?.operational_hours?.closed_hour_action?.value_label || '',
          value: settingsData?.operational_hours?.closed_hour_action?.value || '',
        },
        enabled: settingsData?.operational_hours?.closed_hour_action?.enabled,
        personal: settingsData?.operational_hours?.closed_hour_action?.personal,
      });
    }
    if (readRuleFlags(settingsData, 'voicemail').apply) {
      setValue('settings.voicemail_pin', settingsData?.voicemail_pin);
    }
    if (readRuleFlags(settingsData, 'recording').apply) {
      setValue('settings.recording', settingsData?.recording);
    }
    if (readRuleFlags(settingsData, 'transcription').apply) {
      setValue('settings.transcription', settingsData?.transcription?.enabled || false);
    }
    if (readRuleFlags(settingsData, 'ai_call_monitoring').apply) {
      setValue('settings.ai_call_monitoring', settingsData?.ai_call_monitoring?.enabled || false);
    }
  };

  /* The greetings record has the same one-flag-two-meanings problem as the settings
     record, so it gets the same treatment. Paths are given with the trailing
     `.override` because that is literally where the old flag sits, and because the
     bare name `voicemail` is already a settings rule pointing at `voicemail_pin` —
     spelling the path out keeps the greeting's own flag from being read from there. */
  const setGreetingsData = (greetingsData: any) => {
    const welcomeGreetingKey = greetingsData?.welcome_greeting ? 'welcome_greeting' : 'welcome';
    const onHoldMusicKey = greetingsData?.on_hold_music ? 'on_hold_music' : 'hold';
    const welcomeGreetingData = greetingsData?.welcome_greeting || greetingsData?.welcome;
    const onHoldMusicData = greetingsData?.on_hold_music || greetingsData?.hold;

    if (readRuleFlags(greetingsData, `${welcomeGreetingKey}.override`).apply) {
      setValue('greetings.welcome_greeting', {
        enabled: welcomeGreetingData?.enabled || false,
        value: {
          label: welcomeGreetingData?.label || 'Select',
          value: welcomeGreetingData?.value || '',
          uuid: welcomeGreetingData?.uuid,
          is_default: welcomeGreetingData?.is_default,
        },
      });
    }
    if (readRuleFlags(greetingsData, 'voicemail.override').apply) {
      setValue('greetings.voicemail', {
        enabled: greetingsData?.voicemail?.enabled || false,
        value: {
          label: greetingsData?.voicemail?.label || 'Select',
          value: greetingsData?.voicemail?.value || '',
          uuid: greetingsData?.voicemail?.uuid,
          is_default: greetingsData?.voicemail?.is_default,
        },
      });
    }
    if (readRuleFlags(greetingsData, 'ring_tone.override').apply) {
      setValue('greetings.ring_tone', {
        enabled: greetingsData?.ring_tone?.enabled || false,
        value: {
          label: greetingsData?.ring_tone?.label || 'Select',
          value: greetingsData?.ring_tone?.value || '',
          uuid: greetingsData?.ring_tone?.uuid,
          is_default: greetingsData?.ring_tone?.is_default,
        },
      });
    }
    if (readRuleFlags(greetingsData, `${onHoldMusicKey}.override`).apply) {
      setValue('greetings.on_hold_music', {
        enabled: onHoldMusicData?.enabled || false,
        value: {
          label: onHoldMusicData?.label || 'Select',
          value: onHoldMusicData?.value || '',
          uuid: onHoldMusicData?.uuid,
          is_default: onHoldMusicData?.is_default,
        },
      });
    }
  };

  const personName = `${data?.first_name || ''} ${data?.last_name || ''}`.trim();
  const roleName = data?.custom_role_data?.name || data?.role_data?.name || data?.role;
  const activeIndex = TABS_ORDER.indexOf(activeTab);

  return (
    <FormProvider {...formInstance}>
      <form
        ref={formRef}
        onSubmit={formInstance.handleSubmit(onSubmit)}
        onInputCapture={markUserEdit}
        onChangeCapture={markUserEdit}
        onPointerDownCapture={markUserEdit}
        onKeyDownCapture={markUserEdit}
        className="mcm-page mcm-userform pep-panel h-full"
      >
        {isFetched ? (
          <>
            <Tabs
              value={activeTab}
              onValueChange={handleTabChange}
              className="flex min-h-0 w-full flex-1 flex-col overflow-hidden"
            >
              {/* Who you are editing, held above the steps so it stays visible
                  while you move through them. The drawer's own close button
                  sits at this card's right end. */}
              <div className="pep-pro">
                <CustomAvatar name={personName} image={data?.profile} size="44" />
                <div className="pep-pro-id">
                  <b className="pep-pro-name">{personName || 'Person'}</b>
                  <div className="mcm-personhead-meta pep-pro-badges">
                    {currentExtension ? <span className="pk-tag">Ext {currentExtension}</span> : null}
                    {roleName ? <span className="pk-tag acc">{roleDisplayName(roleName)}</span> : null}
                    <span className="pep-pro-em">{data?.email || 'No email on file'}</span>
                  </div>
                </div>
              </div>

              <TabsList className="pep-tabs" asChild>
                <div>
                  {TABS_ORDER.map((value, index) => {
                    const hasError = Boolean((errors as any)[ERROR_TYPES[value]]);
                    const isOn = value === activeTab;
                    /* Opened and fine: ✓. Opened with a problem: !. Never
                       opened, or the one on screen: its number. */
                    const state = isOn || !visited.has(value) ? 'num' : hasError ? 'err' : 'ok';
                    return (
                      <TabsTrigger
                        key={value}
                        value={value}
                        aria-label={`Step ${index + 1} of ${TABS_ORDER.length}: ${value}${hasError ? ' (needs attention)' : ''}`}
                        title={hasError ? ERROR_TYPES_MESSAGES[value] : undefined}
                        className={`pep-tab${isOn ? ' on' : ''}${hasError ? ' err' : ''}`}
                      >
                        <span className={`pep-tab-n${state === 'ok' ? ' ok' : state === 'err' ? ' err' : ''}`} aria-hidden="true">
                          {state === 'ok' ? <Check /> : state === 'err' ? <AlertTriangle /> : index + 1}
                        </span>
                        <span className="pep-tab-label">{value}</span>
                      </TabsTrigger>
                    );
                  })}
                </div>
              </TabsList>

              {stepError && stepError.tab === activeTab ? (
                <div className="mcm-steperr pep-steperr" role="alert">
                  <AlertTriangle aria-hidden="true" />
                  <span>
                    <strong>{stepError.tab}:</strong> {stepError.messages.join('. ')}.
                  </span>
                </div>
              ) : null}

              <TabsContent
                value={FORWARDING_TAB_CONSTANT.BASIC_INFORMATION}
                className="mcm-userform-body pep-body"
              >
                <BasicInformation
                  {...{ chooseTemplate, setChooseTemplate }}
                  customClass=""
                  person={data}
                  onImmediateSave={acceptSaved}
                />
              </TabsContent>
              <TabsContent
                value={FORWARDING_TAB_CONSTANT.SETTING_PERMISSIONS}
                className="mcm-userform-body pep-body"
              >
                {/* The role's starter template, offered on a role CHANGE.
                    Explicit: nothing is applied until this button is pressed.
                    Previewed: every setting it would add is named. And it never
                    replaces a value this person chose. */}
                {starterOffer?.template ? (
                  <div className="pep-sec pep-starter">
                    <p>{describeStarterOffer(starterOffer)}</p>
                    {starterOffer.adds.length > 0 ? (
                      <ul className="pep-starter-adds">
                        {starterOffer.adds.map((change) => (
                          <li key={change.key} className="pk-tag">
                            {change.label}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {starterOffer.adds.length > 0 ? (
                      <button
                        type="button"
                        className="pk-btn sm"
                        disabled={starterSettings !== null}
                        onClick={() => setStarterSettings(starterOffer.settings)}
                      >
                        {starterSettings === null
                          ? 'Use this role’s starter settings'
                          : 'Will be applied when you save'}
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {/* The shared settings editor in its one-card "panel" layout:
                    the prototype's rows (label, value, control) with a line
                    between them. Same rows, same dialogs as before. */}
                <CommonSettingPermission
                  {...{
                    chooseTemplate,
                    setChooseTemplate,
                    IS_ADMIN,
                    data,
                    origin: 'user_extension',
                    company_info,
                    isShowRole: true,
                    /* Only here. This editor is shared with numbers, departments,
                       phone menus and queues, and "may this person call abroad"
                       is a question only a person can answer. The answer is
                       carried through on save by `restSettings` in `onSubmit`,
                       the same way every other key this form does not own is. */
                    isShowInternationalCalling: true,
                    isAdminAccount,
                  }}
                  variant="panel"
                  customClass="pep-settings"
                />
              </TabsContent>
              <TabsContent
                value={FORWARDING_TAB_CONSTANT.GREETING_NOTIFICATION}
                className="mcm-userform-body pep-body"
              >
                <GreetingNotification customClass="pep-media" />
              </TabsContent>
              <TabsContent value={FORWARDING_TAB_CONSTANT.SKILLS} className="mcm-userform-body pep-body">
                <SkillsTab
                  userUuid={data?.uuid}
                  personName={[data?.first_name, data?.last_name].filter(Boolean).join(' ')}
                  onDirtyChange={setSkillsDirty}
                />
              </TabsContent>
              <TabsContent
                value={FORWARDING_TAB_CONSTANT.PROFILE_FIELDS}
                className="mcm-userform-body pep-body"
              >
                <ProfileFieldsTab
                  person={data}
                  personName={[data?.first_name, data?.last_name].filter(Boolean).join(' ')}
                  onDirtyChange={setProfileFieldsDirty}
                />
              </TabsContent>
              <TabsContent value={FORWARDING_TAB_CONSTANT.CALL_RULES} className="mcm-userform-body pep-body">
                <CallRules {...{ UUID: data?.uuid, userData: data }} customClass="" />
              </TabsContent>
            </Tabs>
            <div className="mcm-formfoot pep-foot">
              <span className="pep-foot-hint">
                Step {activeIndex + 1} of {TABS_ORDER.length} · {activeTab}
                {hasChanges ? ' · Unsaved changes' : ''}
              </span>
              <div className="pep-foot-btns">
                <button type="button" className="pk-btn" onClick={attemptClose}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="pk-btn"
                  onClick={handlePrev}
                  disabled={activeTab === TABS_ORDER[0]}
                >
                  <ArrowLeft aria-hidden="true" />
                  Back
                </button>
                <button
                  type="button"
                  className="pk-btn"
                  onClick={handleNext}
                  disabled={activeIndex === TABS_ORDER.length - 1}
                >
                  Next
                </button>
                {/* Saving is reachable from every step, not just the last one:
                    most edits touch one step. `handleSaveNow` validates the
                    steps you haven't visited before committing, so an early
                    save can't push through data a later step would reject. */}
                <button
                  type="button"
                  className="pk-btn primary pep-save"
                  onClick={handleSaveNow}
                  disabled={isPendingUpdateMember || !hasChanges}
                  title={hasChanges ? undefined : 'Nothing has changed yet'}
                >
                  <Check aria-hidden="true" />
                  {isPendingUpdateMember ? 'Saving…' : 'Save changes'}
                </button>
              </div>
            </div>
            <AlertConfirm {...discardConfirmProps} />
          </>
        ) : (
          <div className="flex flex-col justify-center items-center gap-2 h-[calc(100%_-_45px)] w-full mx-auto">
            <Loader variant="blue" />
          </div>
        )}
      </form>
    </FormProvider>
  );
};

export default UpdateForwarding;
