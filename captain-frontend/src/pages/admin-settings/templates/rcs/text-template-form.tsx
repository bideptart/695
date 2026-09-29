import { useEffect, useRef, type FC } from 'react';
import * as yup from 'yup';
import { yupResolver } from '@hookform/resolvers/yup';
import { useForm, useWatch } from 'react-hook-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import CustomSelect from '@/components/custom/custom-select';
import { handleAlert } from '@/lib/utils';
import { createInboxApiRcsTemplate, updateInboxApiRcsTemplate, type InboxApiRcsBrand } from '@/services/api/inbox-api';
import SuggestionsEditor from './suggestions-editor';
import RcsPreview from './preview';
import { MAX_TEXT_SUGGESTIONS } from './types';

// Named merge tags a broadcast recipient's own profile (Contacts/Groups/
// CSV import via the shared BroadcastRecipientPicker) actually carries,
// rendered at send time by Broadcasting::Rcs::VariableRenderer. Same list
// Send Email's own DYNAMIC_FIELDS dropdown uses, minus Unsubscribe — RCS
// has no unsubscribe-link concept (STOP-keyword handling in
// InfobipWebhookProcessing#handle_keywords covers that instead).
// Replaces the old generic {1}/{2} numbered-variable scheme, which had
// no way to resolve to an actual per-recipient value at send time.
const DYNAMIC_FIELDS = [
  { label: 'First name', token: '{{first_name}}' },
  { label: 'Last name', token: '{{last_name}}' },
  { label: 'Company name', token: '{{company_name}}' },
  { label: 'Phone', token: '{{phone}}' },
  { label: 'Email', token: '{{email}}' },
];

interface ITextTemplateFormProps {
  brands: InboxApiRcsBrand[];
  initialData?: any;
  onDone: () => void;
  onCancel: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

const schema = yup.object({
  name: yup.string().required('Template name is required').max(100, 'Maximum 100 characters'),
  channel_rcs_infobip_id: yup.string().optional(),
  message: yup.string().required('Message is required'),
});

const TextTemplateForm: FC<ITextTemplateFormProps> = ({ brands, initialData, onDone, onCancel, onDirtyChange }) => {
  const queryClient: any = useQueryClient();
  const isEdit = Boolean(initialData?.id);
  const messageRef = useRef<HTMLTextAreaElement | null>(null);

  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors, isDirty },
  } = useForm<any>({
    resolver: yupResolver(schema) as any,
    mode: 'onChange',
    defaultValues: {
      name: initialData?.name || '',
      channel_rcs_infobip_id: initialData?.channel_rcs_infobip_id ? String(initialData.channel_rcs_infobip_id) : '',
      message: initialData?.content?.message || '',
      suggestions: initialData?.content?.suggestions || [],
    },
  });

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const { ref: registerMessageRef, ...messageField } = register('message');
  const message = useWatch({ control, name: 'message' }) || '';
  const channelId = useWatch({ control, name: 'channel_rcs_infobip_id' });
  const suggestions = useWatch({ control, name: 'suggestions' }) || [];
  const selectedBrand = brands.find((b) => String(b.channel_rcs_infobip_id) === String(channelId));

  const { mutate: mutateSave, isPending } = useMutation({
    mutationFn: isEdit
      ? (payload: any) => updateInboxApiRcsTemplate(initialData.id, payload)
      : createInboxApiRcsTemplate,
    onSuccess: () => {
      handleAlert({ text: `Template ${isEdit ? 'updated' : 'created'} successfully!`, type: 'success' });
      queryClient.invalidateQueries({ queryKey: ['getRcsTemplates'] });
      onDone();
    },
    onError: (error: any) => {
      handleAlert({ text: error?.response?.data?.error?.message || 'Failed to save template', type: 'error' });
    },
  });

  const insertVariable = (token: string) => {
    const textarea = messageRef.current;
    const start = textarea?.selectionStart ?? message.length;
    const end = textarea?.selectionEnd ?? message.length;
    const nextValue = `${message.slice(0, start)}${token}${message.slice(end)}`;
    setValue('message', nextValue, { shouldValidate: true, shouldDirty: true });
    requestAnimationFrame(() => {
      textarea?.focus();
      const cursor = start + token.length;
      textarea?.setSelectionRange(cursor, cursor);
    });
  };

  const onSubmit = (values: any) => {
    mutateSave({
      name: values.name,
      template_type: 'text',
      channel_rcs_infobip_id: values.channel_rcs_infobip_id || null,
      content: { message: values.message, suggestions: values.suggestions || [] },
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6">
      <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4 rounded-xl border border-gray-200 dark:border-border bg-white dark:bg-card p-5">
        <div className="flex items-center gap-2 pb-3 border-b border-gray-100 dark:border-border">
          <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center">T</div>
          <div>
            <p className="font-semibold text-gray-900 dark:text-foreground">Text template</p>
            <p className="text-xs text-gray-500 dark:text-muted-foreground">
              Build your RCS message and preview it live on the right.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <Input
            label={
              <span>
                Template name <span className="text-destructive">*</span>
              </span>
            }
            placeholder="e.g. Welcome message"
            maxLength={100}
            error={errors?.name?.message}
            {...register('name')}
          />
          <span className="text-xs text-gray-500 dark:text-muted-foreground">Maximum 100 characters.</span>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label>Registered brand</Label>
          <CustomSelect
            options={brands.map((b) => ({ label: b.name, value: String(b.channel_rcs_infobip_id) }))}
            value={
              channelId
                ? { label: selectedBrand?.name || channelId, value: String(channelId) }
                : null
            }
            placeholder="Select registered brand"
            handleChange={(option: any) =>
              setValue('channel_rcs_infobip_id', option?.value, { shouldValidate: true })
            }
            error={errors?.channel_rcs_infobip_id?.message}
          />
        </div>

        <div className="flex flex-col gap-1.5">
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
                {DYNAMIC_FIELDS.map((f) => (
                  <DropdownMenuItem key={f.token} onClick={() => insertVariable(f.token)}>
                    {f.label}
                    <span className="ml-2 text-xs text-muted-foreground">{f.token}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <textarea
            placeholder="Type your message. Use Add dynamic field to insert {{first_name}}, {{email}}, etc."
            rows={6}
            ref={(node) => {
              registerMessageRef(node);
              messageRef.current = node;
            }}
            className="w-full rounded-lg border border-gray-300 dark:border-border bg-white dark:bg-card px-3 py-2 text-sm text-gray-900 dark:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
            {...messageField}
          />
          {errors?.message?.message && (
            <span className="text-xs text-destructive">{String(errors.message.message)}</span>
          )}
        </div>

        <SuggestionsEditor control={control} register={register} setValue={setValue} name="suggestions" max={MAX_TEXT_SUGGESTIONS} />

        <div className="justify-end flex gap-2 pt-2 border-t border-gray-100 dark:border-border">
          <Button type="button" variant={'transparent'} onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" variant={'primary'} disabled={isPending}>
            {isPending ? 'Saving...' : isEdit ? 'Save changes' : 'Create template'}
          </Button>
        </div>
      </form>

      <RcsPreview
        brandName={selectedBrand?.name}
        templateType="text"
        message={message}
        suggestions={suggestions}
      />
    </div>
  );
};

export default TextTemplateForm;
