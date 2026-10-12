import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Globe, Phone, RefreshCw, SlidersHorizontal, Users } from 'lucide-react';
import Loader from '@/components/custom/loader';
import { handleAlert } from '@/lib/utils';
import { getSection, saveSection } from '@/lib/company-settings-api';
import {
  CAMPAIGN_TIMERS_SECTION,
  CampaignTimerKey,
  CampaignTimers,
  DEFAULT_CAMPAIGN_TIMERS,
  TIMER_LABELS,
  TIMER_RANGES,
  isWithinRange,
  isWrapupMode,
} from '@/lib/campaign-timers';
import {
  LINES_RANGE,
  QUEUE_SECTION,
  readAttemptCap,
  readAttemptWindow,
  readMaxLines,
  readTotalLines,
} from '@/lib/queue-company-settings';
import { CAMPAIGN_TIMERS_QUERY_KEY, useCampaignTimers } from '@/hooks/use-campaign-timers';
import { WRAPUP_PROMPT_MODES } from '@/pages/admin-settings/phone-systems/call-queue/constant';
import {
  CrBanner,
  CrCard,
  CrField,
  CrGlance,
  CrSection,
  CrStatus,
  useSaveUnit,
  type UnitChange,
} from './rules-kit';
import { CrcNumber, useDraft } from './crc-shared';
import CompanyCampaignLimits from './company-campaign-limits';
import { QUEUE_SECTION_QUERY_KEY } from './company-queue-grace';

/* Company › Campaign timers.
 *
 * The defaults every new campaign starts from: how long an agent may look at
 * a lead, how long wrap-up lasts and which rule applies, and the pause
 * before the next lead. A campaign may change those three on its own
 * Settings tab. The last one - how often the agent screen checks for a lead
 * when there is none - is company-wide and lives only here. Laid out as the
 * owner's prototype (12 Oct 2026); saved by the header's Save settings. */

type Draft = Record<CampaignTimerKey, string> & { wrapup_mode: CampaignTimers['wrapup_mode'] };

const toDraft = (t: CampaignTimers): Draft => ({
  preview_time: String(t.preview_time),
  wrapup_time: String(t.wrapup_time),
  wrapup_mode: t.wrapup_mode,
  wait_after_call: String(t.wait_after_call),
  contact_retry: String(t.contact_retry),
});

const NUMBER_KEYS: CampaignTimerKey[] = [
  'preview_time',
  'wrapup_time',
  'wait_after_call',
  'contact_retry',
];

/* What each number is for, under the box. */
const HINTS: Record<CampaignTimerKey, string> = {
  preview_time: 'How long an agent may look at a lead before the call is placed.',
  wrapup_time: 'Time after a call for notes.',
  wait_after_call: 'Pause before the next call.',
  contact_retry: 'How often the system looks for new leads to call.',
};

const rangeError = (key: CampaignTimerKey, value: string): string => {
  const { min, max } = TIMER_RANGES[key];
  const name = TIMER_LABELS[key].label.replace(/ \(seconds\)$/, '');
  if (value.trim() === '' || !isWithinRange(key, value))
    return `${name} must be ${min} to ${max} seconds.`;
  return '';
};

const wrapLabel = (mode: string) =>
  WRAPUP_PROMPT_MODES.find((m: any) => m.value === mode)?.label || mode;

const CompanyCampaignTimers = () => {
  const queryClient: any = useQueryClient();
  const { timers: saved, version, isLoading, isError, refetch } = useCampaignTimers();
  const { draft, setDraft, baseline, dirty, markSaved, discard } = useDraft<Draft>(toDraft(saved));

  /* The limits below save a different section; the glance reads their stored
     values from the same cache. */
  const limits = useQuery({
    queryKey: QUEUE_SECTION_QUERY_KEY,
    queryFn: () => getSection(QUEUE_SECTION),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const ceiling = readMaxLines(limits.data?.settings);
  const total = readTotalLines(limits.data?.settings);
  const cap = readAttemptCap(limits.data?.settings);
  const capWindow = readAttemptWindow(limits.data?.settings);

  const errors = Object.fromEntries(
    NUMBER_KEYS.map((key) => [key, rangeError(key, draft[key])]),
  ) as Record<CampaignTimerKey, string>;
  const firstError = NUMBER_KEYS.map((key) => errors[key]).find(Boolean) || null;

  const setField = (key: CampaignTimerKey, value: string) =>
    setDraft((prev) => ({ ...prev, [key]: value }));

  const { mutateAsync: save, isPending } = useMutation({
    mutationFn: (d: Draft) => {
      const settings: CampaignTimers = {
        schema_version: 1,
        preview_time: Number(d.preview_time),
        wrapup_time: Number(d.wrapup_time),
        wrapup_mode: isWrapupMode(d.wrapup_mode)
          ? d.wrapup_mode
          : DEFAULT_CAMPAIGN_TIMERS.wrapup_mode,
        wait_after_call: Number(d.wait_after_call),
        contact_retry: Number(d.contact_retry),
      };
      return saveSection({
        section: CAMPAIGN_TIMERS_SECTION,
        settings,
        ...(typeof version === 'number' ? { version } : {}),
      });
    },
    onSuccess: () => {
      handleAlert({ type: 'success', text: 'Campaign timers saved' });
      queryClient.invalidateQueries({ queryKey: CAMPAIGN_TIMERS_QUERY_KEY });
    },
  });

  const changes = (): UnitChange[] => {
    const out: UnitChange[] = [];
    NUMBER_KEYS.forEach((key) => {
      if (baseline[key] !== draft[key])
        out.push({
          label: TIMER_LABELS[key].label,
          from: `${baseline[key]} seconds`,
          to: `${draft[key]} seconds`,
          anchor: key === 'contact_retry' ? 'camp-company' : 'camp-defaults',
        });
    });
    if (baseline.wrapup_mode !== draft.wrapup_mode)
      out.push({
        label: 'Wrap-up rule',
        from: wrapLabel(baseline.wrapup_mode),
        to: wrapLabel(draft.wrapup_mode),
        anchor: 'camp-defaults',
      });
    return out;
  };

  useSaveUnit({
    id: 'campaign-timers',
    label: 'Campaign timers',
    anchor: 'camp-defaults',
    dirty,
    saving: isPending,
    blockedReason: isLoading
      ? 'Still loading the campaign timers.'
      : isError
        ? 'The campaign timers could not be loaded. Reload the page first.'
        : null,
    invalid: firstError,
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

  if (isLoading) return <Loader />;
  if (isError) {
    return (
      <CrBanner
        tone="danger"
        title="Could not load the campaign timers."
        actions={
          <button type="button" className="cr-btn sm" onClick={() => refetch()}>
            Try again
          </button>
        }
      />
    );
  }

  const numberField = (key: CampaignTimerKey) => (
    <CrField
      key={key}
      label={TIMER_LABELS[key].label}
      htmlFor={`camp-${key}`}
      required
      hint={`${TIMER_RANGES[key].min} to ${TIMER_RANGES[key].max}. ${HINTS[key]}`}
      error={errors[key] || undefined}
    >
      <CrcNumber
        id={`camp-${key}`}
        value={draft[key]}
        min={TIMER_RANGES[key].min}
        max={TIMER_RANGES[key].max}
        invalid={!!errors[key]}
        onChange={(v) => setField(key, v)}
      />
    </CrField>
  );

  return (
    <div className="cr-stack">
      <CrGlance
        items={[
          {
            icon: <SlidersHorizontal />,
            label: 'New campaign defaults',
            value: `${draft.preview_time}s preview · ${draft.wrapup_time}s wrap-up`,
            sub: `${draft.wait_after_call}s wait between calls`,
          },
          {
            icon: <Phone />,
            label: 'Line ceiling',
            value: `${ceiling ?? LINES_RANGE.default} lines`,
            sub:
              total === null ? 'No limit across campaigns' : `${total} lines across all campaigns`,
            tone: total === null ? 'warn' : 'ok',
          },
          {
            icon: <Users />,
            label: 'Calls to one person',
            value: cap === null ? 'No cap' : `${cap} per ${capWindow}`,
            sub: 'Across all campaigns',
            tone: cap === null ? 'warn' : 'ok',
          },
          {
            icon: <RefreshCw />,
            label: 'Lead check',
            value: `Every ${draft.contact_retry}s`,
            sub: 'Company-wide',
          },
        ]}
      />

      <CrSection
        id="camp-defaults"
        icon={<SlidersHorizontal />}
        title="Defaults for new campaigns"
        badges={<CrStatus kind="active" />}
        desc="Existing campaigns are unchanged. These apply when a campaign is created."
      >
        <CrCard>
          <div className="cr-stack">
            <CrBanner tone="info" compact title="New campaigns only">
              Changing these defaults does not touch campaigns that already exist. Company-wide
              limits below always cap a campaign afterwards.
            </CrBanner>
            <div className="cr-grid2">
              {numberField('preview_time')}
              {numberField('wrapup_time')}
            </div>
            <div className="cr-grid2">
              <CrField
                label="Wrap-up rule"
                htmlFor="camp-wrapup-mode"
                hint="Whether wrap-up is required, and what happens when time ends."
              >
                <select
                  id="camp-wrapup-mode"
                  className="cr-sel"
                  value={draft.wrapup_mode}
                  onChange={(e) => {
                    const next = e.target.value;
                    setDraft((prev) => ({
                      ...prev,
                      wrapup_mode: isWrapupMode(next) ? next : DEFAULT_CAMPAIGN_TIMERS.wrapup_mode,
                    }));
                  }}
                >
                  {WRAPUP_PROMPT_MODES.map((mode: any) => (
                    <option key={mode.value} value={mode.value}>
                      {mode.label}
                    </option>
                  ))}
                </select>
              </CrField>
              {numberField('wait_after_call')}
            </div>
          </div>
        </CrCard>
      </CrSection>

      <CrSection
        id="camp-company"
        icon={<Globe />}
        title="Company-wide"
        badges={<CrStatus kind="active" />}
        desc="Campaigns cannot change this."
      >
        <CrCard>
          <div className="cr-grid2">{numberField('contact_retry')}</div>
        </CrCard>
      </CrSection>

      {/* Its own save unit: it writes a different section. */}
      <CompanyCampaignLimits />
    </div>
  );
};

export default CompanyCampaignTimers;
