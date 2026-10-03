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
import { Info } from 'lucide-react';
import { COMPANY_RULES_PATH } from '@/pages/admin-settings/company/company-sections';
import { AccountSettingRow } from '@/components/common-settings/account-rows';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AccountPage } from '../account-shell/account-page';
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
  /* The two small dialogs of the 3 Oct 2026 layout: the notes that used to
     stack above the settings, and the voicemail PIN form. Neither saves
     anything on opening or closing. */
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);
  const [pinDialogOpen, setPinDialogOpen] = useState(false);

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
    <AccountPage
      title={heading}
      description={
        <>
          Your own regional settings, business hours and call handling. Company-wide rules live
          under <Link to={COMPANY_RULES_PATH}>Company → Company Rules</Link>.
        </>
      }
      actions={
        <>
          <button type="button" className="btn ghost" onClick={() => setHowItWorksOpen(true)}>
            <Info className="ic" aria-hidden="true" />
            How this works
          </button>
          {/* Saving before the company rule has arrived could write a value the
              company does not allow, so the button waits for it. The query has
              no retry, so this is one request long either way. In the page head
              now, outside the <form>, so it names the form it submits. */}
          <Button
            variant={'primary'}
            type="submit"
            form="preferences-form"
            disabled={gate.disabled || companyPolicy.isLoading}
            title={gate.reason || undefined}
          >
            {PendingGeneralSettings ? 'Submitting...' : 'Save preferences'}
          </Button>
        </>
      }
    >
      <div className="acct-body narrow">
        <FormProvider {...methods}>
          <form
            id="preferences-form"
            onSubmit={handleSubmit(onSubmit)}
            className="acct-prefs-form"
          >
            <RequiredFieldsProvider
              schema={upsertUserSettingsSchema[FORWARDING_TAB_CONSTANT.SETTING_PERMISSIONS]}
            >
              <SaveBlockedNote reason={gate.reason} show={loadFailed} />
              <ChangedElsewhereNote
                keys={dismissedNote ? [] : changedElsewhere}
                onDismiss={() => setDismissedNote(true)}
              />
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
                selectedUserExt={userInfoData?.user_info?.extension}
                /* The My Account layout (3 Oct 2026): grouped Calls / AI /
                   Regional rows. Opted in only here - the five other screens
                   sharing this editor keep the card layout they already had. */
                variant="account"
                accountAiTag={
                  <span className="acct-tag warn" title={NOT_APPLIED_WORDING}>
                    Saved, not applied yet
                  </span>
                }
                /* The PIN keeps its own immediate save (savePinColumn above);
                   the row only opens the same form in a dialog. */
                accountCallsExtra={
                  <AccountSettingRow
                    title="Voicemail PIN"
                    hint="The private PIN you use to open voicemail from a phone."
                    description={
                      voicemailPinConfigured
                        ? 'Your PIN is masked and is never displayed back on this screen.'
                        : 'No PIN yet. Create one to open your voicemail from a phone.'
                    }
                    dotOn={voicemailPinConfigured}
                    chip={voicemailPinConfigured ? 'PIN set' : 'Not set'}
                    chipTone={voicemailPinConfigured ? 'on' : 'warn'}
                    canOpen
                    onOpen={() => setPinDialogOpen(true)}
                  />
                }
              />
            </RequiredFieldsProvider>
          </form>
        </FormProvider>
      </div>

      {/* The notes that used to stand above the settings, word for word.
          Since the switch patch of 3 Sep 2026 the person's own Business Hours
          (with the closed-hours destination, else voicemail) ARE read for a
          call dialled straight to their extension. The person's Display Number
          is read too, for the calls they make: the router's
          display_number_caller_id takes the company's number when the company
          rule is applied and locked, the person's (else the company's) when it
          is applied but open, and the person's otherwise - so the only time
          this page's choice is not used is when the field is greyed out.
          Recording reads the person's own preference on every call as of
          20 Sep 2026, subject to a company or office lock (dialplan_service.py
          effective_recording_policy, MCM_POLICY_PERSON_FALLBACK); an
          applied-and-locked company rule still outranks it. Transcription and
          AI monitoring personal copies remain deferred. */}
      <Dialog open={howItWorksOpen} onOpenChange={setHowItWorksOpen}>
        <DialogContent className="mcm-dialog gap-3 p-5 sm:max-w-[560px]" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>How this works</DialogTitle>
          </DialogHeader>
          <LiveNote title="Business Hours and Display Number: Active">
            Your hours are followed for direct calls. {DIRECT_CALLS_ONLY_WORDING} The display
            number you pick here is shown on calls you make, unless your company has locked it —
            then the field is greyed out and the company's number is shown instead.
          </LiveNote>
          <div className="rounded-lg border border-gray-200 bg-white p-3 text-sm text-gray-600">
            <strong className="text-gray-900">
              Recording: your choice, unless your company locks it
            </strong>
            <p className="mt-1">
              Your recording preference is read on your calls. Your company (or your office, if it
              has its own rule) can lock this setting — then the field is greyed out and the
              company's choice is used instead. Saving a preference here does not by itself
              confirm that a call will be recorded.
            </p>
          </div>
          <NotAppliedNote title={NOT_APPLIED_WORDING}>
            Covers Transcription and AI Monitoring — set under{' '}
            <Link to={COMPANY_RULES_PATH} className="font-semibold underline">
              Company Rules
            </Link>
            .
          </NotAppliedNote>
          <p className="text-sm text-gray-600">
            A greyed-out setting is set for everyone by your company or your office, and says so
            under it. Nothing on this page is saved until you press Save preferences — except the
            voicemail PIN, which is saved on its own when you set it.
          </p>
        </DialogContent>
      </Dialog>

      <Dialog open={pinDialogOpen} onOpenChange={setPinDialogOpen}>
        <DialogContent
          className="mcm-dialog gap-0 p-4 pt-11 sm:max-w-[680px]"
          aria-describedby={undefined}
        >
          <DialogTitle className="sr-only">Voicemail PIN</DialogTitle>
          <VoicemailPinSettings
            configured={voicemailPinConfigured}
            minimumLength={companyPolicy.voicemailPinMinimum}
            requirement={companyPolicy.voicemailPinRequirement}
            saving={savingVoicemailPin}
            onSave={saveVoicemailPin}
            blockedReason={loadFailed ? gate.reason : null}
          />
        </DialogContent>
      </Dialog>
    </AccountPage>
  );
};
