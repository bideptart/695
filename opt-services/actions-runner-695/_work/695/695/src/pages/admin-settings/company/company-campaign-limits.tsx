import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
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
import {
  CrBanner,
  CrCard,
  CrField,
  CrIndent,
  CrLive,
  CrRow,
  CrSection,
  CrStatus,
  CrToggle,
  useSaveUnit,
  type UnitChange,
} from './rules-kit';
import { CrcNumber, useDraft } from './crc-shared';
import { QUEUE_SECTION_QUERY_KEY } from './company-queue-grace';

/* What the cap starts at when the switch is turned on, so there is a number
   in the box to look at rather than an empty required field. */
const DEFAULT_CAP = '3';

interface LimitsDraft {
  lines: string;
  total: string;
  /* Its own flag, so clearing the box to retype does not turn the cap off. */
  capOn: boolean;
  cap: string;
  window: AttemptWindow;
}

const outOfRange = (text: string, min: number, max: number) => {
  if (text.trim() === '') return false;
  const n = Number(text);
  return !Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max;
};

const describeLines = (text: string, empty: string) =>
  text.trim() === '' ? empty : `${text} lines`;
const describeCap = (d: LimitsDraft) => (d.capOn ? `${d.cap} per ${d.window}` : 'Off');

/* Company › Campaign timers › Campaign limits.
 *
 * Company-wide guard rails the dialler enforces on every campaign:
 *
 *   Line ceiling   the most lines any one campaign may hold open. A campaign's
 *                  own ceiling is cut down to this at read time, so lowering it
 *                  reaches campaigns that are already running within a minute.
 *   Total lines    the most lines all campaigns may hold between them.
 *   Attempt cap    the most times one PERSON may be called across every
 *                  campaign, per day, week or month in their own timezone.
 *                  Without it, one person on four lists can be called by each.
 *
 * They live in the `queue` company-settings section because that is the one
 * section the gateway mirrors to the dialler. The section is saved whole, so
 * the save starts from what is stored and changes only these keys.
 *
 * The prototype draws the cap as a daily AND a weekly limit; the dialler keeps
 * one number and one period, so that is what is offered here. */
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

  const { draft, setDraft, baseline, dirty, markSaved, discard } = useDraft<LimitsDraft>({
    lines: storedLines === null ? '' : String(storedLines),
    total: storedTotal === null ? '' : String(storedTotal),
    capOn: storedCap !== null,
    cap: storedCap === null ? '' : String(storedCap),
    window: storedWindow,
  });
  const set = (patch: Partial<LimitsDraft>) => setDraft((prev) => ({ ...prev, ...patch }));

  const capOn = draft.capOn;
  const linesError = outOfRange(draft.lines, LINES_RANGE.min, LINES_RANGE.max)
    ? `Line ceiling must be ${LINES_RANGE.min} to ${LINES_RANGE.max} lines, or empty for the platform default of ${LINES_RANGE.default}.`
    : null;
  const totalError = outOfRange(draft.total, LINES_RANGE.min, LINES_RANGE.max)
    ? `Total lines must be ${LINES_RANGE.min} to ${LINES_RANGE.max}, or empty for no limit.`
    : null;
  const capError =
    capOn &&
    (draft.cap.trim() === '' || outOfRange(draft.cap, ATTEMPT_CAP_RANGE.min, ATTEMPT_CAP_RANGE.max))
      ? `Calls to one person must be ${ATTEMPT_CAP_RANGE.min} to ${ATTEMPT_CAP_RANGE.max}.`
      : null;

  const { mutateAsync: save, isPending } = useMutation({
    mutationFn: async (d: LimitsDraft) => {
      /* Read fresh, then merge: the lost-connection card owns another key here. */
      const current = await getSection(QUEUE_SECTION);
      return saveSection({
        section: QUEUE_SECTION,
        settings: mergeQueueSettings(current?.settings, {
          campaign_max_lines: d.lines.trim() === '' ? null : Number(d.lines),
          campaign_total_lines: d.total.trim() === '' ? null : Number(d.total),
          cross_campaign_attempt_cap: !d.capOn || d.cap.trim() === '' ? null : Number(d.cap),
          cross_campaign_attempt_window: d.window,
        }),
        ...(typeof current?.version === 'number' ? { version: current.version } : {}),
      });
    },
    onSuccess: () => {
      handleAlert({ type: 'success', text: 'Campaign limits saved' });
      queryClient.invalidateQueries({ queryKey: QUEUE_SECTION_QUERY_KEY });
    },
  });

  const changes = (): UnitChange[] => {
    const out: UnitChange[] = [];
    const add = (label: string, from: string, to: string) => {
      if (from !== to) out.push({ label, from, to, anchor: 'camp-limits' });
    };
    add(
      'Line ceiling per campaign',
      describeLines(baseline.lines, `Platform default (${LINES_RANGE.default})`),
      describeLines(draft.lines, `Platform default (${LINES_RANGE.default})`),
    );
    add(
      'Lines for all campaigns together',
      describeLines(baseline.total, 'No limit'),
      describeLines(draft.total, 'No limit'),
    );
    add('Calls to one person', describeCap(baseline), describeCap(draft));
    return out;
  };

  useSaveUnit({
    id: 'campaign-limits',
    label: 'Campaign limits',
    anchor: 'camp-limits',
    dirty,
    saving: isPending,
    blockedReason: query.isLoading
      ? 'Still loading the campaign limits.'
      : query.isError
        ? 'The stored campaign limits could not be read. Try again first.'
        : null,
    invalid: linesError || totalError || capError,
    save: async () => {
      const d = draft;
      try {
        await save(d);
        markSaved(d);
        return true;
      } catch {
        return false;
      }
    },
    discard,
    changes,
  });

  const disabled = query.isLoading;
  const totalBelowCeiling =
    !linesError &&
    !totalError &&
    draft.total.trim() !== '' &&
    Number(draft.total) < Number(draft.lines.trim() === '' ? LINES_RANGE.default : draft.lines);

  return (
    <CrSection
      id="camp-limits"
      icon={<ShieldCheck />}
      title="Campaign limits"
      badges={<CrStatus kind="active" />}
      desc="Guard rails every campaign is held to, whatever its own settings say."
    >
      <CrLive>A change reaches campaigns that are already running within about a minute.</CrLive>
      {query.isError ? (
        <CrBanner
          tone="danger"
          compact
          title="Could not read the stored values."
          actions={
            <button type="button" className="cr-btn sm" onClick={() => query.refetch()}>
              Try again
            </button>
          }
        />
      ) : null}

      <CrCard title="Lines">
        <div className="cr-stack">
          <div className="cr-grid2">
            <CrField
              label="Line ceiling per campaign"
              htmlFor="campaign-max-lines"
              hint={`${LINES_RANGE.min} to ${LINES_RANGE.max}. Empty uses the platform default of ${LINES_RANGE.default}. A campaign asking for more is cut down to this.`}
              error={linesError}
            >
              <CrcNumber
                id="campaign-max-lines"
                value={draft.lines}
                min={LINES_RANGE.min}
                max={LINES_RANGE.max}
                placeholder={String(LINES_RANGE.default)}
                suffix="lines"
                invalid={!!linesError}
                disabled={disabled}
                onChange={(v) => set({ lines: v })}
              />
            </CrField>
            <CrField
              label="Lines for all campaigns together"
              htmlFor="campaign-total-lines"
              hint={`${LINES_RANGE.min} to ${LINES_RANGE.max}. Empty = no limit. Campaign calls are not counted against your incoming-call allowance, so busy campaigns could take every line.`}
              error={totalError}
            >
              <CrcNumber
                id="campaign-total-lines"
                value={draft.total}
                min={LINES_RANGE.min}
                max={LINES_RANGE.max}
                placeholder="Off"
                suffix="lines"
                invalid={!!totalError}
                disabled={disabled}
                onChange={(v) => set({ total: v })}
              />
            </CrField>
          </div>
          {totalBelowCeiling ? (
            <CrBanner tone="warn" compact title="Total is below one campaign’s ceiling">
              A single campaign can never reach its ceiling of{' '}
              {draft.lines.trim() === '' ? LINES_RANGE.default : draft.lines} lines because all
              campaigns together are capped at {draft.total}.
            </CrBanner>
          ) : null}
          {draft.total.trim() === '' ? (
            <CrBanner tone="warn" compact title="No limit across all campaigns">
              Several busy campaigns could take every line and leave callers to your own numbers
              hearing engaged.
            </CrBanner>
          ) : null}
          <p className="cr-mut text-[12.5px]">
            When the limit is reached a campaign simply places no new call and its board says why;
            nobody already talking is cut off.
          </p>
        </div>
      </CrCard>

      <CrCard
        title="Calls to one person, across all campaigns"
        desc="Each campaign counts its own attempts, so a person on four lists could be called by all four. This caps the total, judged at the called person’s own clock."
      >
        <CrRow
          title="Limit calls to one person"
          titleId="camp-cap-t"
          desc={
            capOn
              ? `Currently on: at most ${draft.cap} per ${draft.window}, per person.`
              : 'Currently off.'
          }
          control={
            <CrToggle
              labelledby="camp-cap-t"
              checked={capOn}
              disabled={disabled}
              onChange={(on) => set({ capOn: on, cap: on ? draft.cap || DEFAULT_CAP : '' })}
            />
          }
        />
        {capOn ? (
          <CrIndent>
            <div className="cr-grid2">
              <CrField
                label="Most calls"
                htmlFor="cross-campaign-cap"
                hint={`${ATTEMPT_CAP_RANGE.min} to ${ATTEMPT_CAP_RANGE.max} calls.`}
                error={capError}
              >
                <CrcNumber
                  id="cross-campaign-cap"
                  value={draft.cap}
                  min={ATTEMPT_CAP_RANGE.min}
                  max={ATTEMPT_CAP_RANGE.max}
                  suffix="calls"
                  invalid={!!capError}
                  disabled={disabled}
                  onChange={(v) => set({ cap: v })}
                />
              </CrField>
              <CrField
                label="Per"
                htmlFor="cross-campaign-window"
                hint="The period the cap counts over."
              >
                <select
                  id="cross-campaign-window"
                  className="cr-sel"
                  value={draft.window}
                  disabled={disabled}
                  onChange={(e) => set({ window: e.target.value as AttemptWindow })}
                >
                  {ATTEMPT_WINDOWS.map((w) => (
                    <option key={w} value={w}>
                      {w}
                    </option>
                  ))}
                </select>
              </CrField>
            </div>
          </CrIndent>
        ) : (
          <CrBanner tone="warn" compact title="No cap on calls to one person">
            A person on four lists could be called by all four. This is an important compliance
            point.
          </CrBanner>
        )}
      </CrCard>
    </CrSection>
  );
};

export default CompanyCampaignLimits;
