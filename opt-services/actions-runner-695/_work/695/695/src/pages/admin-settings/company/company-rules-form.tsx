/* The two company screens that share one form: Phone rules and Greetings.
 *
 * They edit different halves of the same record, so they cannot simply be two
 * independent pages. This component owns the form, the loading, the seeding and
 * the save; each page passes the tab it wants rendered.
 *
 * Since the owner's Company Rules prototype (12 Oct 2026) the two screens are
 * drawn by their own components (cra-phone-rules.tsx, cra-greetings.tsx) on the
 * same react-hook-form values, and saved by the header's one "Save settings"
 * (rules-kit/save-registry.tsx). The user-settings Templates screens still use
 * SettingPermission and GreetingNotification, untouched. What a save sends has
 * not changed: the same payload, through the same "who does this apply to"
 * question, to the same sections.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { yupResolver } from '@hookform/resolvers/yup';

import { useUser } from '@/hooks/use-user';
import { handleAlert } from '@/lib/utils';
import {
  COMPANY_DEFAULTS_QUERY_KEY,
  COMPANY_DEFAULT_TEMPLATE_NAME,
  fetchCompanyDefaults,
  saveCompanyDefaults,
} from '@/lib/company-defaults';
import { buildTemplatePayload, hydrateTemplateForm } from '@/lib/user-settings-template-form';
import { companySaveGate } from '@/lib/company-settings-save';
import { phoneRuleSaveScope } from '@/lib/company-phone-rules';

import {
  ADD_TEMPLATE_INITIAL,
  settingsInitialState,
  TAB_CONSTANT,
} from '@/pages/admin-settings/templates/user-settings/add-edit-user-settings/constants';
import { UPSERT_TEMPLATE_SCHEMA } from '@/pages/admin-settings/templates/user-settings/add-edit-user-settings/schema';

import ApplyScopeDialog from '@/components/mcm/apply-scope-dialog';
import {
  buildApplyScopeRequests,
  runIdFor,
  scopableFields,
  type ApplyScope,
  type ScopePlan,
} from '@/lib/company-apply-scope';
import { probeApplyScope, runApplyScopePlan } from '@/lib/apply-scope-api';
import { useUsersDirectory } from '@/hooks/use-users-directory';

import { CrBanner, CrSkeleton, sameValue, useSaveUnit } from './rules-kit';
import CraPhoneRules, { phoneRulesChanges, phoneRulesInvalid } from './cra-phone-rules';
import CraGreetings, { greetingsChanges, greetingsInvalid } from './cra-greetings';
import './cra-calls.css';

/* A deep copy that keeps `undefined`, so a discard puts back exactly what was loaded. */
const snapshot = <T,>(value: T): T =>
  typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value));

/* The part of the payload one tab saves: the keys its `only:` list names. */
const savedPart = (values: any, isRules: boolean) => {
  const payload = buildTemplatePayload({
    name: COMPANY_DEFAULT_TEMPLATE_NAME,
    settings: values?.settings ?? {},
    greetings: values?.greetings ?? {},
  });
  if (!isRules) return payload.greetings;
  const out: Record<string, unknown> = {};
  phoneRuleSaveScope('rules').forEach((key) => {
    out[key] = (payload.settings as Record<string, unknown>)[key];
  });
  return out;
};

const CompanyRulesForm = ({ tab }: { tab: string }) => {
  const queryClient: any = useQueryClient();
  const { user } = useUser();
  const [schemaContext, setSchemaContext] = useState<any>(null);
  const isRules = tab === TAB_CONSTANT.SETTING_PERMISSIONS;

  const formInstance = useForm<any>({
    defaultValues: ADD_TEMPLATE_INITIAL,
    resolver: yupResolver(UPSERT_TEMPLATE_SCHEMA[tab]),
    mode: 'onChange',
    context: { activeTab: tab, schemaContext },
  });
  const { setValue, watch, getValues, reset, trigger } = formInstance;

  useEffect(() => {
    const subscription = watch((value) => setSchemaContext(value));
    return () => subscription.unsubscribe();
  }, [watch]);

  const {
    data: companyDefaults,
    isLoading,
    isError,
    dataUpdatedAt,
  } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
  });

  /* Whether the company level has ever been set. `isLoading` is checked
     separately so the "not set up yet" panel cannot flash before the answer
     arrives and tell the admin something untrue. */
  const hasCompanyDefaults = !!companyDefaults?.uuid;

  /* WHO DOES THIS APPLY TO. Asked on every save that changes a rule, with a
     live count and only the answers the server can actually run. */
  const [scopeOpen, setScopeOpen] = useState(false);
  const [endpointPresent, setEndpointPresent] = useState(false);
  const { users: directoryUsers = [], ensureUsersDirectory } = useUsersDirectory();
  useEffect(() => {
    let live = true;
    probeApplyScope().then((present) => {
      if (live) setEndpointPresent(present);
    });
    return () => {
      live = false;
    };
  }, []);

  /* What was loaded, as the form holds it. Dirty is measured against this,
     not react-hook-form's isDirty, which the hydrating setValue calls make
     meaningless. `loadKey` tells the screens below to re-read their own
     view state (which hours mode is showing) after a load or a discard. */
  const [baseline, setBaseline] = useState<any>(null);
  const [loadKey, setLoadKey] = useState(0);

  /* One pass per load: fill the form, pin the hidden name, seed the regional
     block for a company that has never saved, and take the snapshot. Keyed on
     the query's own timestamp so a re-render can never re-seed over edits. */
  useEffect(() => {
    if (isLoading) return;
    if (companyDefaults) hydrateTemplateForm(setValue, companyDefaults, settingsInitialState);
    /* The company record has no user-facing name, but the shared template
       schema still requires one. Pinned on every load so it can never block. */
    setValue('name', COMPANY_DEFAULT_TEMPLATE_NAME);
    /* Before the company level exists there is nothing to load, so the
       regional block is seeded from the admin's own account. Leaving it blank
       would save a record with no timezone, which reads as "never completed"
       on the way back in and would be discarded. */
    if (!companyDefaults?.uuid && user?.settings?.operational_hours?.regional) {
      setValue('settings.operational_hours.regional', user.settings.operational_hours.regional);
    }
    setBaseline(snapshot(getValues()));
    setLoadKey((k) => k + 1);
  }, [isLoading, dataUpdatedAt]);

  const { mutateAsync: saveDefaults, isPending } = useMutation({
    mutationFn: saveCompanyDefaults,
    onSuccess: (response: any) => {
      handleAlert({
        text: response?.data?.data?.message || 'Company phone preferences saved.',
        type: 'success',
      });
      queryClient.invalidateQueries({ queryKey: COMPANY_DEFAULTS_QUERY_KEY });
    },
  });

  /* Saving is refused while the record is still loading or - the one that
     loses data - failed to load. With the read failed this form holds
     ADD_TEMPLATE_INITIAL, so a save would write the built-in defaults over the
     company's opening hours, recording rule and greetings. */
  const blockedReason = companySaveGate({ loading: isLoading, loadFailed: isError, saving: false })
    .reason;

  /* The rules this save actually changes, from the feature table. An empty
     list means nothing governed moved, so there is nobody to ask about. */
  const changingFields = () => scopableFields(getValues()?.settings, 'company');

  /* The save itself: exactly the request the old Save button sent. Each tab
     replaces only the keys it edits; the other tab's keys, and every other
     company screen's, are re-read at save time (see phoneRuleSaveScope). */
  const runSave = async (afterSave?: () => void): Promise<boolean> => {
    const { settings = {}, greetings = {} } = getValues();
    const payload = buildTemplatePayload({
      name: COMPANY_DEFAULT_TEMPLATE_NAME,
      settings,
      greetings,
      uuid: companyDefaults?.uuid,
    });
    try {
      await saveDefaults({
        uuid: companyDefaults?.uuid,
        settings: payload.settings,
        greetings: payload.greetings,
        only: phoneRuleSaveScope(isRules ? 'rules' : 'greetings'),
      });
    } catch {
      return false;
    }
    /* The header settles at once; the refetch replaces this snapshot when it lands. */
    setBaseline(snapshot(getValues()));
    afterSave?.();
    return true;
  };

  /* The header's Save waits on the scope question. Resolved by its Save
     (after the request) or its Cancel / close (false: nothing was sent). */
  const pendingScope = useRef<((ok: boolean) => void) | null>(null);
  const confirming = useRef(false);

  const setScopeDialogOpen = (open: boolean) => {
    setScopeOpen(open);
    if (!open && !confirming.current && pendingScope.current) {
      pendingScope.current(false);
      pendingScope.current = null;
    }
  };

  /* Saved FIRST, then the plan is run. The plan for "only new people" was
     built from the settings as they were BEFORE this save, which is what
     pinning somebody where they are means, so the order is safe either way -
     but a run that wrote to people and then failed to save the rule would be
     the worst of the three outcomes. */
  const onScopeConfirm = (_scope: ApplyScope, plan: ScopePlan) => {
    confirming.current = true;
    setScopeOpen(false);
    void runSave(() => {
      if (plan.nothingToWrite || !endpointPresent) return;
      /* R-5: one request per rule, and each names its rule rather than
         carrying a value. */
      void runApplyScopePlan(buildApplyScopeRequests(plan, runIdFor(plan))).then((result) => {
        handleAlert({ text: result.message, type: result.ok ? 'success' : 'error' });
      });
    }).then((ok) => {
      pendingScope.current?.(ok);
      pendingScope.current = null;
      confirming.current = false;
    });
  };

  const save = async (): Promise<boolean> => {
    if (blockedReason) {
      handleAlert({ text: blockedReason, type: 'error' });
      return false;
    }
    /* The same schema the old form submitted through. */
    const valid = await trigger();
    if (!valid) {
      handleAlert({ text: 'Check the settings marked in red, then save again.', type: 'error' });
      return false;
    }
    if (isRules && changingFields().length > 0) {
      ensureUsersDirectory?.();
      return new Promise<boolean>((resolve) => {
        pendingScope.current = resolve;
        setScopeOpen(true);
      });
    }
    return runSave();
  };

  const discard = useCallback(() => {
    if (!baseline) return;
    reset(snapshot(baseline));
    setLoadKey((k) => k + 1);
  }, [baseline, reset]);

  /* Read on every render, not memoised: react-hook-form changes nested values
     in place, so an object from watch() can keep its identity across edits. */
  const values = watch();
  const savedNow = savedPart(values, isRules);
  const savedBefore = useMemo(() => (baseline ? savedPart(baseline, isRules) : null), [baseline, isRules]);
  const dirty = !!baseline && !sameValue(savedNow, savedBefore);

  const invalid = isRules ? phoneRulesInvalid(values) : greetingsInvalid(values);

  useSaveUnit({
    id: isRules ? 'phone-rules' : 'greetings',
    label: isRules ? 'Phone rules' : 'Greetings',
    anchor: isRules ? 'location' : 'greeting-welcome',
    dirty,
    saving: isPending,
    blockedReason,
    invalid: dirty ? invalid : null,
    save,
    discard,
    changes: () =>
      baseline
        ? isRules
          ? phoneRulesChanges(baseline, getValues())
          : greetingsChanges(baseline, getValues())
        : [],
  });

  if (isLoading) return <CrSkeleton lines={8} />;

  return (
    <div className="cr-stack">
      {isError ? (
        <CrBanner tone="danger" title="Could not load your saved settings">
          Saving is off so the built-in defaults cannot replace them. Reload the page.
        </CrBanner>
      ) : null}

      {!isError && !hasCompanyDefaults ? (
        <CrBanner tone="warn" title="Not set up yet">
          Choose your settings below and save.
        </CrBanner>
      ) : null}

      <FormProvider {...formInstance}>
        {isRules ? (
          <CraPhoneRules
            data={companyDefaults}
            loadKey={loadKey}
            fallbackExtension={user?.user_info?.extension}
          />
        ) : (
          <CraGreetings />
        )}
      </FormProvider>

      {/* Asked on every save that moves a governed rule, at both levels. The
          counts and the plan are computed in `company-apply-scope.ts`, which is
          pure and tested; nothing is decided here. */}
      {isRules ? (
        <ApplyScopeDialog
          open={scopeOpen}
          setOpen={setScopeDialogOpen}
          level="company"
          companySettings={values?.settings}
          previousCompanySettings={companyDefaults?.settings}
          people={directoryUsers}
          fields={changingFields()}
          endpointPresent={endpointPresent}
          saving={isPending}
          onConfirm={onScopeConfirm}
        />
      ) : null}
    </div>
  );
};

export default CompanyRulesForm;
