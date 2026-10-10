import { useEffect, useMemo, useState } from 'react';
import { isFaxLine } from '@/lib/number-labels';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useInboxes } from '@/hooks/channels/use-inboxes';
import { assignedNameOf } from '@/lib/call-standard';
import { fetchAllPages } from '@/lib/fetch-all-pages';
import { allNumbersList } from '@/services/api';
import { cn } from '@/lib/utils';
import { useWizard } from './wizard-context';

/**
 * /channels/inboxes/new/sms/numbers — SMS inbox on one of the company's own
 * numbers (Channel::Sms, provider "mcm"; inbox-api docs/sms-inbox-10dlc-plan.md).
 *
 * Lists the company's in-use numbers (the Numbers page's own source,
 * allNumbersList). A number already behind an SMS inbox is shown but can't be
 * picked -- inbox-api refuses duplicates anyway. The server re-checks that the
 * number is this company's and SMS-capable, so this list is a convenience, not
 * the lock.
 *
 * Once the inbox exists, texts to that number go to the inbox only, not to the
 * personal Inbox of whoever the number is assigned to.
 */
interface NumberRow {
  number: string;
  country?: string;
  type?: string;
  assignedTo?: string;
}

const digits = (value?: string | null) => String(value || '').replace(/\D/g, '');
const toE164 = (value: string) => (digits(value) ? `+${digits(value)}` : '');

const DID_TYPE_LABEL: Record<string, string> = { N: 'National', L: 'Local', T: 'Toll-free', M: 'Mobile' };

const SmsNumbersStep = () => {
  const navigate = useNavigate();
  const { draft, setDraft, setChannelField, setSmsProvider } = useWizard();
  const { inboxes } = useInboxes();
  const [search, setSearch] = useState('');

  useEffect(() => {
    setSmsProvider('numbers');
    setDraft((prev) => ({ ...prev, channelType: 'sms' }));
  }, []);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['sms-inbox-company-numbers'],
    queryFn: () => fetchAllPages(allNumbersList, { type: 'in_use', filters: [], search: '' }),
    staleTime: 60 * 1000,
  });

  const numbers: NumberRow[] = useMemo(
    () =>
      (data || [])
        /* A fax line is a number in use, so it is in this list - and it sends
           and receives faxes, not texts. It is not offered for an SMS inbox. */
        .filter((row: any) => !isFaxLine(row))
        .map((row: any) => ({
          number: toE164(row?.did_number),
          country: row?.did_country || undefined,
          type: row?.did_type || undefined,
          assignedTo: assignedNameOf(row) || undefined,
        }))
        .filter((row: NumberRow) => row.number),
    [data],
  );

  const takenBy = useMemo(() => {
    const map: Record<string, string> = {};
    inboxes
      .filter((inbox) => inbox.channelType === 'sms' && inbox.identifier)
      .forEach((inbox) => {
        map[digits(inbox.identifier)] = inbox.name;
      });
    return map;
  }, [inboxes]);

  const visible = numbers.filter((row) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return row.number.includes(digits(q) || q) || (row.assignedTo || '').toLowerCase().includes(q);
  });

  const selected = draft.channelFields.phone_number || '';
  const canContinue = draft.name.trim().length > 0 && Boolean(selected) && !takenBy[digits(selected)];

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-6">
      <div className="flex flex-col gap-4">
        <div className="text-base font-bold text-gray-950 dark:text-white">SMS from your numbers</div>
        <p className="text-xs text-gray-500">
          Pick the number customers will text. Texts to it will arrive in this inbox instead of the
          personal Inbox of the person it's assigned to. US numbers need 10DLC registration to send.
        </p>

        <div className="flex flex-col gap-1.5">
          <Label>Inbox Name</Label>
          <Input
            type="text"
            value={draft.name}
            onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
            placeholder="e.g. Support SMS"
            autoFocus
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label>Number *</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
            <Input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by number or person"
              className="pl-9"
            />
          </div>
          <div className="max-h-72 overflow-y-auto rounded-xl border border-gray-200 dark:border-gray-700">
            {isLoading && <div className="p-4 text-xs text-gray-500">Loading your numbers…</div>}
            {isError && (
              <div className="p-4 text-xs text-red-600">Couldn't load your numbers. Try again in a moment.</div>
            )}
            {!isLoading && !isError && visible.length === 0 && (
              <div className="p-4 text-xs text-gray-500">
                {numbers.length === 0
                  ? 'Your company has no numbers yet. Buy one under Admin Settings › Numbers first.'
                  : 'No number matches that search.'}
              </div>
            )}
            {visible.map((row) => {
              const taken = takenBy[digits(row.number)];
              const isSelected = digits(selected) === digits(row.number);
              return (
                <button
                  key={row.number}
                  type="button"
                  disabled={Boolean(taken)}
                  onClick={() => setChannelField('phone_number', row.number)}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 border-b border-gray-100 px-4 py-3 text-left last:border-b-0 dark:border-gray-800',
                    isSelected ? 'bg-primary/10' : 'hover:bg-gray-50 dark:hover:bg-gray-800',
                    taken && 'cursor-not-allowed opacity-50 hover:bg-transparent',
                  )}
                >
                  <div className="flex flex-col">
                    <span className="text-sm font-medium text-gray-900 dark:text-white">{row.number}</span>
                    <span className="text-xs text-gray-500">
                      {[row.country, row.type ? DID_TYPE_LABEL[row.type] || row.type : null, row.assignedTo]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                  <span className="text-xs text-gray-500">
                    {taken ? `In "${taken}"` : isSelected ? 'Selected' : ''}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <Button
          type="button"
          variant="channelCreate"
          size="lg"
          className="w-fit"
          disabled={!canContinue}
          onClick={() => navigate('/channels/inboxes/new/agents')}
        >
          Create SMS Channel
        </Button>
      </div>
    </div>
  );
};

export default SmsNumbersStep;
