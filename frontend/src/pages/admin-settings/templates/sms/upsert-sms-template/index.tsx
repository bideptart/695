import { createSmsBroadcastTemplate, fetchSenderIds, updateSmsBroadcastTemplate } from '@/mock/broadcasting/sms-api';
import type { SmsSenderId } from '@/mock/broadcasting/sms';
import { handleAlert } from '@/lib/utils';
import CustomSelect from '@/components/custom/custom-select';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { yupResolver } from '@hookform/resolvers/yup';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type FC } from 'react';
import { useForm } from 'react-hook-form';
import * as yup from 'yup';

interface IUpsertSmsTemplateProps {
  setDrawerState: () => void;
  initialData?: any;
  onCancel?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

const SMS_TYPE = {
  QUICK: 'quick',
  DLT: 'dlt',
} as const;

type SmsType = (typeof SMS_TYPE)[keyof typeof SMS_TYPE];

const SMS_TYPE_OPTIONS = [
  { label: 'Quick SMS', value: SMS_TYPE.QUICK },
  { label: 'DLT SMS', value: SMS_TYPE.DLT },
];

const DYNAMIC_FIELDS = [
  { label: 'First name', token: '{{first_name}}' },
  { label: 'Last name', token: '{{last_name}}' },
  { label: 'Phone number', token: '{{phone_number}}' },
  { label: 'Company name', token: '{{company_name}}' },
];

const SINGLE_SEGMENT_LIMIT: Record<'text' | 'unicode', number> = { text: 160, unicode: 70 };
const MULTI_SEGMENT_LIMIT: Record<'text' | 'unicode', number> = { text: 153, unicode: 67 };
const MAX_SEGMENTS = 6;

const computeSegments = (bodyText: string, mediaType: 'text' | 'unicode') => {
  const length = bodyText?.length || 0;
  if (length === 0) return 0;
  if (length <= SINGLE_SEGMENT_LIMIT[mediaType]) return 1;
  return Math.ceil(length / MULTI_SEGMENT_LIMIT[mediaType]);
};

const schema = yup.object({
  name: yup
    .string()
    .required('Name is required')
    .matches(/^\S.*\S$|^\S$/, 'Spaces not allowed')
    .max(100, 'Name must not exceed 100 characters'),
  bodyText: yup.string().required('Message body is required'),
  mediaType: yup.string().oneOf(['text', 'unicode']).required(),
  senderId: yup.string().optional(),
  carrierTemplateId: yup.string().when('$smsType', {
    is: SMS_TYPE.DLT,
    then: (s) => s.required('DLT Template ID is required'),
    otherwise: (s) => s.optional(),
  }),
});

interface IFormValues {
  name: string;
  bodyText: string;
  mediaType: 'text' | 'unicode';
  senderId?: string;
  carrierTemplateId?: string;
}

const UpsertSmsTemplate: FC<IUpsertSmsTemplateProps> = ({
  setDrawerState,
  initialData,
  onCancel,
  onDirtyChange,
}) => {
  const queryClient: any = useQueryClient();
  const isEdit = Boolean(initialData?.id ?? initialData?.uuid);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [smsType, setSmsType] = useState<SmsType>(
    initialData?.carrierTemplateId ? SMS_TYPE.DLT : SMS_TYPE.QUICK,
  );
  const [approvedSenders, setApprovedSenders] = useState<SmsSenderId[]>([]);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isDirty },
  } = useForm<IFormValues>({
    resolver: yupResolver(schema),
    mode: 'onChange',
    context: { smsType },
    defaultValues: {
      name: initialData?.name || '',
      bodyText: initialData?.bodyText || '',
      mediaType: initialData?.mediaType === 'unicode' ? 'unicode' : 'text',
      senderId: initialData?.senderId || '',
      carrierTemplateId: initialData?.carrierTemplateId || '',
    },
  });

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    let live = true;
    fetchSenderIds()
      .then((rows) => {
        if (!live) return;
        setApprovedSenders(rows.filter((s) => s.status === 'approved'));
      })
      .catch(() => {
        if (!live) return;
        setApprovedSenders([]);
      });
    return () => {
      live = false;
    };
  }, []);

  const { ref: registerBodyRef, ...bodyTextField } = register('bodyText');

  const bodyText = watch('bodyText') || '';
  const mediaType = watch('mediaType') || 'text';
  const senderId = watch('senderId') || '';

  const senderIdOptions = useMemo(
    () =>
      approvedSenders.map((s) => ({
        value: String(s.id),
        label: `${s.sender_id}${s.entity || s.header ? ` — ${s.entity || s.header}` : ''}`,
      })),
    [approvedSenders],
  );

  const { charLimit, segments } = useMemo(
    () => ({
      charLimit: SINGLE_SEGMENT_LIMIT[mediaType],
      segments: computeSegments(bodyText, mediaType),
    }),
    [bodyText, mediaType],
  );
  const exceedsMaxSegments = segments > MAX_SEGMENTS;

  const { mutate: mutateUpsertTemplate, isPending } = useMutation({
    mutationFn: async (payload: {
      id?: number;
      name: string;
      message: string;
      dlt_template_id: string | null;
      media_type: string;
      sms_sender_id_id: number | null;
    }) => {
      if (payload.id) {
        return updateSmsBroadcastTemplate(payload.id, payload);
      }
      return createSmsBroadcastTemplate(payload);
    },
    onSuccess: () => {
      handleAlert({
        text: 'Template saved successfully!',
        type: 'success',
      });
      queryClient.invalidateQueries({ queryKey: ['getSmsTemplate'] });
      setDrawerState();
    },
  });

  const insertDynamicField = (token: string) => {
    const textarea = textareaRef.current;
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

  const onSubmit = (values: IFormValues) => {
    if (exceedsMaxSegments) return;
    const isDlt = smsType === SMS_TYPE.DLT;
    mutateUpsertTemplate({
      id: isEdit ? Number(initialData?.id ?? initialData?.uuid) : undefined,
      name: values.name,
      message: values.bodyText,
      media_type: values.mediaType,
      dlt_template_id: isDlt ? values.carrierTemplateId || null : null,
      sms_sender_id_id:
        isDlt && values.senderId ? Number(values.senderId) : null,
    });
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4 p-4">
      <div className="grid grid-cols-2 gap-4">
        <CustomSelect
          label="Template type"
          options={SMS_TYPE_OPTIONS}
          value={SMS_TYPE_OPTIONS.find((option) => option.value === smsType)}
          handleChange={(option: any) => setSmsType(option.value)}
        />
        <div className="flex flex-col gap-1.5 w-full">
          <Input
            label={
              <span>
                Template name <span className="text-destructive">*</span>
              </span>
            }
            placeholder="e.g. Order Confirmation"
            maxLength={100}
            error={errors?.name?.message}
            {...register('name')}
          />
          <span className="text-xs text-gray-500 dark:text-muted-foreground">
            Maximum 100 characters.
          </span>
        </div>
      </div>

      {smsType === SMS_TYPE.DLT && (
        <div className="grid grid-cols-2 gap-4">
          <CustomSelect
            label="Sender ID"
            placeholder="Select registered sender ID"
            options={senderIdOptions}
            value={senderIdOptions.find((option) => option.value === senderId) || null}
            isClearable
            handleChange={(option: any) =>
              setValue('senderId', option?.value || '', { shouldDirty: true, shouldValidate: true })
            }
          />
          <Input
            label="DLT Template ID"
            placeholder="e.g. 1107170012345678901"
            error={errors?.carrierTemplateId?.message}
            {...register('carrierTemplateId')}
          />
        </div>
      )}

      <div className="flex flex-col gap-1.5 w-full">
        <Label>Media type</Label>
        <RadioGroup
          value={mediaType}
          onValueChange={(value) => setValue('mediaType', value as 'text' | 'unicode', { shouldValidate: true })}
          className="flex flex-row gap-6"
        >
          <label className="flex items-center gap-2 text-sm text-gray-900 dark:text-foreground cursor-pointer">
            <RadioGroupItem value="text" /> Text
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-900 dark:text-foreground cursor-pointer">
            <RadioGroupItem value="unicode" /> Unicode
          </label>
        </RadioGroup>
      </div>

      <div className="flex flex-col gap-1.5 w-full">
        <div className="flex items-center justify-between">
          <Label>
            Message <span className="text-destructive">*</span>
          </Label>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant={'secondary'} className="h-8 px-3 text-xs">
                {'{ }'} Add dynamic field
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {DYNAMIC_FIELDS.map((field) => (
                <DropdownMenuItem key={field.token} onClick={() => insertDynamicField(field.token)}>
                  {field.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <textarea
          placeholder="Type your template. Use {{variable}} for dynamic values."
          rows={6}
          ref={(node) => {
            registerBodyRef(node);
            textareaRef.current = node;
          }}
          className="w-full rounded-lg border border-gray-300 dark:border-border bg-white dark:bg-card px-3 py-2 text-sm text-gray-900 dark:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
          {...bodyTextField}
        />
        {errors?.bodyText?.message && (
          <span className="text-xs text-destructive">{errors.bodyText.message}</span>
        )}
        {exceedsMaxSegments && (
          <span className="text-xs text-destructive">
            Message exceeds the maximum of {MAX_SEGMENTS} parts.
          </span>
        )}
        <div className="flex justify-end gap-4 text-xs text-gray-500 dark:text-muted-foreground">
          <span>
            Characters: {bodyText.length}/{charLimit}
          </span>
          <span>
            Parts: {segments}/{MAX_SEGMENTS}
          </span>
          <span>Encoding: {mediaType === 'unicode' ? 'Unicode' : 'GSM-7'}</span>
        </div>
      </div>

      <div className="justify-end flex gap-2 pt-2">
        <Button type="button" variant={'transparent'} onClick={() => (onCancel ? onCancel() : setDrawerState())}>
          Cancel
        </Button>
        <Button type="submit" variant={'primary'} disabled={isPending || exceedsMaxSegments}>
          {isPending ? 'Saving...' : isEdit ? 'Update template' : 'Create template'}
        </Button>
      </div>
    </form>
  );
};

export default UpsertSmsTemplate;
