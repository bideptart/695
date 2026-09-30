import { useEffect, useRef, type FC } from 'react';
import * as yup from 'yup';
import { yupResolver } from '@hookform/resolvers/yup';
import { useForm } from 'react-hook-form';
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
import { handleAlert } from '@/lib/utils';
import { createEmailTemplate, updateEmailTemplate } from '@/services/api';

interface IUpsertEmailTemplateProps {
  setDrawerState: () => void;
  initialData?: any;
  onCancel?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

const DYNAMIC_FIELDS = [
  { label: 'First name', token: '{{first_name}}' },
  { label: 'Last name', token: '{{last_name}}' },
  { label: 'Company name', token: '{{company_name}}' },
  { label: 'Phone', token: '{{phone}}' },
  { label: 'Email', token: '{{email}}' },
];

const schema = yup.object({
  name: yup
    .string()
    .required('Name is required')
    .matches(/^\S.*\S$|^\S$/, 'Spaces not allowed')
    .max(100, 'Name must not exceed 100 characters'),
  subject: yup.string().required('Subject is required').max(998, 'Subject must not exceed 998 characters'),
  body_html: yup.string().required('HTML body is required'),
  body_text: yup.string().optional(),
});

interface IFormValues {
  name: string;
  subject: string;
  body_html: string;
  body_text?: string;
}

const UpsertEmailTemplate: FC<IUpsertEmailTemplateProps> = ({
  setDrawerState,
  initialData,
  onCancel,
  onDirtyChange,
}) => {
  const queryClient: any = useQueryClient();
  const isEdit = Boolean(initialData?.uuid);
  const subjectRef = useRef<HTMLInputElement | null>(null);
  const bodyHtmlRef = useRef<HTMLTextAreaElement | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isDirty },
  } = useForm<IFormValues>({
    resolver: yupResolver(schema),
    mode: 'onChange',
    defaultValues: {
      name: initialData?.name || '',
      subject: initialData?.subject || '',
      body_html: initialData?.body_html || '',
      body_text: initialData?.body_text || '',
    },
  });

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const { ref: registerSubjectRef, ...subjectField } = register('subject');
  const { ref: registerBodyHtmlRef, ...bodyHtmlField } = register('body_html');

  const subject = watch('subject') || '';
  const bodyHtml = watch('body_html') || '';

  const { mutate: mutateUpsertTemplate, isPending } = useMutation({
    mutationFn: isEdit ? updateEmailTemplate : createEmailTemplate,
    onSuccess: (data) => {
      handleAlert({
        text: data?.data?.data?.message || 'Template saved successfully!',
        type: 'success',
      });
      queryClient.invalidateQueries({ queryKey: ['getEmailTemplate'] });
      setDrawerState();
    },
    onError: (error: any) => {
      handleAlert({
        text: error?.response?.data?.message || 'Failed to save template',
        type: 'error',
      });
    },
  });

  const insertSubjectVariable = (token: string) => {
    const input = subjectRef.current;
    const start = input?.selectionStart ?? subject.length;
    const end = input?.selectionEnd ?? subject.length;
    const nextValue = `${subject.slice(0, start)}${token}${subject.slice(end)}`;
    setValue('subject', nextValue, { shouldValidate: true, shouldDirty: true });
    requestAnimationFrame(() => {
      input?.focus();
      const cursor = start + token.length;
      input?.setSelectionRange(cursor, cursor);
    });
  };

  const insertBodyVariable = (token: string) => {
    const textarea = bodyHtmlRef.current;
    const start = textarea?.selectionStart ?? bodyHtml.length;
    const end = textarea?.selectionEnd ?? bodyHtml.length;
    const nextValue = `${bodyHtml.slice(0, start)}${token}${bodyHtml.slice(end)}`;
    setValue('body_html', nextValue, { shouldValidate: true, shouldDirty: true });
    requestAnimationFrame(() => {
      textarea?.focus();
      const cursor = start + token.length;
      textarea?.setSelectionRange(cursor, cursor);
    });
  };

  const onSubmit = (values: IFormValues) => {
    const payload = {
      name: values.name,
      subject: values.subject,
      body_html: values.body_html,
      body_text: values.body_text || null,
    };
    if (isEdit) {
      mutateUpsertTemplate({ uuid: initialData?.uuid, ...payload });
    } else {
      mutateUpsertTemplate(payload);
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex h-full flex-col gap-4 overflow-y-auto p-4">
      <div className="flex flex-col gap-1.5 w-full">
        <Input
          label={
            <span>
              Name <span className="text-destructive">*</span>
            </span>
          }
          placeholder="e.g. Monthly Newsletter"
          maxLength={100}
          error={errors?.name?.message}
          {...register('name')}
        />
        <span className="text-xs text-gray-500 dark:text-muted-foreground">Maximum 100 characters.</span>
      </div>

      <div className="flex flex-col gap-1.5 w-full">
        <div className="flex items-center justify-between">
          <Label>
            Subject <span className="text-destructive">*</span>
          </Label>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant={'secondary'} className="h-8 px-3 text-xs">
                {'{ }'} Add dynamic field
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {DYNAMIC_FIELDS.map((field) => (
                <DropdownMenuItem key={field.token} onClick={() => insertSubjectVariable(field.token)}>
                  {field.label}
                  <span className="ml-2 text-xs text-muted-foreground">{field.token}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <input
          placeholder="e.g. Hello {{first_name}}, your update is here"
          ref={(node) => {
            registerSubjectRef(node);
            subjectRef.current = node;
          }}
          className="w-full rounded-lg border border-gray-300 dark:border-border bg-white dark:bg-card px-3 py-2 text-sm text-gray-900 dark:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
          {...subjectField}
        />
        {errors?.subject?.message && (
          <span className="text-xs text-destructive">{errors.subject.message}</span>
        )}
      </div>

      <div className="flex flex-col gap-1.5 w-full">
        <div className="flex items-center justify-between">
          <Label>
            HTML Body <span className="text-destructive">*</span>
          </Label>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant={'secondary'} className="h-8 px-3 text-xs">
                {'{ }'} Insert variable
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {DYNAMIC_FIELDS.map((field) => (
                <DropdownMenuItem key={field.token} onClick={() => insertBodyVariable(field.token)}>
                  {field.label}
                  <span className="ml-2 text-xs text-muted-foreground">{field.token}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <textarea
          placeholder="<p>Hi {{first_name}},</p><p>Your message here...</p>"
          rows={8}
          ref={(node) => {
            registerBodyHtmlRef(node);
            bodyHtmlRef.current = node;
          }}
          className="w-full rounded-lg border border-gray-300 dark:border-border bg-white dark:bg-card px-3 py-2 text-sm text-gray-900 dark:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 resize-y"
          {...bodyHtmlField}
        />
        {errors?.body_html?.message && (
          <span className="text-xs text-destructive">{errors.body_html.message}</span>
        )}
      </div>

      <div className="flex flex-col gap-1.5 w-full">
        <Label>Plain-text body (optional)</Label>
        <textarea
          placeholder="Hi {{first_name}}, plain-text fallback for email clients that don't render HTML."
          rows={5}
          className="w-full rounded-lg border border-gray-300 dark:border-border bg-white dark:bg-card px-3 py-2 text-sm text-gray-900 dark:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 resize-y"
          {...register('body_text')}
        />
      </div>

      <div className="justify-end flex gap-2 pt-2">
        <Button type="button" variant={'transparent'} onClick={() => (onCancel ? onCancel() : setDrawerState())}>
          Cancel
        </Button>
        <Button type="submit" variant={'primary'} disabled={isPending}>
          {isPending ? 'Saving...' : isEdit ? 'Update template' : 'Create template'}
        </Button>
      </div>
    </form>
  );
};

export default UpsertEmailTemplate;
