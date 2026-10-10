import { useEffect, useState } from 'react';
import { Label } from '@/components/ui/label';
import MultiSelect from '@/components/custom/multi-select';
import { getInboxApiLabels } from '@/services/api/inbox-api';
import type { IMultiOption } from '@/interfaces/common-interface';
import type { CsatSurveyRuleUi, CsatSurveyRuleOperator } from '@/lib/channels/csat-survey-rules';

/**
 * The CSAT tab's "only send to conversations with/without certain
 * labels" filter -- previously a dead stub on every settings screen
 * (see csat-survey-rules.ts's header comment): saved a hardcoded default
 * under the wrong key and had no actual control to change it. This is
 * the real control, shared across every CSAT tab (website/social/rcs/
 * email/telegram/whatsapp/sms settings screens) rather than
 * re-implemented per screen.
 */
interface CsatSurveyRulePickerProps {
  value: CsatSurveyRuleUi;
  onChange: (rule: CsatSurveyRuleUi) => void;
  disabled?: boolean;
}

const OPERATOR_OPTIONS: { value: CsatSurveyRuleOperator; label: string }[] = [
  { value: 'contains', label: 'has any of these labels' },
  { value: 'does_not_contain', label: "doesn't have any of these labels" },
];

const CsatSurveyRulePicker = ({ value, onChange, disabled }: CsatSurveyRulePickerProps) => {
  const [labelOptions, setLabelOptions] = useState<IMultiOption[]>([]);

  useEffect(() => {
    let cancelled = false;
    getInboxApiLabels()
      .then((res) => {
        if (cancelled) return;
        const labels = res.data?.data || [];
        setLabelOptions(labels.map((l) => ({ label: l.title, value: l.title })));
      })
      .catch(() => {
        // Non-critical -- the picker just shows no options to choose from
        // if this fails; any labels already saved on the inbox still show
        // as selected chips (isSearchOnLabel matches by title below).
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selected: IMultiOption[] = value.labelTitles.map((title) => ({ label: title, value: title }));

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
      <div>
        <div className="text-sm font-medium text-gray-800 dark:text-gray-200">Restrict by label</div>
        <p className="mt-1 text-xs text-gray-400">
          Only send the survey to resolved conversations that match this rule. Leave the label list empty to send to
          every resolved conversation.
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label>Send only when the conversation</Label>
        <div className="flex flex-wrap gap-2">
          {OPERATOR_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              disabled={disabled}
              onClick={() => onChange({ ...value, operator: opt.value })}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                value.operator === opt.value
                  ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/30 dark:text-blue-300'
                  : 'border-gray-200 text-gray-600 hover:border-gray-300 dark:border-gray-600 dark:text-gray-300'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
      <MultiSelect
        label="Labels"
        options={labelOptions}
        value={selected}
        onChange={(opts) => onChange({ ...value, labelTitles: opts.map((o) => o.label) })}
        isSearch
        isSearchOnLabel
        placeholder="Any label"
        disabled={disabled}
      />
    </div>
  );
};

export default CsatSurveyRulePicker;
