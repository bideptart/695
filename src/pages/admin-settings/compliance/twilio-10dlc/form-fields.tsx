import type { ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/** Small form building blocks for the Twilio 10DLC drawers -- plain <select>/
 * <textarea> styled like the Channels settings screens, since components/ui has
 * no Select/Textarea primitive. */
const CONTROL =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-primary disabled:bg-gray-50 disabled:text-gray-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';

export const Field = ({ label, required, hint, children }: { label: string; required?: boolean; hint?: string; children: ReactNode }) => (
  <div className="flex flex-col gap-1.5">
    <Label>
      {label}
      {required ? ' *' : ''}
    </Label>
    {children}
    {hint && <p className="text-xs text-gray-400">{hint}</p>}
  </div>
);

export const TextField = ({
  label,
  value,
  onChange,
  required,
  hint,
  placeholder,
  type = 'text',
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  hint?: string;
  placeholder?: string;
  type?: string;
  disabled?: boolean;
}) => (
  <Field label={label} required={required} hint={hint}>
    <Input type={type} value={value} placeholder={placeholder} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
  </Field>
);

export const SelectField = ({
  label,
  value,
  onChange,
  options,
  required,
  hint,
  disabled,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  required?: boolean;
  hint?: string;
  disabled?: boolean;
  placeholder?: string;
}) => (
  <Field label={label} required={required} hint={hint}>
    <select className={`${CONTROL} min-h-9`} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  </Field>
);

export const TextAreaField = ({
  label,
  value,
  onChange,
  required,
  hint,
  placeholder,
  rows = 3,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  hint?: string;
  placeholder?: string;
  rows?: number;
  disabled?: boolean;
}) => (
  <Field label={label} required={required} hint={hint}>
    <textarea className={CONTROL} rows={rows} value={value} placeholder={placeholder} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
  </Field>
);

export const Section = ({ title, description, children }: { title: string; description?: string; children: ReactNode }) => (
  <div className="flex flex-col gap-3 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
    <div>
      <div className="text-sm font-semibold text-gray-900 dark:text-white">{title}</div>
      {description && <p className="text-xs text-gray-500">{description}</p>}
    </div>
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{children}</div>
  </div>
);

export const StatusPill = ({ className, children }: { className: string; children: ReactNode }) => (
  <span className={`inline-flex w-fit rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${className}`}>{children}</span>
);

export const options = (values: string[], label: (v: string) => string = (v) => v) =>
  values.map((v) => ({ value: v, label: label(v) }));
