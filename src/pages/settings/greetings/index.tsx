import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useCompanyPolicy, type GreetingSlot } from '@/lib/company-policy';
import { handleAlert } from '@/lib/utils';
import { invalidateGlobalUsersDirectory } from '@/lib/invalidate-global-users-directory';
import {
  FORWARDING_TAB_CONSTANT,
  greetingsInitialState,
} from '@/pages/admin-settings/constants';
import PersonalGreetings from './personal-greetings';
import { upsertUserSettingsSchema } from '@/pages/admin-settings/people/update-forwarding/schema';
import { updateUserSettings } from '@/services/api';
import { useUserDetails, invalidateUserDetails } from '@/hooks/use-user-details';
import { yupResolver } from '@hookform/resolvers/yup';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';

type GreetingValue = {
  label?: string;
  value?: string;
  uuid?: string;
  is_default?: boolean | number;
};

type GreetingItem = {
  enabled?: boolean;
  value?: GreetingValue;
};

type GreetingsMap = Record<string, GreetingItem>;

type GreetingKey = 'welcome_greeting' | 'voicemail' | 'ring_tone' | 'on_hold_music';

interface GreetingField {
  enabled: boolean;
  override: boolean; // <-- you were missing this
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
  const isSlotLocked = (slot: GreetingSlot) =>
    companyPolicy.isActive && !companyPolicy.allowsGreeting(slot);

  const { data: userInfoData } = useUserDetails();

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

  const onSubmit = () => {
    const greetings: any = watch('greetings');
    const greetingsRequest = {
      welcome: getGreetingConfig('welcome_greeting', greetings),
      voicemail: getGreetingConfig('voicemail', greetings),
      ring_tone: getGreetingConfig('ring_tone', greetings),
      hold: getGreetingConfig('on_hold_music', greetings),
    };

    const payload = {
      key: 'greetings',
      value: greetingsRequest,
    };
    mutateGreetingSettings(payload);
  };

  const getGreetingConfig = (
    key: string,
    greetings: GreetingsMap,
  ): {
    enabled?: boolean;
    label?: string;
    value?: string;
    uuid?: string;
    is_default?: boolean | number;
  } => ({
    enabled: greetings?.[key]?.enabled,
    label: greetings?.[key]?.value?.label,
    value: greetings?.[key]?.value?.value,
    /* Without these two, a stock recording that plays fine right after picking
       it stops playing the moment the page reloads: the player only knows to
       fetch from the shared default path (not this company's folder, where a
       stock file does not exist) when it can see is_default or a uuid on the
       recognised list — see greeting-select.tsx's own note. Losing them here,
       at save, is what "Unable to load this recording." on a saved default
       traces back to. */
    uuid: greetings?.[key]?.value?.uuid,
    is_default: greetings?.[key]?.value?.is_default,
  });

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
      <section className="w-full bg-gray-200/15 flex flex-col overflow-x-auto overflow-y-hidden">
        {/* <Breadcrumb breadcrumbs={breadcrumbData} /> */}
        <div className="flex items-center justify-between p-3 border-b border-gray-200 min-h-[65px] bg-white">
          <div>
            <p className="text-gray-900 font-semibold text-lg">Greetings</p>
            {/* The switch plays the person's voicemail greeting on a direct
                call (patch of 3 Sep 2026); the other three slots are still
                saved and not read, so the subtitle keeps the two apart. */}
            <p className="text-gray-500 text-xs">
              Your welcome message, hold music, voicemail greeting and ring tone. Callers hear your
              voicemail greeting today. The other three are saved for when the switch plays them.{' '}
              <Link to="/admin-settings/phone/media?mine=1" className="text-primary underline-offset-4 hover:underline">
                Your recordings in the media library
              </Link>
            </p>
          </div>
        </div>
        <div className=" p-4 gap-4 flex flex-col h-full">
          <FormProvider {...methods}>
            <form
              onSubmit={handleSubmit(onSubmit)}
              className="w-full h-full flex flex-col gap-3 justify-between"
            >
              <PersonalGreetings
                customClass="h-[calc(100vh_-_13rem)]"
                isSlotLocked={isSlotLocked}
              />
              <div className="mcm-stickyfoot">
                {/* As on Preferences: saving before the company rule has arrived
                    could write a value the company does not allow, so the button
                    waits for it. One request long either way. */}
                <Button
                  variant={'primary'}
                  type="submit"
                  disabled={PendingGreetingSetting || companyPolicy.isLoading}
                >
                  {PendingGreetingSetting ? 'Please wait...' : 'Save greetings'}
                </Button>
              </div>
            </form>
          </FormProvider>
        </div>
      </section>
    </>
  );
};

export default Greetings;
