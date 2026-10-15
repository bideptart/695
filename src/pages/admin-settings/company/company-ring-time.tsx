import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Search, Users } from 'lucide-react';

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
  CrField,
  CrLive,
  CrRow,
  CrSection,
  CrSkeleton,
  CrStatus,
  CrToggle,
  sameValue,
  useSaveUnit,
} from './rules-kit';
import CompanyRingAndVoicemailSummary from './ring-and-voicemail-summary';

/**
 * Company ring time
 * -----------------------------------------------------------------------------
 * How long a phone rings before the call gives up is one of the two numbers a
 * customer changes first, and until now there was nowhere to say it once for the
 * whole company. It could only be set in three unrelated places:
 *
 *   - per queue member, in Call Queue > Ring strategy ("Ring For")
 *   - per department, as "Member Ring Timeout (Sec)"
 *   - per device on one person's phone, in their Call rules > device options
 *
 * A new person gets whatever the code happens to default to. This page is the
 * missing top level: one number, written down once, in the same reserved
 * "Company Default" record the rest of Company info uses. It is namespaced under
 * `settings.company_ring_time` and the rest of that blob is spread through
 * untouched on save.
 *
 * ---------------------------------------------------------------------------
 * WHAT READS THIS, AS OF 29 AUGUST 2026
 * ---------------------------------------------------------------------------
 * This header used to say "nothing reads this value", and warned against
 * leaving a stale reassurance behind. That warning now applies to the header
 * itself: the key IS read, and `RING_TIME_STATUS` is 'active'.
 *
 * The reader is `seedDeviceRingTime` in src/lib/company-ring-time.ts, which
 * returns a stored per-device value if one exists and otherwise falls back to
 * this company number instead of a hardcoded constant. Three call sites use it:
 *
 *   - people/update-forwarding/index.tsx      (Call rules > device options)
 *   - phone-systems/call-queue/add-edit-call-queue/index.tsx
 *   - phone-systems/call-queue/.../ring-strategy/index.tsx
 *
 * So a device or queue member saved through the interface without its own ring
 * time now inherits what is set here. What this page still does NOT do is
 * change anything already saved with an explicit value — those were somebody's
 * decision and are kept, unclamped, by design (see seedDeviceRingTime).
 *
 * If that ever stops being true, change this note in the same commit. An admin
 * who believes they have shortened the ring and has not will read every missed
 * call as a fault somewhere else.
 */

const RING_TIME_KEY = 'company_ring_time';
const RING_TIME_SCHEMA_VERSION = 1;

/* Change this only if something outside this file stops reading the key: the
   section's "Active" badge depends on it. */
const RING_TIME_ACTIVE = true;

/* the safe default ships 30 seconds. other established systems ships 12 and refuses anything above 60, so
   60 is the ceiling here too: offering 90 would let an admin save a number that
   the stricter of the two vendors would reject outright. */
const COMMON_DEFAULT_SECONDS = 30;
const CONTACT_CENTRE_SECONDS = 12;
const MIN_SECONDS = 5;
const MAX_SECONDS = 60;

/**
 * `RINGING_OPTIONS` from '@/constants/forwarding-consts' — the list the queue
 * ring-time control uses — is deliberately NOT reused. It holds exactly two
 * entries, 15 and 30 seconds, which cannot express the 5-60 range this page is
 * meant to cover: an admin who wants the usual 12 seconds, or the full 60, has
 * no option to pick. Its labels are borrowed instead, because they are the good
 * part: it counts rings as well as seconds, at five seconds a ring, and "about
 * 6 rings" is how a person actually experiences the wait.
 */
const SECONDS_PER_RING = 5;

const ringCount = (seconds: number) => Math.round(seconds / SECONDS_PER_RING);

const buildOption = (seconds: number, note?: string) => ({
  label: `${seconds} seconds — about ${ringCount(seconds)} rings${note ? ` (${note})` : ''}`,
  value: String(seconds),
});

const RING_TIME_OPTIONS = [
  buildOption(5),
  buildOption(10),
  buildOption(CONTACT_CENTRE_SECONDS, 'contact centre pace'),
  buildOption(15),
  buildOption(20),
  buildOption(25),
  buildOption(COMMON_DEFAULT_SECONDS, 'recommended'),
  buildOption(40),
  buildOption(45),
  buildOption(MAX_SECONDS, 'longest allowed'),
];

/* Where the "what happens next" half of this question is answered.
   `/admin-settings/numbers/in-use` used to be the target and was wrong: it
   lists what each number is set to, never whether a caller would be dropped,
   and the no-answer action is not on it at all — that lives inside the per-number
   Set Forwarding dialog, which has no URL of its own. Call coverage is the one
   screen that asks the question this panel asks, so it is the honest target:
   it names the numbers that would drop a call and offers to fix them. Route
   confirmed in src/router/index.tsx (`numbers` > `coverage`). */
const CALL_COVERAGE_PATH = '/admin-settings/numbers/coverage';

interface RingTimeForm {
  seconds: string;
  apply_to_new_people: boolean;
}

const DEFAULT_FORM: RingTimeForm = {
  /* the usual 30, not the usual 12. Thirty seconds is what most people expect a
     desk phone to do, and it is the value the rest of this product already falls
     back to, so writing anything else down here would quietly disagree with the
     behaviour on every existing line. */
  seconds: String(COMMON_DEFAULT_SECONDS),
  apply_to_new_people: true,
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

/* A stored value outside 5-60, or one this list does not offer, is kept rather
   than silently rounded — showing it as-is is the only way an admin can see that
   it is there and choose to replace it. */
const toSecondsString = (stored: any): string => {
  const parsed = Number(stored);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_FORM.seconds;
  return String(Math.round(parsed));
};

const buildFormFromSettings = (settings: Record<string, any>): RingTimeForm => {
  const ringTime = settings?.[RING_TIME_KEY] || {};

  return {
    seconds: toSecondsString(ringTime?.seconds),
    apply_to_new_people:
      typeof ringTime?.apply_to_new_people === 'boolean'
        ? ringTime.apply_to_new_people
        : DEFAULT_FORM.apply_to_new_people,
  };
};

const buildRingTimePayload = (form: RingTimeForm) => ({
  version: RING_TIME_SCHEMA_VERSION,
  updated_at: new Date().toISOString(),
  seconds: Number(form.seconds),
  apply_to_new_people: form.apply_to_new_people,
});

const CompanyRingTime = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<RingTimeForm>(DEFAULT_FORM);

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

  const savedForm = useMemo(() => buildFormFromSettings(savedSettings), [savedSettings]);

  useEffect(() => {
    setForm(savedForm);
  }, [savedForm]);


  const currentSeconds = Number(form.seconds);

  /* A value that came from somewhere else — an older record, or a number typed
     straight into the API — is shown rather than hidden, so the list always has
     an entry matching what is stored. */
  const options = useMemo(() => {
    const isKnown = RING_TIME_OPTIONS.some((option) => option.value === form.seconds);
    if (isKnown) return RING_TIME_OPTIONS;
    return [...RING_TIME_OPTIONS, buildOption(currentSeconds, 'saved earlier')].sort(
      (a, b) => Number(a.value) - Number(b.value),
    );
  }, [form.seconds, currentSeconds]);

  const { mutateAsync: saveRingTime, isPending: isSaving } = useMutation({
    mutationFn: saveCompanyDefaults,
    onSuccess: (response: any) => {
      handleAlert({
        text: response?.data?.message || 'Company ring time saved',
        type: 'success',
      });
      /* The whole company record is invalidated, not just this card. Policies,
         holidays, security and phone rules all read the same row, so a save here
         must make them re-read — otherwise the next card saves a merge built on
         a stale blob and silently drops what was just written. */
      queryClient.invalidateQueries({ queryKey: COMPANY_DEFAULTS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ['userTemplateList'] });
    },
  });

  const updateForm = (patch: Partial<RingTimeForm>) => setForm((prev) => ({ ...prev, ...patch }));

  /* Saving is refused while the company record is still loading or - the one
     that loses data - failed to load. With the read failed the form below
     holds this screen's built-in defaults rather than the company's saved
     values, and `only` does not help: it protects every OTHER section and
     writes the defaults straight over this one. */
  const blockedReason = companySaveGate({ loading: isLoading, loadFailed: isError, saving: false })
    .reason;

  const handleSave = async (): Promise<boolean> => {
    if (blockedReason) {
      handleAlert({ text: blockedReason, type: 'error' });
      return false;
    }

    // Merge, never replace: the Company Default row also carries the rest of the
    // company defaults blob, and other screens write into it.
    const nextSettings = {
      ...savedSettings,
      [RING_TIME_KEY]: buildRingTimePayload(form),
    };

    try {
      await saveRingTime({
        uuid: companyDefaultTemplate?.uuid,
        settings: nextSettings,
        greetings: toGreetingsObject(companyDefaultTemplate?.greetings),
        only: [RING_TIME_KEY],
      });
      return true;
    } catch {
      return false;
    }
  };

  const secondsText = (v: string) => `${v} seconds`;
  useSaveUnit({
    id: 'ring-time',
    label: 'Ring time',
    anchor: 'ring-time',
    dirty: !sameValue(form, savedForm),
    saving: isSaving,
    blockedReason,
    save: handleSave,
    discard: () => setForm(savedForm),
    changes: () => {
      const out = [];
      if (form.seconds !== savedForm.seconds)
        out.push({
          label: 'Default ring time',
          from: secondsText(savedForm.seconds),
          to: secondsText(form.seconds),
          anchor: 'ring-time',
        });
      if (form.apply_to_new_people !== savedForm.apply_to_new_people)
        out.push({
          label: 'Use ring time for people added from now on',
          from: savedForm.apply_to_new_people ? 'On' : 'Off',
          to: form.apply_to_new_people ? 'On' : 'Off',
          anchor: 'ring-apply',
        });
      return out;
    },
  });

  if (isLoading) return <CrSkeleton lines={6} />;

  const savedSeconds = Number(savedForm.seconds);
  const pct = Math.max(0, Math.min(100, (currentSeconds / MAX_SECONDS) * 100));
  const tooShort = currentSeconds < savedSeconds && currentSeconds < 15;

  return (
    <div className="cr-stack">
      {isError ? (
        <CrBanner tone="danger" title="We could not load the saved ring time">
          Showing the default, not the saved value. Saving is off. Reload the page.
        </CrBanner>
      ) : null}
      {!companyDefaultTemplate && !isError ? (
        <CrBanner tone="neutral" compact title="No ring time saved yet" />
      ) : null}

      {/* The whole rule in one line, above the cards that each own part of it. */}
      <CompanyRingAndVoicemailSummary seconds={currentSeconds} />

      <CrSection
        id="ring-time"
        icon={<Bell />}
        title="Ring time"
        badges={RING_TIME_ACTIVE ? <CrStatus kind="active" /> : null}
        desc="Seconds a phone rings before the call moves on."
      >
        <CrCard>
          <div className="cr-grid2">
            <CrField
              label="Default ring time"
              htmlFor="cra-ring-seconds"
              required
              hint={`Allowed range: ${MIN_SECONDS} to ${MAX_SECONDS} seconds.`}
            >
              <select
                id="cra-ring-seconds"
                className="cr-sel"
                value={form.seconds}
                onChange={(e) => updateForm({ seconds: e.target.value || DEFAULT_FORM.seconds })}
              >
                {options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </CrField>
            <div className="cr-fld">
              <div className="cr-fld-l">What this does to a call</div>
              <div
                className="cra-tl"
                role="img"
                aria-label={`Timeline: the phone rings for ${currentSeconds} seconds, then the call moves on`}
              >
                <div className="cra-tl-bar">
                  <span className="cra-tl-ring" style={{ width: `${pct}%` }}>
                    Rings
                  </span>
                  <span className="cra-tl-vm" style={{ width: `${100 - pct}%` }}>
                    {currentSeconds < MAX_SECONDS ? 'Voicemail / next step' : ''}
                  </span>
                </div>
                <div className="cra-tl-ax">
                  <i>0 s</i>
                  <i>15 s</i>
                  <i>30 s</i>
                  <i>45 s</i>
                  <i>60 s</i>
                </div>
              </div>
            </div>
          </div>
          {tooShort ? (
            <CrBanner tone="warn" compact title="Very short ring time">
              Phones will ring under 15 seconds, so calls may skip people. Use “Show numbers that
              would drop a call” first.
            </CrBanner>
          ) : (
            <CrBanner tone="info" compact title="Too short or too long?">
              Too short and calls skip people; too long and customers hang up before reaching
              voicemail.
            </CrBanner>
          )}
          <CrLive>
            A device or queue member saved without its own ring time uses this one. Times already
            set on a device or queue are kept.
          </CrLive>
        </CrCard>
      </CrSection>

      <CrSection
        id="ring-apply"
        icon={<Users />}
        title="Who it applies to"
        badges={RING_TIME_ACTIVE ? <CrStatus kind="active" /> : null}
        desc="Existing people keep their own ring time."
      >
        <CrCard>
          <CrRow
            title="Use this for people added from now on"
            titleId="cra-ring-new-t"
            desc="New people start with this ring time. Existing people keep theirs; it is applied once, when each person is created."
            control={
              <CrToggle
                labelledby="cra-ring-new-t"
                checked={form.apply_to_new_people}
                onChange={(checked) => updateForm({ apply_to_new_people: checked })}
              />
            }
          />
          <CrRow
            id="ring-diagnostics"
            title="Show numbers that would drop a call"
            desc="Opens Call coverage, which lists the numbers where a call would end instead of reaching voicemail. Use it before shortening the ring time."
            control={
              <button type="button" className="cr-btn" onClick={() => navigate(CALL_COVERAGE_PATH)}>
                <Search size={14} aria-hidden />
                Show numbers
              </button>
            }
          />
        </CrCard>
      </CrSection>
    </div>
  );
};

export default CompanyRingTime;
