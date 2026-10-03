import { RequiredFieldsProvider } from '@/components/ui/required-fields';
import FileCropper from '@/components/custom/file-cropper';
import Loader from '@/components/custom/loader';
import { Button } from '@/components/ui/button';
import { personName } from '@/lib/schema';
import { Icon } from '@/assets/icons/icon';
import { handleAlert, MAX_FILE_SIZE, validateFileSize } from '@/lib/utils';
import { invalidateGlobalUsersDirectory } from '@/lib/invalidate-global-users-directory';
import { basicInitialState } from '@/pages/admin-settings/constants';
import ProfileForm, { JOB_TITLE_MAX } from './profile-form';
import '@/components/mcm/mcm-page.css';
import { getUserDetails, userProfileUpdate } from '@/services/api';
import { accountLoadState, accountSaveGate } from '@/lib/account-record-save';
import { STALE_UNCHECKED_REASON } from '@/lib/account-section-isolation';
import { SaveBlockedNote } from '@/components/mcm/save-blocked-note';
import { useUserDetails, invalidateUserDetails } from '@/hooks/use-user-details';
import { yupResolver } from '@hookform/resolvers/yup';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import * as yup from 'yup';
import CustomAvatar from '@/components/custom/custom-avatar';
import HowCallsReachYou from './how-calls-reach-you';
import CallSetupGuide from './call-setup-guide';
import { buildProfileUpdatePayload } from './profile-update-payload';
import {
  SELF_PROFILE_QUERY_KEY,
  fetchSelfProfile,
  getSelfProfileStore,
  updateSelfProfile,
} from '@/services/profile-self';
import { DEFAULT_INTERFACE_LANGUAGE, PRONOUNS_MAX, cleanPronouns } from './interface-languages';
import { requestProfilePhotoUploadUrl } from './profile-photo-upload';
import {
  PHOTO_READY_MESSAGE,
  storeFailureMessage,
  uploadFailureMessage,
} from './profile-photo-messages';

export const BasicInfoSettingSchema = yup.object().shape({
  basic: yup.object().shape({
    first_name: personName('First name', 2, 50),
    last_name: personName('Last name', 2, 50),
    /* The column is varchar(30) and the database is strict: one character
       over and the whole save fails, name and photo with it. The field stops
       typing at the limit; this catches a pasted value. */
    job_title: yup
      .string()
      .nullable()
      .max(JOB_TITLE_MAX, `Job title can be at most ${JOB_TITLE_MAX} characters`),
    /* users.pronouns is varchar(40); same strict-database reasoning. */
    pronouns: yup
      .string()
      .nullable()
      .max(PRONOUNS_MAX, `Pronouns can be at most ${PRONOUNS_MAX} characters`),
    interface_language: yup.string().nullable(),
  }),
});

const BasicInfoSettings = () => {
  const [image, setImage] = useState<any>(null);
  const [fileName, setFileName] = useState<any>(null);
  const [modalState, setModalState] = useState(false);
  const [loader, setLoader] = useState(false);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [isImageRemoved, setIsImageRemoved] = useState(false);
  const cropperUploadRef = useRef<any>(null);
  const queryClient: any = useQueryClient();

  const methods = useForm<any>({
    mode: 'all',
    defaultValues: { basic: basicInitialState },
    resolver: yupResolver(BasicInfoSettingSchema),
  });

  const { handleSubmit, setValue, watch } = methods;

  /* The whole query. The legacy write below is `/api/user/update`, which
     REPLACES the record: a column the request does not carry comes back
     cleared. buildProfileUpdatePayload reads call_forwarding, greetings and
     settings off the loaded record and omits any it cannot resolve - correct
     when the record arrived, and a three-column wipe when it did not. */
  const userDetailsQuery = useUserDetails();
  const { data: userInfoData, isPending: PendingUserData } = userDetailsQuery;
  const { loadFailed } = accountLoadState(userDetailsQuery);

  /* Pronouns and interface language live on the new five-field endpoint;
     /api/user/info does not return them. `null` here means the server has no
     such endpoint, and the form is told so. Quiet probe: a missing endpoint
     is a state, not an error. */
  const { data: selfProfile, isPending: PendingSelfProfile } = useQuery({
    queryKey: SELF_PROFILE_QUERY_KEY,
    queryFn: fetchSelfProfile,
    retry: false,
  });
  const selfProfileAvailable: boolean | null = PendingSelfProfile ? null : selfProfile !== null;

  /* Loading and load-failure only. The two in-flight mutations are already on
     the button's own `disabled`, and folding them in here would mean moving
     this above their declarations for no gain. */
  const gate = accountSaveGate(userDetailsQuery);

  const afterSave = (message: string, type: 'success' | 'warning' = 'success') => {
    handleAlert({ text: message, type });
    invalidateUserDetails(queryClient);
    queryClient.invalidateQueries({ queryKey: SELF_PROFILE_QUERY_KEY });
    invalidateGlobalUsersDirectory(queryClient);
    setLoader(false);
  };

  /* The old whole-record write. Still the only way to save the photo, and the
     only way to save anything on a server without the five-field endpoint. */
  const { mutateAsync: mutateProfileUpdate, isPending: PendingProfileUpdate } = useMutation({
    mutationFn: userProfileUpdate,
  });

  const { mutateAsync: mutateSelfUpdate, isPending: PendingSelfUpdate } = useMutation({
    mutationFn: updateSelfProfile,
  });

  const handleChangeFile = (e: any) => {
    const input = e.target;
    const file: File | undefined = input?.files?.[0];
    /* Cleared at once so picking the same file again after a failed upload
       still fires onChange; the File object above is kept. */
    if (input) input.value = '';
    if (!file) {
      return handleAlert({
        text: 'No file was chosen. Pick an image and try again.',
        type: 'error',
      });
    }
    if (!validateFileSize(MAX_FILE_SIZE, file)) return;
    if (!file.type.startsWith('image/')) {
      return handleAlert({
        text: 'File type is invalid. Only jpg, jpeg and png file types are accepted.',
        type: 'error',
      });
    }
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      setImage(reader.result);
      setLoader(false);
    };
    reader.onerror = () => {
      setModalState(false);
      handleAlert({ text: 'Could not read that file. Try another image.', type: 'error' });
    };
    reader.readAsDataURL(file);
    setModalState(true);
  };

  /* Two requests: a signed storage URL from the API, then the cropped file PUT
     straight to storage. Either failure used to leave the cropper open with a
     spinner that never stopped and no words beyond the request layer's toast.
     Now: one sentence per failure, the spinner stops, the dialog stays open so
     the person can try again, and the preview only changes once the file is
     actually in storage. */
  const handleUpload = async () => {
    if (loader) return;
    if (!cropperUploadRef?.current) return;
    const croppedDataUrl: string | undefined = cropperUploadRef.current.getCropData?.();
    if (!croppedDataUrl) {
      return handleAlert({ text: 'Could not read the cropped photo. Try again.', type: 'error' });
    }

    setLoader(true);
    try {
      const blob = await (await fetch(croppedDataUrl)).blob();
      const file = new File([blob], fileName || 'profile.png', { type: blob.type });
      const { url, file_name } = await requestProfilePhotoUploadUrl({
        companyUuid: userInfoData?.company_info?.uuid,
        fileName: file.name,
      });
      const stored = await fetch(url, { method: 'PUT', body: file });
      /* Presigned S3 PUT answers 204 (or 200) on success - `.ok` covers the
         whole 2xx range; `=== 200` treated a good upload as a silent no-op. */
      if (!stored.ok) {
        return handleAlert({ text: storeFailureMessage(stored.status), type: 'error' });
      }
      setImagePreview(croppedDataUrl);
      setValue('profile', file_name);
      /* A new picture undoes an earlier removal in the same session -
         without this the save would still send the removal. */
      setIsImageRemoved(false);
      setModalState(false);
      handleAlert({ text: PHOTO_READY_MESSAGE, type: 'success' });
    } catch (error) {
      handleAlert({ text: uploadFailureMessage(error), type: 'error' });
    } finally {
      setLoader(false);
    }
  };

  /* Two saves, chosen by what the server offers and what changed.

     Server with /api/profile/update-self: the five fields go there (own row,
     no role, no email, nothing else touched). The photo is not one of the
     five, so a changed photo still goes through the old whole-record write -
     only when it changed, because that write resends the entire record.

     Server without it: the old write carries name and job title as before,
     and the page says pronouns and language were not saved rather than
     letting them vanish quietly. */
  const onSubmit = async () => {
    /* Refused rather than sent. This is the one account screen whose save can
       clear three other screens' columns at once, so it does not get to guess. */
    if (loadFailed) {
      handleAlert({ text: gate.reason as string, type: 'error' });
      return;
    }
    const basic = {
      first_name: watch('basic.first_name'),
      last_name: watch('basic.last_name'),
      job_title: watch('basic.job_title'),
    };
    const pronouns = cleanPronouns(watch('basic.pronouns'));
    const interfaceLanguage = String(
      watch('basic.interface_language') || DEFAULT_INTERFACE_LANGUAGE,
    );
    const uploadedProfile = watch('profile');
    const photoChanged = !!uploadedProfile || isImageRemoved;

    /* MA-5. buildProfileUpdatePayload reads call_forwarding, greetings and
       settings off the record and writes them straight back — correct, and
       correct only if that record is CURRENT. `/api/user/update` replaces the
       whole row, so a copy loaded ten minutes ago puts ten minutes of somebody
       else's changes back: a voicemail PIN set on a phone, an admin's
       international-calling switch, a greeting recorded in another tab. None of
       it is deleted, so no erasure check fires.

       The five-field endpoint below does not have this problem — it writes five
       named columns — so only the legacy whole-record path is re-read, and only
       when it is about to be used. A screen that cannot re-read does not send:
       sending the stale copy anyway is exactly the fault. */
    const freshRecord = async (): Promise<any> => {
      const raw: any = await getUserDetails();
      const record = raw?.data?.data?.result;
      if (!record) throw new Error(STALE_UNCHECKED_REASON);
      return record;
    };
    const buildLegacyPayload = async () =>
      buildProfileUpdatePayload({
        userInfoData: await freshRecord(),
        basic,
        uploadedProfile,
        isImageRemoved,
      });

    try {
      const outcome =
        getSelfProfileStore() === 'absent'
          ? ({ kind: 'absent' } as const)
          : await mutateSelfUpdate({
              ...basic,
              pronouns: pronouns || null,
              interface_language: interfaceLanguage,
            });

      if (outcome.kind === 'saved') {
        if (photoChanged) {
          try {
            await mutateProfileUpdate(await buildLegacyPayload());
          } catch {
            /* The five fields are already on the record; say what did and did
               not happen rather than reporting the whole save as failed. The
               request layer has already shown the server's message. */
            afterSave(
              'Your details were saved, but the photo was not. Try the photo again.',
              'warning',
            );
            return;
          }
        }
        afterSave(outcome.message);
        return;
      }

      const legacy: any = await mutateProfileUpdate(await buildLegacyPayload());
      /* sendSuccess puts the text at data.data.message; the older shape had it
         one level up. Read both so the toast is the server's own words. */
      afterSave(
        legacy?.data?.data?.message || legacy?.data?.message || 'Profile updated successfully!',
      );
      if (pronouns || interfaceLanguage !== DEFAULT_INTERFACE_LANGUAGE) {
        handleAlert({
          text: 'Name and job title saved. Pronouns and language are not saved on this server yet.',
          type: 'warning',
        });
      }
    } catch {
      /* The request layer has already shown the server's message. */
      setLoader(false);
    }
  };

  useEffect(() => {
    if (userInfoData?.user_info) {
      const user = userInfoData?.user_info;
      setValue('basic', {
        email: user.email || '',
        site: {
          label: user.site_detail?.name || 'Select',
          value: user.site_uuid || '',
        },
        extension: user.extension,
        phone: user.phone,
        caller_id: user.caller_id,
        job_title: user.job_title,
        first_name: user.first_name,
        last_name: user.last_name,
        profile: user.profile,
        pronouns: selfProfile?.pronouns || '',
        interface_language: selfProfile?.interface_language || DEFAULT_INTERFACE_LANGUAGE,
      });

      setIsImageRemoved(false);
    }
  }, [userInfoData, selfProfile]);

  return (
    <>
      <section className="flex h-full w-full flex-col overflow-hidden bg-gray-200/15">
        {/* <Breadcrumb breadcrumbs={breadcrumbData} /> */}
        <div className="flex items-center justify-between p-3 border-b border-gray-200 min-h-[65px] bg-white">
          <div>
            <p className="text-gray-900 font-semibold text-lg">Basic Info</p>
            <p className="text-gray-500 text-xs">
              Your name, job title and location as colleagues see them in the directory — and below,
              how calls actually reach you.
            </p>
          </div>
        </div>
        {PendingUserData ? (
          <div className="flex items-center justify-center p-5">
            <Loader variant="blue" size="sm" />
          </div>
        ) : (
          <div className="w-full flex-1 overflow-y-auto p-4">
            {loadFailed ? (
              <div className="mb-4 w-full">
                <SaveBlockedNote reason={gate.reason} show={loadFailed} />
              </div>
            ) : null}
            <div className="mb-4 w-full">
              {/* Reads the extension and location off `user_info` and fetches
                  the person's own assigned numbers itself. */}
              <HowCallsReachYou userInfo={userInfoData?.user_info} />
            </div>
            {/* The form and the setup checklist used to stack, the checklist
                last - on any screen taller than a phone that left it a long
                way below the fold. Side by side, the form takes only the
                width a name/title/photo actually needs and the checklist
                gets its own card in the room that frees up. */}
            <div className="flex w-full flex-col gap-4 lg:flex-row lg:items-start">
              <div className="flex w-full flex-col gap-4 rounded-xl bg-white p-6 shadow-xs lg:w-[620px] lg:shrink-0">
                <label htmlFor="file-upload" className="w-16 h-16 cursor-pointer mb-6">
                  {imagePreview || watch('profile') ? (
                    <div className="relative w-20 h-20 rounded-full group">
                      <img
                        src={imagePreview || watch('profile')}
                        alt="Preview"
                        className="w-full h-full rounded-full border"
                        loading="lazy"
                      />
                      <span
                        title="Edit image"
                        className="absolute bottom-0 right-0 w-4 h-4 bg-primary rounded-full p-1"
                      >
                        <Icon name="EditIcon" className="text-white w-full h-full" />
                      </span>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();

                          setImagePreview('');
                          setValue('profile', '');
                          setIsImageRemoved(true);
                        }}
                        className="absolute cursor-pointer top-0 right-1 w-4 h-4 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity p-0"
                        title="Remove image"
                      >
                        ×
                      </button>
                    </div>
                  ) : (
                    <div className="relative w-20 h-20 rounded-full group">
                      <CustomAvatar
                        size="80"
                        name={`${userInfoData?.user_info?.first_name} ${userInfoData?.user_info?.last_name || ''}`}
                        showPresence={false}
                        extension={userInfoData?.user_info?.extension}
                        image={
                          isImageRemoved
                            ? null
                            : imagePreview || watch('profile') || userInfoData?.user_info?.profile
                        }
                        isActivityInfo={false}
                      />

                      <span
                        title="Edit image"
                        className="absolute bottom-0 right-0 w-4 h-4 bg-primary rounded-full p-1"
                      >
                        <Icon name="EditIcon" className="text-white w-full h-full" />
                      </span>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();

                          setImagePreview(null);
                          setValue('profile', '');
                          setIsImageRemoved(true);
                        }}
                        className="absolute cursor-pointer top-0 right-1 w-4 h-4 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity p-0"
                        title="Remove image"
                      >
                        ×
                      </button>
                    </div>
                  )}

                  <input
                    id="file-upload"
                    type="file"
                    className="hidden"
                    accept="image/*"
                    onChange={handleChangeFile}
                  />
                </label>
                <div
                  className="mcm-page"
                  style={
                    {
                      display: 'block',
                      height: 'auto',
                      minHeight: 0,
                      overflow: 'visible',
                      background: 'transparent',
                      fontFamily: 'inherit',
                      fontSize: 'inherit',
                      lineHeight: 'inherit',
                      '--sans': 'inherit',
                      '--mono': 'inherit',
                    } as CSSProperties
                  }
                >
                  <FormProvider {...methods}>
                    <form onSubmit={handleSubmit(onSubmit)} className="flex w-full flex-col gap-5">
                      <RequiredFieldsProvider schema={BasicInfoSettingSchema}>
                        <ProfileForm selfProfile={selfProfileAvailable} />
                        {/* Always shown. This is the person's own name, title and
                        photo, and saving those is theirs to do. The button used
                        to hide behind the People-admin permission
                        (account_setting.USER.action.edit), which is the key that
                        gates editing OTHER people - so anyone without it saw a
                        form with no way to save it.

                        Plain flow, not `mcm-stickyfoot` - this page's own
                        scroll container is short enough that a sticky footer
                        just floated over the last field instead of sitting
                        below it. The button now sits at the true bottom of
                        the form, reached the same way the rest of it is. */}
                        <div className="flex justify-end border-t border-gray-200 pt-4">
                          <Button
                            variant={'primary'}
                            type="submit"
                            disabled={gate.disabled || PendingProfileUpdate || PendingSelfUpdate}
                            title={gate.reason || undefined}
                          >
                            {PendingProfileUpdate || PendingSelfUpdate ? 'Saving...' : 'Save profile'}
                          </Button>
                        </div>
                      </RequiredFieldsProvider>
                    </form>
                  </FormProvider>
                </div>
              </div>

              {/* The profile beside this says who you are; this says what
                  happens when someone calls you, which is the part people
                  arrive on this page looking for and could not previously
                  see. Its own card now, next to the form rather than
                  stacked underneath it. */}
              <div className="w-full rounded-xl bg-white p-6 shadow-xs lg:min-w-0 lg:max-w-[380px] lg:flex-1">
                <CallSetupGuide userInfo={userInfoData} />
              </div>
            </div>
          </div>
        )}
        {modalState && (
          <FileCropper
            {...{
              image,
              handleUpload,
              modalState,
              setModalState,
              uploadMediaLoad: loader,
              setLoader,
              loader,
            }}
            ref={cropperUploadRef}
          />
        )}
      </section>
    </>
  );
};

export default BasicInfoSettings;
