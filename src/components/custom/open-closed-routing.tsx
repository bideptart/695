/* C13: Open and Closed shown side by side, on every object that answers calls.
 *
 * The point of two configurations rather than one plus an exception is that
 * closed-hours behaviour becomes something an admin can see, set and test,
 * instead of an absence they have to reason about. So this component always
 * shows both columns, always prints what happens when the office is shut in
 * plain English, and carries a preview that answers "what would happen at 2am?"
 * from the same resolver the switch uses.
 */
import { useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  ROUTING_OPTIONS_PENDING_LABEL,
  ROUTING_OPTIONS_PENDING_NOTE,
  legacyClosedSentence,
} from '@/lib/routing-capability';
import {
  DEFAULT_RING_STRATEGY,
  describeClosed,
  isKnownTimezone,
  resolveRouting,
  wallClockToInstant,
  type FirstActionKind,
  type RoutingConfiguration,
  type RoutingDestination,
  type RoutingObjectType,
  type RoutingOptions,
} from '@/lib/routing-options';

export interface PickerOption {
  label: string;
  value: string;
  /* Which FORWARD_TYPE this option is, for a destination picker. */
  type?: string;
}

export interface OpenClosedRoutingProps {
  objectType: RoutingObjectType;
  objectId: string;
  /* The object's stored operational_hours block, used only by the preview. */
  hours?: any;
  timezone?: string | null;
  extraHolidays?: any[];
  value?: RoutingOptions | null;
  onChange: (next: RoutingOptions) => void;
  operatorOptions?: PickerOption[];
  destinationOptions?: PickerOption[];
  menuOptions?: PickerOption[];
  ringStrategyOptions?: PickerOption[];
  disabled?: boolean;
  /* Shown but not editable, with `note` saying why. Used while the server
     does not yet read this field: see src/lib/routing-capability.ts. */
  readOnly?: boolean;
  note?: string;
}

const RING_STRATEGIES: PickerOption[] = [
  { label: 'Ring everyone at once', value: 'ring_all' },
  { label: 'One after another, in order', value: 'sequential' },
  { label: 'Take turns', value: 'round_robin' },
  { label: 'Whoever has waited longest', value: 'longest_idle' },
];

const half = (value: any): RoutingConfiguration => ({
  first_action: value?.first_action === 'MENU' ? 'MENU' : 'RING_OPERATORS',
  menu: value?.menu ?? null,
  operators: Array.isArray(value?.operators) ? value.operators.map(String) : [],
  ring_strategy: value?.ring_strategy || DEFAULT_RING_STRATEGY,
  fallback: value?.fallback ?? null,
});

const asDestination = (options: PickerOption[], raw: string): RoutingDestination | null => {
  if (!raw) return null;
  const found = options.find((option) => `${option.type || ''}:${option.value}` === raw);
  if (!found) return null;
  return { type: found.type || 'EXTENSION', value: found.value, label: found.label };
};

const destinationKey = (destination: RoutingDestination | null): string =>
  destination ? `${destination.type}:${destination.value}` : '';

/* A native select keeps this component free of the heavy shared pickers, so it
   can be dropped into the office, department and queue editors unchanged. */
const Choose = ({ label, value, options, onPick, disabled, blank }: {
  label: string;
  value: string;
  options: PickerOption[];
  onPick: (value: string) => void;
  disabled?: boolean;
  blank: string;
}) => (
  <div className="space-y-1">
    <Label className="text-xs text-gray-600">{label}</Label>
    <select
      className="h-9 w-full rounded-md border border-gray-200 bg-white px-2 text-sm disabled:opacity-50"
      value={value}
      disabled={disabled}
      onChange={(event) => onPick(event.target.value)}
    >
      <option value="">{blank}</option>
      {options.map((option) => (
        <option key={`${option.type || ''}:${option.value}`} value={`${option.type || ''}:${option.value}`}>
          {option.label}
        </option>
      ))}
    </select>
  </div>
);

const Column = ({ title, subtitle, config, onChange, props }: {
  title: string;
  subtitle: string;
  config: RoutingConfiguration;
  onChange: (next: RoutingConfiguration) => void;
  props: OpenClosedRoutingProps;
}) => {
  const operators = props.operatorOptions || [];
  const destinations = props.destinationOptions || [];
  const menus = props.menuOptions || [];
  const strategies = props.ringStrategyOptions || RING_STRATEGIES;
  const set = (patch: Partial<RoutingConfiguration>) => onChange({ ...config, ...patch });

  return (
    <div className="flex-1 space-y-3 rounded-lg border border-gray-200 p-4">
      <div>
        <div className="text-sm font-semibold text-gray-900">{title}</div>
        <div className="text-xs text-gray-500">{subtitle}</div>
      </div>

      <div className="space-y-1">
        <Label className="text-xs text-gray-600">First, the caller</Label>
        <div className="flex gap-2">
          {(['RING_OPERATORS', 'MENU'] as FirstActionKind[]).map((kind) => (
            <Button
              key={kind}
              type="button"
              size="sm"
              variant={config.first_action === kind ? 'default' : 'outline'}
              disabled={props.disabled}
              onClick={() => set({ first_action: kind })}
            >
              {kind === 'MENU' ? 'hears a menu' : 'rings the operators'}
            </Button>
          ))}
        </div>
      </div>

      {config.first_action === 'MENU' ? (
        <Choose
          label="Which menu"
          blank="Choose a menu"
          disabled={props.disabled}
          options={menus}
          value={destinationKey(config.menu)}
          onPick={(raw) => set({ menu: asDestination(menus, raw) })}
        />
      ) : (
        <>
          <div className="space-y-1">
            <Label className="text-xs text-gray-600">Who rings</Label>
            <div className="max-h-40 space-y-1 overflow-auto rounded-md border border-gray-200 p-2">
              {operators.length ? (
                operators.map((option) => {
                  const checked = config.operators.includes(option.value);
                  return (
                    <label key={option.value} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={props.disabled}
                        onChange={() =>
                          set({
                            operators: checked
                              ? config.operators.filter((item) => item !== option.value)
                              : config.operators.concat(option.value),
                          })
                        }
                      />
                      {option.label}
                    </label>
                  );
                })
              ) : (
                <div className="text-xs text-gray-500">Nobody to choose from yet.</div>
              )}
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-gray-600">In what order</Label>
            <select
              className="h-9 w-full rounded-md border border-gray-200 bg-white px-2 text-sm disabled:opacity-50"
              value={config.ring_strategy}
              disabled={props.disabled}
              onChange={(event) => set({ ring_strategy: event.target.value })}
            >
              {strategies.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </div>
        </>
      )}

      <Choose
        label="If nobody answers"
        blank="Nothing set"
        disabled={props.disabled}
        options={destinations}
        value={destinationKey(config.fallback)}
        onPick={(raw) => set({ fallback: asDestination(destinations, raw) })}
      />
    </div>
  );
};

const OpenClosedRouting = (rawProps: OpenClosedRoutingProps) => {
  const [previewAt, setPreviewAt] = useState('');
  /* Read-only and disabled reach every control the same way, so no child has
     to remember to check both. */
  const props: OpenClosedRoutingProps = {
    ...rawProps,
    disabled: rawProps.disabled || rawProps.readOnly,
  };
  const open = half(props.value?.open);
  const closed = half(props.value?.closed);
  const followOpen = props.value?.holidays_follow === 'open';
  const legacySentence = legacyClosedSentence(props.value);

  const emit = (patch: Partial<RoutingOptions>) => {
    if (props.disabled) return;
    props.onChange({ open, closed, holidays_follow: followOpen ? 'open' : 'closed', ...patch });
  };

  /* The object's clock, not the admin's. */
  const zone = String(props.timezone ?? '').trim();
  const objectZone = isKnownTimezone(zone) ? zone : null;

  const preview = useMemo(() => {
    /* D5: `previewAt` is a bare wall-clock string from a datetime-local input.
       Reading it with `new Date(...)` would mean "in the browser's timezone",
       so an admin in one country testing an office in another would be shown
       the answer for a different moment than the one they typed. */
    const at = previewAt ? wallClockToInstant(previewAt, objectZone) : new Date();
    if (!at || Number.isNaN(at.getTime())) return null;
    return resolveRouting({
      objectType: props.objectType,
      objectId: props.objectId,
      at,
      timezone: props.timezone,
      hours: props.hours,
      extraHolidays: props.extraHolidays,
      routing: props.value,
    });
  }, [previewAt, objectZone, props.objectType, props.objectId, props.timezone, props.hours, props.extraHolidays, props.value]);

  /* `shrink-0` for the same reason as the settings block this sits under: on a
     step that is a fixed-height flex column, a shrinkable panel is squashed and
     its contents are painted over whatever sits beside it. */
  return (
    <div
      className="shrink-0 space-y-4"
      data-testid="open-closed-routing"
      data-readonly={props.readOnly ? 'yes' : 'no'}
    >
      {props.readOnly ? (
        <div
          className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-gray-700"
          data-testid="open-closed-routing-pending"
        >
          <span className="font-semibold text-gray-900">{ROUTING_OPTIONS_PENDING_LABEL}.</span>{' '}
          {props.note || ROUTING_OPTIONS_PENDING_NOTE}
        </div>
      ) : null}
      <div className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-xs text-gray-700">
        <span className="font-semibold text-gray-900">What happens when we are closed.</span>{' '}
        {describeClosed(props.value)}
      </div>

      {/* N2: the older field the switch still reads holds one destination. */}
      {!props.readOnly && legacySentence ? (
        <div
          className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-gray-700"
          data-testid="open-closed-routing-legacy-fallback"
        >
          {legacySentence}
        </div>
      ) : null}

      <div className="flex flex-col gap-4 md:flex-row">
        <Column
          title="Open"
          subtitle="Inside the opening hours above."
          config={open}
          onChange={(next) => emit({ open: next })}
          props={props}
        />
        <Column
          title="Closed"
          subtitle="Outside them, and on every holiday."
          config={closed}
          onChange={(next) => emit({ closed: next })}
          props={props}
        />
      </div>

      <label className="flex items-center gap-2 text-xs text-gray-600">
        <input
          type="checkbox"
          checked={followOpen}
          disabled={props.disabled}
          onChange={() => emit({ holidays_follow: followOpen ? 'closed' : 'open' })}
        />
        On a holiday, keep the open configuration instead of the closed one.
      </label>

      <div className="rounded-lg border border-gray-200 p-3">
        <Label className="text-xs text-gray-600">
          Test as if it were{' '}
          <span className="font-semibold text-gray-900" data-testid="preview-timezone">
            {objectZone ? `— ${objectZone} time` : '— no timezone is set, so this is read as UTC'}
          </span>
        </Label>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Input
            type="datetime-local"
            className="h-9 w-56"
            aria-label={objectZone ? `Test time, in ${objectZone}` : 'Test time, in UTC'}
            value={previewAt}
            onChange={(event) => setPreviewAt(event.target.value)}
          />
          <Button type="button" size="sm" variant="outline" onClick={() => setPreviewAt('')}>
            Now
          </Button>
          {preview ? (
            <span className="text-xs text-gray-700">
              <span className={preview.state === 'closed' ? 'font-semibold text-amber-700' : 'font-semibold text-emerald-700'}>
                {preview.state === 'closed' ? 'Closed' : 'Open'}
              </span>{' '}
              ({preview.reason === 'holiday' ? `holiday: ${preview.holiday?.title || 'a holiday'}` : preview.reason})
              {preview.configuration
                ? ` — ${preview.configuration.first_action === 'MENU' ? 'a menu plays' : `${preview.configuration.operators.length} rung`}`
                : ' — nothing is configured for this state, so the call is handled exactly as it is today'}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
};

export default OpenClosedRouting;
