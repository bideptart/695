import { FC, useEffect, useMemo, useRef, useState } from 'react';
import { CAMPAIGN_UPSERT_TAB_CONSTANT } from '../const';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import BasicInformation from './basic-info';
import Settings from './settings';
import AgentsList from './agents-list';
import { FormProvider, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { CAMPAIGN_SCEHAM } from './schema';
import { CAMPAIGN_TYPE_LIST, DIALER_TYPE, PREVIW_INITIALS, leadEditLock } from './consts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  allNumbersList,
  campaignList as campaignListRequest,
  campaignTemplateDetail,
  campaignTemplateList,
  campaignTemplateUpsert,
  createCampaign,
  getCallScript,
  getCampaignDetail,
  playPauseCampaign,
} from '@/services/api';
import { campaignCopySource, type CampaignStartFrom } from '@/lib/campaign-copy';
import { numberHolder } from '@/lib/campaign-number-holder';
import { useNavigate } from 'react-router-dom';
import { handleAlert } from '@/lib/utils';
import { useGetGroupList, useGetPlans, useGetSite } from '@/hooks/common';
import { useCompanyFeatures } from '@/hooks/rbac';
import { dialModeAccess, planLineOf } from '@/lib/campaign-dial-tiers';
import DispositionModal from '../../dispositions/add-edit-dispositions';
import SettingsAndPermission from './settings-and-permission';
import { useUser } from '@/hooks/use-user';
import InboundAndCallbacks from './inbound';
import Review from './review';
import { findDidRow, routeNumberToCampaign } from '../inbound-routing';
import Spin from '@/components/spin';
import { buildCampaignUpsertPayload, mapCampaignToFormDefaults } from './campaign-mappers';
import { defaultCampaignDates, followZoneDates } from '@/lib/campaign-dates';
import { readBrowserZone } from '@/lib/campaign-timezone';
import { useCampaignTimers } from '@/hooks/use-campaign-timers';
import { planCampaignTimerSeed } from '@/lib/campaign-timers';
import { firstTabForPaths, tabsWithErrors, type CampaignTabKey } from '@/lib/campaign-wizard-tabs';
import { knownDialMode, openingDialMethod } from '@/lib/campaign-dial-mode';
import CustomSelect from '@/components/custom/custom-select';
import './wizard-polish.css';

const SCRIPT_DIAL_METHODS = ['PREDICTIVE', 'PROGRESSIVE', 'PREVIEW', 'QUEUE'];

const TABS_ORDER = [
  CAMPAIGN_UPSERT_TAB_CONSTANT.BASIC_INFORMATION,
  CAMPAIGN_UPSERT_TAB_CONSTANT.AGENTS,
  CAMPAIGN_UPSERT_TAB_CONSTANT.SETTING,
  CAMPAIGN_UPSERT_TAB_CONSTANT.SETTING_PERMISSION,
  CAMPAIGN_UPSERT_TAB_CONSTANT.INBOUND,
  CAMPAIGN_UPSERT_TAB_CONSTANT.REVIEW,
];
const LAST_TAB = TABS_ORDER[TABS_ORDER.length - 1];

/* The step strip is drawn as in the owner's prototype ("1 · Basics" ...). The
   steps themselves, their order and their keys are unchanged; only the words
   on the strip are the prototype's. Who to call (the contact list) is chosen
   on the first step here, so it has no step of its own; the strip says so in
   its tooltip. The full names stay in the tooltip too. */
const STEP_STRIP: Record<string, { label: string; hint: string }> = {
  [CAMPAIGN_UPSERT_TAB_CONSTANT.BASIC_INFORMATION]: {
    label: 'Basics',
    hint: 'Campaign — name, location, outgoing number and who to call',
  },
  [CAMPAIGN_UPSERT_TAB_CONSTANT.AGENTS]: { label: 'Team', hint: 'Team' },
  [CAMPAIGN_UPSERT_TAB_CONSTANT.SETTING]: { label: 'Rules', hint: 'Calling rules' },
  [CAMPAIGN_UPSERT_TAB_CONSTANT.SETTING_PERMISSION]: {
    label: 'Schedule',
    hint: 'Hours & recording',
  },
  [CAMPAIGN_UPSERT_TAB_CONSTANT.INBOUND]: { label: 'Inbound', hint: 'Inbound & callbacks' },
  [CAMPAIGN_UPSERT_TAB_CONSTANT.REVIEW]: { label: 'Review', hint: 'Review & launch' },
};

/* react-hook-form puts each field's element on its error as `ref`; walking
   into it (the DOM, round and round) overflowed the stack, so pressing a later
   step while Basics had an error did nothing at all (found 17 Oct 2026). The
   ref is skipped and anything already visited is not walked again. */
const collectFormErrorMessages = (errorNode: any, seen: WeakSet<object> = new WeakSet()): string[] => {
  if (!errorNode) return [];
  if (typeof errorNode === 'string') return [errorNode];
  if (typeof errorNode !== 'object' || seen.has(errorNode)) return [];
  seen.add(errorNode);
  if (Array.isArray(errorNode)) {
    return errorNode.flatMap((item) => collectFormErrorMessages(item, seen));
  }
  const directMessage = typeof errorNode.message === 'string' ? [errorNode.message] : [];
  const nestedMessages = Object.entries(errorNode)
    .filter(([key]) => key !== 'ref')
    .flatMap(([, value]) => collectFormErrorMessages(value, seen));
  return [...directMessage, ...nestedMessages];
};

/* Each mode keeps the one-line description the cards used to show: in the
   open list it sits under the name, and the chosen one is repeated under the
   field so it is readable with the list closed. */
const DialModeOption = ({ option, context }: any) => {
  if (context !== 'menu') return <span className="truncate">{option?.label}</span>;
  return (
    <div className={`flex flex-col gap-0.5 py-0.5${option?.locked ? ' opacity-60' : ''}`}>
      <span className="flex items-center gap-2 text-[13px] font-medium text-gray-900">
        {option?.label}
        {option?.locked && (
          <span className="rounded-full border border-gray-300 px-1.5 text-[11px] font-normal text-gray-600">
            {option.locked}
          </span>
        )}
      </span>
      <span className="text-xs font-normal text-gray-500">{option?.description}</span>
    </div>
  );
};

const AddEditCampaign: FC<any> = ({ setDrawerState, selectedCampaign, copyFrom = null, onStartFrom }) => {
  const [activeTab, setActiveTab] = useState<string>(
    CAMPAIGN_UPSERT_TAB_CONSTANT.BASIC_INFORMATION,
  );
  const { user } = useUser();
  const { user_info } = user || {};
  const isEditMode = Boolean(selectedCampaign?._id);
  /* A new campaign opened on a copy of a campaign or on a saved template
     (src/lib/campaign-copy.ts). The wizard is remounted for each choice. */
  const startFrom: CampaignStartFrom | null = !isEditMode && copyFrom?.id ? copyFrom : null;
  const isCopy = Boolean(startFrom);
  const queryClient: any = useQueryClient();
  const navigate = useNavigate();
  const { data: dataSiteList = [] } = useGetSite();
  const { data: groupList = [] } = useGetGroupList({ type: 'LEAD', generatedBy: null });
  const [dialMethod, setDialMethod] = useState<string>();
  /* Which modes the plan includes (src/lib/campaign-dial-tiers.ts, the rule the API
     enforces). A new campaign offers a locked mode as a disabled option naming the
     plan that has it; an existing campaign keeps whatever mode it was created in. */
  const { companyPlanFeatures } = useCompanyFeatures();
  const { data: planCatalogue = [] } = useGetPlans(!isEditMode);
  const planUuid = (user as any)?.company_info?.plan_uuid;
  const dialAccess = useMemo(
    () =>
      dialModeAccess({
        planLine: planLineOf(planCatalogue, planUuid),
        campaignFeature: (companyPlanFeatures as Record<string, unknown> | undefined)?.campaign,
      }),
    [planCatalogue, planUuid, companyPlanFeatures],
  );
  const dialModeOptions = useMemo(
    () =>
      CAMPAIGN_TYPE_LIST.map((option) => {
        const locked = isEditMode ? null : dialAccess.lockedReason(option.value);
        return locked ? { ...option, isDisabled: true, locked } : option;
      }),
    [dialAccess, isEditMode],
  );

  const [schemaContext, setSchemaContext] = useState(null);
  const [modalState, setModalState] = useState<boolean>(false);
  const [isFormInitialized, setIsFormInitialized] = useState(false);

  const {
    data: campaignDetail,
    isLoading: isLoadingCampaignDetail,
    isFetching: isFetchingCampaignDetail,
  } = useQuery({
    queryKey: ['campaignDetail', selectedCampaign?._id],
    queryFn: () => getCampaignDetail({ campaignId: selectedCampaign?._id }),
    select: (data) => data?.data?.data?.result,
    enabled: isEditMode,
    refetchOnWindowFocus: false,
  });
  /* What "Start from" can offer, and the names already taken (a copy needs a
     free one: names are unique in a company). */
  const { data: companyCampaignRows = [] } = useQuery({
    queryKey: ['campaignStartFromList'],
    queryFn: () => campaignListRequest({ page: 1, limit: 500, filters: [], sort: { key: 'createdAt', desc: true } }),
    select: (data: any) => (data?.data?.data?.result?.rows || []) as any[],
    staleTime: 60 * 1000,
  });
  const { data: templateRows = [] } = useQuery({
    queryKey: ['campaignTemplateList'],
    queryFn: () => campaignTemplateList(),
    select: (data: any) => (data?.data?.data?.result?.rows || []) as any[],
    enabled: !isEditMode,
    staleTime: 60 * 1000,
  });
  const { data: copyDetail, isLoading: isLoadingCopy } = useQuery({
    queryKey: ['campaignStartFrom', startFrom?.kind, startFrom?.id],
    queryFn: () =>
      startFrom?.kind === 'template'
        ? campaignTemplateDetail({ campaignId: String(startFrom?.id) })
        : getCampaignDetail({ campaignId: String(startFrom?.id) }),
    select: (data: any) => data?.data?.data?.result,
    enabled: isCopy,
    refetchOnWindowFocus: false,
  });
  const copySource = useMemo(
    () =>
      isCopy && copyDetail
        ? campaignCopySource(copyDetail, {
            kind: startFrom?.kind,
            takenNames: companyCampaignRows.map((row: any) => row?.name),
          })
        : null,
    [isCopy, copyDetail, startFrom?.kind, companyCampaignRows],
  );
  const campaignData = isEditMode ? campaignDetail || selectedCampaign : isCopy ? copySource : selectedCampaign;
  const { campaignStatus = 'NEW' } = campaignData || {};

  const { data: inventoryNumberList = [], isLoading: isLoadingInventoryNumber } = useQuery({
    queryKey: ['allNumbersListInInventory'],
    queryFn: () =>
      allNumbersList({
        page: 1,
        limit: 1000,
      }),
    select: (data) => data?.data?.data?.result?.rows,
  });

  const { data: scriptList = [], isLoading: isLoadingScriptListing } = useQuery({
    queryKey: ['getScriptListAccToType', dialMethod],
    queryFn: () =>
      getCallScript({
        page: 1,
        limit: 200,
        /* campaign-api accepts only name, dialMethod and isTemplate as filter keys,
           and only PREDICTIVE/PROGRESSIVE/PREVIEW/QUEUE as dialMethod values. Asking
           it for status failed the whole request, so this dropdown was always empty.
           INBOUND is a campaign mode, not a script mode, so it sends no filter and
           gets every non-template script, which is what the API already defaults to. */
        filters: SCRIPT_DIAL_METHODS.includes(dialMethod as string)
          ? [{ key: 'dialMethod', value: dialMethod }]
          : [],
        sort: {
          key: 'createdAt',
          desc: true,
        },
      }),
    select: (data) => data?.data?.data?.result?.rows || [],
  });
  const formInstance = useForm<any>({
    /* The dates start from the browser's day only until the Hours step has
       settled the campaign's zone; the effect below then moves them to that
       zone's day. Filling them from the browser alone left a New York
       campaign created after midnight in India dated tomorrow, paused
       "Before the campaign start date" (live test, 9 Sep). */
    defaultValues: useMemo(
      () => ({
        ...PREVIW_INITIALS,
        ...defaultCampaignDates(readBrowserZone()),
      }),
      [],
    ),
    resolver: yupResolver(CAMPAIGN_SCEHAM[activeTab]),
    mode: 'onChange',
    context: { schemaContext: schemaContext ? { ...(schemaContext as any), __isEditMode: isEditMode } : schemaContext },
  });
  const {
    trigger,
    watch,
    setValue,
    getValues,
    formState: { dirtyFields, touchedFields, errors: formErrors },
  } = formInstance;

  /* Which steps currently hold something to fix, for the dots on the tab
     strip. The field-to-step map is src/lib/campaign-wizard-tabs.ts. */
  const tabsHoldingErrors = tabsWithErrors(formErrors);

  /* Screening for answering machines is OFF unless the admin turns it on.
     Owner's decision, 15 Sep 2026, and the reason is measured rather than
     assumed.

     This used to be forced on for every new server-dialled campaign, because
     an agent handed an answering machine loses the call and the next thirty
     seconds. That cost is real. What was not known then is the cost on the
     other side: the switch listens to the CUSTOMER for about three and a half
     seconds before anybody is connected, so with screening on the person who
     said hello waits ~4.4 s for an agent, and with it off ~0.9 s. Regulators
     count a call not answered by a person within about two seconds as an
     abandoned call, capped at 3%. Screening on therefore puts every answered
     call over that bar; screening off keeps it under.

     Neither answer is right for every campaign, so the campaign chooses and
     the control on the Settings step explains both costs. The default is off,
     which is the compliant one - an agent hearing a voicemail greeting is a
     wasted minute, a customer left waiting is a breach. */

  /* A new campaign's dates follow its zone until somebody types a date. The
     zone is chosen on the Hours step (src/lib/campaign-timezone.ts), which
     may be after this form was created, and may change again; each time,
     "today" is re-read in the new zone unless the person has already set a
     date of their own. An existing campaign keeps what it saved. */
  const campaignZone = String(watch('settings.operational_hours.regional.timezone')?.value || '');
  const datesTouched = Boolean(
    dirtyFields?.startDate || dirtyFields?.endDate || touchedFields?.startDate || touchedFields?.endDate,
  );
  useEffect(() => {
    /* The rule itself lives in src/lib/campaign-dates.ts (followZoneDates),
       where it is tested; this only writes what it returns. */
    const next = followZoneDates({
      isEditMode,
      timezone: campaignZone,
      datesTouched,
      startDate: getValues('startDate'),
      endDate: getValues('endDate'),
    });
    if (!next) return;
    if (getValues('startDate') !== next.startDate) setValue('startDate', next.startDate, { shouldValidate: true });
    if (getValues('endDate') !== next.endDate) setValue('endDate', next.endDate, { shouldValidate: true });
  }, [campaignZone, datesTouched, getValues, isEditMode, setValue]);

  const notifyValidationErrors = (fallback?: string) => {
    /* Read the live error state: the closure copy lags one render behind and
       used to turn every real message into the generic one. */
    const messages = collectFormErrorMessages(formInstance.formState.errors).filter(Boolean);
    handleAlert({
      text: messages[0] || fallback || 'Please fix validation errors before continuing.',
      type: 'warning',
    });
  };

  const { mutate: mutateAddCampaign, isPending: isPendingAddCampaign } = useMutation({
    mutationFn: createCampaign,
    onSuccess: async (response: any, payload: any) => {
      handleAlert({
        text: isEditMode ? 'Campaign updated successfully!' : 'Campaign created successfully!',
        type: 'success',
      });
      /* Inbound: point the outgoing number at the campaign's team when asked.
         The queue is made by the save above, so its id is read back from the
         campaign after the save. A failure here is reported, not hidden: the
         campaign exists either way. */
      if (payload?.settings?.inbound?.route_number) {
        try {
          const id = response?.data?.data?.result?.campaignObjId || campaignData?._id;
          const detail = (await getCampaignDetail({ campaignId: id }))?.data?.data?.result;
          const didRow = findDidRow(inventoryNumberList, payload?.settings?.inbound?.did_number);
          await routeNumberToCampaign(didRow, detail || {});
          handleAlert({
            text: `Calls to ${didRow?.did_number ? `+${String(didRow.did_number).replace(/^\+/, '')}` : 'the number'} now go to the campaign team.`,
            type: 'success',
          });
        } catch (error: any) {
          handleAlert({
            text: `The campaign is saved, but the number could not be routed to its team: ${error?.response?.data?.error?.message || error?.message || 'unknown error'}. You can set it on the campaign page.`,
            type: 'warning',
          });
        }
      }
      queryClient.invalidateQueries({
        queryKey: ['getCampaignListForPreview'],
        exact: false,
      });
      /* The campaign list page reads its rows and KPI strip from this key,
         so without it a new campaign only appeared after a full reload. */
      queryClient.invalidateQueries({ queryKey: ['campaignListForKpis'] });
      setDrawerState(false);
      /* A new campaign lands on its own page, where the Start button is. */
      if (!isEditMode) {
        const newId = response?.data?.data?.result?.campaignObjId;
        if (newId) navigate('/campaign/all-campaigns/compaign-record', { state: { campaignId: String(newId) } });
      }
    },
    /* A refused save used to arrive only as a red toast in the corner, while the
       wizard sat on whichever step it was on with nothing marked. The commonest
       refusal by far names a field - the campaign name is already used in this
       company - so put it ON that field and go back to the step that holds it,
       the way a client-side validation error behaves. Anything the server sends
       that cannot be placed still falls through to the toast. */
    onError: (error: any) => {
      const serverMessage = String(
        error?.response?.data?.error?.message ||
          error?.response?.data?.message ||
          error?.message ||
          '',
      );
      if (/name already taken/i.test(serverMessage)) {
        const typedName = String(formInstance.getValues('name') || '').trim();
        formInstance.setError('name', {
          type: 'server',
          message: typedName
            ? `A campaign called "${typedName}" already exists in this company. Choose a different name.`
            : 'That campaign name is already used in this company. Choose a different name.',
        });
        setActiveTab(CAMPAIGN_UPSERT_TAB_CONSTANT.BASIC_INFORMATION);
        formInstance.setFocus('name');
      }
    },
  });

  /* Running campaigns are locked; offer the pause right here instead of
     sending the person back to the list to find the icon. */
  const { mutate: mutatePause, isPending: isPausing } = useMutation({
    mutationFn: playPauseCampaign,
    onSuccess: () => {
      handleAlert({ text: 'Campaign paused. You can edit it now.', type: 'success' });
      queryClient.invalidateQueries({ queryKey: ['campaignDetail', selectedCampaign?._id] });
      queryClient.invalidateQueries({ queryKey: ['campaignListForKpis'] });
    },
  });
  useEffect(() => {
    if (user_info && !watch('siteId')?.value && !isEditMode) {
      const obj = {
        label: user_info?.site_detail?.name,
        value: user_info?.site_uuid,
      };
      setValue('siteId', obj);
    }
  }, [user_info, selectedCampaign, isEditMode]);

  /**
   * Validate a run of steps the way Next does, and say which one failed.
   *
   * Two things were wrong with the old inline version. It called
   * `schema.validate(values, { abortEarly: false })` with no `context`, while
   * the form's resolver passes `{ schemaContext }` - so every rule written as
   * `.when('$schemaContext', ...)` took its `otherwise` branch. For an INBOUND
   * campaign that meant "Choose at least one lead group to call", a group an
   * inbound campaign has no business having, and the only way to reach the
   * Review step was to press Next five times. And when it did refuse, it left
   * the person on the step they were on, with the errors written onto fields
   * somewhere else.
   */
  const findFirstInvalidTab = async (
    tabs: string[],
  ): Promise<{ tab: string; message?: string } | null> => {
    const values = formInstance.getValues();
    for (const tabKey of tabs) {
      const schema = CAMPAIGN_SCEHAM[tabKey];
      if (!schema) continue;
      try {
        /* The same shape the resolver is given (index.tsx `context`), so a
           conditional rule reads the same values here as it does there. */
        await schema.validate(values, { abortEarly: false, context: { schemaContext: { ...values, __isEditMode: isEditMode } } });
      } catch (err: any) {
        const inner: any[] = Array.isArray(err?.inner) && err.inner.length ? err.inner : [err];
        inner.forEach((validationError: any) => {
          if (validationError?.path) {
            formInstance.setError(validationError.path as any, {
              type: 'manual',
              message: validationError.message,
            });
          }
        });
        /* The failing rule may belong to a different step than the schema it
           was found in (the schemas overlap a little); the field map decides. */
        const byField = firstTabForPaths(inner.map((e: any) => e?.path));
        const mapped = byField ? CAMPAIGN_UPSERT_TAB_CONSTANT[byField] : null;
        return { tab: mapped || tabKey, message: inner[0]?.message || err?.message };
      }
    }
    return null;
  };

  const handleTabChange = async (nextTab: string) => {
    const currentIndex = TABS_ORDER.indexOf(activeTab);
    const nextIndex = TABS_ORDER.indexOf(nextTab);

    if (nextIndex <= currentIndex) {
      setActiveTab(nextTab);
      return;
    }
    const failure = await findFirstInvalidTab(TABS_ORDER.slice(currentIndex, nextIndex));
    if (failure) {
      /* Land on the step that needs attention rather than leaving the person
         where they were with errors written on a tab they cannot see. */
      setActiveTab(failure.tab);
      notifyValidationErrors(failure.message);
      return;
    }

    setActiveTab(nextTab);
  };

  const handleNext = async () => {
    const currentIndex = TABS_ORDER.indexOf(activeTab);
    const isValid = await trigger();

    if (!isValid) {
      notifyValidationErrors();
      return;
    }

    if (currentIndex < TABS_ORDER.length - 1) {
      setActiveTab(TABS_ORDER[currentIndex + 1]);
    }
  };

  const handlePrev = () => {
    const currentIndex = TABS_ORDER.indexOf(activeTab);
    if (currentIndex > 0) {
      setActiveTab(TABS_ORDER[currentIndex - 1]);
    }
  };

  const stepLookUp: any = useMemo(
    () => ({
      [CAMPAIGN_UPSERT_TAB_CONSTANT.BASIC_INFORMATION]: (
        <BasicInformation
          {...{ dataSiteList, groupList, inventoryNumberList, campaignStatus }}
          campaignRows={companyCampaignRows}
          ownCampaign={{ campaignId: isEditMode ? campaignData?._id : null, queueUuid: isEditMode ? campaignData?.queue_uuid : null }}
        />
      ),
      [CAMPAIGN_UPSERT_TAB_CONSTANT.SETTING_PERMISSION]: (
        <SettingsAndPermission campaignStatus={campaignStatus} dialMethod={dialMethod} />
      ),
      [CAMPAIGN_UPSERT_TAB_CONSTANT.SETTING]: (
        <Settings
          dialMethod={dialMethod}
          setModalState={setModalState}
          campaignStatus={campaignStatus}
          isEditMode={isEditMode}
        />
      ),
      [CAMPAIGN_UPSERT_TAB_CONSTANT.AGENTS]: (
        <AgentsList scriptList={scriptList} dialMethod={dialMethod} />
      ),
      [CAMPAIGN_UPSERT_TAB_CONSTANT.INBOUND]: (
        <InboundAndCallbacks campaignStatus={campaignStatus} inventoryNumberList={inventoryNumberList} />
      ),
      [CAMPAIGN_UPSERT_TAB_CONSTANT.REVIEW]: (
        <Review dialMethod={dialMethod} groupList={groupList} isEditMode={isEditMode} />
      ),
    }),
    [
      dataSiteList,
      groupList,
      inventoryNumberList,
      campaignStatus,
      dialMethod,
      scriptList,
      setModalState,
      isEditMode,
    ],
  );

  /* Save the form as a template for the next campaign (campaign-api keeps
     templates in a collection of their own, with the same body). The same
     checks run first, so a template always opens on a campaign that saves. */
  const { mutate: mutateSaveTemplate, isPending: isSavingTemplate } = useMutation({
    mutationFn: campaignTemplateUpsert,
    onSuccess: () => {
      handleAlert({ text: 'Saved as a template. Pick it in "Start from" on your next campaign.', type: 'success' });
      queryClient.invalidateQueries({ queryKey: ['campaignTemplateList'] });
    },
  });
  const onSaveTemplate = async () => {
    const failure = await findFirstInvalidTab(TABS_ORDER);
    if (failure) {
      setActiveTab(failure.tab);
      notifyValidationErrors(failure.message);
      return;
    }
    const payload: any = buildCampaignUpsertPayload({
      formValues: getValues(),
      dialMethod,
      campaignStatus: 'NEW',
      selectedCampaignId: undefined,
      fallbackDomain: user?.sip_credentials?.domain || '',
      inventoryNumberList,
      existingSettings: campaignData?.settings || null,
      existingDialMethod: undefined,
    });
    /* A template never routes a number: that is done when a campaign is made. */
    if (payload?.settings?.inbound) payload.settings.inbound = { route_number: false };
    mutateSaveTemplate(payload);
  };

  const onSubmit = async () => {
    /* The Review step's schema is empty, so pressing the last button used to
       validate nothing at all: a wrap-up time edited on the Calling rules step
       after that step had been passed went straight to the server and came
       back as a corner toast with no field marked. Re-run every step's schema,
       with the same context, and land on the first one that refuses. */
    const failure = await findFirstInvalidTab(TABS_ORDER);
    if (failure) {
      setActiveTab(failure.tab);
      notifyValidationErrors(failure.message);
      return;
    }
    const payload = buildCampaignUpsertPayload({
      formValues: getValues(),
      dialMethod,
      campaignStatus,
      selectedCampaignId: campaignData?._id,
      fallbackDomain: user?.sip_credentials?.domain || '',
      inventoryNumberList,
      existingSettings: campaignData?.settings || null,
      /* The mode the campaign already has. An edit may never change it. */
      existingDialMethod: savedDialMethod,
    });
    /* One number, one running campaign taking its calls (owner, 19 Oct 2026):
       a number another running campaign already sends to its team is not
       taken from it silently (src/lib/campaign-number-holder.ts). */
    if ((payload as any)?.settings?.inbound?.route_number) {
      const didRow = findDidRow(inventoryNumberList, (payload as any)?.settings?.inbound?.did_number);
      const holder = numberHolder(didRow, companyCampaignRows, {
        campaignId: isEditMode ? campaignData?._id : null,
        queueUuid: isEditMode ? campaignData?.queue_uuid : null,
      });
      if (holder?.running) {
        setActiveTab(CAMPAIGN_UPSERT_TAB_CONSTANT.BASIC_INFORMATION);
        handleAlert({
          text: `${didRow?.did_number || 'That number'} already sends its calls to ${holder.name}, which is running. Pick another number, or pause ${holder.name} first.`,
          type: 'warning',
        });
        return;
      }
    }
    mutateAddCampaign(payload);
  };
  useEffect(() => {
    if (scriptList?.length > 0 && (campaignData?._id || (isCopy && campaignData?.script))) {
      const scriptLabel = scriptList?.find((item: any) => item._id === campaignData?.script)?.name;
      setValue('script', { label: scriptLabel || '', value: campaignData?.script || '' });
    }
  }, [scriptList, campaignData, setValue]);

  /* Which mode the wizard opens on.
   *
   * This used to read `campaignData?.dialMethod || PREVIEW`, and the row the
   * drawer is handed does not always carry dialMethod - so a predictive
   * campaign opened on the Preview card and stayed there if its own record
   * was slow, missing or refused. Preview is never assumed for an existing
   * campaign now: until its real mode is known the cards show nothing, which
   * is the truth, and the save refuses rather than converting it
   * (src/lib/campaign-dial-mode.ts). */
  const savedDialMethod = knownDialMode(campaignData?.dialMethod);
  useEffect(() => {
    setIsFormInitialized(false);
    /* A copy opens on its source's dialler, as an edit does. */
    const opening = openingDialMethod({ isEditMode: isEditMode || isCopy, campaignDialMethod: savedDialMethod });
    setDialMethod(opening || undefined);
  }, [selectedCampaign?._id, isEditMode, savedDialMethod]);

  useEffect(() => {
    if (
      !isFormInitialized &&
      campaignData &&
      (!isEditMode || (campaignDetail && !isFetchingCampaignDetail))
    ) {
      const prefilledValues = mapCampaignToFormDefaults({
        selectedCampaign: campaignData,
        dataSiteList,
        groupList,
        inventoryNumberList,
      });

      /* Put back EVERY field the mapper produced, not a hand-kept subset.
         This used to be fifteen named setValue calls against a mapper that
         returns twenty fields, so six of them were read from the campaign and
         then dropped on the floor: the Skip-reason ticks
         (`declineDispositions`), the whole `inbound` block including "send all
         calls to this team", agent-owned records, country, caller-ID rotation
         and the consent gate. Every one of them saved correctly and came back
         empty the next time the campaign was opened — the classic shape of this
         bug, where the list of fields to restore has to be remembered by hand
         and quietly falls behind the list of fields that exist.
         Driving it off the mapper's own keys means a field added there is
         restored the same day it is added.
         `maskingType` is the one deliberate exception: it is a flattened alias
         the form stores at a nested path, so it keeps its explicit line and is
         not written as a top-level key. */
      const MAPPER_ONLY_KEYS = new Set(['maskingType']);
      (Object.keys(prefilledValues) as Array<keyof typeof prefilledValues>).forEach((key) => {
        if (MAPPER_ONLY_KEYS.has(key as string)) return;
        setValue(key as any, (prefilledValues as any)[key]);
      });
      setValue('settings.display_number.masking.type', prefilledValues.maskingType);
      /* A copy starts from today: its source's dates are not carried over. */
      if (isCopy) {
        const dates = defaultCampaignDates(readBrowserZone());
        if (!getValues('startDate')) setValue('startDate', dates.startDate);
        if (!getValues('endDate')) setValue('endDate', dates.endDate);
        if (savedDialMethod) setValue('dialMethod', savedDialMethod);
      }
      setIsFormInitialized(true);
    }
  }, [
    isFormInitialized,
    campaignData,
    campaignDetail,
    isFetchingCampaignDetail,
    inventoryNumberList,
    groupList,
    dataSiteList,
    setValue,
    isEditMode,
    isCopy,
    getValues,
    savedDialMethod,
  ]);

  /* The company's timer defaults (Company › Campaign timers). A NEW campaign
     starts from them once they have loaded - the built-in numbers in
     PREVIW_INITIALS only hold the form until then. An EXISTING campaign keeps
     its own numbers, and only a timer it never had stored (wait_after_call on
     a campaign saved before it existed) is filled in from the company, so the
     form does not open with a blank the schema would refuse. A server without
     the section resolves to the built-in defaults, so this never blocks. */
  const { timers: companyTimers, isFetched: companyTimersFetched } = useCampaignTimers();
  const timersSeededRef = useRef<string>('');
  useEffect(() => {
    if (!companyTimersFetched) return;
    /* The decision itself is planCampaignTimerSeed (src/lib/campaign-timers.ts,
       unit-tested); this effect only writes what it returns. A new campaign
       is seeded once per company value, so an admin's own edits are not
       overwritten by a refetch of the same numbers. */
    const writes = planCampaignTimerSeed({
      /* A copy keeps its source's timers, as an edit keeps its own. */
      isEditMode: isEditMode || isCopy,
      isFormInitialized,
      companyTimers,
      current: isEditMode || isCopy ? getValues('dialerSetting') || {} : null,
    });
    if (!isEditMode && !isCopy) {
      const seedKey = JSON.stringify(writes);
      if (timersSeededRef.current === seedKey) return;
      timersSeededRef.current = seedKey;
    }
    for (const [key, value] of Object.entries(writes)) {
      setValue(`dialerSetting.${key}` as any, value, { shouldValidate: false });
    }
  }, [companyTimersFetched, companyTimers, isEditMode, isCopy, isFormInitialized, setValue, getValues]);

  useEffect(() => {
    const subscription = watch((value) => {
      setSchemaContext(value);
    });
    return () => subscription.unsubscribe();
  }, [watch]);

  /* The mode lives in component state; the schemas read it from the form
     values, and an inbound campaign starts with its number routed to the
     team, which is the whole point of it. */
  useEffect(() => {
    if (!dialMethod) return;
    setValue('dialMethod', dialMethod);
    if (dialMethod === DIALER_TYPE.INBOUND && !isEditMode) {
      setValue('inbound.route_number', true);
    }
  }, [dialMethod, isEditMode, setValue]);

  return (
    <>
      <Spin
        className="mcm-cw-spin"
        loading={
          isLoadingInventoryNumber ||
          isLoadingScriptListing ||
          isLoadingCampaignDetail ||
          isFetchingCampaignDetail
        }
      >
        <div className="mcm-campaign-wizard flex h-full w-full flex-col gap-4 justify-between">
          {/* One labelled field, like every other field in this wizard.
              It used to be four large cards across the top, which had two
              faults: in edit mode they were drawn locked at half opacity, so
              the selected one (grey on white) looked exactly like the other
              three and the first card, Preview, read as the campaign's mode
              on every campaign the owner opened; and with nothing selected
              the same first card still read as chosen. A select shows one
              value or an honest placeholder, and it is keyboard-usable. */}
          <div className="mcm-cw-mode flex w-full flex-col gap-1 md:max-w-md">
            <CustomSelect
              label="Dialling mode"
              placeholder={
                isEditMode ? 'Reading the campaign\u2026' : 'Choose how this campaign places calls'
              }
              isDisabled={isEditMode}
              options={dialModeOptions}
              FormatOptionLabel={DialModeOption}
              value={CAMPAIGN_TYPE_LIST.find((item) => item.value === dialMethod) || null}
              handleChange={(option: any) => {
                if (!option?.value || option?.isDisabled) return;
                setDialMethod(option.value);
                setValue('dialMethod', option.value);
                setValue('script', { label: '', value: '' });
              }}
              menuPlacement="auto"
            />
            <p className="mcm-cw-mode-help text-xs text-gray-500">
              {CAMPAIGN_TYPE_LIST.find((item) => item.value === dialMethod)?.description ||
                (isEditMode
                  ? 'Opening the campaign to read which dialler it uses.'
                  : 'Preview lets agents dial each lead themselves; the other modes have the system place the calls.')}
              {isEditMode
                ? ' The mode is set when a campaign is created and cannot be changed afterwards.'
                : ''}
            </p>
            {!isEditMode ? (
              /* The prototype's "Start from": blank, a saved template, or a
                 copy of one of the company's campaigns. Choosing reopens the
                 wizard on that source (src/lib/campaign-copy.ts). */
              <label className="mcm-cw-startfrom">
                <span>Start from</span>
                <select
                  aria-label="Start from"
                  value={startFrom ? `${startFrom.kind}:${startFrom.id}` : 'blank'}
                  disabled={isLoadingCopy}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value === 'blank') {
                      onStartFrom?.(null);
                      return;
                    }
                    const [kind, id] = value.split(':');
                    const row =
                      kind === 'template'
                        ? templateRows.find((item: any) => String(item?._id) === id)
                        : companyCampaignRows.find((item: any) => String(item?._id) === id);
                    onStartFrom?.({ kind: kind as CampaignStartFrom['kind'], id, name: String(row?.name || '') });
                  }}
                >
                  <option value="blank">Blank</option>
                  {templateRows.length ? (
                    <optgroup label="Templates">
                      {templateRows.map((row: any) => (
                        <option key={String(row?._id)} value={`template:${row?._id}`}>
                          {`Template · ${row?.name || 'Untitled'}`}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                  {companyCampaignRows.length ? (
                    <optgroup label="Copy of a campaign">
                      {companyCampaignRows.map((row: any) => (
                        <option key={String(row?._id)} value={`campaign:${row?._id}`}>
                          {`Copy of ${row?.name || 'Untitled'}`}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </select>
                {isLoadingCopy ? <em>Opening…</em> : null}
              </label>
            ) : null}
          </div>

          {campaignStatus === 'PROCESSING' && dialMethod !== DIALER_TYPE.INBOUND ? (
            <div className="mcm-cw-banner flex items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              <span>This campaign is running, so its settings are locked. Pause it to make changes; start it again when done.</span>
              <Button type="button" variant="secondary" size="sm" className="shadow-none whitespace-nowrap" disabled={isPausing} onClick={() => mutatePause({ campaignId: campaignData?._id, campaignStatus: 'PAUSE' })}>
                {isPausing ? 'Pausing…' : 'Pause and edit'}
              </Button>
            </div>
          ) : leadEditLock(campaignStatus, dialMethod).locked ? (
            /* Completed: say what it keeps rather than leaving dead
               controls unexplained. */
            <p className="mcm-cw-status-note text-xs text-gray-500">{leadEditLock(campaignStatus, dialMethod).reason}</p>
          ) : campaignStatus && campaignStatus !== 'NEW' ? (
            /* Paused. It used to say the number and the lead list were fixed
               for good once a campaign had started, which was both the old
               behaviour and the owner's complaint: a paused campaign can now
               change everything, which is the point of pausing it. */
            <p className="mcm-cw-status-note text-xs text-gray-500">
              The campaign is paused, so everything can be changed, including its leads and its
              outgoing number. Start it again when you are done.
            </p>
          ) : null}
          <Tabs value={activeTab} onValueChange={handleTabChange} className="flex w-full">
            <div className="mcm-cw-steps w-full overflow-x-auto border-b border-gray-200">
              <TabsList className="mcm-cw-steplist flex min-h-10 min-w-max rounded-none bg-transparent p-0 text-center text-sm font-semibold sm:min-w-full">
                {Object.entries(CAMPAIGN_UPSERT_TAB_CONSTANT).map(([key, value], stepIndex) => (
                  <TabsTrigger
                    className="mcm-cw-step relative flex h-full flex-none gap-1 rounded-none border-b-2 bg-transparent px-4 text-xs font-semibold text-gray-700 data-[state=active]:border-b-2 data-[state=active]:border-b-primary data-[state=active]:text-primary data-[state=active]:shadow-2xs sm:flex-1 sm:justify-center sm:px-6 sm:text-sm"
                    key={key}
                    value={value}
                    title={
                      tabsHoldingErrors.includes(key as CampaignTabKey)
                        ? 'This step has something to fix'
                        : STEP_STRIP[value]?.hint
                    }
                  >
                    {stepIndex + 1} · {STEP_STRIP[value]?.label || value}{' '}
                    {/* A blocked step used to write its errors onto fields the
                        person was not looking at and say so only in a corner
                        toast. The strip now shows which step holds them. */}
                    {tabsHoldingErrors.includes(key as CampaignTabKey) ? (
                      <span
                        aria-label="This step has something to fix"
                        className="mcm-cw-step-alert ml-0.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-red-500 align-middle"
                      />
                    ) : null}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
          </Tabs>
          <FormProvider {...formInstance}>
            <form
              onSubmit={formInstance.handleSubmit(onSubmit)}
              className="mcm-cw-form flex h-full w-full flex-col gap-4 justify-between"
            >
              {stepLookUp?.[activeTab]}
              {/* The prototype's reassurance, in words that hold here: a save
                  makes the campaign, it never starts it. */}
              {activeTab === LAST_TAB && !isEditMode ? (
                <p className="mcm-cw-savenote">
                  <b>Saving never starts the campaign.</b> It is saved as Scheduled and nothing is
                  dialled until you press Start on its page.
                </p>
              ) : null}
              <div className="mcm-cw-footer flex flex-row items-center justify-between gap-2">
                <Button
                  className="mcm-cw-btn mcm-cw-btn--cancel"
                  variant={'transparent'}
                  type="button"
                  onClick={() => setDrawerState(false)}
                >
                  Cancel
                </Button>
                <div className="mcm-cw-footer-actions flex flex-row items-center gap-2">
                  <Button
                    className="mcm-cw-btn mcm-cw-btn--back"
                    variant={'outline'}
                    type="button"
                    onClick={handlePrev}
                    disabled={activeTab === TABS_ORDER[0]}
                  >
                    Prev
                  </Button>
                  {activeTab !== LAST_TAB && (
                    <Button
                      className="mcm-cw-btn mcm-cw-btn--next"
                      variant={'outline'}
                      type="button"
                      onClick={handleNext}
                    >
                      Next
                    </Button>
                  )}
                  {activeTab === LAST_TAB && !isEditMode ? (
                    <Button
                      className="mcm-cw-btn"
                      variant={'outline'}
                      type="button"
                      disabled={isSavingTemplate || isPendingAddCampaign}
                      onClick={onSaveTemplate}
                    >
                      {isSavingTemplate ? 'Saving…' : 'Save as template'}
                    </Button>
                  ) : null}
                  {activeTab === LAST_TAB && (
                    <Button
                      className="mcm-cw-btn mcm-cw-btn--save"
                      variant={'primary'}
                      type="submit"
                      disabled={isPendingAddCampaign}
                    >
                      {/* "Launch" promised a campaign that starts dialling and
                          delivered a saved campaign on a page whose only
                          primary button is "Start campaign". Say what the
                          button does. */}
                      {isPendingAddCampaign ? 'Saving...' : isEditMode ? 'Save changes' : 'Save as scheduled'}
                    </Button>
                  )}
                </div>
              </div>
            </form>
          </FormProvider>
        </div>
      </Spin>
      {modalState && (
        <DispositionModal modalState={modalState} setModalState={() => setModalState(false)} />
      )}
    </>
  );
};

export default AddEditCampaign;
