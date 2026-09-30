import { useEffect, type FC } from 'react';
import * as yup from 'yup';
import { yupResolver } from '@hookform/resolvers/yup';
import { useForm, useWatch } from 'react-hook-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import CustomSelect from '@/components/custom/custom-select';
import { handleAlert } from '@/lib/utils';
import { createInboxApiRcsTemplate, updateInboxApiRcsTemplate, type InboxApiRcsBrand } from '@/services/api/inbox-api';
import SuggestionsEditor from './suggestions-editor';
import MediaUpload from './media-upload';
import RcsPreview from './preview';
import { CARD_WIDTH_OPTIONS, IMAGE_HEIGHT_OPTIONS, MAX_CARD_BUTTONS } from './types';

interface IRichCardTemplateFormProps {
  brands: InboxApiRcsBrand[];
  initialData?: any;
  onDone: () => void;
  onCancel: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

const schema = yup.object({
  name: yup.string().required('Template name is required').max(100, 'Maximum 100 characters'),
  channel_rcs_infobip_id: yup.string().optional(),
});

export const SegmentedToggle: FC<{
  options: { label: string; value: string }[];
  value: string;
  onChange: (value: string) => void;
}> = ({ options, value, onChange }) => (
  <div className="inline-flex rounded-lg border border-gray-300 dark:border-border overflow-hidden w-fit">
    {options.map((option) => (
      <button
        key={option.value}
        type="button"
        onClick={() => onChange(option.value)}
        className={`px-4 py-1.5 text-sm font-medium ${
          value === option.value
            ? 'bg-primary text-white'
            : 'bg-white dark:bg-card text-gray-700 dark:text-foreground'
        }`}
      >
        {option.label}
      </button>
    ))}
  </div>
);

const RichCardTemplateForm: FC<IRichCardTemplateFormProps> = ({
  brands,
  initialData,
  onDone,
  onCancel,
  onDirtyChange,
}) => {
  const queryClient: any = useQueryClient();
  const isEdit = Boolean(initialData?.id);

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
      card_width: initialData?.content?.card_width || 'MEDIUM',
      image_height: initialData?.content?.image_height || 'MEDIUM',
      media_url: initialData?.content?.media_url || '',
      media_type: initialData?.content?.media_type || 'image',
      title: initialData?.content?.title || '',
      description: initialData?.content?.description || '',
      suggestions: initialData?.content?.suggestions || [],
    },
  });

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const channelId = useWatch({ control, name: 'channel_rcs_infobip_id' });
  const cardWidth = useWatch({ control, name: 'card_width' }) || 'MEDIUM';
  const imageHeight = useWatch({ control, name: 'image_height' }) || 'MEDIUM';
  const mediaUrl = useWatch({ control, name: 'media_url' });
  const mediaType = useWatch({ control, name: 'media_type' });
  const title = useWatch({ control, name: 'title' });
  const description = useWatch({ control, name: 'description' });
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

  const onSubmit = (values: any) => {
    mutateSave({
      name: values.name,
      template_type: 'rich_card',
      channel_rcs_infobip_id: values.channel_rcs_infobip_id || null,
      content: {
        card_width: values.card_width,
        image_height: values.image_height,
        media_url: values.media_url || null,
        media_type: values.media_type || null,
        title: values.title,
        description: values.description,
        suggestions: values.suggestions || [],
      },
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6">
      <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4 rounded-xl border border-gray-200 dark:border-border bg-white dark:bg-card p-5">
        <div className="flex items-center gap-2 pb-3 border-b border-gray-100 dark:border-border">
          <div className="w-9 h-9 rounded-lg bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
            🖼
          </div>
          <div>
            <p className="font-semibold text-gray-900 dark:text-foreground">Rich Card template</p>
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
            value={channelId ? { label: selectedBrand?.name || channelId, value: String(channelId) } : null}
            placeholder="Select registered brand"
            handleChange={(option: any) =>
              setValue('channel_rcs_infobip_id', option?.value, { shouldValidate: true })
            }
            error={errors?.channel_rcs_infobip_id?.message}
          />
        </div>

        <div className="flex flex-col sm:flex-row gap-6">
          <div className="flex flex-col gap-1.5">
            <Label>Card width</Label>
            <SegmentedToggle
              options={CARD_WIDTH_OPTIONS}
              value={cardWidth}
              onChange={(v) => setValue('card_width', v)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>Image height</Label>
            <SegmentedToggle
              options={IMAGE_HEIGHT_OPTIONS}
              value={imageHeight}
              onChange={(v) => setValue('image_height', v)}
            />
          </div>
        </div>

        <div className="flex flex-col gap-3 rounded-lg border border-gray-100 dark:border-border p-3">
          <p className="text-xs font-medium text-gray-400 uppercase tracking-wide">Card content</p>
          <MediaUpload
            label="Image or video"
            mediaUrl={mediaUrl}
            onChange={(url, type) => {
              setValue('media_url', url);
              setValue('media_type', type);
            }}
          />
          <Input
            label="Title"
            placeholder="Type title"
            {...register('title')}
          />
          <div className="flex flex-col gap-1.5">
            <Label>Description</Label>
            <textarea
              placeholder="Type description"
              rows={3}
              className="w-full rounded-lg border border-gray-300 dark:border-border bg-white dark:bg-card px-3 py-2 text-sm text-gray-900 dark:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
              {...register('description')}
            />
          </div>
          <SuggestionsEditor control={control} register={register} setValue={setValue} name="suggestions" max={MAX_CARD_BUTTONS} label="Card buttons" />
        </div>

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
        templateType="rich_card"
        mediaUrl={mediaUrl}
        mediaType={mediaType}
        title={title}
        description={description}
        suggestions={suggestions}
        cardWidth={cardWidth}
        imageHeight={imageHeight}
      />
    </div>
  );
};

export default RichCardTemplateForm;
