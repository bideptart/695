import { useMemo, useState } from 'react';
import { CalendarClock, Check, Info, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import AlertConfirm from '@/components/custom/alert-confirm';
import { Icon } from '@/assets/icons/icon';
import type { CascadeStack } from '@/services/api/cascade-broadcast-api';
import { CHANNEL_META, PRESETS, areStacksConfigured, isStackConfigured, type CascadePreset } from './use-cascade-resources';

interface IProps {
  name: string;
  onNameChange: (v: string) => void;
  nameError?: string;
  recipientCount: number;
  onPickRecipients: () => void;
  stacks: CascadeStack[];
  activePresetId: string | null;
  onApplyPreset: (preset: CascadePreset | null) => void;
  scheduledAt: string;
  isSaving: boolean;
  onSaveDraft: () => void;
  onSubmit: () => void;
}

const PropertiesPanel = ({
  name,
  onNameChange,
  nameError,
  recipientCount,
  onPickRecipients,
  stacks,
  activePresetId,
  onApplyPreset,
  scheduledAt,
  isSaving,
  onSaveDraft,
  onSubmit,
}: IProps) => {
  const [pendingPreset, setPendingPreset] = useState<CascadePreset | null>(null);

  // A single, still-empty starter step counts as "no work yet" -- matches
  // CascadeProperties.vue's own hasWorkInFlow: only warn before replacing
  // the flow once the user has actually built something.
  const hasWorkInFlow = stacks.length > 1 || stacks.some((s) => Object.keys(s.config || {}).length > 0);

  const handlePresetClick = (preset: CascadePreset) => {
    if (activePresetId === preset.id) {
      onApplyPreset(null);
      return;
    }
    if (hasWorkInFlow) {
      setPendingPreset(preset);
      return;
    }
    onApplyPreset(preset);
  };

  const flowSummary = useMemo(() => stacks.map((s) => CHANNEL_META[s.channel]?.label || s.channel).join(' → '), [stacks]);
  const configuredCount = useMemo(
    () => stacks.filter((s, i) => isStackConfigured(s, { isLast: i === stacks.length - 1 })).length,
    [stacks],
  );
  const isValid = Boolean(name.trim()) && recipientCount > 0 && stacks.length > 0 && areStacksConfigured(stacks);

  return (
    <div className="w-full lg:w-[380px] shrink-0 flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <Label>Campaign name</Label>
        <Input placeholder="e.g. Summer Re-engagement" value={name} onChange={(e) => onNameChange(e.target.value)} error={nameError} />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label>Recipients</Label>
        {recipientCount > 0 ? (
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 pl-2.5 pr-2.5 py-1 rounded-full bg-primary/10 text-primary text-xs font-medium">
              <Icon name="ContactIcon" className="w-3 h-3" />
              {recipientCount} recipient{recipientCount === 1 ? '' : 's'}
            </span>
            <button type="button" className="text-xs font-medium text-primary" onClick={onPickRecipients}>
              Add more
            </button>
          </div>
        ) : (
          <button type="button" className="text-sm font-medium text-primary flex items-center gap-1 w-fit" onClick={onPickRecipients}>
            <Icon name="ContactIcon" className="w-3.5 h-3.5" /> Pick recipients
          </button>
        )}
      </div>

      <div className="flex flex-col gap-2 rounded-xl border-2 border-gray-200 dark:border-border p-3">
        <Label>Start from a template</Label>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
          {PRESETS.map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handlePresetClick(preset)}
                className={`relative text-left rounded-lg border-2 p-2.5 shadow-sm transition-colors ${
                  active
                    ? 'border-primary bg-primary/5'
                    : 'border-gray-300 dark:border-border bg-white dark:bg-card hover:border-primary/50 hover:bg-gray-50 dark:hover:bg-muted/40'
                }`}
              >
                {active && <Check className="w-3.5 h-3.5 text-primary absolute top-2 right-2" />}
                <p className="text-xs font-semibold text-gray-900 dark:text-foreground pr-4">{preset.name}</p>
                <p className="text-[11px] text-gray-500 dark:text-muted-foreground mt-0.5">{preset.description}</p>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-start gap-2 rounded-lg bg-gray-50 dark:bg-muted/30 p-3">
        <Info className="w-4 h-4 text-gray-400 shrink-0 mt-0.5" />
        <p className="text-xs text-gray-500 dark:text-muted-foreground">
          Each step is tried in order. A recipient only moves to the next step when the rule below the step matches. Drag the handle beside a step to
          reorder.
        </p>
      </div>

      <div className="mt-auto flex flex-col gap-3 pt-3 border-t border-gray-100 dark:border-border">
        <div className="flex items-center justify-between text-sm">
          <span className="text-gray-500 dark:text-muted-foreground">Flow</span>
          <span className="font-medium text-gray-900 dark:text-foreground">{flowSummary || '—'}</span>
        </div>
        <div className="flex items-center justify-between text-sm">
          <span className="text-gray-500 dark:text-muted-foreground">Configured</span>
          <span className={`font-medium ${configuredCount === stacks.length ? 'text-teal-600' : 'text-amber-600'}`}>
            {configuredCount}/{stacks.length}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant={'outline'} className="flex-1" disabled={isSaving} onClick={onSaveDraft}>
            Save as draft
          </Button>
          <Button type="button" variant={'primary'} className="flex-1" disabled={isSaving || !isValid} onClick={onSubmit}>
            {scheduledAt ? (
              <>
                <CalendarClock className="w-4 h-4" /> Schedule campaign
              </>
            ) : (
              <>
                <Send className="w-4 h-4" /> Create and start
              </>
            )}
          </Button>
        </div>
      </div>

      <AlertConfirm
        open={Boolean(pendingPreset)}
        setOpen={(open) => !open && setPendingPreset(null)}
        headerText="Replace the current flow?"
        descriptionTextComp="Applying a template rebuilds every step. The steps you have set up will be lost."
        confirmBtnText="Replace flow"
        onConfirm={() => {
          if (pendingPreset) onApplyPreset(pendingPreset);
          setPendingPreset(null);
        }}
      />
    </div>
  );
};

export default PropertiesPanel;
