import * as React from 'react';
import { cn } from '@/lib/utils';
import { Label } from './label';
import { useIsRequiredField } from './required-fields';
import ErrorTooltip from '../custom/error-tooltip';
import { EyeLine, EyeLineOff } from '@/assets/icons';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: React.ReactNode;
  /* Pass-through to the shared Label, so a form marks a field required in one
     place rather than hand-writing an asterisk beside the input. Left unset,
     the field asks the enclosing form's schema (RequiredFieldsProvider)
     whether it is required, so the mark follows the validation. */
  required?: boolean;
  error?: any;
  Icon?: React.ReactNode;
  onIconClick?: () => void;
  IconPosition?: string;
  showEye?: boolean;
}

/* forwardRef so a caller can reach the real <input>. Without it a `ref` prop is
   dropped on the floor: it does not raise, the ref just stays null and whatever
   it was for - focusing a field, selecting its text - silently never happens.
   Callers that pass no ref are unaffected. */
const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    className,
    type = 'text',
    label = null,
    required,
    error = '',
    Icon = null,
    IconPosition = 'right-0 inset-y-0 pr-2',
    onIconClick,
    showEye = false,
    ...props
  },
  ref,
) {
  const [showPassword, setShowPassword] = React.useState(false);

  /* An explicit `required` always wins; otherwise the form's schema decides. */
  const schemaRequired = useIsRequiredField(props.name);
  const isRequired = required ?? schemaRequired;

  /* The message needs an id so the field can name it through
     aria-describedby - a red border says "wrong" to people who can see it and
     nothing at all to anybody else. */
  const errorId = `${React.useId().replace(/:/g, '')}-error`;
  const errorText = typeof error === 'string' ? error : error ? String(error) : '';

  const isSearchInput =
    typeof props.placeholder === 'string' && props.placeholder.toLowerCase().includes('search');

  return (
    <div className="flex flex-col gap-1.5 w-full">
      {(label || error) && (
        <div className="flex items-center justify-between">
          <Label required={isRequired}>{label}</Label>
          <div className="flex items-start ">{error && <ErrorTooltip text={error} />}</div>
        </div>
      )}
      <div className="relative w-full">
        {Icon && (
          <span
            onClick={onIconClick}
            className={`absolute ${IconPosition} cursor-pointer text-gray-500 flex items-center`}
          >
            {Icon}
          </span>
        )}
        {showEye && (
          <span
            onClick={() => setShowPassword((p) => !p)}
            className={`absolute ${IconPosition} cursor-pointer text-gray-500 flex items-center`}
          >
            {showPassword ? <EyeLineOff /> : <EyeLine />}
          </span>
        )}
        <div className="flex">
          <input
            ref={ref}
            autoComplete="off"
            type={!showPassword ? type : 'text'}
            data-slot="input"
            aria-invalid={errorText ? true : undefined}
            aria-required={isRequired || undefined}
            aria-describedby={errorText ? errorId : undefined}
            className={cn(
              /* `focus:outline-none` alone leaves a native `type="date"`
                 input showing Chrome's own focus ring anyway - text and email
                 inputs drop it, date does not, and next to this field's own
                 border-plus-ring focus style that native ring reads as a
                 second, badly-aligned border around the box. The arbitrary
                 property forces the outline off for every input type. */
              'border normal-case focus:[outline:none!important] disabled:bg-gray-300 disabled:text-slate-500 disabled:border-gray-200 disabled:shadow-none text-gray-700 placeholder:text-gray-700 bg-white shadow-sm text-sm  rounded-xl w-full px-3 min-h-10',
              error
                ? 'border-red-500 focus:border-red-500 focus:ring-0'
                : 'border-gray-300 focus:shadow-secondary/5 focus:ring-white shadow-secondary/5 focus:border-primary hover:border-primary',
              className,
            )}
            {...props}
            {...(isSearchInput && props.maxLength === undefined ? { maxLength: 50 } : {})}
            {...(type === 'number'
              ? {
                  onKeyDown: (e) => {
                    if (type === 'number') {
                      const invalidChars = ['e', 'E', '+', '-'];
                      if (invalidChars.includes(e.key)) {
                        e.preventDefault();
                      }
                    }
                  },
                }
              : {})}
          />
        </div>
      </div>
      {/* The message in words, under the field. It used to live only in the
          tooltip on that red icon, which means it could not be read at all
          without a mouse - and the red border on its own is a colour and
          nothing more. The tooltip stays for the long ones. */}
      {errorText ? (
        <p id={errorId} className="text-xs leading-snug text-red-600">
          {errorText}
        </p>
      ) : null}
    </div>
  );
});

export { Input };
