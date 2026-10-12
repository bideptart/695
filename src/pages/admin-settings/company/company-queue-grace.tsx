import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, RotateCcw } from 'lucide-react';
import { handleAlert } from '@/lib/utils';
import { getSection, saveSection } from '@/lib/company-settings-api';
import {
  GRACE_RANGE,
  QUEUE_SECTION,
  describeGrace,
  mergeQueueSettings,
  readGraceSeconds,
} from '@/lib/queue-company-settings';
import { CrBanner, CrCard, CrField, CrSection, CrStatus, useSaveUnit } from './rules-kit';
import { CrcNumber, useDraft } from './crc-shared';

export const QUEUE_SECTION_QUERY_KEY = ['companySettingsSection', QUEUE_SECTION];

const describe = (text: string) =>
  text.trim() === '' ? `Default (${describeGrace(null)})` : describeGrace(Number(text));

/* Company › Break reasons › Lost connection.
 *
 * When a person's last browser session drops (closed laptop, dead tab, lost
 * network) the queues keep their duty for a grace window and only then sign
 * them out - so a reload does not throw somebody off the queue, and a desk
 * nobody is at does not ring for ever. This is that window, company-wide.
 * The section is saved whole, so the save starts from what is stored and
 * changes only this key. Saved by the header's Save settings. */
const CompanyQueueGrace = () => {
  const queryClient: any = useQueryClient();
  const query = useQuery({
    queryKey: QUEUE_SECTION_QUERY_KEY,
    queryFn: () => getSection(QUEUE_SECTION),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const stored = readGraceSeconds(query.data?.settings);
  const {
    draft: value,
    setDraft: setValue,
    baseline,
    dirty,
    markSaved,
    discard,
  } = useDraft<string>(stored === null ? '' : String(stored));

  const { mutateAsync: save, isPending } = useMutation({
    mutationFn: async (text: string) => {
      /* Read fresh, then merge: another screen may own other keys here. */
      const current = await getSection(QUEUE_SECTION);
      const n = text.trim() === '' ? null : Number(text);
      return saveSection({
        section: QUEUE_SECTION,
        settings: mergeQueueSettings(current?.settings, { disconnect_grace_seconds: n }),
        ...(typeof current?.version === 'number' ? { version: current.version } : {}),
      });
    },
    onSuccess: () => {
      handleAlert({ type: 'success', text: 'Lost-connection window saved' });
      queryClient.invalidateQueries({ queryKey: QUEUE_SECTION_QUERY_KEY });
    },
  });

  const parsed = value.trim() === '' ? null : Number(value);
  const invalid =
    parsed !== null &&
    (!Number.isFinite(parsed) ||
      !Number.isInteger(parsed) ||
      parsed < GRACE_RANGE.min ||
      parsed > GRACE_RANGE.max);
  const error = invalid
    ? `Enter a whole number of seconds from ${GRACE_RANGE.min} to ${GRACE_RANGE.max}, or leave it empty for the default.`
    : null;

  useSaveUnit({
    id: 'lost-connection',
    label: 'Lost connection',
    anchor: 'lost-connection',
    dirty,
    saving: isPending,
    blockedReason: query.isLoading
      ? 'Still loading the lost-connection window.'
      : query.isError
        ? 'The stored lost-connection window could not be read. Try again first.'
        : null,
    invalid: error,
    save: async () => {
      const text = value;
      try {
        await save(text);
        markSaved(text);
        return true;
      } catch {
        return false;
      }
    },
    discard,
    changes: () => [
      {
        label: 'Lost-connection grace',
        from: describe(baseline),
        to: describe(value),
        anchor: 'lost-connection',
      },
    ],
  });

  return (
    <CrSection
      id="lost-connection"
      icon={<RefreshCw />}
      title="Lost connection"
      badges={<CrStatus kind="active" />}
      desc="Grace before sign-out. Sets how long an agent stays signed in after their browser loses connection."
    >
      <CrCard>
        <div className="cr-grid2">
          <div>
            <CrField
              label="Grace period"
              htmlFor="grace-seconds"
              hint={`Allowed ${GRACE_RANGE.min} to ${GRACE_RANGE.max} seconds. Default ${GRACE_RANGE.default}.`}
              error={error}
            >
              <CrcNumber
                id="grace-seconds"
                value={value}
                min={GRACE_RANGE.min}
                max={GRACE_RANGE.max}
                placeholder={String(GRACE_RANGE.default)}
                suffix="seconds"
                invalid={invalid}
                disabled={query.isLoading}
                onChange={setValue}
              />
            </CrField>
            <div className="cr-fld-h" aria-live="polite">
              {parsed === null
                ? `Empty uses the default of ${describeGrace(null)}.`
                : invalid
                  ? ''
                  : `${parsed} seconds = ${describeGrace(parsed)}`}
            </div>
          </div>
          <div className="cr-fld">
            <div className="cr-fld-l">Default</div>
            <button
              type="button"
              className="cr-btn"
              disabled={query.isLoading || value === String(GRACE_RANGE.default)}
              onClick={() => setValue(String(GRACE_RANGE.default))}
            >
              <RotateCcw size={14} aria-hidden />
              Reset to {GRACE_RANGE.default} seconds
            </button>
          </div>
        </div>
        {query.isError ? (
          <CrBanner
            tone="danger"
            compact
            title="Could not read the stored value."
            actions={
              <button type="button" className="cr-btn sm" onClick={() => query.refetch()}>
                Try again
              </button>
            }
          />
        ) : null}
      </CrCard>
    </CrSection>
  );
};

export default CompanyQueueGrace;
