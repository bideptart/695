/* Company > Call supervision policy — CA-B6.
 *
 * Five fields through the same C5 default/lock engine every other governed
 * setting on this screen uses: barge announcement, recording direction,
 * recording-on-conference behaviour, and the scope of external-transfer
 * permission. What is different here is that NONE of the five is honoured by
 * anything on a call yet — see supervision-recording-policy.ts's ENFORCEMENT
 * registry — so every control below is shown disabled, with the exact
 * sentence saying who will honour it once it ships, rather than as a working
 * switch that quietly does nothing. Flipping a field to enabled needs no
 * change here: it follows `supervisionFieldRenderMode`, which reads the
 * registry.
 *
 * `recording_pause_allowed` is not shown at all - registry-only, because no
 * pause control exists on a live call for it to govern.
 */

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Info, Users } from 'lucide-react';

import { SettingSource } from '@/components/mcm/setting-source';
import { handleAlert } from '@/lib/utils';
import {
  COMPANY_DEFAULTS_QUERY_KEY,
  fetchCompanyDefaults,
  saveCompanyDefaults,
} from '@/lib/company-defaults';
import { companySaveGate } from '@/lib/company-settings-save';
import {
  BARGE_ANNOUNCE_OPTIONS,
  EXTERNAL_TRANSFER_SCOPE_OPTIONS,
  FIELD_DEFAULTS,
  RECORDING_DIRECTION_OPTIONS,
  RECORDING_ON_CONFERENCE_OPTIONS,
  SUPERVISION_VISIBLE_FIELD_KEYS,
  readSupervisionValue,
  resolveSupervisionField,
  supervisionFieldRenderMode,
  supervisionSaveGateForFields,
  writeSupervisionField,
  type SupervisionFieldKey,
  type SupervisionFieldValueTypes,
} from '@/lib/supervision-recording-policy';

import { CrBanner, CrCard, CrPill, CrRow, CrScope, CrSection, CrStatus, useSaveUnit } from './rules-kit';

/* One line of plain English, and the option list, per visible field. Kept as
   data rather than a switch statement so a new field is one row here. */
const FIELD_META: Record<
  SupervisionFieldKey,
  { label: string; description: string; options: { value: string; label: string }[] }
> = {
  barge_announce: {
    label: 'Announce a supervisor joining a call',
    description:
      'Monitor, whisper, barge and takeover are silent today on every call. Silent-by-default is a legal choice in two-party-consent places, so the default here is to announce; a company may choose silent, knowingly, once this is honoured on a call.',
    options: BARGE_ANNOUNCE_OPTIONS,
  },
  recording_direction: {
    label: 'Which direction is recorded',
    description: 'Whether the company records both sides of a call, inbound only, or outbound only.',
    options: RECORDING_DIRECTION_OPTIONS,
  },
  recording_on_conference: {
    label: 'When a conference changes',
    description: 'What happens to a recording already running when a conference call adds or drops a person.',
    options: RECORDING_ON_CONFERENCE_OPTIONS,
  },
  external_transfer_scope: {
    label: 'External-transfer permission',
    description:
      'Whether the existing external-transfer rule is one company-wide answer, or resolved per office.',
    options: EXTERNAL_TRANSFER_SCOPE_OPTIONS,
  },
  /* Not rendered - kept here only so the type is total and a future field
     cannot be added to SUPERVISION_VISIBLE_FIELD_KEYS without a description. */
  recording_pause_allowed: { label: '', description: '', options: [] },
};

type FieldFormState = { apply: boolean; locked: boolean; value: unknown };

const seedFromSettings = (settings: any): Record<SupervisionFieldKey, FieldFormState> => {
  const out = {} as Record<SupervisionFieldKey, FieldFormState>;
  SUPERVISION_VISIBLE_FIELD_KEYS.forEach((key) => {
    const node = settings && typeof settings === 'object' ? settings[key] : undefined;
    out[key] = {
      apply: node?.apply === true,
      locked: node?.locked === true,
      value: readSupervisionValue(settings, key) ?? FIELD_DEFAULTS[key],
    };
  });
  return out;
};

const CompanySupervisionPolicy = () => {
  const queryClient = useQueryClient();
  const {
    data: companyDefaultTemplate = null,
    isLoading,
    isError,
  } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
  });

  const settings = companyDefaultTemplate?.settings ?? null;
  const [form, setForm] = useState<Record<SupervisionFieldKey, FieldFormState>>(() =>
    seedFromSettings(null),
  );

  // Re-seed only when the saved record actually changes underneath, not on
  // every render - an admin mid-edit must not have their own change replaced.
  useEffect(() => {
    setForm(seedFromSettings(settings));
  }, [companyDefaultTemplate]);

  /* No office source is wired here - none of these five has an office section
     on the server yet (see settings-features.ts). Company only, honestly. */
  const resolutions = useMemo(
    () =>
      Object.fromEntries(
        SUPERVISION_VISIBLE_FIELD_KEYS.map((key) => [key, resolveSupervisionField(key, { company: settings })]),
      ) as Record<SupervisionFieldKey, ReturnType<typeof resolveSupervisionField>>,
    [settings],
  );

  const { mutateAsync: save, isPending } = useMutation({
    mutationFn: saveCompanyDefaults,
    onSuccess: (response: any) => {
      handleAlert({
        text: response?.data?.data?.message || 'Call supervision policy saved.',
        type: 'success',
      });
      queryClient.invalidateQueries({ queryKey: COMPANY_DEFAULTS_QUERY_KEY });
    },
  });

  const blockedReason = companySaveGate({ loading: isLoading, loadFailed: isError, saving: false })
    .reason;

  /* Which visible fields this admin has actually touched since load. Only
     these are ever sent, and only after every one of them passes the gate. */
  const changedKeys = (): SupervisionFieldKey[] =>
    SUPERVISION_VISIBLE_FIELD_KEYS.filter((key) => {
      const seeded = seedFromSettings(settings)[key];
      const current = form[key];
      return (
        seeded.apply !== current.apply || seeded.locked !== current.locked || seeded.value !== current.value
      );
    });

  /* What the old Save button did, for the header's Save settings. */
  const handleSave = async (): Promise<boolean> => {
    if (blockedReason) {
      handleAlert({ text: blockedReason, type: 'error' });
      return false;
    }
    const keys = changedKeys();
    if (!keys.length) return true;
    /* The honesty gate, again, right before the network call. Every editable
       control is already disabled for a 'none' field, so this should never
       actually trip — it is defence in depth, not the only line of defence. */
    const refusal = supervisionSaveGateForFields(keys);
    if (refusal) {
      handleAlert({
        text: `${refusal.field} is not enforced yet and cannot be saved (${refusal.code}).`,
        type: 'error',
      });
      return false;
    }
    let nextSettings = { ...(settings || {}) };
    keys.forEach((key) => {
      nextSettings = writeSupervisionField(nextSettings, key, form[key] as any);
    });
    try {
      await save({
        uuid: companyDefaultTemplate?.uuid,
        settings: nextSettings,
        greetings: companyDefaultTemplate?.greetings || {},
        only: keys,
      });
      return true;
    } catch {
      return false;
    }
  };

  const setField = <K extends SupervisionFieldKey>(key: K, patch: Partial<FieldFormState>) =>
    setForm((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));

  const optionLabel = (key: SupervisionFieldKey, value: unknown) =>
    FIELD_META[key].options.find((o) => o.value === String(value))?.label ?? String(value ?? '');

  useSaveUnit({
    id: 'supervision',
    label: 'Call supervision policy',
    anchor: 'supervision',
    dirty: changedKeys().length > 0,
    saving: isPending,
    blockedReason,
    save: handleSave,
    discard: () => setForm(seedFromSettings(settings)),
    changes: () =>
      changedKeys().map((key) => ({
        label: FIELD_META[key].label,
        from: optionLabel(key, seedFromSettings(settings)[key].value),
        to: optionLabel(key, form[key].value),
        anchor: `sup-${key}`,
      })),
  });

  return (
    <CrSection
      id="supervision"
      icon={<Users />}
      title="Call supervision policy"
      badges={<CrStatus kind="soon" />}
      desc="Company-wide rules for supervisors who listen in on calls: barge announcement, recording behaviour and external-transfer scope."
    >
      <CrCard tone="soon">
        <CrBanner tone="soon" compact title="Not yet enforced">
          Each rule below is resolved the moment you set it, but nothing on a call reads it yet —
          see the note under each one for who will. Until then the controls are shown, not
          editable.
        </CrBanner>
        {SUPERVISION_VISIBLE_FIELD_KEYS.map((key) => {
          const meta = FIELD_META[key];
          const mode = supervisionFieldRenderMode(key);
          if (!mode.visible) return null;
          const resolution = resolutions[key];
          const current = form[key];
          const selectId = `cra-sup-${key}`;

          return (
            <div key={key} className="cra-sup">
              <CrRow
                id={`sup-${key}`}
                title={meta.label}
                titleId={`${selectId}-t`}
                desc={meta.description}
                badges={
                  <CrPill tone="soon" icon={<Clock size={11} aria-hidden />}>
                    Not yet enforced
                  </CrPill>
                }
                extra={
                  <>
                    <div className="cra-sup-src">
                      <SettingSource resolved={resolution.resolved} />
                    </div>
                    {mode.note ? <div className="cr-row-n">{mode.note}</div> : null}
                  </>
                }
                control={
                  <select
                    id={selectId}
                    className="cr-sel w"
                    aria-labelledby={`${selectId}-t`}
                    value={String(current.value ?? '')}
                    disabled={!mode.editable}
                    onChange={(e) =>
                      setField(key, {
                        value: e.target.value as SupervisionFieldValueTypes[typeof key],
                      })
                    }
                  >
                    {meta.options.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                }
              />
              <CrScope
                noun={meta.label.toLowerCase()}
                give={current.apply}
                lock={current.locked}
                disabled={!mode.editable}
                onGiveChange={(checked) => setField(key, { apply: checked })}
                onLockChange={(checked) => setField(key, { locked: checked })}
              />
            </div>
          );
        })}
        <div className="cra-note">
          <Info size={13} aria-hidden />
          Saved for your whole company. Every rule above still resolves and applies its safe
          default server-side; a company cannot set its own value here until the row above says it
          is enforced.
        </div>
      </CrCard>
    </CrSection>
  );
};

export default CompanySupervisionPolicy;
