import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, IdCard, List, Plus, Trash2 } from 'lucide-react';

import Loader from '@/components/custom/loader';
import { handleAlert } from '@/lib/utils';
import {
  COMPANY_DEFAULTS_QUERY_KEY,
  fetchCompanyDefaults,
  saveCompanyDefaults,
} from '@/lib/company-defaults';
import { companySaveGate } from '@/lib/company-settings-save';
import {
  CrBanner,
  CrCard,
  CrEmpty,
  CrField,
  CrRow,
  CrSection,
  CrStatus,
  CrToggle,
  sameValue,
  useSaveUnit,
  type UnitChange,
} from './rules-kit';
import './crd-admin.css';

/**
 * Extra details on a person's record — the ones every company keeps and no
 * phone system ships: Employee ID, Department code, Start date, Desk number.
 * -----------------------------------------------------------------------------
 * This screen defines the *shape* only. Definitions live in the reserved
 * "Company Default" template row, namespaced under `settings.company_profile_fields`,
 * so nothing else in that blob is touched on save. Nothing is ever written onto
 * a person's record from here.
 *
 * UPDATED 19 Sep 2026 — a person form now honours these, as the old note here
 * asked whoever did it to record.
 *
 * WHAT IS LIVE: People › (a person) › Profile fields renders every definition
 * below and saves the answers onto that person, under the same key, via
 * `src/lib/person-profile-fields.ts` — a pure, tested payload builder rather
 * than logic inside a screen, because `/api/user/update` replaces the whole
 * record and this codebase has erased voicemail greetings that way before.
 *
 * WHAT IS STILL NOT: no directory column shows these, no API accepts them from
 * anywhere else, and a person cannot edit their own. That is the owner's
 * decision of 19 Sep, not an oversight — admin-only avoids publishing staff
 * data. Keep this note accurate if that changes.
 *
 * The owner's Company Rules prototype (12 Oct 2026) draws this tab as "coming
 * soon, no backend". It has had one since 19 Sep, so the prototype's look is
 * used and the screen keeps saving; the badge says "In this app only", which
 * is what it is - nothing on a call reads these.
 *
 * Why an id and not the label: values recorded against a field must survive the
 * label being reworded. An id minted once at creation and never regenerated is
 * the only thing that keeps "Employee ID" renamed to "Staff number" pointing at
 * the same stored values. Editing a label deliberately does not touch the id.
 */

const PROFILE_FIELDS_KEY = 'company_profile_fields';
const PROFILE_FIELDS_SCHEMA_VERSION = 1;

const MAX_FIELDS = 20;
const MAX_CHOICES = 30;
const LABEL_MAX = 40;

type FieldType = 'text' | 'number' | 'date' | 'choice';

const TYPE_OPTIONS: { label: string; value: FieldType }[] = [
  { label: 'Text', value: 'text' },
  { label: 'Number', value: 'number' },
  { label: 'Date', value: 'date' },
  { label: 'Pick from a list', value: 'choice' },
];

interface FieldForm {
  /** Minted once. Never changes, whatever the label becomes. */
  id: string;
  label: string;
  type: FieldType;
  required: boolean;
  /** Only meaningful when `type` is 'choice'; kept as typed text, one per line. */
  choicesText: string;
  /** Present on definitions loaded from the record, absent on new rows. */
  created_at?: string;
}

/* Ids are minted here rather than by the server because the server never sees a
   definition until save, and a row must be reorderable and deletable before
   then. `crypto.randomUUID` is not available on every browser this console
   supports, so there is a plain fallback. Either way the id is opaque: nothing
   should ever parse meaning out of it. */
const mintId = (): string => {
  const globalCrypto = globalThis.crypto as Crypto | undefined;
  if (globalCrypto && typeof globalCrypto.randomUUID === 'function') {
    return `pf_${globalCrypto.randomUUID()}`;
  }
  return `pf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
};

const toSettingsObject = (rawSettings: any): Record<string, any> => {
  if (!rawSettings) return {};
  if (typeof rawSettings === 'string') {
    try {
      const parsed = JSON.parse(rawSettings);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof rawSettings === 'object' ? rawSettings : {};
};

const toGreetingsObject = (rawGreetings: any): Record<string, any> =>
  toSettingsObject(rawGreetings);

const toFieldType = (value: any): FieldType =>
  TYPE_OPTIONS.find((option) => option.value === value)?.value || 'text';

/* A stored definition with no id predates this screen or arrived hand-edited.
   It gets one now rather than being dropped, because dropping it would lose the
   admin's definition entirely; the values it may already have are unreachable
   either way, and a definition that exists can at least be seen and deleted. */
const buildFieldsFromSettings = (settings: Record<string, any>): FieldForm[] => {
  const stored = settings?.[PROFILE_FIELDS_KEY]?.fields;
  if (!Array.isArray(stored)) return [];

  return stored
    .filter((entry: any) => entry && typeof entry === 'object')
    .map((entry: any) => {
      const type = toFieldType(entry?.type);
      const choices = Array.isArray(entry?.choices) ? entry.choices : [];
      return {
        id: typeof entry?.id === 'string' && entry.id.trim() ? entry.id : mintId(),
        label: `${entry?.label || ''}`,
        type,
        required: Boolean(entry?.required),
        choicesText: choices.map((choice: any) => `${choice ?? ''}`).join('\n'),
        created_at: typeof entry?.created_at === 'string' ? entry.created_at : undefined,
      };
    });
};

const parseChoices = (choicesText: string): string[] => {
  const seen = new Set<string>();
  return choicesText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false;
      const key = line.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_CHOICES);
};

const buildPayload = (fields: FieldForm[], now: string) => ({
  version: PROFILE_FIELDS_SCHEMA_VERSION,
  updated_at: now,
  fields: fields.map((field, index) => ({
    id: field.id,
    label: field.label.trim(),
    type: field.type,
    required: field.required,
    /* Order is stored as a number as well as being implied by array position:
       a reader that sorts by it cannot be broken by a future writer that
       appends instead of splicing. */
    order: index + 1,
    ...(field.type === 'choice' ? { choices: parseChoices(field.choicesText) } : {}),
    created_at: field.created_at || now,
  })),
});

const validateFields = (fields: FieldForm[]): Record<string, string> => {
  const errors: Record<string, string> = {};
  const labelCounts = new Map<string, number>();

  fields.forEach((field) => {
    const key = field.label.trim().toLowerCase();
    if (key) labelCounts.set(key, (labelCounts.get(key) || 0) + 1);
  });

  fields.forEach((field) => {
    const label = field.label.trim();
    if (!label) {
      errors[`${field.id}:label`] = 'Give this field a name';
    } else if ((labelCounts.get(label.toLowerCase()) || 0) > 1) {
      errors[`${field.id}:label`] = 'Another field already uses this name';
    }

    if (field.type === 'choice' && parseChoices(field.choicesText).length < 2) {
      errors[`${field.id}:choices`] = 'Give at least two options, one per line';
    }
  });

  return errors;
};

const typeLabel = (value: FieldType) =>
  TYPE_OPTIONS.find((option) => option.value === value)?.label || 'Text';

const describeField = (field: FieldForm) =>
  `${field.label.trim() || 'Unnamed'} · ${typeLabel(field.type)}${field.required ? ' · required' : ''}${
    field.type === 'choice' ? ` (${parseChoices(field.choicesText).join(', ')})` : ''
  }`;

const CompanyProfileFields = () => {
  const queryClient = useQueryClient();
  const [fields, setFields] = useState<FieldForm[]>([]);
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);

  const {
    data: companyDefaultTemplate = null,
    isLoading,
    isError,
  } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
  });

  const savedSettings = useMemo(
    () => toSettingsObject(companyDefaultTemplate?.settings),
    [companyDefaultTemplate],
  );

  const savedFields = useMemo(() => buildFieldsFromSettings(savedSettings), [savedSettings]);

  useEffect(() => {
    setFields(savedFields);
    setConfirmingDelete(null);
  }, [savedFields]);

  const { mutateAsync: saveFields, isPending: isSaving } = useMutation({
    mutationFn: saveCompanyDefaults,
    onSuccess: (response: any) => {
      handleAlert({
        text: response?.data?.message || 'Profile fields saved',
        type: 'success',
      });
      /* The whole company record is invalidated, not just this list. Holidays,
         policies and phone rules read the same row, so a save here must make
         them re-read — otherwise the next screen saves a merge built on a stale
         blob and silently drops what was just written. */
      queryClient.invalidateQueries({ queryKey: COMPANY_DEFAULTS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ['userTemplateList'] });
    },
  });

  const updateField = (id: string, patch: Partial<FieldForm>) =>
    setFields((prev) => prev.map((field) => (field.id === id ? { ...field, ...patch } : field)));

  const addField = () => {
    if (fields.length >= MAX_FIELDS) {
      handleAlert({ text: `You can have up to ${MAX_FIELDS} fields`, type: 'error' });
      return;
    }
    setFields((prev) => [
      ...prev,
      { id: mintId(), label: '', type: 'text', required: false, choicesText: '' },
    ]);
  };

  const moveField = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= fields.length) return;
    setFields((prev) => {
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const removeField = (id: string) => {
    setFields((prev) => prev.filter((field) => field.id !== id));
    setConfirmingDelete(null);
  };

  /* Saving is refused while the company record is still loading or - the one
     that loses data - failed to load. With the read failed the form below
     holds this screen's built-in defaults rather than the company's saved
     values, and `only` does not help: it protects every OTHER section and
     writes the defaults straight over this one. */
  const gate = companySaveGate({ loading: isLoading, loadFailed: isError, saving: isSaving });

  /* Checked live; the header refuses to save while any is set, and each
     message stands under its own field. */
  const errors = validateFields(fields);
  const firstError = Object.values(errors)[0] ?? null;
  const dirty = !sameValue(fields, savedFields);

  const changes = (): UnitChange[] => {
    const out: UnitChange[] = [];
    const before = new Map(savedFields.map((f) => [f.id, f]));
    const after = new Map(fields.map((f) => [f.id, f]));
    fields.forEach((field) => {
      const old = before.get(field.id);
      if (!old) out.push({ label: 'Field added', from: 'None', to: describeField(field), anchor: 'profile-fields' });
      else if (describeField(old) !== describeField(field))
        out.push({ label: `Field “${old.label.trim() || 'Unnamed'}”`, from: describeField(old), to: describeField(field), anchor: 'profile-fields' });
    });
    savedFields.forEach((field) => {
      if (!after.has(field.id))
        out.push({ label: 'Field removed', from: describeField(field), to: 'Removed', anchor: 'profile-fields' });
    });
    const order = (list: FieldForm[]) => list.filter((f) => before.has(f.id) && after.has(f.id)).map((f) => f.id).join();
    if (order(savedFields) !== order(fields))
      out.push({ label: 'Field order', from: 'As saved', to: 'Reordered', anchor: 'profile-fields' });
    return out;
  };

  /* Saved by the header's Save settings (rules-kit/save-registry.tsx). */
  useSaveUnit({
    id: 'company-profile-fields',
    label: 'Profile fields',
    anchor: 'profile-fields',
    dirty,
    saving: isSaving,
    blockedReason: isLoading || isError ? gate.reason : null,
    invalid: firstError,
    save: async () => {
      if (!gate.canSave) {
        handleAlert({ text: gate.reason as string, type: 'error' });
        return false;
      }
      // Merge, never replace: the Company Default row also carries holidays,
      // policies and phone rules, and other screens write into the same blob.
      const nextSettings = {
        ...savedSettings,
        [PROFILE_FIELDS_KEY]: buildPayload(fields, new Date().toISOString()),
      };
      try {
        await saveFields({
          uuid: companyDefaultTemplate?.uuid,
          settings: nextSettings,
          greetings: toGreetingsObject(companyDefaultTemplate?.greetings),
          only: [PROFILE_FIELDS_KEY],
        });
        return true;
      } catch {
        return false;
      }
    },
    discard: () => {
      setFields(savedFields);
      setConfirmingDelete(null);
    },
    changes,
  });

  if (isLoading) {
    return (
      <div className="flex h-full w-full items-center justify-center py-10">
        <Loader />
      </div>
    );
  }

  const addButton = (
    <button
      type="button"
      className="cr-btn sm"
      onClick={addField}
      disabled={fields.length >= MAX_FIELDS}
      title={fields.length >= MAX_FIELDS ? `You can have up to ${MAX_FIELDS} fields` : undefined}
    >
      <Plus size={14} aria-hidden />
      Add a field
    </button>
  );

  return (
    <div className="cr-stack">
      {isError ? (
        <CrBanner tone="danger" title="We could not load your saved fields">
          Saving is off until they load. Reload the page.
        </CrBanner>
      ) : null}

      {/* The honest bit changed on 19 Sep: there IS now somewhere to fill
          these in. What remains true is that they are administrator-only. */}
      <CrBanner tone="info" title="Where these appear">
        An admin fills them in on each person, under People › the person › Profile fields. No
        directory column shows them and people cannot edit their own.
      </CrBanner>

      <CrSection
        id="profile-fields"
        icon={<IdCard />}
        title="Your fields"
        badges={<CrStatus kind="app" />}
        desc={`Up to ${MAX_FIELDS} fields. Renaming a field keeps the answers already recorded against it.`}
        actions={fields.length ? addButton : undefined}
      >
        {!fields.length ? (
          <CrCard>
            <CrEmpty
              icon={<List size={20} />}
              title="No extra fields yet"
              body="Custom fields let a company store extra facts on each person — for example an employee ID."
              actions={addButton}
            />
          </CrCard>
        ) : (
          <div className="cr-stack" style={{ gap: 12 }}>
            {fields.map((field, index) => {
              const labelError = errors[`${field.id}:label`];
              const choicesError = errors[`${field.id}:choices`];
              const isConfirming = confirmingDelete === field.id;
              const isSaved = savedFields.some((saved) => saved.id === field.id);
              const name = field.label.trim() || 'this field';

              return (
                <div key={field.id} className="crd-pf">
                  <div className="crd-pf-h">
                    <small>
                      Field {index + 1} of {fields.length}
                    </small>
                    <div className="cr-acts">
                      <button
                        type="button"
                        className="cr-btn ghost sq sm"
                        onClick={() => moveField(index, -1)}
                        disabled={index === 0}
                        aria-label={`Move ${name} up`}
                      >
                        <ArrowUp size={14} aria-hidden />
                      </button>
                      <button
                        type="button"
                        className="cr-btn ghost sq sm"
                        onClick={() => moveField(index, 1)}
                        disabled={index === fields.length - 1}
                        aria-label={`Move ${name} down`}
                      >
                        <ArrowDown size={14} aria-hidden />
                      </button>
                      <button
                        type="button"
                        className="cr-btn ghost sq sm"
                        onClick={() =>
                          isSaved ? setConfirmingDelete(field.id) : removeField(field.id)
                        }
                        aria-label={`Remove ${name}`}
                      >
                        <Trash2 size={14} aria-hidden />
                      </button>
                    </div>
                  </div>

                  <div className="cr-grid2">
                    <CrField
                      label="What to call it"
                      htmlFor={`pf-label-${field.id}`}
                      required
                      hint={`Up to ${LABEL_MAX} characters.`}
                      error={labelError}
                    >
                      <input
                        id={`pf-label-${field.id}`}
                        className="cr-inp"
                        placeholder="Employee number"
                        maxLength={LABEL_MAX}
                        value={field.label}
                        aria-invalid={labelError ? true : undefined}
                        onChange={(event) => updateField(field.id, { label: event.target.value })}
                      />
                    </CrField>
                    <CrField label="Kind of answer" htmlFor={`pf-type-${field.id}`}>
                      <select
                        id={`pf-type-${field.id}`}
                        className="cr-sel"
                        value={field.type}
                        onChange={(event) =>
                          updateField(field.id, { type: toFieldType(event.target.value) })
                        }
                      >
                        {TYPE_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </CrField>
                  </div>

                  {field.type === 'choice' ? (
                    <CrField
                      label="The options"
                      htmlFor={`pf-choices-${field.id}`}
                      hint={`One option per line, up to ${MAX_CHOICES}.`}
                      error={choicesError}
                    >
                      <textarea
                        id={`pf-choices-${field.id}`}
                        className="cr-inp"
                        rows={4}
                        value={field.choicesText}
                        placeholder={'Full time\nPart time\nContractor'}
                        aria-invalid={choicesError ? true : undefined}
                        onChange={(event) =>
                          updateField(field.id, { choicesText: event.target.value })
                        }
                      />
                    </CrField>
                  ) : null}

                  <CrRow
                    title="Must be filled in"
                    titleId={`pf-req-${field.id}`}
                    desc="Marked as required on each person’s record."
                    control={
                      <CrToggle
                        label={`Make ${name} required`}
                        checked={field.required}
                        onChange={(checked) => updateField(field.id, { required: checked })}
                      />
                    }
                  />

                  {isConfirming ? (
                    <div className="crd-pf-confirm" role="alertdialog" aria-label={`Remove ${name}?`}>
                      <b>Remove “{name}”?</b>
                      <span>Existing answers become unreachable. To reword it, rename instead.</span>
                      <div className="crd-acts">
                        <button
                          type="button"
                          className="cr-btn sm"
                          onClick={() => setConfirmingDelete(null)}
                        >
                          Keep it
                        </button>
                        <button
                          type="button"
                          className="cr-btn danger sm"
                          onClick={() => removeField(field.id)}
                        >
                          Remove it
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </CrSection>
    </div>
  );
};

export default CompanyProfileFields;
