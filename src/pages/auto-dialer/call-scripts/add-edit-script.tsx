import { yupResolver } from '@hookform/resolvers/yup';
import { Checkbox } from '@/components/ui/checkbox';
import { SCRIPT_VARIABLES, unfillableTokens } from '@/lib/script-variables';
import { Controller, useForm } from 'react-hook-form';
import { dailMethodsArr, formDefaultValues, validationSchema } from './constants';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import CustomSelect from '@/components/custom/custom-select';
import TextEditor from '@/components/custom/text-editor';
import { Label } from '@/components/ui/label';
import ErrorTooltip from '@/components/custom/error-tooltip';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { upsertCallScript } from '@/services/api';
import { handleAlert } from '@/lib/utils';
import { useEffect, useMemo, useState } from 'react';
import Loader from '@/components/custom/loader';

const ScriptForm = ({
  isEdit,
  data,
  handleClose,
  startAsTemplate = false,
}: {
  isEdit: boolean;
  data: any;
  handleClose: any;
  /* Opened from the Templates view: the new script is a template by default. */
  startAsTemplate?: boolean;
}) => {
  const queryClient = useQueryClient();
  const [editorKey, setEditorKey] = useState(0);

  const {
    handleSubmit,
    control,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<any>({
    defaultValues: formDefaultValues,
    resolver: yupResolver(validationSchema),
    mode: 'onSubmit',
  });

  const { mutate, isPending } = useMutation({
    mutationKey: ['upsertCallScript'],
    mutationFn: upsertCallScript,
    onSuccess: () => {
      handleAlert({
        text: 'Call script ' + (isEdit ? 'updated' : 'created') + ' successfully!',
        type: 'success',
      });
      handleClose(false);
      queryClient.invalidateQueries({ queryKey: ['getCallScript'] });
      reset(formDefaultValues);
    },
  });

  /* A queue script and a campaign script can fill in different things: a queue
     call has no campaign name, and often no name for the caller either. The
     menu offers only what this kind of script can actually fill, and anything
     already written that it cannot is said plainly rather than left to render
     blank on a live call. */
  const scriptKind: 'campaign' | 'queue' =
    watch('dialMethod')?.value === 'QUEUE' ? 'queue' : 'campaign';
  const availableVariables = useMemo(
    () => SCRIPT_VARIABLES.filter((variable) => variable.availableOn.includes(scriptKind)),
    [scriptKind],
  );
  const unfillable = useMemo(
    () => unfillableTokens(watch('content'), scriptKind),
    [watch('content'), scriptKind],
  );

  const onSubmit = (values: any) => {
    const { content, name, dialMethod, description, isTemplate } = values || {};
    const payload = {
      uuid: isEdit ? data?.uuid || data?._id : undefined,
      script: content,
      name,
      dialMethod: dialMethod?.value,
      description: String(description || '').trim(),
      isTemplate: Boolean(isTemplate),
    };
    mutate(payload);
  };

  useEffect(() => {
    /* A starter (from "Start from") arrives the same shape as a stored script,
       minus its id, so the same load path fills the form. */
    if (!isEdit && data) {
      const dialMethodObj = dailMethodsArr?.find((i) => i.value === data?.dialMethod);
      reset({
        name: data?.name || '',
        description: data?.description || '',
        isTemplate: startAsTemplate,
        dialMethod: dialMethodObj || '',
        content: data?.script || formDefaultValues.content,
      });
      setValue('content', data?.script || formDefaultValues.content);
      return;
    }
    if (!isEdit && startAsTemplate) setValue('isTemplate', true);
    if (isEdit && data) {
      const { name = '', dialMethod = '', script = [], description = '', isTemplate = false } = data || {};
      const dialMethodObj = dailMethodsArr?.find((i) => i.value === dialMethod);
      const defaultValues = {
        name,
        description,
        isTemplate: Boolean(isTemplate),
        dialMethod: dialMethodObj || '',
        content: script || [
          {
            type: 'paragraph',
            children: [{ text: '' }],
          },
        ],
      };
      reset(defaultValues);
      setValue('content', script);
    }
  }, [data]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setEditorKey((prev) => prev + 1);
    }, 500);

    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-auto xl:overflow-hidden">
      <div className="h-full min-h-0">
        <div className="flex h-full min-h-0 w-full flex-col gap-4 rounded-xl bg-white">
          <form className="flex h-full min-h-0 flex-col gap-4" onSubmit={handleSubmit(onSubmit)}>
            <Controller
              control={control}
              name={'name'}
              render={({ field }) => (
                <Input
                  {...field}
                  placeholder="Enter name"
                  label="Name"
                  error={errors?.name?.message}
                  maxLength={50}
                />
              )}
            />
            <Controller
              control={control}
              name={'description'}
              render={({ field }) => (
                <Input
                  {...field}
                  placeholder="What this script is for, in a line"
                  label="Description (optional)"
                  error={(errors as any)?.description?.message}
                  maxLength={200}
                />
              )}
            />
            <Controller
              control={control}
              name={'dialMethod'}
              render={({ field }) => (
                <CustomSelect
                  {...field}
                  label={'Type'}
                  placeholder="Select type"
                  handleChange={(value) => field.onChange(value)}
                  options={dailMethodsArr}
                  error={errors?.dialMethod?.message}
                />
              )}
            />
            <Controller
              control={control}
              name="content"
              render={({ field }) => (
                <div className="flex h-full min-h-0 flex-1 flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <Label>Content</Label>
                    {errors?.content && (
                      <div className="flex items-start">
                        {errors?.content?.message && (
                          <ErrorTooltip text={errors?.content?.message} />
                        )}
                      </div>
                    )}
                  </div>
                  <div
                    className={`flex min-h-[200px] flex-1 overflow-hidden rounded-xl border p-2 md:min-h-[250px] w-full ${
                      errors?.content?.message ? 'border-red-500' : ''
                    }`}
                  >
                    <TextEditor
                      key={editorKey}
                      initialValue={field?.value}
                      onChange={field?.onChange}
                      readOnly={false}
                      maxHeight="max-h-full w-full"
                      variables={availableVariables}
                    />
                  </div>
                  {unfillable.length > 0 ? (
                    <p className="text-xs text-amber-700">
                      {unfillable.map((token) => `{{${token}}}`).join(', ')}{' '}
                      {unfillable.length === 1 ? 'is not something' : 'are not things'} a{' '}
                      {scriptKind === 'queue' ? 'queue' : 'campaign'} call can fill in, so{' '}
                      {unfillable.length === 1 ? 'it' : 'they'} will read as a blank.
                    </p>
                  ) : (
                    <p className="text-xs text-gray-500">
                      Use “Insert a detail” to drop in a name or number that fills itself in on
                      every call.
                    </p>
                  )}
                </div>
              )}
            />
            {/* A template is a starting point offered when a new script is
                created. It is never offered to a campaign or a queue. */}
            <Controller
              control={control}
              name={'isTemplate'}
              render={({ field }) => (
                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <Checkbox checked={!!field.value} onCheckedChange={(v) => field.onChange(!!v)} />
                  Save as a template, a starting point for new scripts
                </label>
              )}
            />
            <div className="flex justify-end gap-2 border-t border-gray-100 pt-2">
              <Button type="submit" variant={'primary'} disabled={isPending} className="min-w-24">
                {isPending ? <Loader variant="blue" /> : 'Save'}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

export default ScriptForm;
