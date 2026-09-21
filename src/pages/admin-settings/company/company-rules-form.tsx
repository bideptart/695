/* The two company screens that share one form: Phone rules and Greetings.
 *
 * They edit different halves of the same record and save through one button, so
 * they cannot simply be two independent pages. This component owns the form, the
 * loading, the seeding and the save; each page passes the tab it wants rendered.
 *
 * Splitting them into separate routes was the point of the URL work, but the
 * form has to stay shared or the two halves would fight over one record.
 */

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FormProvider, useForm } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { yupResolver } from '@hookform/resolvers/yup';

import { AudioLines, SlidersHorizontal } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { SectionHeading } from './section-heading';
import { SectionActions } from './section-actions';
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
import { summariseInstructions } from '@/lib/policy-instruction';
import {
  PHONE_RULE_CONTRACTS,
  PHONE_RULE_SECTIONS,
  enforcementLabel,
  phoneRuleSaveScope,
} from '@/lib/company-phone-rules';

import SettingPermission from '@/pages/admin-settings/templates/user-settings/add-edit-user-settings/settings';
import GreetingNotification from '@/pages/admin-settings/templates/user-settings/add-edit-user-settings/greetings';
import {
  ADD_TEMPLATE_INITIAL,
  settingsInitialState,
  TAB_CONSTANT,
} from '@/pages/admin-settings/templates/user-settings/add-edit-user-settings/constants';
import { UPSERT_TEMPLATE_SCHEMA } from '@/pages/admin-settings/templates/user-settings/add-edit-user-settings/schema';

/* The column every company settings section uses — see .cs-section in
   mcm-page.css. These two screens come from the shared user-settings templates,
   which default to scrolling inside a box of their own; this hands them the
   same shape the rest of the area has. */
const SECTION_COLUMN = 'user-settings-template-settings cs-section flex w-full flex-col gap-4';

import ApplyScopeDialog from '@/components/mcm/apply-scope-dialog';
import { buildApplyScopeRequest, runIdFor, scopableFields, type ApplyScope, type ScopePlan } from '@/lib/company-apply-scope';
import { probeApplyScope, runApplyScope } from '@/lib/apply-scope-api';
import { useUsersDirectory } from '@/hooks/use-users-directory';

const CompanyRulesForm = ({ tab }: { tab: string }) => {
  const queryClient: any = useQueryClient();
  const { user } = useUser();
  const [schemaContext, setSchemaContext] = useState<any>(null);

  const formInstance = useForm<any>({
    defaultValues: ADD_TEMPLATE_INITIAL,
    resolver: yupResolver(UPSERT_TEMPLATE_SCHEMA[tab]),
    mode: 'onChange',
    context: { activeTab: tab, schemaContext },
  });
  const { setValue, watch, handleSubmit } = formInstance;

  useEffect(() => {
    const subscription = watch((value) => setSchemaContext(value));
    return () => subscription.unsubscribe();
  }, [watch]);

  const {
    data: companyDefaults,
    isLoading,
    isError,
  } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
  });

  /* Whether the company level has ever been set. `isLoading` is checked
     separately so the "not set up yet" panel cannot flash before the answer
     arrives and tell the admin something untrue. */
  const hasCompanyDefaults = !!companyDefaults?.uuid;

  /* WHO DOES THIS APPLY TO. The pack says this is already built; the audit
     proved it is not live and not in main. Asked here, on every save that
     changes a rule, with a live count and only the answers the server can
     actually run. */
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

  useEffect(() => {
    if (!companyDefaults) return;
    hydrateTemplateForm(setValue, companyDefaults, settingsInitialState);
  }, [companyDefaults, setValue]);

  /* The company record has no user-facing name (the field is hidden on this
     screen), but the shared template schema still requires one. Pin it on every
     load — including after hydrate — so a blank name can never block Save. */
  useEffect(() => {
    setValue('name', COMPANY_DEFAULT_TEMPLATE_NAME);
  }, [setValue, companyDefaults, tab]);

  /* Before the company level exists there is nothing to load, so the regional
     block is seeded from the admin's own account. It is the only place a sensible
     country and timezone is already known, and leaving those blank would save a
     record with no timezone — which reads as "never completed" on the way back
     in and would be discarded. */
  useEffect(() => {
    if (isLoading || hasCompanyDefaults) return;
    if (user?.settings?.operational_hours?.regional) {
      setValue('settings.operational_hours.regional', user.settings.operational_hours.regional);
    }
  }, [isLoading, hasCompanyDefaults, user, setValue]);

  const { mutate: mutateSave, isPending } = useMutation({
    mutationFn: saveCompanyDefaults,
    onSuccess: (response: any) => {
      handleAlert({
        text: response?.data?.data?.message || 'Company phone preferences saved.',
        type: 'success',
      });
      queryClient.invalidateQueries({ queryKey: COMPANY_DEFAULTS_QUERY_KEY });
    },
  });

  /* Saving is refused while the record is still loading, already saving, or -
     the one that loses data - failed to load. The banner below has always said
     "anything saved now would replace them" and then left the button live,
     which put the whole risk on whoever read it. With the read failed this
     form holds ADD_TEMPLATE_INITIAL, so one click writes the built-in defaults
     over the company's opening hours, recording rule and greetings. */
  const gate = companySaveGate({ loading: isLoading, loadFailed: isError, saving: isPending });

  const isRules = tab === TAB_CONSTANT.SETTING_PERMISSIONS;

  /* These two screens are the only ones in the area that never named
     themselves: the tab strip said Phone rules or Greetings and the panel below
     it started straight in on the settings, so on arrival the page had no title
     at all while its seven neighbours did. One component renders both tabs, so
     the heading comes from which one is open. */
  const heading = isRules
    ? {
        icon: <SlidersHorizontal className="h-[18px] w-[18px]" />,
        title: 'Phone rules',
        description:
          'What everybody at your company starts with — where the company works, when it is open, and what a caller hears.',
      }
    : {
        icon: <AudioLines className="h-[18px] w-[18px]" />,
        title: 'Greetings',
        description:
          'The recordings a caller hears: the welcome message, hold music, the voicemail greeting and the ringback tone.',
      };

  /* The rules this save actually changes, from the feature table. An empty
     list means nothing governed moved, so there is nobody to ask about. */
  const changingFields = () => scopableFields(watch()?.settings, 'company');

  const onSubmit = () => {
    if (!gate.canSave) {
      handleAlert({ text: gate.reason as string, type: 'error' });
      return;
    }
    if (isRules && changingFields().length > 0) {
      ensureUsersDirectory?.();
      setScopeOpen(true);
      return;
    }
    saveRules();
  };

  const saveRules = (afterSave?: () => void) => {
    const { settings = {}, greetings = {} } = watch();
    const payload = buildTemplatePayload({
      name: COMPANY_DEFAULT_TEMPLATE_NAME,
      settings,
      greetings,
      uuid: companyDefaults?.uuid,
    });
    mutateSave({
      uuid: companyDefaults?.uuid,
      settings: payload.settings,
      greetings: payload.greetings,
      /* Each tab replaces only the keys it edits. The other tab's keys, and every
         other company screen's, are re-read at save time rather than written
         back from this form's possibly stale copy.

         The list used to be written out here by hand, beside a Greetings list
         written out by hand somewhere else. Two hand-written lists over one
         record is how one tab comes to overwrite the other: add a section to one
         and forget the other, and whichever saves second wins. They come from
         one function now, and a test asserts the two are disjoint and that
         neither reaches company_policies, company_calling_permissions or any
         other company screen's keys. */
      only: phoneRuleSaveScope(isRules ? 'rules' : 'greetings'),
    }, afterSave ? { onSuccess: () => afterSave() } : undefined);
  };

  /* Saved FIRST, then the plan is run. The plan for "only new people" was built
     from the settings as they were BEFORE this save, which is what pinning
     somebody where they are means, so the order is safe either way — but a run
     that wrote to people and then failed to save the rule would be the worst of
     the three outcomes. */
  const onScopeConfirm = (scope: ApplyScope, plan: ScopePlan) => {
    setScopeOpen(false);
    saveRules(() => {
      if (plan.nothingToWrite || !endpointPresent) return;
      void runApplyScope(buildApplyScopeRequest(plan, runIdFor(plan))).then((result) => {
        handleAlert({ text: result.message, type: result.ok ? 'success' : 'error' });
      });
    });
    void scope;
  };

  /* Handed to the screen below rather than rendered here, so it sits inside that
     screen's own scrolling box. Rendered here it would be a sibling of that box
     and would hold its place while the settings moved under it, looking pinned.

     It closes the form: the note about how these settings work, then the button.
     The note reads better at the end — by the time somebody has been through the
     switches, "this is what happens when you save" is the next thing they want,
     where at the top it was a wall to get past first. */
  /* What this form is about to instruct, read back before Save.
   *
   * Read from `watch('settings')` rather than from the saved record, so it
   * tracks the switches as they are moved. `summariseInstructions` names only
   * the combinations that do something other than what they sound like, so this
   * banner is absent on a well-formed record and worth reading when it appears. */
  const instructionSummary = isRules ? summariseInstructions(watch('settings')) : null;

  const footer = (
    <div className="flex flex-col gap-3">
      {/* THE SENTENCE THAT WAS WRONG.
        *
        * This paragraph described a single "Let people change this themselves"
        * switch, which was replaced by two — "Give this to everyone" (apply) and
        * "Lock it" (locked) — and it asserted the opposite of what the platform
        * does. "Leave it off and the company setting stands for everyone" is
        * exactly backwards: with `apply` off the company value is copied onto
        * NOBODY, and with `locked` on everybody is frozen where they stand.
        *
        * On 181 that is the difference between recording 4,166 people and
        * recording 4. The three instructions are now named separately, in the
        * order an admin has to satisfy them. */}
      {isRules && (
        <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-3 text-xs text-gray-700">
          <p className="font-semibold text-gray-900 mb-1">How these settings are used</p>
          <p className="mb-1">
            Each setting has <strong>two</strong> switches, and they do different jobs.{' '}
            <strong>Give this to everyone</strong> copies your company's choice onto people.{' '}
            <strong>Lock it</strong> stops people changing it on their own phone.
          </p>
          <p className="mb-1">
            <strong>Locking on its own does not switch anything on.</strong> It freezes whatever
            each person already has. To make a setting apply to everybody with no exceptions, turn
            on <em>both</em> switches.
          </p>
          <p className="text-gray-600">
            Saving here does not rewrite phones that are already set up.
          </p>

          {/* WHICH OF THESE THE PHONE SYSTEM ITSELF ACTS ON.
              The five settings on this page look alike and are not alike. Three
              are read by the call switch; two are read when a call is processed
              afterwards, by a different service. An admin turning on AI call
              monitoring and then listening for it on the switch would be waiting
              for something that was never going to happen there. The list is
              generated from the contracts in src/lib/company-phone-rules.ts, each
              of which names the exact code the claim was read from, so this note
              cannot quietly drift away from the truth. */}
          <div className="mt-2 border-t border-blue-200 pt-2">
            <p className="font-semibold text-gray-900 mb-1">What acts on each one</p>
            <ul className="space-y-0.5">
              {PHONE_RULE_SECTIONS.map((section) => (
                <li key={section} className="text-gray-700">
                  <strong>{PHONE_RULE_CONTRACTS[section].label}</strong> — {enforcementLabel(section)}
                  {PHONE_RULE_CONTRACTS[section].dependsOn.length ? (
                    <>
                      {' '}It does nothing while{' '}
                      {PHONE_RULE_CONTRACTS[
                        PHONE_RULE_CONTRACTS[section].dependsOn[0]
                      ].label.toLowerCase()}{' '}
                      is off, whatever you set here.
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* The one line worth stopping for, when there is one. */}
      {instructionSummary?.headline && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <p className="font-semibold mb-1">Check this before you save</p>
          <p>{instructionSummary.headline}</p>
        </div>
      )}

      {/* Just the button, with nothing drawn around it. `cs-save` because the
          `.mcm-page button` reset overrides the variant's white text — see the
          save row in mcm-page.css. */}
      <div className="cs-saverow">
        <SectionActions>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            className="cs-save"
            disabled={gate.disabled}
            title={gate.reason ?? undefined}
          >
            {isPending ? 'Saving...' : hasCompanyDefaults ? 'Save settings' : 'Create defaults'}
          </Button>
        </SectionActions>
      </div>
    </div>
  );

  /* The column is sized by its content, not by whatever height is left over.
     With `flex-1 min-h-0` it handed the form a fixed slice of the viewport to
     fit into, and the form paints the panel — so the white stopped partway down
     and the rest of the page carried on over bare ground. */
  return (
    <div className="flex w-full flex-col">
      {isError && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 mb-3">
          Company preferences could not be loaded, so what is on screen are the built-in defaults
          rather than your saved values. Saving is switched off until they load. Nothing has been
          changed or lost - reload the page.
        </div>
      )}

      {!isLoading && !hasCompanyDefaults && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-gray-700 mb-3">
          <p className="font-semibold text-gray-900 mb-1">Not set up yet</p>
          <p>Nothing has been set for your company yet. Choose what you want below and save.</p>
        </div>
      )}

      {/* The country list is enforced by the switch (Company > Calling) but that
          section was taken off the Company menu at a customer's request, twice,
          so it had become unreachable from the product - the only way in was a
          typed URL (14 Sep 2026). A link here keeps the menu as the customer
          asked and still gives an admin a way to the page. Rules tab only:
          greetings have nothing to do with it. */}
      {isRules && (
        <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs text-gray-700 mb-3">
          <span className="font-semibold text-gray-900">Calling other countries</span> — which
          countries your team may phone — is set on its own page, and the call switch enforces it.{' '}
          <Link to="/admin-settings/company/calling" className="font-medium text-primary underline">
            Open Calling
          </Link>
        </div>
      )}

      <FormProvider {...formInstance}>
        <form
          id="company-phone-rules-form"
          onSubmit={handleSubmit(onSubmit)}
          className="mcm-page mcm-userform user-settings-template-form cs-section-form flex w-full flex-col"
        >
          {isRules ? (
            <SettingPermission
              data={companyDefaults}
              company_info={user?.company_info}
              intro={<SectionHeading {...heading} />}
              footer={footer}
              containerClass={SECTION_COLUMN}
              hideName
            />
          ) : (
            <GreetingNotification
              company_info={user?.company_info}
              intro={<SectionHeading {...heading} />}
              footer={footer}
              containerClass={`user-settings-template-greetings ${SECTION_COLUMN}`}
            />
          )}
        </form>
      </FormProvider>

      {/* Asked on every save that moves a governed rule, at both levels. The
          counts and the plan are computed in `company-apply-scope.ts`, which is
          pure and tested; nothing is decided here. */}
      <ApplyScopeDialog
        open={scopeOpen}
        setOpen={setScopeOpen}
        level="company"
        companySettings={watch()?.settings}
        previousCompanySettings={companyDefaults?.settings}
        people={directoryUsers}
        fields={changingFields()}
        endpointPresent={endpointPresent}
        saving={isPending}
        onConfirm={onScopeConfirm}
      />
    </div>
  );
};

export default CompanyRulesForm;
