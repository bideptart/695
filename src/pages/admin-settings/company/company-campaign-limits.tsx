import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { handleAlert } from '@/lib/utils';
import { getSection, saveSection } from '@/lib/company-settings-api';
import {
  ATTEMPT_CAP_RANGE,
  ATTEMPT_WINDOWS,
  AttemptWindow,
  LINES_RANGE,
  QUEUE_SECTION,
  mergeQueueSettings,
  readAttemptCap,
  readAttemptWindow,
  readMaxLines,
  readTotalLines,
} from '@/lib/queue-company-settings';
import { QUEUE_SECTION_QUERY_KEY } from './company-queue-grace';

/* Company › Campaign timers › Campaign limits.
 *
 * Two company-wide guard rails the dialler enforces on every campaign:
 *
 *   Line ceiling   the most lines any one campaign may hold open. A campaign's
 *                  own ceiling is cut down to this at read time, so lowering it
 *                  reaches campaigns that are already running within a minute.
 *   Attempt cap    the most times one PERSON may be called across every
 *                  campaign, per day, week or month in their own timezone.
 *                  Without it, one person on four lists can be called by each.
 *
 * They live in the `queue` company-settings section because that is the one
 * section the gateway mirrors to the dialler. The section is saved whole, so
 * the save starts from what is stored and changes only these three keys. */
const CompanyCampaignLimits = () => {
  const queryClient: any = useQueryClient();
  const query = useQuery({
    queryKey: QUEUE_SECTION_QUERY_KEY,
    queryFn: () => getSection(QUEUE_SECTION),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const storedLines = readMaxLines(query.data?.settings);
  const storedTotal = readTotalLines(query.data?.settings);
  const storedCap = readAttemptCap(query.data?.settings);
  const storedWindow = readAttemptWindow(query.data?.settings);

  const [lines, setLines] = useState('');
  const [total, setTotal] = useState('');
  const [cap, setCap] = useState('');
  const [windowChoice, setWindowChoice] = useState<AttemptWindow>('day');
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (dirty) return;
    setLines(storedLines === null ? '' : String(storedLines));
    setTotal(storedTotal === null ? '' : String(storedTotal));
    setCap(storedCap === null ? '' : String(storedCap));
    setWindowChoice(storedWindow);
  }, [storedLines, storedTotal, storedCap, storedWindow, dirty]);

  const outOfRange = (text: string, min: number, max: number) => {
    if (text.trim() === '') return false;
    const n = Number(text);
    return !Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max;
  };
  const linesInvalid = outOfRange(lines, LINES_RANGE.min, LINES_RANGE.max);
  const totalInvalid = outOfRange(total, LINES_RANGE.min, LINES_RANGE.max);
  const capInvalid = outOfRange(cap, ATTEMPT_CAP_RANGE.min, ATTEMPT_CAP_RANGE.max);

  const { mutate: save, isPending } = useMutation({
    mutationFn: async () => {
      /* Read fresh, then merge: the lost-connection card owns another key here. */
      const current = await getSection(QUEUE_SECTION);
      return saveSection({
        section: QUEUE_SECTION,
        settings: mergeQueueSettings(current?.settings, {
          campaign_max_lines: lines.trim() === '' ? null : Number(lines),
          campaign_total_lines: total.trim() === '' ? null : Number(total),
          cross_campaign_attempt_cap: cap.trim() === '' ? null : Number(cap),
          cross_campaign_attempt_window: windowChoice,
        }),
        ...(typeof current?.version === 'number' ? { version: current.version } : {}),
      });
    },
    onSuccess: () => {
      handleAlert({ type: 'success', text: 'Campaign limits saved' });
      setDirty(false);
      queryClient.invalidateQueries({ queryKey: QUEUE_SECTION_QUERY_KEY });
    },
  });

  const touch = () => setDirty(true);

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <span className="text-gray-500 mt-0.5" aria-hidden="true">
          <ShieldCheck size={18} />
        </span>
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold text-gray-900">Campaign limits</h3>
          <p className="text-xs text-gray-600">
            Guard rails every campaign is held to, whatever its own settings say. A change reaches
            campaigns that are already running within about a minute.
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-1 pl-8">
        <label className="text-sm font-medium text-gray-900" htmlFor="campaign-max-lines">
          Line ceiling per campaign
        </label>
        <p className="text-xs text-gray-600">
          The most calls one campaign may have open at once. A campaign that asks for more is cut
          down to this. Leave it empty for the platform default of {LINES_RANGE.default}.
        </p>
        <div className="flex items-center gap-3">
          <div className="w-40">
            <Input
              id="campaign-max-lines"
              type="number"
              min={LINES_RANGE.min}
              max={LINES_RANGE.max}
              placeholder={String(LINES_RANGE.default)}
              value={lines}
              disabled={query.isLoading}
              onChange={(e) => {
                setLines(e.target.value);
                touch();
              }}
            />
          </div>
          <span className="text-xs text-gray-600">
            lines ({LINES_RANGE.min} to {LINES_RANGE.max})
          </span>
        </div>
        {linesInvalid ? (
          <p className="text-xs text-red-600">
            Enter a whole number between {LINES_RANGE.min} and {LINES_RANGE.max}, or leave it empty.
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-1 pl-8">
        <label className="text-sm font-medium text-gray-900" htmlFor="campaign-total-lines">
          Lines for all campaigns together
        </label>
        <p className="text-xs text-gray-600">
          Campaign calls are not counted against your incoming-call allowance, so several busy
          campaigns can take every line and leave callers to your own numbers hearing engaged.
          This is the most lines all your campaigns may hold between them. When it is reached a
          campaign simply places no new call, and its board says why; nobody already talking is
          cut off. Leave it empty to switch it off.
        </p>
        <div className="flex items-center gap-3">
          <div className="w-40">
            <Input
              id="campaign-total-lines"
              type="number"
              min={LINES_RANGE.min}
              max={LINES_RANGE.max}
              placeholder="Off"
              value={total}
              disabled={query.isLoading}
              onChange={(e) => {
                setTotal(e.target.value);
                touch();
              }}
            />
          </div>
          <span className="text-xs text-gray-600">
            lines ({LINES_RANGE.min} to {LINES_RANGE.max})
          </span>
        </div>
        {totalInvalid ? (
          <p className="text-xs text-red-600">
            Enter a whole number between {LINES_RANGE.min} and {LINES_RANGE.max}, or leave it empty.
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-1 pl-8">
        <label className="text-sm font-medium text-gray-900" htmlFor="cross-campaign-cap">
          Calls to one person, across all campaigns
        </label>
        <p className="text-xs text-gray-600">
          Each campaign counts its own attempts, so a person on four lists can be called by all
          four. This caps the total. Leave it empty to switch it off. The period is judged at the
          called person's own clock.
        </p>
        <div className="flex items-center gap-3 flex-wrap">
          <div className="w-40">
            <Input
              id="cross-campaign-cap"
              type="number"
              min={ATTEMPT_CAP_RANGE.min}
              max={ATTEMPT_CAP_RANGE.max}
              placeholder="Off"
              value={cap}
              disabled={query.isLoading}
              onChange={(e) => {
                setCap(e.target.value);
                touch();
              }}
            />
          </div>
          <span className="text-xs text-gray-600">calls per</span>
          <select
            aria-label="Period the cap counts over"
            className="h-9 rounded-md border border-gray-300 px-2 text-sm"
            value={windowChoice}
            disabled={query.isLoading}
            onChange={(e) => {
              setWindowChoice(e.target.value as AttemptWindow);
              touch();
            }}
          >
            {ATTEMPT_WINDOWS.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
          <span className="text-xs text-gray-600">
            {cap.trim() === '' ? 'Currently off' : `At most ${cap} per ${windowChoice}, per person`}
          </span>
        </div>
        {capInvalid ? (
          <p className="text-xs text-red-600">
            Enter a whole number between {ATTEMPT_CAP_RANGE.min} and {ATTEMPT_CAP_RANGE.max}, or
            leave it empty to switch the cap off.
          </p>
        ) : null}
      </div>

      <div className="flex items-center gap-3 pl-8">
        <Button
          type="button"
          variant="primary"
          className="min-h-9"
          disabled={!dirty || linesInvalid || totalInvalid || capInvalid || isPending || query.isLoading}
          onClick={() => save()}
        >
          {isPending ? 'Saving…' : 'Save'}
        </Button>
      </div>
      {query.isError ? (
        <p className="text-xs text-red-600 pl-8">
          Could not read the stored values.{' '}
          <button type="button" className="underline" onClick={() => query.refetch()}>
            Try again
          </button>
        </p>
      ) : null}
    </div>
  );
};

export default CompanyCampaignLimits;
