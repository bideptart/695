import { useEffect, useMemo, useRef, useState, type FC } from 'react';
import * as yup from 'yup';
import { yupResolver } from '@hookform/resolvers/yup';
import { useFieldArray, useForm } from 'react-hook-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { RemoveIcon } from '@/assets/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import CustomSelect from '@/components/custom/custom-select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { handleAlert } from '@/lib/utils';
import {
  createWhatsappAdminTemplate,
  type WhatsappTemplateProvider,
  submitWhatsappAdminTemplate,
  templateErrorMessage,
  updateWhatsappAdminTemplate,
} from '@/services/api/whatsapp-broadcast-api';
import TemplatePreview from './preview';

interface IUpsertWhatsappTemplateProps {
  setDrawerState: () => void;
  initialData?: any;
  numbers: any[];
  onCancel?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

const CATEGORY_OPTIONS = [
  { label: 'Marketing', value: 'marketing' },
  { label: 'Utility', value: 'utility' },
  { label: 'Authentication', value: 'authentication' },
];

const LANGUAGE_OPTIONS = [
  { label: 'English (US)', value: 'en_US' },
  { label: 'English (UK)', value: 'en_GB' },
  { label: 'Hindi', value: 'hi' },
  { label: 'Spanish', value: 'es' },
  { label: 'French', value: 'fr' },
  { label: 'German', value: 'de' },
  { label: 'Portuguese (BR)', value: 'pt_BR' },
  { label: 'Arabic', value: 'ar' },
  { label: 'Indonesian', value: 'id' },
];

const HEADER_TYPE_OPTIONS = [
  { label: 'None', value: 'none' },
  { label: 'Text', value: 'TEXT' },
  { label: 'Image', value: 'IMAGE' },
  { label: 'Video', value: 'VIDEO' },
  { label: 'Document', value: 'DOCUMENT' },
];

const BUTTONS_MODE_OPTIONS = [
  { label: 'None', value: 'none' },
  { label: 'Quick Reply', value: 'quick_reply' },
  { label: 'Call to Action', value: 'cta' },
];

const CTA_SUBTYPE_OPTIONS = [
  { label: 'Open URL', value: 'URL' },
  { label: 'Call Phone Number', value: 'PHONE_NUMBER' },
];

const BUTTON_TEXT_MAX_LENGTH = 25;
const MAX_QUICK_REPLIES = 3;
const MAX_CTAS = 2;

type ButtonsMode = 'none' | 'quick_reply' | 'cta';

interface IButtonField {
  type: 'QUICK_REPLY' | 'URL' | 'PHONE_NUMBER';
  text: string;
  value: string;
}

interface IFormValues {
  channel_key: string; // `${provider}:${id}` e.g. meta:1 / twilio:2
  name: string;
  category: string;
  language: string;
  headerType: string;
  headerText: string;
  bodyText: string;
  bodyExamples: string[];
  footerText: string;
  buttons: IButtonField[];
}

const schema = yup.object({
  channel_key: yup.string().required('WhatsApp number is required'),
  name: yup
    .string()
    .required('Name is required')
    .matches(/^[a-z0-9_]{1,100}$/, 'Use only lowercase letters, numbers and underscores'),
  category: yup.string().required('Category is required'),
  language: yup.string().required('Language is required'),
  headerType: yup.string().required(),
  headerText: yup.string().when('headerType', {
    is: 'TEXT',
    then: (s) => s.required('Header text is required').max(60, 'Header text must not exceed 60 characters'),
    otherwise: (s) => s.optional(),
  }),
  bodyText: yup.string().required('Body text is required').max(1024, 'Body text must not exceed 1024 characters'),
  footerText: yup.string().max(60, 'Footer text must not exceed 60 characters').optional(),
  buttons: yup.array().of(
    yup.object({
      type: yup.string().required(),
      text: yup.string().required('Button label is required'),
      value: yup.string().when('type', {
        is: (t: string) => t === 'URL' || t === 'PHONE_NUMBER',
        then: (s) => s.required('Value is required'),
        otherwise: (s) => s.optional(),
      }),
    }),
  ),
});

const extractVariableNumbers = (text: string): number[] => {
  const matches = Array.from(text.matchAll(/{{\s*(\d+)\s*}}/g), (m) => Number(m[1]));
  return Array.from(new Set(matches)).sort((a, b) => a - b);
};

const componentsToFormValues = (components: any[]): Partial<IFormValues> => {
  const list = Array.isArray(components) ? components : [];
  const header = list.find((c) => c?.type === 'HEADER');
  const body = list.find((c) => c?.type === 'BODY');
  const footer = list.find((c) => c?.type === 'FOOTER');
  const buttonsGroup = list.find((c) => c?.type === 'BUTTONS');
  const buttons: any[] = Array.isArray(buttonsGroup?.buttons) ? buttonsGroup.buttons : [];

  return {
    headerType: header?.format || 'none',
    headerText: header?.format === 'TEXT' ? header?.text || '' : '',
    bodyText: body?.text || '',
    bodyExamples: body?.example?.body_text?.[0] || [],
    footerText: footer?.text || '',
    buttons: buttons.map((b) => ({
      type: b.type,
      text: b.text || '',
      value: b.type === 'URL' ? b.url || '' : b.type === 'PHONE_NUMBER' ? b.phone_number || '' : '',
    })),
  };
};

const formValuesToComponents = (values: IFormValues) => {
  const variableNumbers = extractVariableNumbers(values.bodyText);
  const components: any[] = [];

  if (values.headerType !== 'none') {
    components.push(
      values.headerType === 'TEXT'
        ? { type: 'HEADER', format: 'TEXT', text: values.headerText }
        : { type: 'HEADER', format: values.headerType },
    );
  }

  const bodyComponent: any = { type: 'BODY', text: values.bodyText };
  if (variableNumbers.length) {
    bodyComponent.example = { body_text: [variableNumbers.map((n) => values.bodyExamples?.[n - 1] || '')] };
  }
  components.push(bodyComponent);

  if (values.footerText) {
    components.push({ type: 'FOOTER', text: values.footerText });
  }

  if (values.buttons?.length) {
    components.push({
      type: 'BUTTONS',
      buttons: values.buttons.map((b) =>
        b.type === 'URL'
          ? { type: 'URL', text: b.text, url: b.value }
          : b.type === 'PHONE_NUMBER'
            ? { type: 'PHONE_NUMBER', text: b.text, phone_number: b.value }
            : { type: 'QUICK_REPLY', text: b.text },
      ),
    });
  }

  return components;
};

const channelKeyFromInitial = (data?: any) => {
  if (!data) return '';
  if (data.provider === 'twilio' && data.channel_twilio_sms_id) {
    return `twilio:${data.channel_twilio_sms_id}`;
  }
  if (data.channel_whatsapp_id) return `meta:${data.channel_whatsapp_id}`;
  return '';
};

const parseChannelKey = (key: string) => {
  const [provider, id] = String(key || '').split(':');
  return {
    provider: (provider === 'twilio' ? 'twilio' : 'meta') as 'meta' | 'twilio',
    id: Number(id),
  };
};

const UpsertWhatsappTemplate: FC<IUpsertWhatsappTemplateProps> = ({
  setDrawerState,
  initialData,
  numbers,
  onCancel,
  onDirtyChange,
}) => {
  const queryClient = useQueryClient();
  const isEdit = Boolean(initialData?.id);
  const bodyTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const existing = useMemo(() => componentsToFormValues(initialData?.components || []), [initialData]);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    control,
    formState: { errors, isDirty },
  } = useForm<IFormValues>({
    resolver: yupResolver(schema) as any,
    mode: 'onChange',
    defaultValues: {
      channel_key: channelKeyFromInitial(initialData),
      name: initialData?.name || '',
      category: initialData?.category || '',
      language: initialData?.language || '',
      headerType: existing.headerType || 'none',
      headerText: existing.headerText || '',
      bodyText: existing.bodyText || '',
      bodyExamples: existing.bodyExamples || [],
      footerText: existing.footerText || '',
      buttons: existing.buttons || [],
    },
  });

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const { fields, append, remove, replace } = useFieldArray({ control, name: 'buttons' });
  const { ref: registerBodyRef, ...bodyTextField } = register('bodyText');

  const [buttonsMode, setButtonsMode] = useState<ButtonsMode>(() => {
    if (!existing.buttons?.length) return 'none';
    return existing.buttons[0].type === 'QUICK_REPLY' ? 'quick_reply' : 'cta';
  });

  const channelKey = watch('channel_key');
  const headerType = watch('headerType');
  const bodyText = watch('bodyText') || '';
  const buttons = watch('buttons') || [];
  const variableNumbers = useMemo(() => extractVariableNumbers(bodyText), [bodyText]);

  // The mode toggle replaces the whole list when switched, so a quick-reply and a
  // call-to-action button can never coexist — Meta's mixing restriction is enforced
  // by construction rather than by validating after the fact.
  const handleButtonsModeChange = (mode: ButtonsMode) => {
    setButtonsMode(mode);
    replace([]);
  };

  const quickReplyCount = buttons.filter((b) => b?.type === 'QUICK_REPLY').length;
  const ctaCount = buttons.filter((b) => b?.type === 'URL' || b?.type === 'PHONE_NUMBER').length;
  const incompleteButtons = buttons.some((b) => !b?.text?.trim() || (buttonsMode === 'cta' && !b?.value?.trim()));

  // Recomputed plainly on every render (cheap — small array construction) rather
  // than memoized, since a memo keyed on `buttons` lagged a render behind whenever
  // a nested row field (button text/value) changed without the array reference
  // itself changing identity.
  const previewComponents = formValuesToComponents({
    channel_key: channelKey,
    name: watch('name'),
    category: watch('category'),
    language: watch('language'),
    headerType,
    headerText: watch('headerText'),
    bodyText,
    bodyExamples: watch('bodyExamples'),
    footerText: watch('footerText'),
    buttons,
  } as IFormValues);

  const { mutate: mutateSave, isPending: isSaving } = useMutation({
    mutationFn: (payload: TemplatePayload & { id?: number | string }) =>
      isEdit
        ? updateWhatsappAdminTemplate({ ...payload, id: payload.id ?? '' })
        : createWhatsappAdminTemplate(payload),
    onSuccess: (data) => {
      handleAlert({ text: 'Template saved as draft', type: 'success' });
      queryClient.invalidateQueries({ queryKey: ['getWhatsappTemplate'] });
      return data?.data?.data;
    },
    onError: (error: any) => {
      handleAlert({ text: templateErrorMessage(error, 'Failed to save template'), type: 'error' });
    },
  });

  const { mutate: mutateSubmitForApproval, isPending: isSubmitting } = useMutation({
    mutationFn: submitWhatsappAdminTemplate,
    onSuccess: () => {
      handleAlert({ text: 'Template submitted for provider approval', type: 'success' });
      queryClient.invalidateQueries({ queryKey: ['getWhatsappTemplate'] });
      setDrawerState();
    },
    onError: (error: any) => {
      handleAlert({ text: templateErrorMessage(error, 'Failed to submit template'), type: 'error' });
    },
  });

  const insertVariable = () => {
    const nextNumber = (variableNumbers[variableNumbers.length - 1] || 0) + 1;
    const token = `{{${nextNumber}}}`;
    const textarea = bodyTextareaRef.current;
    const start = textarea?.selectionStart ?? bodyText.length;
    const end = textarea?.selectionEnd ?? bodyText.length;
    const nextValue = `${bodyText.slice(0, start)}${token}${bodyText.slice(end)}`;
    setValue('bodyText', nextValue, { shouldValidate: true, shouldDirty: true });
    requestAnimationFrame(() => {
      textarea?.focus();
      const cursor = start + token.length;
      textarea?.setSelectionRange(cursor, cursor);
    });
  };

  type TemplatePayload = {
    provider: WhatsappTemplateProvider;
    channel_whatsapp_id?: number | string;
    channel_twilio_sms_id?: number | string;
    name: string;
    language: string;
    category: string;
    components: any[];
  };

  const buildPayload = (values: IFormValues): TemplatePayload => {
    const { provider, id } = parseChannelKey(values.channel_key);
    return {
      provider,
      ...(provider === 'twilio'
        ? { channel_twilio_sms_id: id }
        : { channel_whatsapp_id: id }),
      name: values.name,
      category: values.category,
      language: values.language,
      components: formValuesToComponents(values),
    };
  };

  const onSaveDraft = (values: IFormValues) => {
    const payload = buildPayload(values);
    mutateSave(
      isEdit
        ? { ...payload, id: initialData?.id, provider: initialData?.provider || payload.provider }
        : payload,
      { onSuccess: () => setDrawerState() },
    );
  };

  const onSubmitForApproval = handleSubmit((values) => {
    const missingExamples = variableNumbers.filter((n) => !values.bodyExamples?.[n - 1]?.trim());
    if (missingExamples.length) {
      handleAlert({
        text: `Add an example value for ${missingExamples.map((n) => `{{${n}}}`).join(', ')} before submitting`,
        type: 'error',
      });
      return;
    }
    if (incompleteButtons) {
      handleAlert({
        text:
          buttonsMode === 'cta'
            ? 'All CTA buttons need text + URL/phone.'
            : 'All Quick Reply buttons need text.',
        type: 'error',
      });
      return;
    }

    const payload = buildPayload(values);
    const provider = (initialData?.provider || payload.provider) as 'meta' | 'twilio';
    if (isEdit) {
      mutateSave(
        { ...payload, id: initialData?.id, provider },
        { onSuccess: () => mutateSubmitForApproval({ id: initialData?.id, provider }) },
      );
    } else {
      mutateSave(payload, {
        onSuccess: (data: any) =>
          mutateSubmitForApproval({
            id: data?.data?.data?.id,
            provider: data?.data?.data?.provider || provider,
          }),
      });
    }
  });

  const isLocked = ['pending', 'approved'].includes(initialData?.status);

  const numberOptions = numbers.map((n) => ({
    label: n.label || `${n.display_phone_number || n.phone_number} (${n.provider === 'twilio' ? 'Twilio' : 'Meta'})`,
    value: `${n.provider}:${n.channel_twilio_sms_id || n.channel_whatsapp_id || n.id}`,
  }));

  return (
    <form
      onSubmit={handleSubmit(onSaveDraft)}
      className="flex h-full flex-col gap-4 overflow-y-auto p-4"
    >
      <div className="grid grid-cols-2 gap-4">
        <CustomSelect
          label="WhatsApp number"
          options={numberOptions}
          value={numberOptions.find((o) => o.value === channelKey)}
          handleChange={(option: any) => setValue('channel_key', option.value, { shouldValidate: true })}
          isDisabled={isLocked}
          error={errors?.channel_key?.message}
          placeholder={numbers.length ? 'Select a number' : 'No WhatsApp numbers connected'}
        />
        <Input
          label={
            <span>
              Name <span className="text-destructive">*</span>
            </span>
          }
          placeholder="e.g. order_update"
          disabled={isLocked}
          error={errors?.name?.message}
          {...register('name')}
        />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <CustomSelect
          label="Category"
          options={CATEGORY_OPTIONS}
          value={CATEGORY_OPTIONS.find((o) => o.value === watch('category'))}
          handleChange={(option: any) => setValue('category', option.value, { shouldValidate: true })}
          isDisabled={isLocked}
          error={errors?.category?.message}
        />
        <CustomSelect
          label="Language"
          options={LANGUAGE_OPTIONS}
          value={LANGUAGE_OPTIONS.find((o) => o.value === watch('language'))}
          handleChange={(option: any) => setValue('language', option.value, { shouldValidate: true })}
          isDisabled={isLocked}
          error={errors?.language?.message}
        />
      </div>

      <div className="grid grid-cols-2 gap-4 items-start">
        <CustomSelect
          label="Header"
          options={HEADER_TYPE_OPTIONS}
          value={HEADER_TYPE_OPTIONS.find((o) => o.value === headerType)}
          handleChange={(option: any) => setValue('headerType', option.value)}
          isDisabled={isLocked}
        />
        {headerType === 'TEXT' && (
          <Input
            label="Header text"
            placeholder="e.g. Order Confirmed"
            maxLength={60}
            disabled={isLocked}
            error={errors?.headerText?.message}
            {...register('headerText')}
          />
        )}
        {headerType !== 'TEXT' && headerType !== 'none' && (
          <p className="text-xs text-gray-500 dark:text-muted-foreground pt-8">
            Media is attached when the template is used to send a message, not here.
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1.5 w-full">
        <div className="flex items-center justify-between">
          <Label>
            Body <span className="text-destructive">*</span>
          </Label>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant={'secondary'} className="h-8 px-3 text-xs" disabled={isLocked}>
                {'{ }'} Add variable
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={insertVariable}>
                Insert {`{{${(variableNumbers[variableNumbers.length - 1] || 0) + 1}}}`}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <textarea
          placeholder="Hi {{1}}, your order has shipped."
          rows={5}
          disabled={isLocked}
          ref={(node) => {
            registerBodyRef(node);
            bodyTextareaRef.current = node;
          }}
          className="w-full rounded-lg border border-gray-300 dark:border-border bg-white dark:bg-card px-3 py-2 text-sm text-gray-900 dark:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 disabled:opacity-60"
          {...bodyTextField}
        />
        {errors?.bodyText?.message && (
          <span className="text-xs text-destructive">{errors.bodyText.message}</span>
        )}
        <span className="text-xs text-gray-500 dark:text-muted-foreground text-right">
          {bodyText.length}/1024 characters
        </span>

        {variableNumbers.length > 0 && (
          <div className="flex flex-col gap-2 rounded-lg bg-gray-50 dark:bg-muted/40 p-3">
            <span className="text-xs font-medium text-gray-700 dark:text-foreground">
              Example values (required before submitting for approval)
            </span>
            {variableNumbers.map((n) => (
              <Input
                key={n}
                label={`{{${n}}}`}
                placeholder="e.g. John"
                disabled={isLocked}
                {...register(`bodyExamples.${n - 1}` as const)}
              />
            ))}
          </div>
        )}
      </div>

      <Input
        label="Footer"
        placeholder="Optional footer text"
        maxLength={60}
        disabled={isLocked}
        error={errors?.footerText?.message}
        {...register('footerText')}
      />

      <div className="flex flex-col gap-2 rounded-xl border border-gray-200 dark:border-border p-4">
        <Label>Buttons (optional)</Label>
        <p className="text-xs text-gray-500 dark:text-muted-foreground">
          Quick Reply buttons trigger an inbound webhook when tapped. Call-to-Action buttons open a
          URL or dial a phone. Cannot mix the two — Meta restriction.
        </p>

        <div className="flex rounded-lg border border-gray-300 dark:border-border overflow-hidden w-fit">
          {BUTTONS_MODE_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              disabled={isLocked}
              onClick={() => handleButtonsModeChange(option.value as ButtonsMode)}
              className={`px-4 py-1.5 text-sm font-medium ${
                buttonsMode === option.value
                  ? 'bg-primary text-white'
                  : 'bg-white dark:bg-card text-gray-700 dark:text-foreground'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        {buttonsMode !== 'none' && (
          <>
            {fields.map((field, index) => (
              <div
                key={field.id}
                className="flex flex-col gap-2 rounded-lg bg-gray-50 dark:bg-muted/40 p-3"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  {buttonsMode === 'cta' && (
                    <CustomSelect
                      label="Type"
                      className="sm:w-44"
                      options={CTA_SUBTYPE_OPTIONS}
                      value={CTA_SUBTYPE_OPTIONS.find((o) => o.value === buttons?.[index]?.type)}
                      handleChange={(option: any) => setValue(`buttons.${index}.type`, option.value)}
                      isDisabled={isLocked}
                    />
                  )}
                  <Input
                    label={`Button text (max ${BUTTON_TEXT_MAX_LENGTH})`}
                    placeholder="e.g. Track order"
                    maxLength={BUTTON_TEXT_MAX_LENGTH}
                    disabled={isLocked}
                    error={errors?.buttons?.[index]?.text?.message}
                    {...register(`buttons.${index}.text` as const)}
                  />
                  <Button
                    type="button"
                    variant={'destructiveOutline'}
                    className="h-10 w-10 shrink-0 p-0"
                    disabled={isLocked}
                    onClick={() => remove(index)}
                  >
                    <RemoveIcon className="w-4 h-4" />
                  </Button>
                </div>
                {buttonsMode === 'cta' && (
                  <Input
                    placeholder={
                      buttons?.[index]?.type === 'PHONE_NUMBER'
                        ? '+15551234567'
                        : 'https://example.com/{{1}}'
                    }
                    disabled={isLocked}
                    error={errors?.buttons?.[index]?.value?.message}
                    {...register(`buttons.${index}.value` as const)}
                  />
                )}
              </div>
            ))}

            <Button
              type="button"
              variant={'transparent'}
              className="w-fit px-0 text-primary"
              disabled={
                isLocked ||
                (buttonsMode === 'quick_reply' && quickReplyCount >= MAX_QUICK_REPLIES) ||
                (buttonsMode === 'cta' && ctaCount >= MAX_CTAS)
              }
              onClick={() =>
                append(
                  buttonsMode === 'cta'
                    ? { type: 'URL', text: '', value: '' }
                    : { type: 'QUICK_REPLY', text: '', value: '' },
                )
              }
            >
              + Add {buttonsMode === 'cta' ? 'CTA' : 'Quick Reply'} button
            </Button>

            {incompleteButtons && (
              <span className="text-xs text-destructive">
                All {buttonsMode === 'cta' ? 'CTA buttons need text + URL/phone' : 'Quick Reply buttons need text'}.
              </span>
            )}
            {((buttonsMode === 'quick_reply' && quickReplyCount >= MAX_QUICK_REPLIES) ||
              (buttonsMode === 'cta' && ctaCount >= MAX_CTAS)) && (
              <span className="text-xs text-gray-500 dark:text-muted-foreground">
                Maximum of {buttonsMode === 'cta' ? MAX_CTAS : MAX_QUICK_REPLIES} {buttonsMode === 'cta' ? 'CTA' : 'Quick Reply'} buttons reached.
              </span>
            )}
          </>
        )}
      </div>

      <TemplatePreview components={previewComponents} />

      <div className="justify-end flex gap-2 pt-2">
        <Button type="button" variant={'transparent'} onClick={() => (onCancel ? onCancel() : setDrawerState())}>
          Cancel
        </Button>
        {!isLocked && (
          <>
            <Button type="submit" variant={'secondary'} disabled={isSaving}>
              {isSaving ? 'Saving...' : 'Save as draft'}
            </Button>
            <Button type="button" variant={'primary'} disabled={isSubmitting} onClick={onSubmitForApproval}>
              {isSubmitting ? 'Submitting...' : 'Submit for provider approval'}
            </Button>
          </>
        )}
      </div>
    </form>
  );
};

export default UpsertWhatsappTemplate;
