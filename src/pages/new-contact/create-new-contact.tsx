import { RequiredFieldsProvider } from '@/components/ui/required-fields';
import React, { useState, useEffect, useRef } from 'react';
import { useForm } from 'react-hook-form';
import moment from 'moment';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Input } from '@/components/ui/input';
import { AuthenticatedImage } from '@/components/custom/authenticated-media';
import { Button } from '@/components/ui/button';
import {
  validateFileSize,
  capitalizeFirstLetter,
  MEDIA_URL,
  handleAlert,
  MAX_FILE_SIZE,
} from '@/lib/utils';
import { mediaUploadUrl, addContact, upsertContact, getContactDetail } from '@/services/api';
import { useUser } from '@/hooks/use-user';
import { Icon } from '@/assets/icons/icon';
import CustomSelect from '@/components/custom/custom-select';
import {
  ContactFormValues,
  ContactPrefill,
  CreateNewContactProps,
} from '@/interfaces/contact-interface';
import PhoneInput from 'react-phone-input-2';
import countryList from '@/lib/countries.json';
import { yupResolver } from '@hookform/resolvers/yup';
import ErrorTooltip from '@/components/custom/error-tooltip';
import { useNavigate } from 'react-router-dom';
import Loader from '@/components/custom/loader';
import AlertConfirm from '@/components/custom/alert-confirm';
import { useDiscardConfirm } from '@/hooks/use-discard-confirm';
import { Label } from '@/components/ui/label';
import { newContactValidationSchema } from './schema';
import { useGetGroupList } from '@/hooks/common';
import CustomAvatar from '@/components/custom/custom-avatar';
import Select, { components } from 'react-select';
import { getBelongsToIcons } from '../integration/constant';
import { X } from 'lucide-react';
import { contactsInitialValues, genderOptions } from './const';
import { useOrganization } from '@/hooks/use-organisation';
import { removeContactPhone } from '@/services/api';
import {
  CONTACT_KIND,
  type ContactKind,
  defaultKindForLocation,
  isLeadKind,
  groupLabel,
  kindFromIsLead,
  kindLabel,
  toContactKind,
} from '@/lib/contact-kind';

const CreateContactNew: React.FC<CreateNewContactProps> = ({
  contactData = null,
  setTabData = () => {},
  setDrawerState = () => {},
  isDisable = true,
  setIsDisable = () => true,
  keepFormDataAfterSave = false,
  handleClose = () => {},
  /* Left undefined on purpose: an absent prop means "no caller expressed an
     opinion", which is different from an explicit false. The old `= false`
     default silently made a CONTACT whenever a caller forgot to pass it,
     even on the leads screens. See src/lib/contact-kind.ts. */
  isLead: isLeadProp,
  prefillPhone = '',
  prefill,
  defaultGroup = null,
  hideCancelButton = false,
  onDirtyChange,
}) => {
  /* Lead or Contact is a decision, not a guess. Order of precedence:
     the record's own saved type when editing, then whatever the caller asked
     for, then the route as an opening default — and the person saving can see
     it and change it before they commit. */
  const isEditingRecord = Boolean(contactData?._id);
  const [kind, setKind] = useState<ContactKind>(() => {
    if (contactData?.type) return toContactKind(contactData.type);
    if (isLeadProp !== undefined) return kindFromIsLead(isLeadProp);
    return defaultKindForLocation();
  });
  const isLead = isLeadKind(kind);

  const { user } = useUser();
  const navigate = useNavigate();
  const { mainSiteInfo } = useOrganization();
  const belongsToIcons = getBelongsToIcons(mainSiteInfo);
  const { data: groupList = [] } = useGetGroupList({
    type: !isLead ? 'CONTACT' : 'LEAD',
    page: 0,
    generatedBy: !isLead ? 'COMPANY' : null,
    displayType: 'dropdown',
  });
  const queryClient = useQueryClient();
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [showLoader, setShowLoader] = useState(false);
  /* A number belongs to one person in the book: the API refuses a second one
     with 422 "Phone already exists." Shown as a red toast that is a dead end —
     the number is taken and nothing says by whom. Held here instead, so the
     drawer can name the person who has it and offer to put this name on them. */
  const [duplicate, setDuplicate] = useState<{
    existing: any;
    first: string;
    last: string;
  } | null>(null);
  const [showMore, setShowMore] = useState(false);
  const extraPhones: { label?: string; number: string }[] = Array.isArray(
    contactData?.contact?.phones,
  )
    ? contactData.contact.phones.filter((p: any) => p?.number)
    : [];
  const { mutate: removePhone, isPending: removingPhone } = useMutation({
    mutationFn: (data: { contact_id: string; phone: string }) => removeContactPhone(data),
    onSuccess: (res: any) => {
      handleAlert({ text: 'Number removed.', type: 'success' });
      queryClient.invalidateQueries({ queryKey: ['getContactList'] });
      const fresh = res?.data?.data;
      if (fresh && contactData && typeof contactData === 'object') {
        (contactData as any).contact = fresh?.contact || contactData?.contact;
      }
    },
    onError: (error: any) => {
      handleAlert({
        text: error?.response?.data?.message || 'Could not remove the number.',
        type: 'error',
      });
    },
  });
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    getValues,
    formState: { errors, isDirty },
  } = useForm<any>({
    defaultValues: contactsInitialValues,
    resolver: yupResolver(newContactValidationSchema),
    mode: 'all',
  });

  useEffect(() => {
    return () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
    };
  }, [imagePreview]);

  /* A picked photo counts as unsaved work too: it is held in form state but
     arrives through a file input, so it is watched rather than trusted to
     `isDirty` alone. */
  const hasUnsavedInput = isDirty || Boolean(imagePreview);
  useEffect(() => {
    onDirtyChange?.(hasUnsavedInput);
  }, [hasUnsavedInput, onDirtyChange]);

  /* Cancel used to close on the first click and take everything typed with
     it. The same hook the other add-new screens use. */
  const { attemptClose: attemptCancel, discardConfirmProps } = useDiscardConfirm({
    isDirty: hasUnsavedInput,
    onClose: () => {
      handleClose?.();
      setIsDisable((prevState) => !prevState);
      setDrawerState(false);
    },
    headerText: 'Discard this contact?',
    message: "What you've entered here hasn't been saved.",
  });

  const { mutateAsync: uploadMediaMutate, isPending: PendingImageUpload } = useMutation({
    mutationFn: mediaUploadUrl,
  });

  const { mutateAsync: addUserContact, isPending: PendingAddContact } = useMutation({
    mutationKey: ['addContact'],
    /* This one answers its own failures — see the duplicate-number handling in
       `onError` below — so the shared error toast stays out of the way. */
    mutationFn: (data: any) => addContact(data, { hideToastOnError: true }),
    onSuccess: (data, variables: any) => {
      setShowLoader(false);
      handleAlert({
        /* This is the add mutation: the record did not exist a moment ago, so
           the fallback cannot say "updated". */
        text: data?.data?.data?.message || `${kindLabel(kind)} added.`,
        type: 'success',
      });
      queryClient.invalidateQueries({
        queryKey: [!isLead ? 'getContactList' : 'getGroupContactsById'],
      });
      queryClient.invalidateQueries({ queryKey: ['getContactListById'] });
      queryClient.invalidateQueries({ queryKey: ['getParticularUserDetail'] });
      queryClient.invalidateQueries({ queryKey: ['contactList'] });
      handleClose();
      const createdContact = data?.data?.data?.result;
      const mergedContactData = keepFormDataAfterSave
        ? {
            ...createdContact,
            firstName: createdContact?.firstName || variables?.name?.first || '',
            lastName: createdContact?.lastName || variables?.name?.last || '',
            email: createdContact?.email ?? variables?.contact?.email ?? '',
            phone: createdContact?.phone ?? variables?.contact?.phone ?? '',
            gender: createdContact?.gender ?? variables?.profile?.gender ?? '',
            dob: createdContact?.dob ?? variables?.profile?.dob ?? '',
            company: createdContact?.company ?? variables?.profile?.company ?? '',
            webpage: createdContact?.webpage ?? variables?.profile?.webpage ?? '',
            title: createdContact?.title ?? variables?.profile?.title ?? '',
            social: createdContact?.social || variables?.social || [],
            address: createdContact?.address || variables?.address || [],
            contactPic: createdContact?.contactPic || variables?.profile?.contactPic || '',
          }
        : createdContact;
      setTabData?.(mergedContactData);
      if (!keepFormDataAfterSave) {
        navigate(`/contact/${createdContact?.uuid}`);
        setDrawerState(false);
        reset();
        setValue('avatar', null);
      }
    },
    onError: async (error: any, variables: any) => {
      setShowLoader(false);
      const apiMessage =
        error?.response?.data?.message || error?.response?.data?.error?.message || '';

      /* Anything other than "this number is taken" is reported the way the
         shared interceptor would have, since that toast is suppressed here —
         including its silence on a 401, which tears the session down on its own
         and needs no toast of ours on top of it. */
      if (error?.response?.status !== 422 || !/phone already exists/i.test(String(apiMessage))) {
        if (error?.response?.status === 401) return;
        handleAlert({
          text: !navigator.onLine
            ? 'Network unavailable. Please check your internet connection.'
            : apiMessage ||
              `Could not save this ${kindLabel(kind, { lower: true })}. Please retry.`,
          type: 'error',
        });
        return;
      }

      /* Who has it. The same lookup the API matched on: by number, ignoring
         the +, and within this kind — a lead and a contact may share a number. */
      try {
        const response: any = await getContactDetail({
          phone: variables?.contact?.phone || '',
          type: kind,
        });
        const found = response?.data?.data?.result || response?.data?.data || null;
        if (!found?._id) {
          handleAlert({ text: apiMessage, type: 'error' });
          return;
        }
        setDuplicate({
          existing: found,
          first: variables?.name?.first || '',
          last: variables?.name?.last || '',
        });
      } catch {
        handleAlert({ text: apiMessage, type: 'error' });
      }
    },
  });

  const { mutateAsync: upsertUserContact, isPending: PendingUpdateContact } = useMutation({
    mutationKey: ['upsertContact'],
    mutationFn: upsertContact,
    onSuccess: (data, variables: any) => {
      setShowLoader(false);
      handleAlert({
        text: data?.data?.data?.message || `${isLead ? 'Lead' : 'Contact'} Updated successfully`,
        type: 'success',
      });
      handleClose();
      queryClient.invalidateQueries({
        queryKey: [!isLead ? 'getContactList' : 'getGroupContactsById'],
      });
      queryClient.invalidateQueries({ queryKey: ['getContactListById'] });
      queryClient.invalidateQueries({ queryKey: ['getParticularUserDetail'] });
      queryClient.invalidateQueries({ queryKey: ['contactList'] });
      if (keepFormDataAfterSave) {
        const updatedContact = data?.data?.data?.result || {};
        setTabData?.({
          ...(contactData && typeof contactData === 'object' ? contactData : {}),
          ...updatedContact,
          firstName:
            updatedContact?.firstName ||
            variables?.name?.first ||
            contactData?.firstName ||
            contactData?.first_name ||
            '',
          lastName:
            updatedContact?.lastName ||
            variables?.name?.last ||
            contactData?.lastName ||
            contactData?.last_name ||
            '',
          email: updatedContact?.email ?? variables?.contact?.email ?? contactData?.email ?? '',
          phone: updatedContact?.phone ?? variables?.contact?.phone ?? contactData?.phone ?? '',
          gender: updatedContact?.gender ?? variables?.profile?.gender ?? contactData?.gender ?? '',
          dob: updatedContact?.dob ?? variables?.profile?.dob ?? contactData?.dob ?? '',
          company:
            updatedContact?.company ?? variables?.profile?.company ?? contactData?.company ?? '',
          webpage:
            updatedContact?.webpage ?? variables?.profile?.webpage ?? contactData?.webpage ?? '',
          title: updatedContact?.title ?? variables?.profile?.title ?? contactData?.title ?? '',
          social: updatedContact?.social || variables?.social || contactData?.social || [],
          address: updatedContact?.address || variables?.address || contactData?.address || [],
          contactPic:
            updatedContact?.contactPic ||
            variables?.profile?.contactPic ||
            contactData?.contactPic ||
            '',
        });
      }
      if (!keepFormDataAfterSave) {
        setDrawerState(false);
        setIsDisable(true);
        setImagePreview(null);
        setValue('avatar', null);
      }
    },
    onError: () => {
      setShowLoader(false);
    },
  });

  const [avatar] = watch(['avatar']);
  const belongsToErrorMessage =
    (errors?.belongsTo as any)?.message || (errors?.belongsTo as any)?.value?.message || '';
  const existingProfilePic = contactData?.profile?.contactPic || contactData?.contactPic || '';
  const hasSelectedNewImage = avatar instanceof File || !!imagePreview;
  const showExistingCustomAvatar =
    !!contactData?._id && !!existingProfilePic && !hasSelectedNewImage;
  const today = new Date().toISOString().split('T')[0];
  const normalizedPrefillPhone = typeof prefillPhone === 'string' ? prefillPhone.trim() : '';
  // Serialised so the reset effect re-runs when the pre-fill VALUES change, not
  // every time a parent re-renders with a fresh object literal.
  const prefillKey = JSON.stringify(prefill || {});
  // Same reason as prefillKey: compare by value, not by object identity.
  const defaultGroupKey = defaultGroup?.value
    ? JSON.stringify({ label: defaultGroup.label, value: defaultGroup.value })
    : '';
  const isEditMode = Boolean(contactData?._id);
  const isSystemGenerated =
    contactData &&
    Array.isArray(contactData.groupMeta) &&
    contactData.groupMeta.some((g: any) => g?.generatedBy === 'SYSTEM');
  const filteredGroupList = isLead
    ? groupList?.filter((group: any) => String(group?.generatedBy || '').toUpperCase() !== 'SYSTEM')
    : groupList;
  const groupOptions = (filteredGroupList || [])?.map((group: any) => {
    const groupName = group?.groupName || '';
    const groupId = group?._id || group?.id || groupName;
    const iconUrl = belongsToIcons[groupName.toUpperCase()] || belongsToIcons['DEFAULT'] || '';
    return {
      label: groupName,
      value: groupId,
      iconUrl,
    };
  });
  const findGroupOptionByToken = (token: string) => {
    const normalizedToken = String(token || '').trim();
    if (!normalizedToken) return null;

    const matchedById = groupOptions?.find(
      (option: any) => String(option?.value || '') === normalizedToken,
    );
    if (matchedById) return matchedById;

    return (
      groupOptions?.find(
        (option: any) =>
          String(option?.label || '').toLowerCase() === normalizedToken.toLowerCase(),
      ) || null
    );
  };

  useEffect(() => {
    setImagePreview(null);
    const safeContactData = contactData && typeof contactData === 'object' ? contactData : null;

    if (safeContactData) {
      setValue('id', safeContactData?._id || safeContactData?.uuid || '');
      const currentValues = getValues();
      const firstName =
        safeContactData?.name?.first ||
        safeContactData?.firstName ||
        safeContactData?.first_name ||
        '';
      const lastName =
        safeContactData?.name?.last ||
        safeContactData?.lastName ||
        safeContactData?.last_name ||
        '';
      const email = safeContactData?.contact?.email || safeContactData?.email;
      const phone = safeContactData?.contact?.phone || safeContactData?.phone;
      const dob = safeContactData?.profile?.dob || safeContactData?.dob;
      const gender = safeContactData?.profile?.gender || safeContactData?.gender;
      const company = safeContactData?.profile?.company || safeContactData?.company;
      const webpage = safeContactData?.profile?.webpage || safeContactData?.webpage;
      const title = safeContactData?.profile?.title || safeContactData?.title;
      const contactPic = safeContactData?.profile?.contactPic || safeContactData?.contactPic;
      const belongsToValue = safeContactData?.belongsTo;
      const groupMetaList = Array.isArray(safeContactData?.groupMeta)
        ? safeContactData.groupMeta
        : [];

      const hasProfilePic = !!contactPic;
      const imageSrcUrl =
        hasProfilePic && user?.company_info?.uuid
          ? contactPic?.startsWith('http')
            ? contactPic
            : `${MEDIA_URL}/${user?.company_info?.uuid}/contact/${encodeURIComponent(contactPic)}`
          : '';
      console.log(imageSrcUrl, 'imageSrcUrl construction debug');

      const genderValue = genderOptions?.find((option) => option?.value === gender);

      setValue(
        'first_name',
        capitalizeFirstLetter(
          firstName || (keepFormDataAfterSave ? currentValues?.first_name : ''),
        ),
      );
      setValue('last_name', lastName || (keepFormDataAfterSave ? currentValues?.last_name : ''));
      setValue('email', email ?? (keepFormDataAfterSave ? currentValues?.email : ''));
      setValue('phone', phone ?? (keepFormDataAfterSave ? currentValues?.phone : ''));
      setValue('dob', dob?.split('T')[0] || (keepFormDataAfterSave ? currentValues?.dob : ''));
      setValue(
        'gender',
        genderValue || (keepFormDataAfterSave ? currentValues?.gender || null : null),
      );
      setValue('company', company ?? (keepFormDataAfterSave ? currentValues?.company : ''));
      setValue('webpage', webpage ?? (keepFormDataAfterSave ? currentValues?.webpage : ''));
      setValue('title', title ?? (keepFormDataAfterSave ? currentValues?.title : ''));
      if (
        gender ||
        dob ||
        webpage ||
        title ||
        safeContactData?.address?.street ||
        safeContactData?.address?.city
      ) {
        setShowMore(true);
      }

      if (safeContactData?._id) {
        const selectedGroupsFromMeta = groupMetaList
          ?.map((item: any) => {
            // Supports both old shape: { id: { _id, groupName } }
            // and new shape: { _id, groupName, generatedBy }
            const groupName = item?.groupName || item?.id?.groupName || '';
            const groupId = item?._id || item?.id?._id || '';
            const matchedOption =
              (groupId ? findGroupOptionByToken(groupId) : null) ||
              (groupName ? findGroupOptionByToken(groupName) : null);

            if (matchedOption) return matchedOption;
            if (!groupName && !groupId) return null;

            const iconUrl =
              belongsToIcons[groupName.toUpperCase()] || belongsToIcons['DEFAULT'] || '';
            return {
              label: groupName || String(groupId || ''),
              value: groupId || groupName || '',
              iconUrl,
            };
          })
          ?.filter((group: any) => Boolean(group?.value || group?.label));

        if (selectedGroupsFromMeta?.length) {
          setValue('belongsTo', selectedGroupsFromMeta);
        } else if (belongsToValue) {
          const fallbackGroupNames = String(belongsToValue)
            .split(',')
            .map((groupName) => groupName.trim())
            .filter(Boolean);
          const fallbackGroups = fallbackGroupNames
            .map((groupName) => {
              const matchedOption = findGroupOptionByToken(groupName);
              if (matchedOption) return matchedOption;

              const iconUrl =
                belongsToIcons[groupName.toUpperCase()] || belongsToIcons['DEFAULT'] || '';
              return {
                label: groupName,
                value: groupName,
                iconUrl,
              };
            })
            ?.filter((group: any) => Boolean(group?.value || group?.label));
          setValue('belongsTo', fallbackGroups);
        }
      } else if (belongsToValue) {
        const firstGroup = String(belongsToValue).split(',')?.[0]?.trim() || '';
        if (firstGroup) {
          const matchedOption = findGroupOptionByToken(firstGroup);
          if (matchedOption) {
            setValue('belongsTo', matchedOption);
          } else {
            const iconUrl =
              belongsToIcons[firstGroup.toUpperCase()] || belongsToIcons['DEFAULT'] || '';
            setValue('belongsTo', {
              label: firstGroup,
              value: firstGroup,
              iconUrl,
            });
          }
        }
      }

      if (
        safeContactData?.social &&
        typeof safeContactData.social === 'object' &&
        !Array.isArray(safeContactData.social)
      ) {
        Object.entries(safeContactData.social).forEach(([key, value]) => {
          setValue(key, value ?? (keepFormDataAfterSave ? currentValues?.[key] : ''));
        });
      }

      if (
        safeContactData?.address &&
        typeof safeContactData.address === 'object' &&
        !Array.isArray(safeContactData.address)
      ) {
        Object.entries(safeContactData.address).forEach(([key, value]) => {
          if (key === 'country') {
            let countryVal = value;
            if (typeof value === 'object' && value !== null) {
              countryVal = (value as any).value || (value as any).label;
            }
            setValue(
              'country',
              countryVal
                ? { label: countryVal, value: countryVal }
                : keepFormDataAfterSave
                  ? currentValues?.country
                  : null,
            );
          } else {
            setValue(key, value ?? (keepFormDataAfterSave ? currentValues?.[key] : ''));
          }
        });
      }

      setValue(
        'avatar',
        imageSrcUrl || (keepFormDataAfterSave ? currentValues?.avatar || null : ''),
      );
      return;
    }

    reset({
      ...contactsInitialValues,
      ...(JSON.parse(prefillKey) as ContactPrefill),
      phone: normalizedPrefillPhone,
    });
    /* Opened from inside a list: that list is the group, already filled in.
       Without it the person picks the group by hand and a lead added from
       inside a list ends up in no list at all. They can still change it. */
    if (defaultGroupKey) setValue('belongsTo', JSON.parse(defaultGroupKey));
    setValue('avatar', null);
  }, [
    contactData,
    defaultGroupKey,
    getValues,
    keepFormDataAfterSave,
    normalizedPrefillPhone,
    prefillKey,
    reset,
    setValue,
    user?.company_info?.uuid,
  ]);

  const savedName = (record: any) =>
    `${record?.name?.first || ''} ${record?.name?.last || ''}`.trim();

  /* Putting the typed name on the person who already has the number.
     The API's save replaces the whole record rather than patching it, so the
     payload has to carry the saved contact back unchanged and swap in nothing
     but the name — send name and number alone and that person loses their
     e-mail, company, address, social handles and every group they are in.
     Only the name changes; the other details typed into this form are not
     saved onto somebody else's contact, which is what the question asked. */
  const handleUpdateDuplicateName = () => {
    if (!duplicate?.existing?._id) return;
    const existing = duplicate.existing;

    const socialKeys = ['twitter', 'facebook', 'linkedin', 'whatsapp', 'instagram', 'telegram'];
    const social = Object.fromEntries(
      socialKeys
        .map((key) => [key, String(existing?.social?.[key] ?? '').trim()])
        .filter(([, value]) => Boolean(value)),
    );

    const groupIds = (Array.isArray(existing?.groupMeta) ? existing.groupMeta : [])
      .map((group: any) => String(group?._id || group?.id || group || ''))
      .filter(Boolean)
      .join(',');

    const gender = String(existing?.profile?.gender || '').toUpperCase();
    const dob = existing?.profile?.dob;
    const country = existing?.address?.country;

    setShowLoader(true);
    setDuplicate(null);
    upsertUserContact({
      contact_uuid: existing._id,
      name: { first: duplicate.first, last: duplicate.last },
      contact: {
        email: existing?.contact?.email || '',
        phone: existing?.contact?.phone || '',
      },
      profile: {
        gender: ['M', 'F', 'O'].includes(gender) ? gender : '',
        dob: dob && moment(dob).isValid() ? moment(dob).format('YYYY-MM-DD') : '',
        title: existing?.profile?.title || '',
        company: existing?.profile?.company || '',
        webpage: existing?.profile?.webpage || '',
        contactPic: existing?.profile?.contactPic || '',
      },
      address: {
        street: existing?.address?.street || '',
        city: existing?.address?.city || '',
        state: existing?.address?.state || '',
        zipcode: existing?.address?.zipcode || '',
        /* The API takes a country as an object and rejects anything else, and
           older records hold a bare string. Sent only when it is the shape the
           API accepts; the rest of the address still gets through. */
        ...(country && typeof country === 'object' ? { country } : {}),
      },
      ...(Object.keys(social).length ? { social } : {}),
      type: existing?.type || kind,
      ...(groupIds ? { belongsTo: groupIds } : {}),
    }).catch(() => undefined);
  };

  const onSubmit = async (data: ContactFormValues) => {
    if (showLoader) return;

    const {
      first_name,
      last_name,
      email,
      phone,
      gender,
      dob,
      avatar,
      company,
      webpage,
      twitter,
      facebook,
      linkedin,
      whatsapp,
      instagram,
      telegram,
      street,
      city,
      state,
      zipcode,
      country,
      belongsTo,
      // notes,
      ...rest
    } = data;
    const selectedBelongsTo = Array.isArray(belongsTo)
      ? belongsTo
          ?.map((item: any) => item?.value)
          ?.filter((value: string) => Boolean(value))
          ?.join(',')
      : belongsTo?.value || '';

    const socialHandles = Object.fromEntries(
      Object.entries({ twitter, facebook, linkedin, whatsapp, instagram, telegram })
        .map(([key, value]) => [key, String(value ?? '').trim()])
        .filter(([, value]) => Boolean(value)),
    );

    const payload: Record<string, any> = {
      name: {
        first: first_name || '',
        last: last_name || '',
      },
      contact: {
        email: email || '',
        phone: phone?.includes('+') ? phone : `+${phone}`,
      },
      profile: {
        gender: gender?.value || '',
        dob: dob ? moment(dob).format('YYYY-MM-DD') : '',
        title: rest.title || '',
        company: company || '',
        webpage: webpage || '',
        contactPic: contactData?.contactPic || '',
      },
      address: {
        street: street || '',
        city: city || '',
        state: state || '',
        zipcode: zipcode || '',
        ...(country?.value ? { country: country } : {}),
      },
      /* Only handles that were actually filled in. Sending every key with an
         empty string made the API reject the whole save with `"social.whatsapp"
         is not allowed`, so no contact could be created at all — with or
         without a WhatsApp. When none are filled the key is omitted entirely. */
      ...(Object.keys(socialHandles).length ? { social: socialHandles } : {}),
      type: kind,
      ...(selectedBelongsTo ? { belongsTo: selectedBelongsTo } : {}),
    };

    if (contactData?._id) payload.contact_uuid = contactData._id;
    try {
      setShowLoader(true);

      if ((!contactData?.contactPic && avatar) || avatar instanceof File) {
        const uploadMediaResponse = await uploadMediaMutate({
          uuid: user?.company_info?.uuid,
          type: 'contact',
          file_name: (avatar as File).name || 'contact_avatar',
        });
        const result = uploadMediaResponse?.data?.data?.result;
        /* The photo is the one optional thing on this form, so it must never
           be what stops the save. Every one of these paths used to end in
           nothing at all: no mutation fired, the loader was never cleared, and
           Submit sat disabled behind a spinner with no error and no way back
           except reloading the page. The record goes in without the picture
           instead, and says so. */
        const saveRecord = () => {
          if (contactData?._id) {
            upsertUserContact(payload);
          } else {
            addUserContact(payload);
          }
        };
        const savePhotoless = () => {
          payload.profile.contactPic = contactData?.contactPic || '';
          handleAlert({
            text: 'The photo could not be uploaded, so it has not been saved. You can add it from this record later.',
            type: 'error',
          });
          saveRecord();
        };

        if (result?.file_name && result?.url) {
          payload.profile.contactPic = result.file_name;
          let uploadOk = false;
          try {
            const uploadFileResponse = await fetch(result.url, {
              method: 'PUT',
              body: avatar as File,
            });
            uploadOk = uploadFileResponse.ok;
          } catch {
            uploadOk = false;
          }
          if (uploadOk) {
            saveRecord();
          } else {
            savePhotoless();
          }
        } else {
          savePhotoless();
        }
      } else if (contactData?.contactPic && !avatar) {
        payload.profile.contactPic = null;
        if (contactData?._id) {
          upsertUserContact(payload);
        } else addUserContact(payload);
      } else {
        if (contactData?._id) {
          upsertUserContact(payload);
        } else {
          addUserContact(payload);
        }
      }
    } catch (error) {
      setShowLoader(false);
      return error;
    }
  };

  /* This dialog scrolls, and several fields sit below the fold - so a rejected
     Phone Number could be marked in red on a part of the form nobody was
     looking at, leaving the Save button apparently doing nothing. react-hook-
     form focuses the first invalid field it registered, but the phone and the
     selects are set through setValue rather than register, so it cannot reach
     them. This brings whichever field actually failed into view and puts the
     cursor in it. */
  const focusFirstInvalidField = (formErrors: Record<string, unknown>) => {
    const firstName = Object.keys(formErrors)[0];
    if (!firstName) return;
    const field = document.querySelector<HTMLElement>(`[name="${firstName}"]`);
    if (!field) return;
    field.scrollIntoView({ behavior: 'smooth', block: 'center' });
    field.focus({ preventScroll: true });
  };

  return (
    <form
      className="w-full flex flex-col gap-2 justify-between h-full min-h-0"
      onSubmit={handleSubmit(onSubmit, focusFirstInvalidField)}
    >
      <RequiredFieldsProvider schema={newContactValidationSchema}>
        {/* <div className={`flex flex-col gap-4 ${isDisable?'h-[calc(100vh_-_10rem)]':'h-[calc(100vh_-_14rem)]'} overflow-auto pr-3`}> */}
        {/* px-1.5 is not decoration: this container scrolls, so it clips anything
          that reaches outside it. The focus ring sits 2px off a field and is
          2px wide, and with no left padding at all its left edge was sliced
          straight off. 6px each side clears the ring and makes the two sides
          symmetric — it used to have 4px on the right and none on the left. */}
        <div className="flex flex-col flex-1 min-h-0 overflow-auto gap-4 px-1.5 pt-2 pb-4">
          {!isDisable && (
            /* It was a bare grey circle: nothing said it could be clicked, and a
             screen reader had no name to read for it. Same control, now with a
             name beside it and one for assistive tech too. */
            <div className="flex items-center gap-3">
              <label
                htmlFor="file-upload"
                aria-label={avatar || imagePreview ? 'Change the photo' : 'Add a photo'}
                className="rounded-full border border-gray-200 relative w-14 h-14 cursor-pointer shrink-0"
              >
                {watch('avatar') || imagePreview || avatar ? (
                  <div className="h-full w-full rounded-full relative group">
                    {showExistingCustomAvatar ? (
                      <CustomAvatar
                        name={`${watch('first_name') || ''} ${watch('last_name') || ''}`.trim()}
                        image={existingProfilePic}
                        size="56"
                        type="contact"
                        isActivityInfo={false}
                      />
                    ) : (
                      <AuthenticatedImage
                        src={
                          imagePreview ||
                          (watch('avatar') instanceof File
                            ? URL.createObjectURL(watch('avatar'))
                            : typeof avatar === 'string'
                              ? avatar
                              : '')
                        }
                        alt="Preview"
                        className="rounded-full object-cover h-14 w-14"
                        loading="lazy"
                      />
                    )}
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
                        setValue('avatar', null);
                        if (fileInputRef.current) {
                          fileInputRef.current.value = '';
                        }
                      }}
                      className="absolute cursor-pointer top-0 right-0 w-4 h-4 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                      title="Remove image"
                    >
                      <X className="text-white size-3" />
                    </button>
                  </div>
                ) : (
                  <div className="h-14 w-14 bg-gray-500 rounded-full flex items-center justify-center">
                    <Icon name="User" className="text-white w-10 h-10" />
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  id="file-upload"
                  type="file"
                  className="hidden"
                  accept="image/*"
                  onClick={(e) => {
                    e.currentTarget.value = '';
                  }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file || !validateFileSize(MAX_FILE_SIZE, file)) return;
                    setValue('avatar', file);
                    setImagePreview(URL.createObjectURL(file));
                  }}
                  disabled={isDisable}
                />
              </label>
              <label htmlFor="file-upload" className="min-w-0 cursor-pointer">
                <span className="block text-sm font-medium text-gray-800">
                  {avatar || imagePreview ? 'Change photo' : 'Add a photo'}
                </span>
                <span className="block text-xs text-gray-500">Optional</span>
              </label>
            </div>
          )}

          {/* Am I saving a lead or a contact? Asked here rather than inferred
            from whichever screen opened this form. A saved record shows its
            kind read-only: flipping it would move the person between the
            directory and the dialer behind their back. */}
          {!isDisable && (
            <div className="flex flex-col gap-1.5">
              <Label>Saving as</Label>
              {isEditingRecord ? (
                <span className="inline-flex w-fit items-center rounded-md bg-gray-100 px-2 py-1 text-sm font-medium text-gray-700">
                  {kindLabel(kind)}
                </span>
              ) : (
                <div className="flex gap-2">
                  {[CONTACT_KIND.CONTACT, CONTACT_KIND.LEAD].map((option) => {
                    const active = kind === option;
                    return (
                      <button
                        key={option}
                        type="button"
                        onClick={() => {
                          if (option === kind) return;
                          setKind(option);
                          /* The groups on offer are filtered by kind, so a
                           selection made under the old kind would save this
                           person into a list of the other sort. */
                          setValue('belongsTo', null);
                        }}
                        aria-pressed={active}
                        className={`flex-1 rounded-lg border px-3 py-2 text-left transition ${
                          active
                            ? 'border-primary bg-primary/5'
                            : 'border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        <span className="block text-sm font-semibold text-gray-800">
                          {kindLabel(option)}
                        </span>
                        <span className="block text-xs text-gray-500">
                          {option === CONTACT_KIND.LEAD
                            ? 'Can be dialled by a campaign'
                            : 'Lives in the directory only'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="flex gap-4 flex-col">
            <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
              <Input
                label={'First Name'}
                required
                {...register('first_name')}
                placeholder="Enter first name"
                type="text"
                error={errors?.first_name?.message}
                disabled={isDisable}
                maxLength={50}
              />

              <Input
                label={'Last Name'}
                {...register('last_name')}
                placeholder="Enter last name"
                type="text"
                error={errors?.last_name?.message}
                disabled={isDisable}
                maxLength={50}
              />
            </div>
            <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
              <Input
                {...register('email')}
                placeholder="Enter email"
                type="email"
                label={'Email'}
                error={errors?.email?.message}
                disabled={isDisable}
              />
              <div className="flex flex-col gap-1.5 w-full">
                <div className="flex items-center justify-between">
                  <Label required>Phone Number</Label>
                  {errors?.phone?.message && <ErrorTooltip text={errors?.phone?.message} />}
                </div>
                <div className="flex gap-1">
                  <PhoneInput
                    country={'us'}
                    value={watch('phone')}
                    onChange={(value) => {
                      setValue('phone', value, {
                        shouldValidate: true,
                      });
                    }}
                    containerClass={errors?.phone?.message ? 'phone-error' : ''}
                    disabled={isDisable}
                    inputProps={{ name: 'phone' }}
                  />
                </div>
                {/* The reason, in words, under the field. This is hand-built
                    rather than a shared Input, and it carried only the red
                    tooltip icon beside the label - so a rejected number showed
                    a red box and no way to find out what was wrong with it
                    without hovering an icon. */}
                {errors?.phone?.message ? (
                  <p className="text-xs leading-snug text-red-600">
                    {String(errors.phone.message)}
                  </p>
                ) : null}
              </div>
            </div>
            {isEditMode && extraPhones.length ? (
              <div className="flex flex-col gap-1.5">
                <Label>Other numbers</Label>
                <ul className="flex flex-col gap-1">
                  {extraPhones.map((p) => (
                    <li
                      key={p.number}
                      className="flex items-center justify-between rounded-md border border-gray-200 px-3 py-1.5 text-sm"
                    >
                      <span>
                        <span className="text-gray-900">{p.number}</span>
                        <span className="ml-2 text-xs uppercase tracking-wide text-gray-500">
                          {p.label || 'other'}
                        </span>
                      </span>
                      {!isDisable ? (
                        <button
                          type="button"
                          className="text-xs text-red-600 hover:underline"
                          disabled={removingPhone}
                          onClick={() =>
                            removePhone({ contact_id: String(contactData?._id), phone: p.number })
                          }
                        >
                          Remove
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
              <Input
                placeholder="Enter company"
                {...register('company')}
                label="Company"
                error={errors?.company?.message}
                disabled={isDisable}
                maxLength={50}
              />
            </div>
            {/* Everything a phone hides behind "More": details, social, address.
              Open when a saved contact already has any of it, so editing never
              hides what is there. */}
            <button
              type="button"
              className="self-start text-sm font-medium text-primary hover:underline"
              onClick={() => setShowMore((v) => !v)}
            >
              {showMore ? 'Fewer details' : 'More details'}
            </button>
            {showMore ? (
              <>
                <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
                  <CustomSelect
                    label={'Gender'}
                    options={genderOptions}
                    handleChange={(value: any) =>
                      setValue(
                        `gender`,
                        {
                          value: value?.value,
                          label: value?.label,
                        },
                        {
                          shouldValidate: true,
                        },
                      )
                    }
                    value={watch('gender')}
                    isDisabled={isDisable}
                  />
                  <div className="flex flex-col gap-1.5 w-full">
                    <Input
                      type="date"
                      {...register('dob')}
                      label="Birth Date"
                      error={errors?.dob?.message}
                      disabled={isDisable}
                      max={today}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
                  <Input
                    placeholder="Enter webpage"
                    {...register('webpage')}
                    label="Webpage"
                    error={errors?.webpage?.message}
                    disabled={isDisable}
                    maxLength={150}
                  />
                </div>
                <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
                  <Input
                    placeholder="Enter title"
                    {...register('title')}
                    label="Title"
                    error={errors?.title?.message}
                    disabled={isDisable}
                    maxLength={50}
                  />
                  <Input
                    placeholder="Enter twitter ID"
                    {...register('twitter')}
                    label="Twitter ID"
                    error={errors?.twitter?.message}
                    disabled={isDisable}
                    // maxLength={150}
                  />
                </div>

                <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
                  <Input
                    placeholder="Enter facebook ID"
                    {...register('facebook')}
                    label="Facebook ID"
                    error={errors?.facebook?.message}
                    disabled={isDisable}
                  />
                  <Input
                    placeholder="Enter linkedin ID"
                    {...register('linkedin')}
                    label="Linkedin ID"
                    error={errors?.linkedin?.message}
                    disabled={isDisable}
                  />
                </div>

                {/* The channels this contact can be reached on. They live in the same
              `social` map as the profiles above — the server takes whatever
              keys it is given — so Directory can offer a real action per
              channel instead of only dialling a number. */}
                <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
                  <Input
                    placeholder="e.g. +1 256 808 1010"
                    {...register('whatsapp')}
                    label="WhatsApp number"
                    error={errors?.whatsapp?.message}
                    disabled={isDisable}
                  />
                  <Input
                    placeholder="e.g. @acme"
                    {...register('instagram')}
                    label="Instagram handle"
                    error={errors?.instagram?.message}
                    disabled={isDisable}
                  />
                </div>

                <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
                  <Input
                    placeholder="e.g. @acme"
                    {...register('telegram')}
                    label="Telegram handle"
                    error={errors?.telegram?.message}
                    disabled={isDisable}
                  />
                </div>

                <div className="flex flex-col w-full gap-4">
                  <p className="font-semibold text-gray-900">Address Information</p>
                  <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
                    <Input
                      placeholder="Enter street"
                      {...register('street')}
                      label="Street"
                      error={errors?.street?.message}
                      disabled={isDisable}
                      // maxLength={120}
                    />
                    <Input
                      placeholder="Enter city"
                      {...register('city')}
                      label="City"
                      error={errors?.city?.message}
                      disabled={isDisable}
                      maxLength={50}
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
                    <Input
                      placeholder="Enter state"
                      {...register('state')}
                      label="State"
                      error={errors?.state?.message}
                      disabled={isDisable}
                      maxLength={50}
                    />
                    <Input
                      placeholder="Enter zipcode"
                      {...register('zipcode')}
                      label="ZIP Code"
                      error={errors?.zipcode?.message}
                      disabled={isDisable}
                      maxLength={10}
                    />
                  </div>
                  <div className="flex gap-4 flex-wrap relative">
                    <CustomSelect
                      label={'Country'}
                      options={countryList?.map((country: any) => ({
                        label: country?.name || '',
                        value: country?.name || '',
                      }))}
                      handleChange={(value) => {
                        setValue('country', value, { shouldValidate: true });
                      }}
                      value={watch('country')}
                      placeholder={'Select Country'}
                      error={errors?.country?.message}
                      isDisabled={isDisable}
                    />
                  </div>
                </div>
              </>
            ) : null}
            {!isSystemGenerated && (
              <div className="flex gap-4 flex-wrap relative">
                <div className="flex flex-col gap-1.5 w-full">
                  <div className="flex items-center justify-between">
                    <Label>Select Group</Label>
                    {belongsToErrorMessage && <ErrorTooltip text={belongsToErrorMessage} />}
                  </div>
                  <div className="flex w-full selectBox">
                    <Select
                      isDisabled={isDisable}
                      isMulti={isEditMode}
                      closeMenuOnSelect={!isEditMode}
                      isClearable={false}
                      classNamePrefix="select-group"
                      value={
                        isEditMode
                          ? watch('belongsTo') || []
                          : watch('belongsTo') && typeof watch('belongsTo')?.value !== 'undefined'
                            ? watch('belongsTo')
                            : null
                      }
                      onChange={(value) => {
                        setValue('belongsTo', value, { shouldValidate: true });
                      }}
                      options={groupOptions}
                      /* "No options" is the library's words, not ours, and it
                         reads like a fault rather than an empty shelf. */
                      noOptionsMessage={() => `No ${groupLabel(kind, { lower: true })}s yet`}
                      placeholder="Select Group"
                      className={`w-full ${belongsToErrorMessage ? 'select-group-control-error' : ''}`}
                      menuPlacement="top"
                      formatOptionLabel={(option: any) => (
                        <div className="flex items-center gap-2 min-w-0">
                          {/* {option?.iconUrl ? (
                                                        <img
                                                            src={option?.iconUrl}
                                                            alt={option?.label || 'Group'}
                                                            className="w-4 h-4 rounded-full object-contain shrink-0"
                                                            onError={(e) => {
                                                                e.currentTarget.style.display = 'none';
                                                            }}
                                                        />
                                                    ) : null} */}
                          <span className="truncate">{option?.label}</span>
                        </div>
                      )}
                      menuPortalTarget={document.body}
                      menuShouldBlockScroll={true}
                      menuShouldScrollIntoView={true}
                      styles={{
                        menuPortal: (base) => ({
                          ...base,
                          zIndex: 9999,
                          pointerEvents: 'auto',
                        }),
                        menu: (base) => ({
                          ...base,
                          position: 'relative',
                          zIndex: 9999,
                        }),
                      }}
                      components={{
                        Menu: (props) => (
                          <components.Menu
                            {...props}
                            innerProps={{
                              ...props.innerProps,
                              onWheel: (e) => e.stopPropagation(),
                            }}
                          />
                        ),
                      }}
                    />
                  </div>
                </div>
              </div>
            )}
            {/* <div className="flex flex-col w-full gap-4">
            <p className="font-semibold text-gray-900">Notes Information</p>
            <div className="flex gap-4 relative">
              <div className="flex flex-col gap-1.5 w-full">
                <div className="flex items-center justify-between">
                  <Label>Notes</Label>
                </div>
                <div className="relative w-full">
                  <div className="flex">
                    <textarea
                      className="border normal-case focus:outline-none disabled:bg-gray-300 disabled:text-slate-500 disabled:border-gray-200 disabled:shadow-none text-gray-700 placeholder:text-gray-700 bg-white shadow-sm text-sm rounded-xl w-full p-3 min-h-10 border-gray-300 focus:shadow-secondary/5 focus:ring-white shadow-secondary/5 focus:border-primary hover:border-primary resize-none"
                      placeholder="Enter notes"
                      rows={4}
                      {...register(`notes`)}
                      disabled={isDisable}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div> */}
          </div>
        </div>
        {!isDisable && (
          <div className="flex shrink-0 pt-2 justify-end gap-2 border-t border-gray-100 bg-white">
            {!hideCancelButton ? (
              <Button type="button" variant="transparent" onClick={attemptCancel}>
                Cancel
              </Button>
            ) : null}
            <Button
              variant={'primary'}
              type="submit"
              disabled={
                showLoader || PendingAddContact || PendingUpdateContact || PendingImageUpload
              }
            >
              {PendingAddContact || PendingUpdateContact || PendingImageUpload || showLoader ? (
                <div className="flex items-center justify-center p-5">
                  <Loader variant="blue" size="sm" />
                </div>
              ) : isEditingRecord ? (
                'Save changes'
              ) : (
                /* "Submit" named the mechanism, not the outcome. */
                `Add ${kindLabel(kind, { lower: true })}`
              )}
            </Button>
          </div>
        )}

        <AlertConfirm {...discardConfirmProps} />

        {/* The number is taken. Who by, and is this the name it should carry? */}
        {duplicate ? (
          <AlertConfirm
            open
            setOpen={(open: boolean) => {
              if (!open) setDuplicate(null);
            }}
            headerText="This number is already saved"
            apiLoading={PendingUpdateContact}
            confirmBtnText="Update name"
            closeBtnText="Cancel"
            descriptionTextComp={
              <span className="flex flex-col gap-2 text-sm text-900/80">
                <span>
                  <b>{duplicate.existing?.contact?.phone || ''}</b> is already saved as{' '}
                  <b>{savedName(duplicate.existing) || 'a contact with no name'}</b>.
                </span>
                <span>
                  Update that name to <b>{`${duplicate.first} ${duplicate.last}`.trim()}</b>?
                  Nothing else on the saved {kindLabel(kind, { lower: true })} changes, and the
                  other details filled in here are not saved.
                </span>
              </span>
            }
            onConfirm={handleUpdateDuplicateName}
          />
        ) : null}
      </RequiredFieldsProvider>
    </form>
  );
};

export default CreateContactNew;
