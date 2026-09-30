import type { FC } from 'react';
import { useFieldArray, useWatch, type Control, type UseFormRegister, type UseFormSetValue } from 'react-hook-form';
import PhoneInput from 'react-phone-input-2';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import CustomSelect from '@/components/custom/custom-select';
import { Icon } from '@/assets/icons/icon';
import {
  SUGGESTION_TYPE_DEFAULTS,
  SUGGESTION_TYPE_OPTIONS,
  emptySuggestion,
  type RcsSuggestionType,
} from './types';

interface ISuggestionsEditorProps {
  control: Control<any>;
  register: UseFormRegister<any>;
  setValue: UseFormSetValue<any>;
  name: string;
  max: number;
  label?: string;
}

const SuggestionsEditor: FC<ISuggestionsEditorProps> = ({
  control,
  register,
  setValue,
  name,
  max,
  label = 'Suggested actions',
}) => {
  const { fields, append, remove } = useFieldArray({ control, name });

  return (
    <div className="flex flex-col gap-2">
      <div>
        <p className="text-sm font-medium text-gray-900 dark:text-foreground">{label} (optional)</p>
        <p className="text-xs text-gray-500 dark:text-muted-foreground">Up to {max} suggestions.</p>
      </div>

      {fields.map((field, index) => (
        <SuggestionRow
          key={field.id}
          control={control}
          register={register}
          setValue={setValue}
          name={name}
          index={index}
          defaultLabel={(field as any).label}
          onRemove={() => remove(index)}
        />
      ))}

      <Button
        type="button"
        variant={'outline'}
        disabled={fields.length >= max}
        onClick={() => append(emptySuggestion())}
        className="self-start"
      >
        + Add suggestion ({fields.length}/{max})
      </Button>
    </div>
  );
};

const fieldInputClass =
  'w-full rounded-lg border border-gray-300 dark:border-border bg-white dark:bg-card px-3 py-2 text-sm text-gray-900 dark:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50';

const SuggestionRow: FC<{
  control: Control<any>;
  register: UseFormRegister<any>;
  setValue: UseFormSetValue<any>;
  name: string;
  index: number;
  defaultLabel?: string;
  onRemove: () => void;
}> = ({ control, register, setValue, name, index, defaultLabel, onRemove }) => {
  const rowName = `${name}.${index}`;
  const type: RcsSuggestionType = useWatch({ control, name: `${rowName}.type` }) || 'reply';
  const currentLabel: string = useWatch({ control, name: `${rowName}.label` }) ?? defaultLabel ?? '';
  const phoneNumber = useWatch({ control, name: `${rowName}.phoneNumber` }) || '';

  const handleTypeChange = (nextType: RcsSuggestionType) => {
    setValue(
      rowName,
      { type: nextType, label: currentLabel, ...SUGGESTION_TYPE_DEFAULTS[nextType] },
      { shouldDirty: true },
    );
  };

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-gray-200 dark:border-border bg-gray-50/50 dark:bg-muted/20 p-3">
      <div className="flex items-center gap-2">
        <Icon name="DragLineIcon" className="w-4 h-4 text-gray-400 shrink-0 cursor-grab" />
        <div className="w-44 shrink-0">
          <CustomSelect
            options={SUGGESTION_TYPE_OPTIONS}
            value={SUGGESTION_TYPE_OPTIONS.find((option) => option.value === type) || SUGGESTION_TYPE_OPTIONS[0]}
            handleChange={(option: any) => handleTypeChange(option?.value)}
          />
        </div>
        <Input
          placeholder="Button label"
          className="flex-1"
          defaultValue={defaultLabel}
          {...register(`${rowName}.label`)}
        />
        <button
          type="button"
          onClick={onRemove}
          className="shrink-0 text-destructive hover:opacity-70 p-2"
        >
          <Icon name="TrashBin" className="w-4 h-4" />
        </button>
      </div>

      {type === 'reply' && (
        <div className="flex flex-col gap-1.5 pl-6">
          <Label>Postback</Label>
          <Input placeholder="e.g. trackOrder123" {...register(`${rowName}.value`)} />
        </div>
      )}

      {type === 'open_url' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-6">
          <div className="flex flex-col gap-1.5">
            <Label>URL</Label>
            <Input placeholder="https://example.com" {...register(`${rowName}.url`)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>Postback (optional)</Label>
            <Input {...register(`${rowName}.postback`)} />
          </div>
        </div>
      )}

      {type === 'dial' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-6">
          <div className="flex flex-col gap-1.5">
            <Label>Phone number</Label>
            <PhoneInput
              country={'in'}
              value={phoneNumber}
              onChange={(value: string) =>
                setValue(`${rowName}.phoneNumber`, `+${value}`, { shouldDirty: true })
              }
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>Postback (optional)</Label>
            <Input {...register(`${rowName}.postback`)} />
          </div>
        </div>
      )}

      {type === 'calendar' && (
        <div className="flex flex-col gap-3 pl-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label>Start</Label>
              <input type="datetime-local" className={fieldInputClass} {...register(`${rowName}.startTime`)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>End</Label>
              <input type="datetime-local" className={fieldInputClass} {...register(`${rowName}.endTime`)} />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>Event title</Label>
            <Input {...register(`${rowName}.title`)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>Event description (optional)</Label>
            <textarea rows={2} className={fieldInputClass} {...register(`${rowName}.description`)} />
          </div>
        </div>
      )}

      {type === 'show_location' && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pl-6">
          <div className="flex flex-col gap-1.5">
            <Label>Latitude</Label>
            <Input placeholder="19.0760" {...register(`${rowName}.latitude`)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>Longitude</Label>
            <Input placeholder="72.8777" {...register(`${rowName}.longitude`)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>Label (optional)</Label>
            <Input placeholder="Our store" {...register(`${rowName}.locationLabel`)} />
          </div>
        </div>
      )}

      {type === 'request_location' && (
        <p className="text-xs text-gray-500 dark:text-muted-foreground pl-6">
          When tapped, the user is prompted to share their current location. No additional configuration needed.
        </p>
      )}
    </div>
  );
};

export default SuggestionsEditor;
