import { RequiredFieldsProvider } from '@/components/ui/required-fields';
// import Breadcrumb from '@/components/custom/breadcrumb';
import CommonSettingPermission from '@/components/common-settings';
import { Button } from '@/components/ui/button';
import { POLICY_FIELDS, useCompanyPolicy, type PolicyField } from '@/lib/company-policy';
import { getHolidaysFormVal, handleAlert } from '@/lib/utils';
import { invalidateGlobalUsersDirectory } from '@/lib/invalidate-global-users-directory';
import { FORWARDING_TAB_CONSTANT, settingsInitialState } from '@/pages/admin-settings/constants';
import { upsertUserSettingsSchema } from '@/pages/admin-settings/people/update-forwarding/schema';
import { updateUserSettings } from '@/services/api';
import { buildPreferencesPayload, parseSettings } from './preferences-payload';
import { VoicemailPinSettings } from './voicemail-pin-settings';
import {
  accountLoadState,
  accountSaveGate,
  buildAccountColumnSave,
} from '@/lib/account-record-save';
import { SaveBlockedNote } from '@/components/mcm/save-blocked-note';
import { ChangedElsewhereNote } from '@/components/mcm/changed-elsewhere-note';
import { useRebasedSave } from '@/hooks/use-rebased-save';
import { useUserDetails, invalidateUserDetails } from '@/hooks/use-user-details';
import { yupResolver } from '@hookform/resolvers/yup';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FC, useEffect, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { COMPANY_RULES_PATH } from '@/pages/admin-settings/company/company-sections';
import {
  DIRECT_CALLS_ONLY_WORDING,
  LiveNote,
  NOT_APPLIED_WORDING,
  NotAppliedNote,
} from '../not-applied-note';

interface GeneralProps {
  heading?: string;
}

/* Named for what the sidebar calls it. "General" was the old tab name and no
   longer matches the menu item that opens this page. */
export const General: FC<GeneralProps> = ({ heading = 'Preferences' }) => {
  // const breadcrumbData = [{ label: 'Settings' }, { label: 'General' }];
  const queryClient: any = useQueryClient();
  const [schemaContext, setSchemaContext] = useState<any>(null);

  /* The same company rule the editor below reads, read once more here so the
     validation agrees with what is on screen. A setting the company has locked is
     greyed out, so requiring a value in it would leave this form permanently
     unsubmittable with an error pointing at a control the person cannot open.
     The query is shared with the editor, so this costs no extra request. */
  const companyPolicy = useCompanyPolicy({ enabled: true });
  const lockedFields = (Object.keys(POLICY_FIELDS) as PolicyField[]).filter(
    (field) => !companyPolicy.allows(field),
  );

  const methods = useForm({
    mode: 'all',
    defaultValues: { settings: settingsInitialState },
    resolver: yupResolver(upsertUserSettingsSchema[FORWARDING_TAB_CONSTANT.SETTING_PERMISSIONS]),
    context: {
      activeTab: FORWARDING_TAB_CONSTANT.SETTING_PERMISSIONS,
      schemaContext,
      lockedFields,
    },
  });

  const { handleSubmit, setValue, watch } = methods;

  useEffect(() => {
    const subscription = watch((value) => {
      setSchemaContext(value);
    });
    return () => subscription.unsubscribe();
  }, [watch]);

  /* The whole query, not just `data`. This page replaces the person's entire
     `settings` column, so a read that failed must stop the save rather than let
     the form's defaults be written over real values — including the voicemail
     PIN, which buildPreferencesPayload preserves by reading the stored record
     and therefore cannot preserve when the stored record never arrived. */
  const userDetailsQuery = useUserDetails();
  const { data: userInfoData } = userDetailsQuery;
  const { loadFailed } = accountLoadState(userDetailsQuery);

  const currentVoicemailPin = String(
    parseSettings(userInfoData?.settings)?.voicemail_pin?.value || '',
  ).trim();
  const voicemailPinConfigured =
    /^\d+$/.test(currentVoicemailPin) &&
    currentVoicemailPin.length >= companyPolicy.voicemailPinMinimum &&
    currentVoicemailPin.length <= 10;

  const [dismissedNote, setDismissedNote] = useState(false);

  /* MA-5. This screen's eight keys share the `settings` column with six more,
     including `international_calling` — the one per-person key the switch
     reads — and this page's own voicemail PIN, which the button below writes
     separately. Both of those moved under an open Preferences tab and were put
     back by the next Save. The record is re-read here, and only the keys the
     person actually EDITED are taken from the form; owning a key is not the
     same as having changed it. See lib/account-concurrency.ts. */
  const {
    save: saveSettings,
    saving: PendingGeneralSettings,
    changedElsewhere,
  } = useRebasedSave({
    page: 'preferences',
    loaded: userInfoData,
    send: updateUserSettings,
    buildBody: (value, version) => ({
      key: 'settings',
      value,
      ...(version ? { if_updated_at: version } : {}),
    }),
    onSaved: () => {
      setDismissedNote(false);
      invalidateGlobalUsersDirectory(queryClient);
      handleAlert({ text: 'Preferences saved.', type: 'success' });
    },
    onRefused: (reason) => handleAlert({ text: reason, type: 'error' }),
    queryClient,
  });

  /* The PIN writes the same column and needs the same re-read. No `onRefused`:
     this control shows its refusal inside its own form and the component awaits
     it, so the hook rejects rather than raising a toast — swallowing it here
     would leave the field looking as though the PIN had been taken. */
  const { save: savePinColumn } = useRebasedSave({
    page: 'preferences',
    loaded: userInfoData,
    send: updateUserSettings,
    buildBody: (value, version) => ({
      key: 'settings',
      value,
      ...(version ? { if_updated_at: version } : {}),
    }),
    onSaved: () => {
      invalidateGlobalUsersDirectory(queryClient);
    },
    queryClient,
  });

  const { mutateAsync: saveVoicemailPin, isPending: savingVoicemailPin } = useMutation({
    mutationFn: async (pin: string) => {
      /* Setting a PIN rewrites the whole `settings` column, so it is gated
         exactly like the main save. Without this, the one action on the page a
         person takes when something is wrong would be the one that wipes the
         rest of their settings. */
      const storedSettings = parseSettings(userInfoData?.settings);
      const proposed = {
        ...storedSettings,
        voicemail_pin: {
          ...parseSettings(storedSettings?.voicemail_pin),
          value: pin,
        },
      };
      const built = buildAccountColumnSave({
        loaded: userInfoData,
        loadFailed,
        column: 'settings',
        value: proposed,
      });
      if (!built.ok) throw new Error(built.reason);
      await savePinColumn(proposed);
    },
    onSuccess: () => {
      handleAlert({ text: 'Voicemail PIN updated.', type: 'success' });
      invalidateUserDetails(queryClient);
    },
  });

  /* Four words for one button: loading, load failed, already saving, or go.
     The company rule is folded in as a second "still loading", because saving
     before it arrives could write a value the company does not allow. */
  const gate = accountSaveGate(userDetailsQuery, { saving: PendingGeneralSettings });

  const onSubmit = () => {
    /* The save endpoint replaces the whole `settings` column, so the body is
       built from the stored record with the form's keys laid over it — see
       preferences-payload.ts, where that rule is tested. And it is only built
       at all when that stored record really arrived: laying the form over an
       empty record is how a person's voicemail PIN and international-calling
       rule get written away. */
    const proposed = buildPreferencesPayload(
      parseSettings(userInfoData?.settings),
      watch('settings'),
    );
    const built = buildAccountColumnSave({
      loaded: userInfoData,
      loadFailed,
      column: 'settings',
      value: proposed,
    });
    if (!built.ok) {
      handleAlert({ text: built.reason, type: 'error' });
      return;
    }
    /* The payload builder still runs, unchanged and still tested — it knows
       this form's eight keys and how to shape them. What changed is where the
       OTHER six come from: the fresh record, not the one this tab loaded. */
    void saveSettings(proposed);
  };

  useEffect(() => {
    if (userInfoData) {
      const settingInfo: any = parseSettings(userInfoData?.settings);
      setValue(
        'settings.operational_hours.regional.timezone',
        settingInfo?.operational_hours?.regional?.timezone || {},
      );
      setValue(
        'settings.operational_hours.regional.country_code',
        settingInfo?.operational_hours?.regional?.country_code || {},
      );
      setValue(
        'settings.operational_hours.regional.time_format',
        settingInfo?.operational_hours?.regional?.time_format || 12,
      );
      setValue(
        'settings.operational_hours.regional.country',
        settingInfo?.operational_hours?.regional?.country || {},
      );
      setValue('settings.recording', settingInfo?.recording || {});

      setValue('settings.operational_hours.type', settingInfo?.operational_hours?.type || '');
      setValue('settings.operational_hours.value', settingInfo?.operational_hours?.value || {});

      const holidays =
        settingInfo?.operational_hours?.holidays && settingInfo?.operational_hours?.holidays?.length
          ? getHolidaysFormVal(settingInfo?.operational_hours?.holidays)
          : [];

      setValue('settings.operational_hours.holidays', holidays);

      setValue('settings.operational_hours.closed_hour_action', {
        type: {
          label: settingInfo?.operational_hours?.closed_hour_action?.type_label || '',
          value: settingInfo?.operational_hours?.closed_hour_action?.type || '',
        },
        value: {
          label: settingInfo?.operational_hours?.closed_hour_action?.value_label || '',
          value: settingInfo?.operational_hours?.closed_hour_action?.value || '',
        },
        enabled: settingInfo?.operational_hours?.closed_hour_action?.enabled,
        personal: settingInfo?.operational_hours?.closed_hour_action?.personal,
      });

      setValue('settings.role', settingInfo?.role || { label: '', value: '' });
      setValue('settings.group', settingInfo?.group || { label: '', value: '' });

      /* The secret is never hydrated into a rendered form control. Its empty
         placeholder is preserved safely by buildPreferencesPayload. */
      setValue('settings.voicemail_pin.value', '');
      setValue('settings.voicemail_pin.users', settingInfo?.voicemail_pin?.users || []);
      setValue(
        'settings.voicemail_pin.voicemail_to_text',
        settingInfo?.voicemail_pin?.voicemail_to_text || 'NO',
      );

      setValue('settings.display_number.incoming', settingInfo?.display_number?.incoming || {});
      setValue('settings.display_number.masking', settingInfo?.display_number?.masking || {});
      setValue(
        'settings.display_number.show_number_if_blocked',
        settingInfo?.display_number?.show_number_if_blocked || 'NO',
      );
      setValue('settings.display_number.masking.type', {
        label: settingInfo?.display_number?.masking?.label || '',
        value: settingInfo?.display_number?.masking?.type || '',
      });
      setValue('settings.transcription', settingInfo?.transcription || false);
      setValue('settings.ai_call_monitoring', settingInfo?.ai_call_monitoring || false);
    }
  }, [userInfoData]);

  return (
    <>
      <section className="w-full h-full min-h-0 flex flex-col overflow-hidden bg-gray-200/15">
        {/* <Breadcrumb breadcrumbs={breadcrumbData} /> */}
        <div className="flex items-center justify-between p-3 border-b border-gray-200 min-h-[65px] bg-white">
          <div>
            <p className="text-gray-900 font-semibold text-lg">{heading}</p>
            <p className="text-gray-500 text-xs">
              Your own regional settings, business hours and call handling. Company-wide rules live
              under{' '}
              <Link to={COMPANY_RULES_PATH} className="font-medium text-primary hover:underline">
                Company → Company Rules
              </Link>
              .
            </p>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col p-3">
          <FormProvider {...methods}>
            <form
              onSubmit={handleSubmit(onSubmit)}
              className="flex h-full min-h-0 w-full flex-col gap-3"
            >
              <RequiredFieldsProvider
                schema={upsertUserSettingsSchema[FORWARDING_TAB_CONSTANT.SETTING_PERMISSIONS]}
              >
              <div className="min-h-0 flex-1 overflow-y-auto pr-1">
                {/* The cards below are a shared editor with no badge of its own
                    on a personal page, so the honest notes sit above them.
                    Since the switch patch of 3 Sep 2026 the person's own
                    Business Hours (with the closed-hours destination, else
                    voicemail) ARE read for a call dialled straight to their
                    extension. The person's Display Number is read too, for
                    the calls they make: the router's display_number_caller_id
                    takes the company's number when the company rule is
                    applied and locked, the person's (else the company's) when
                    it is applied but open, and the person's otherwise - so
                    the only time this page's choice is not used is when the
                    field is greyed out. Recording reads the person's own
                    preference on every call as of 20 Sep 2026, subject to a
                    company or office lock - the office-adoption condition that
                    used to stand here was removed from the switch that morning
                    and never applied to anybody, because no office has ever
                    saved a recording policy. Transcription and AI monitoring
                    personal copies remain deferred. */}
                <div className="mb-3 flex flex-col gap-2">
                  <SaveBlockedNote reason={gate.reason} show={loadFailed} />
                  <ChangedElsewhereNote
                    keys={dismissedNote ? [] : changedElsewhere}
                    onDismiss={() => setDismissedNote(true)}
                  />
                  <LiveNote title="Business Hours and Display Number: Active">
                    Your hours are followed for direct calls. {DIRECT_CALLS_ONLY_WORDING} The
                      display number you pick here is shown on calls you make, unless your company
                      has locked it — then the field is greyed out and the company's number is shown
                    instead.
                  </LiveNote>
                  {/* Rewritten 20 Sep 2026 against the running switch on 181.
                      It used to say a personal recording preference was only
                      read once an office had a recording policy. That was true
                      until this morning and is not true now: the person is read
                      FIRST (dialplan_service.py effective_recording_policy, the
                      MCM_POLICY_PERSON_FALLBACK change, running since 06:10
                      UTC), and no office anywhere has ever saved a recording
                      policy — site_policy_sections holds 0 rows across all 82
                      tenants, against a control of 111 sites and 4,185 people.
                      Under the old sentence, the gate threw the person away
                      unread on every call, so the screen described a path that
                      nobody could reach.
                      The last sentence stays, because it is still true: an
                      applied-and-locked company rule still outranks this
                      choice, and six real calls on 181 today resolved exactly
                      that way. */}
                  <div className="rounded-lg border border-gray-200 bg-white p-3 text-sm text-gray-600">
                    <strong className="text-gray-900">Recording: your choice, unless your company locks it</strong>
                    <p className="mt-1">
                      Your recording preference is read on your calls. Your company (or your office,
                      if it has its own rule) can lock this setting — then the field is greyed out
                      and the company's choice is used instead. Saving a preference here does not by
                      itself confirm that a call will be recorded.
                    </p>
                  </div>
                  <NotAppliedNote title={NOT_APPLIED_WORDING}>
                    Covers Transcription and AI Monitoring — set under{' '}
                    <Link to={COMPANY_RULES_PATH} className="font-semibold underline">
                      Company Rules
                    </Link>
                    .
                  </NotAppliedNote>
                </div>
                <div className="mb-3">
                  <VoicemailPinSettings
                    configured={voicemailPinConfigured}
                    minimumLength={companyPolicy.voicemailPinMinimum}
                    requirement={companyPolicy.voicemailPinRequirement}
                    saving={savingVoicemailPin}
                    onSave={saveVoicemailPin}
                    blockedReason={loadFailed ? gate.reason : null}
                  />
                </div>
                <CommonSettingPermission
                  type={'GENERAL_SETTING'}
                  data={{ user_info: userInfoData?.user_info, settings: userInfoData?.settings }}
                  IS_ADMIN={false}
                  origin={'general_settings'}
                  company_info={userInfoData?.company_info}
                  isChooseTemplate={false}
                  /* These are the person's own settings — their timezone, their
                     hours, their recording preference — so they may edit them.
                     This used to be `isEditable={IS_ADMIN}`, which greyed out the
                     whole page for everyone who was not an admin, including every
                     tenant that has no company rule at all. Holding people back
                     from settings the company controls is the company rule's job,
                     and it does it per setting rather than per job title. */
                  isEditable={true}
                  // isShowVoicemail={true}
                  customClass="md:min-h-[calc(100vh_-_13rem)]"
                  selectedUserExt={userInfoData?.user_info?.extension}
                  /* One bordered panel with a divider between rows, instead
                     of each setting in its own separately-boxed card. Opted
                     in only here - the five other screens sharing this
                     editor keep the card layout they already had. */
                  variant="panel"
                />
                {/* Saving before the company rule has arrived could write a value the
                    company does not allow, so the button waits for it. The query has
                    no retry, so this is one request long either way.

                    Inside the scrolling content, not a sibling of it - a
                    sibling sits outside this pane's own scroll and reads as
                    pinned to the bottom of the screen regardless of how far
                    down the settings actually run, which is the same
                    floating-over-content problem `mcm-stickyfoot` had. This
                    way the button is simply the last thing in the form, only
                    reached by scrolling all the way down. */}
                <div className="flex justify-end border-t border-gray-200 mt-3 pt-4">
                  <Button
                    variant={'primary'}
                    type="submit"
                    disabled={gate.disabled || companyPolicy.isLoading}
                    title={gate.reason || undefined}
                  >
                    {PendingGeneralSettings ? 'Submitting...' : 'Save preferences'}
                  </Button>
                </div>
              </div>
              </RequiredFieldsProvider>
            </form>
          </FormProvider>
        </div>
      </section>{' '}
    </>
  );
};
