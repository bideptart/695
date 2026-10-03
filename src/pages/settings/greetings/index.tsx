import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { GREETING_SLOTS, useCompanyPolicy, type GreetingSlot } from '@/lib/company-policy';
import { describeRestored, guardLockedFields } from '@/lib/locked-field-guard';
import { handleAlert } from '@/lib/utils';
import { invalidateGlobalUsersDirectory } from '@/lib/invalidate-global-users-directory';
import { FORWARDING_TAB_CONSTANT, greetingsInitialState } from '@/pages/admin-settings/constants';
import PersonalGreetings from './personal-greetings';
import { buildPersonalGreetingsPayload } from '@/lib/personal-greetings-payload';
import { upsertUserSettingsSchema } from '@/pages/admin-settings/people/update-forwarding/schema';
import { updateUserSettings } from '@/services/api';
import {
  accountLoadState,
  accountSaveGate,
  buildAccountColumnSave,
} from '@/lib/account-record-save';
import { SaveBlockedNote } from '@/components/mcm/save-blocked-note';
import { useUserDetails, invalidateUserDetails } from '@/hooks/use-user-details';
import { yupResolver } from '@hookform/resolvers/yup';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { RequiredFieldsProvider } from '@/components/ui/required-fields';

type GreetingKey = 'welcome_greeting' | 'voicemail' | 'ring_tone' | 'on_hold_music';

interface GreetingField {
  enabled: boolean;
  override: boolean;
  value: {
    label: string;
    value: string;
    uuid?: string;
    is_default?: boolean | number;
  };
}

type GreetingsForm = Record<GreetingKey, GreetingField>;

const Greetings = () => {
  // const breadcrumbData = [{ label: 'Settings' }, { label: 'Greetings' }];
  const [schemaContext, setSchemaContext] = useState<any>(null);
  const hasHydratedGreetingsRef = useRef(false);
  const methods = useForm({
    mode: 'all',
    defaultValues: { greetings: greetingsInitialState },
    resolver: yupResolver(upsertUserSettingsSchema[FORWARDING_TAB_CONSTANT.GREETING_NOTIFICATION]),
    context: { schemaContext },
  });
  const queryClient: any = useQueryClient();

  /* The company rule the Preferences page already honours, read here too: a
     recording the company has locked is shown greyed out with the same note,
     instead of being editable on this page and silently ignored by the switch
     (which plays the company's choice whenever the row is locked). The query is
     shared with the Preferences page, so this costs no extra request. */
  const companyPolicy = useCompanyPolicy({ enabled: true });
  /* C5: the same lock, now answered by the one resolver, so the row can say
     WHICH LEVEL decided it and WHO locked it rather than only that somebody
     did. `resolveGreeting` returns the same shape as every other governed
     setting, which is what lets one component draw both. */
  const slotPolicy = (slot: GreetingSlot) => companyPolicy.resolveGreeting(slot);

  /* The whole query. This page replaces the person's `greetings` column
     outright, and the hydration below is guarded by `userInfoData` - so a read
     that failed leaves the form holding `greetingsInitialState` with the Save
     button live, and one click unsets all four of the person's recordings. */
  const userDetailsQuery = useUserDetails();
  const { data: userInfoData } = userDetailsQuery;
  const { loadFailed } = accountLoadState(userDetailsQuery);

  const { handleSubmit, reset, watch } = methods;
  const { dirtyFields } = methods.formState;
  const { mutate: mutateGreetingSettings, isPending: PendingGreetingSetting } = useMutation({
    mutationFn: updateUserSettings,
    onSuccess: () => {
      handleAlert({
        text: 'Greeting Setting updated successfully!',
        type: 'success',
      });
      invalidateUserDetails(queryClient);
      invalidateGlobalUsersDirectory(queryClient);
    },
  });

  const gate = accountSaveGate(userDetailsQuery, { saving: PendingGreetingSetting });

  /* Where a locked slot lands in the greetings column. Each one is written
     under BOTH the name the router reads and the short name 4,162 records
     already carry (see buildPersonalGreetingsPayload), so both have to be put
     back or the save changes half of it. */
  const SLOT_NOUNS: Record<string, string> = {
    welcome_greeting: 'your welcome message',
    on_hold_music: 'your hold music',
    voicemail: 'your voicemail greeting',
    ring_tone: 'your ring tone',
  };

  const SLOT_PATHS: Record<GreetingSlot, string[]> = {
    welcome_greeting: ['welcome_greeting', 'welcome'],
    on_hold_music: ['on_hold_music', 'hold'],
    voicemail: ['voicemail'],
    ring_tone: ['ring_tone'],
  };

  const onSubmit = () => {
    const greetings: any = watch('greetings');
    /* Each slot written under BOTH the name the router reads
       (`welcome_greeting`, `on_hold_music`) and the short name 4,162 records
       already carry — and laid over the stored record rather than replacing it.
       Before this, a personal welcome greeting and personal hold music were
       saved as `welcome` and `hold`, which dialplan_service.py never looks up.
       The reasoning and the measured counts are in the module's own header. */
    const greetingsRequest = buildPersonalGreetingsPayload(userInfoData?.greetings, greetings);

    /* C5: a locked slot must not leave the browser. This endpoint REPLACES the
       whole greetings column, so a picker that is greyed out still contributes
       its hydrated value to the body — and the server, once the C5 patch is on,
       refuses the entire save rather than the one slot. Sending the stored
       value for every locked slot means the rest of the save goes through and
       nothing locked can move. */
    const locked = GREETING_SLOTS.flatMap((slot) =>
      companyPolicy.resolveGreeting(slot).locked
        ? SLOT_PATHS[slot].map((path) => ({ key: slot, path }))
        : [],
    );
    const guarded = guardLockedFields(userInfoData?.greetings, greetingsRequest, locked);

    const built = buildAccountColumnSave({
      loaded: userInfoData,
      loadFailed,
      column: 'greetings',
      value: guarded.value,
    });
    if (!built.ok) {
      handleAlert({ text: built.reason, type: 'error' });
      return;
    }
    const heldBack = describeRestored(guarded.restored, SLOT_NOUNS);
    if (heldBack) handleAlert({ text: heldBack, type: 'info' });
    mutateGreetingSettings(built.payload);
  };

  useEffect(() => {
    if (!userInfoData || hasHydratedGreetingsRef.current) return;

    const greetingInfo =
      typeof userInfoData.greetings === 'string'
        ? JSON.parse(userInfoData.greetings)
        : (userInfoData.greetings ?? {});

    const keys: GreetingKey[] = ['welcome_greeting', 'voicemail', 'ring_tone', 'on_hold_music'];

    const formattedGreetings = keys.reduce<GreetingsForm>((acc, key) => {
      const apiKey =
        key === 'welcome_greeting' ? 'welcome' : key === 'on_hold_music' ? 'hold' : key;
      const target = greetingInfo?.[key] || greetingInfo?.[apiKey];
      acc[key] = {
        enabled: !!target?.enabled,
        override: !!target?.override,
        value: {
          label: target?.label ?? '',
          value: target?.value ?? '',
          uuid: target?.uuid,
          is_default: target?.is_default,
        },
      };
      return acc;
    }, {} as GreetingsForm);

    hasHydratedGreetingsRef.current = true;
    reset(
      { greetings: formattedGreetings },
      {
        keepDirtyValues: true,
      },
    );
  }, [dirtyFields, reset, userInfoData]);

  useEffect(() => {
    const subscription = watch((value) => {
      setSchemaContext(value);
    });
    return () => subscription.unsubscribe();
  }, [watch]);

  return (
    <>
      <section
        /* One scroll, on the page. `overflow-y-hidden` with a fixed-height
           scroll box inside gave this screen a second scrollbar and pinned the
           Save button to that box instead of the end of the page - the same
           fault My Phone and Notifications had. `min-w-0` lets it shrink inside
           the admin layout rather than being pushed wider than the window. */
        className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-x-auto overflow-y-auto bg-gray-200/15"
      >
        {/* <Breadcrumb breadcrumbs={breadcrumbData} /> */}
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
                <path d="M9 18V5l12-2v13" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="6" cy="18" r="3" />
                <circle cx="18" cy="16" r="3" />
              </svg>
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="text-lg font-semibold leading-tight text-gray-900">Greetings</h1>
                {/* Three lines of subtitle stood here. Since the switch patch
                    of 9 Sep 2026 all four slots are read for a call that rings
                    the person directly (greeting_file_for + call_audio_actions
                    in the router: the person's own recording wins unless the
                    company locked the slot, and the company's plays where the
                    person has none); queue and menu calls keep their own
                    audio. That distinction has to be available, but it does
                    not have to occupy the top of the page. Behind the mark. */}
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
                  <TooltipContent side="bottom" align="start" className="mcm-infotip">
                    On calls straight to you, callers hear your own welcome message, ring tone, hold
                    music and voicemail greeting. A slot you leave unset plays your company's
                    recording, and one your company has locked always plays the company's. Queue and
                    menu calls use the queue's or menu's own audio.
                  </TooltipContent>
                </Tooltip>
              </div>
              {/* The link stays on the page: it is somewhere to go, not
                  something to read. */}
              <Link
                to="/admin-settings/phone/media?mine=1"
                className="mt-0.5 inline-block text-xs text-primary underline-offset-4 hover:underline"
              >
                Your recordings in the media library
              </Link>
            </div>
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-4 p-4">
          <FormProvider {...methods}>
            <form onSubmit={handleSubmit(onSubmit)} className="flex w-full min-w-0 flex-col gap-4">
              <RequiredFieldsProvider
                schema={upsertUserSettingsSchema[FORWARDING_TAB_CONSTANT.GREETING_NOTIFICATION]}
            >
              {/* Flows as plain content instead of scrolling inside its own
                  13rem-short box. */}
              <SaveBlockedNote reason={gate.reason} show={loadFailed} />
              <PersonalGreetings
                customClass="!h-auto !overflow-visible"
                slotPolicy={slotPolicy}
                officeName={companyPolicy.officeName}
              />
              {/* Plain flow, not `mcm-stickyfoot`: the button sat on top of the
                  card behind it. Now the last thing on the page. */}
              <div className="mt-2 flex justify-end border-t border-gray-200 pt-4">
                {/* As on Preferences: saving before the company rule has arrived
                    could write a value the company does not allow, so the button
                    waits for it. One request long either way. */}
                <Button
                  variant={'primary'}
                  type="submit"
                  disabled={gate.disabled || companyPolicy.isLoading}
                  title={gate.reason || undefined}
                >
                  {PendingGreetingSetting ? 'Please wait...' : 'Save greetings'}
                </Button>
              </div>
              </RequiredFieldsProvider>
            </form>
          </FormProvider>
        </div>
      </section>
    </>
  );
};

export default Greetings;
