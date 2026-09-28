import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CountryCode } from 'libphonenumber-js';

import { Icon } from '@/assets/icons/icon';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { DIAL_COUNTRIES, findCountry } from '@/lib/broadcasting/countries';
import { cn } from '@/lib/utils';
import type { RecipientChip, SelectedGroup, ToSuggestion } from './use-composer';

/** Matches `max-h-[5.5rem]` on the collapsed chip list. */
const COLLAPSED_CHIPS_MAX_REM = 5.5;

interface RecipientFieldProps {
  value: string;
  onChange: (value: string) => void;
  onCommit: () => void;
  onPaste: (text: string) => void;
  error: string;
  country: CountryCode;
  onCountryChange: (code: CountryCode) => void;
  suggestions: ToSuggestion[];
  onSelectSuggestion: (suggestion: ToSuggestion) => void;
  onDismissSuggestions: () => void;
  chips: RecipientChip[];
  onRemoveChip: (id: string) => void;
  group: SelectedGroup | null;
  onClearGroup: () => void;
  expanded: boolean;
  onToggleExpanded: () => void;
  recipientCount: number;
  onOpenPicker: () => void;
}

const CountryPicker = ({
  country,
  onChange,
}: {
  country: CountryCode;
  onChange: (code: CountryCode) => void;
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const active = findCountry(country);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return DIAL_COUNTRIES;
    return DIAL_COUNTRIES.filter(
      (c) => c.name.toLowerCase().includes(q) || c.dialCode.includes(q),
    );
  }, [query]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex h-11 shrink-0 items-center gap-1 rounded-lg border border-gray-200 px-2.5 text-sm text-gray-900 hover:bg-gray-50 dark:border-border dark:text-foreground dark:hover:bg-muted"
        >
          <span>{active?.emoji}</span>
          <span className="tabular-nums">{active?.dialCode}</span>
          <Icon name="ChevronIcon" className="h-4 w-4 rotate-90" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-0">
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search country"
          className="w-full border-b border-gray-200 bg-transparent px-3 py-2 text-sm outline-none dark:border-border"
        />
        <div className="max-h-56 overflow-y-auto">
          {filtered.map((c) => (
            <button
              key={c.code}
              type="button"
              onClick={() => {
                onChange(c.code);
                setOpen(false);
                setQuery('');
              }}
              className={cn(
                'flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-gray-100 dark:hover:bg-muted',
                c.code === country && 'bg-gray-100 dark:bg-muted',
              )}
            >
              <span>{c.emoji}</span>
              <span className="flex-1 truncate">{c.name}</span>
              <span className="shrink-0 text-xs tabular-nums text-gray-500">{c.dialCode}</span>
            </button>
          ))}
          {!filtered.length && (
            <p className="px-3 py-6 text-center text-sm text-gray-500">No country matches that.</p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
};

const RecipientField = ({
  value,
  onChange,
  onCommit,
  onPaste,
  error,
  country,
  onCountryChange,
  suggestions,
  onSelectSuggestion,
  onDismissSuggestions,
  chips,
  onRemoveChip,
  group,
  onClearGroup,
  expanded,
  onToggleExpanded,
  recipientCount,
  onOpenPicker,
}: RecipientFieldProps) => {
  const chipsListRef = useRef<HTMLDivElement>(null);
  const [canToggleChips, setCanToggleChips] = useState(false);

  useLayoutEffect(() => {
    const el = chipsListRef.current;
    if (!el) {
      setCanToggleChips(false);
      return;
    }

    const measure = () => {
      const rootFont = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const collapsedMaxPx = COLLAPSED_CHIPS_MAX_REM * rootFont;
      setCanToggleChips(el.scrollHeight > collapsedMaxPx + 1);
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [chips, group, recipientCount]);

  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-xs font-medium text-gray-600 dark:text-muted-foreground">To</label>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div
            className="flex items-start gap-2"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) onDismissSuggestions();
            }}
          >
            <CountryPicker country={country} onChange={onCountryChange} />

            <div className="relative min-w-0 flex-1">
              <Icon
                name="SearchLine"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
              />
              <input
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',' || e.key === ';') {
                    e.preventDefault();
                    onCommit();
                  } else if (e.key === 'Backspace' && !value && chips.length) {
                    onRemoveChip(chips[chips.length - 1].id);
                  }
                }}
                onPaste={(e) => {
                  const text = e.clipboardData.getData('text');
                  /* Only intercept multi-value pastes; a single number should
                     land in the input so it can still be edited before commit. */
                  if (!/[,;\n]/.test(text)) return;
                  e.preventDefault();
                  onPaste(text);
                }}
                onBlur={onCommit}
                placeholder="Search contacts and lists, or type a number"
                className={cn(
                  'h-11 w-full rounded-lg border bg-white pl-10 pr-3 text-sm outline-none transition-colors dark:bg-card',
                  error
                    ? 'border-red-400 focus:border-red-400'
                    : 'border-gray-200 focus:border-primary dark:border-border',
                )}
              />

              {suggestions.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg dark:border-border dark:bg-card">
                  {suggestions.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      /* mousedown, not click: the input's blur would otherwise
                         tear the dropdown down before the click registered. */
                      onMouseDown={(e) => {
                        e.preventDefault();
                        onSelectSuggestion(s);
                      }}
                      className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm hover:bg-gray-100 dark:hover:bg-muted"
                    >
                      <Icon
                        name={s.type === 'group' ? 'UsersGroup' : 'User'}
                        className="h-4 w-4 shrink-0 text-gray-400"
                      />
                      <span className="flex-1 truncate">{s.label}</span>
                      <span className="shrink-0 text-xs text-gray-500">{s.meta}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {error && <p className="text-xs text-red-500">{error}</p>}

          {(group || chips.length > 0) && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-gray-600 dark:text-muted-foreground">
                  Recipients:{' '}
                  <strong className="text-gray-900 dark:text-foreground">
                    {recipientCount.toLocaleString()}
                  </strong>
                </span>
                {canToggleChips && (
                  <button
                    type="button"
                    onClick={onToggleExpanded}
                    className="text-xs text-primary hover:underline"
                  >
                    {expanded ? 'Show less' : `Show all (${recipientCount.toLocaleString()})`}
                  </button>
                )}
              </div>

              <div
                ref={chipsListRef}
                className={cn(
                  'flex flex-wrap gap-1.5',
                  canToggleChips
                    ? expanded
                      ? 'max-h-56 overflow-y-auto'
                      : 'max-h-[5.5rem] overflow-hidden'
                    : undefined,
                )}
              >
                {group && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 py-1 pl-2.5 pr-1.5 text-xs font-medium text-gray-800 dark:bg-muted dark:text-foreground">
                    <Icon name="UsersGroup" className="h-3.5 w-3.5" />
                    {group.name}
                    <span className="opacity-70">({group.count.toLocaleString()})</span>
                    <button
                      type="button"
                      onClick={onClearGroup}
                      className="grid size-5 shrink-0 place-items-center rounded-full hover:bg-gray-200 dark:hover:bg-muted-foreground/20"
                    >
                      <Icon name="XIcon" className="h-3 w-3" />
                    </button>
                  </span>
                )}

                {chips.map((chip) => (
                  <span
                    key={chip.id}
                    className="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-gray-100 py-1 pl-3 pr-2 text-xs dark:border-border dark:bg-muted"
                  >
                    <span className="max-w-36 truncate">{chip.name || chip.phone}</span>
                    <button
                      type="button"
                      onClick={() => onRemoveChip(chip.id)}
                      className="grid size-5 shrink-0 place-items-center rounded-full hover:bg-gray-200 dark:hover:bg-border"
                    >
                      <Icon name="XIcon" className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex w-full shrink-0 flex-col gap-1.5 lg:w-40">
          <button
            type="button"
            onClick={onOpenPicker}
            className="flex h-10 w-full items-center gap-2.5 rounded-lg border border-gray-200 px-3 text-sm font-medium transition-colors hover:bg-gray-50 dark:border-border dark:hover:bg-muted"
          >
            <Icon name="ContactIcon" className="h-4 w-4 text-primary" />
            <span>Contacts</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default RecipientField;
