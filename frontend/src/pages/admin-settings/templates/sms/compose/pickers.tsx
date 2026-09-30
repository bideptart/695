import { Icon } from '@/assets/icons/icon';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import type { SmsBroadcastTemplate } from '@/mock/broadcasting/sms';
import { Link } from 'react-router-dom';
import { useMemo, useState } from 'react';

const countVariables = (body: string) => new Set(body.match(/\{\{(\w+)\}\}/g) || []).size;

interface TemplatePickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  templates: SmsBroadcastTemplate[];
  selectedId: number | null;
  mode: 'dlt' | 'quick';
  onSelect: (template: SmsBroadcastTemplate) => void;
}

export const TemplatePickerDialog = ({
  open,
  onOpenChange,
  templates,
  selectedId,
  mode,
  onSelect,
}: TemplatePickerProps) => {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter(
      (t) => t.name.toLowerCase().includes(q) || t.message.toLowerCase().includes(q),
    );
  }, [templates, query]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[32rem] flex-col gap-0 p-0 sm:max-w-lg">
        <DialogHeader className="border-b border-gray-200 px-5 py-4 dark:border-border">
          <DialogTitle>{mode === 'dlt' ? 'DLT templates' : 'Quick SMS templates'}</DialogTitle>
          <DialogDescription>
            Pick an approved template to populate the message body.
          </DialogDescription>
        </DialogHeader>

        <div className="border-b border-gray-100 px-4 py-3 dark:border-border">
          <div className="relative">
            <Icon
              name="SearchLine"
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search templates"
              className="w-full rounded-lg border border-gray-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-primary dark:border-border dark:bg-card"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {!templates.length ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
              <Icon name="Templates" className="h-10 w-10 text-gray-300" />
              <p className="text-sm font-medium text-gray-500">
                No {mode === 'dlt' ? 'DLT' : 'Quick'} templates yet
              </p>
              <Link
                to="../templates"
                onClick={() => onOpenChange(false)}
                className="text-xs text-primary underline"
              >
                Create a template
              </Link>
            </div>
          ) : !filtered.length ? (
            <p className="py-12 text-center text-sm text-gray-400">No template matches that.</p>
          ) : (
            filtered.map((template) => (
              <button
                key={template.id}
                type="button"
                onClick={() => onSelect(template)}
                className={cn(
                  'w-full border-b border-gray-100 px-5 py-3.5 text-left transition-colors last:border-0 hover:bg-gray-50 dark:border-border dark:hover:bg-muted',
                  template.id === selectedId && 'bg-gray-50 dark:bg-muted',
                )}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="truncate text-sm font-semibold">{template.name}</span>
                  {countVariables(template.message) > 0 && (
                    <span className="shrink-0 text-xs text-gray-400">
                      {countVariables(template.message)} variable
                      {countVariables(template.message) === 1 ? '' : 's'}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-gray-400">
                  {template.message}
                </p>
              </button>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
