import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Phone, PhoneOff } from 'lucide-react';
import Loader from '@/components/custom/loader';
import { handleAlert } from '@/lib/utils';
import { getSection, saveSection } from '@/lib/company-settings-api';
import {
  CALLER_ID_DISPLAY_CAVEAT,
  CALLER_ID_NAME_MAX,
  CALLER_ID_NAME_SECTION,
  checkCallerIdName,
  normaliseCallerIdName,
  readCallerIdNameSettings,
} from '@/lib/caller-id-name';
import {
  C12_AVAILABILITY_QUERY_KEY,
  NOT_YET_LABEL,
  probeC12,
  readCompanyCallerIdName,
  writeCompanyCallerIdName,
} from '@/lib/c12-api';
import { CrBanner, CrCard, CrField, CrPill, CrSection, useSaveUnit } from './rules-kit';
import './crd-admin.css';

/* Company › Caller ID name.
 *
 * The business name shown when somebody here calls out. One name for the whole
 * company; a location may override it with its own rule, and a number may
 * override it with its own name.
 *
 * WHERE THE NAME IS SAVED, AND WHY THAT CHANGED
 *
 * This screen used to write a `company_settings` section in the COMPANY'S OWN
 * database, because no endpoint existed. The switch reads
 * `companies.caller_id_name` in the CENTRAL one - see
 * backend-patches/fs-xml-api/c12-caller-id-name/, company_caller_id_name() -
 * so a name saved there would never have been found by a call.
 *
 * The service half now writes the column the switch reads. This screen asks the
 * server, once, whether that endpoint is there:
 *   present  the name is saved on the column a call will read, and the amber
 *            "saved here, not on calls yet" note narrows to the one piece that
 *            is still missing - the switch patch
 *   absent   the old section is written, and the note stays as it was, because
 *            on that server nothing has changed
 * Neither honesty label comes off in the same change as the fix. The switch
 * package has still never been installed, so even on a server with the endpoint
 * the name does not reach a call, and the screen keeps saying so until an
 * auditor has heard it on a real one.
 *
 * The caveat beneath it is a different kind of honesty and it does NOT come
 * off: even once this is live, whether the person called sees the name is
 * their carrier's decision, and in the United States and Canada the name does
 * not travel with the call at all.
 */

export const CALLER_ID_NAME_QUERY_KEY = ['companySettingsSection', CALLER_ID_NAME_SECTION];

/* Two different amounts of missing, and the screen must not say the larger one
   when only the smaller is true. */
const NOT_LIVE_NO_API = 'Saved here, not on calls yet.';

const NOT_LIVE_NO_SWITCH = 'Saved, but not on calls yet.';

/* The one caveat sentence (src/lib/caller-id-name.ts), shown as the
   prototype splits it: what we send on top, the US and Canada part below.
   Cut from the constant rather than retyped, so neither half can soften. */
const US_CA_AT = CALLER_ID_DISPLAY_CAVEAT.indexOf('In the United States');
const CAVEAT_GENERAL =
  US_CA_AT > 0 ? CALLER_ID_DISPLAY_CAVEAT.slice(0, US_CA_AT).trim() : CALLER_ID_DISPLAY_CAVEAT;
const CAVEAT_US_CA = US_CA_AT > 0 ? CALLER_ID_DISPLAY_CAVEAT.slice(US_CA_AT).trim() : '';

const CompanyCallerIdName = () => {
  const queryClient: any = useQueryClient();

  /* Asked once. Until it answers, the screen shows its loader rather than a
     control whose behaviour it cannot yet describe honestly. */
  const availability = useQuery({
    queryKey: C12_AVAILABILITY_QUERY_KEY,
    queryFn: probeC12,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const hasApi = availability.data?.present === true;

  /* The endpoint answers with the name on the column; the old store answers
     with a settings blob and a version. Both are normalised to one shape here,
     so nothing below has to know which server it is talking to - except the
     honesty label, which is the one thing that must. */
  const query = useQuery<{ name: string; version?: number }>({
    queryKey: [...CALLER_ID_NAME_QUERY_KEY, hasApi ? 'api' : 'section'],
    queryFn: async () => {
      if (hasApi) {
        const current = await readCompanyCallerIdName();
        return { name: current.name };
      }
      const section: any = await getSection(CALLER_ID_NAME_SECTION);
      return {
        name: readCallerIdNameSettings(section?.settings).name,
        ...(typeof section?.version === 'number' ? { version: section.version } : {}),
      };
    },
    enabled: availability.isSuccess,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const saved = useMemo(
    () => readCallerIdNameSettings({ name: query.data?.name }),
    [query.data],
  );
  const [name, setName] = useState('');
  /* True once the admin has typed, so a refetch does not overwrite them. */
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) setName(saved.name);
  }, [saved.name, editing]);

  const verdict = checkCallerIdName(name);
  const trimmed = normaliseCallerIdName(name);
  /* Compared with what was loaded, so typing a name and deleting it again
     leaves nothing unsaved. Spaces the save would trim do not count. */
  const dirty = trimmed !== saved.name;

  const { mutateAsync: save, isPending } = useMutation<unknown, any, void>({
    mutationFn: async () => {
      if (hasApi) return writeCompanyCallerIdName(trimmed);
      return saveSection({
        section: CALLER_ID_NAME_SECTION,
        settings: { schema_version: 1, name: trimmed },
        ...(typeof query.data?.version === 'number' ? { version: query.data.version } : {}),
      });
    },
    onSuccess: () => {
      handleAlert({ type: 'success', text: 'Caller ID name saved' });
      queryClient.invalidateQueries({ queryKey: CALLER_ID_NAME_QUERY_KEY });
    },
    onError: (error: any) => {
      /* The server refuses for the same reasons the field does, in the same
         words, because both read src/lib/caller-id-name.ts. Show its sentence
         rather than a generic failure. */
      handleAlert({
        type: 'error',
        text:
          error?.response?.data?.message
          || 'The caller ID name could not be saved. Nothing was changed.',
      });
    },
  });

  /* Saved by the header's Save settings (rules-kit/save-registry.tsx). A
     failed load is not a state this screen may save from: the field would be
     showing its own empty default, and one save would write that over the
     real name. */
  useSaveUnit({
    id: 'company-caller-id-name',
    label: 'Caller ID name',
    anchor: 'cid-name',
    dirty,
    saving: isPending,
    blockedReason:
      availability.isLoading || query.isLoading
        ? 'Still loading the caller ID name.'
        : query.isError
          ? 'The caller ID name could not be loaded. Reload the page first.'
          : null,
    invalid: verdict.ok ? null : (verdict.message ?? 'Check the caller ID name.'),
    save: async () => {
      try {
        await save();
        setEditing(false);
        return true;
      } catch {
        return false;
      }
    },
    discard: () => {
      setName(saved.name);
      setEditing(false);
    },
    changes: () => [
      {
        label: 'Caller ID name',
        from: saved.name || 'Not set',
        to: trimmed || 'Not set',
        anchor: 'cid-name',
      },
    ],
  });

  if (availability.isLoading || query.isLoading) return <Loader />;

  if (query.isError) {
    return (
      <CrBanner
        tone="danger"
        title="Could not load the caller ID name"
        actions={
          <button type="button" className="cr-btn sm" onClick={() => query.refetch()}>
            Try again
          </button>
        }
      />
    );
  }

  const length = name.trim().length;
  const shown = verdict.ok && trimmed ? trimmed : 'Unknown caller';

  return (
    <div className="cr-stack">
      <CrBanner tone="soon" title={hasApi ? NOT_LIVE_NO_SWITCH : NOT_LIVE_NO_API}>
        {CAVEAT_GENERAL}
        {!hasApi ? <div>{NOT_YET_LABEL}</div> : null}
      </CrBanner>

      <CrSection
        id="cid-name"
        icon={<Phone />}
        title="Name to send"
        badges={
          <CrPill tone="soon" icon={<Clock size={12} aria-hidden />}>
            Not on calls yet
          </CrPill>
        }
      >
        <CrCard>
          <div className="cr-grid2">
            <CrField
              label="Name to send"
              htmlFor="company-caller-id-name"
              hint={`Maximum ${CALLER_ID_NAME_MAX} characters, e.g. “Acme Ltd”.`}
              error={verdict.ok ? undefined : verdict.message}
            >
              <div className="crd-inpcount">
                <input
                  id="company-caller-id-name"
                  className="cr-inp"
                  type="text"
                  value={name}
                  maxLength={CALLER_ID_NAME_MAX + 5}
                  placeholder="Acme Ltd"
                  spellCheck={false}
                  aria-describedby="company-caller-id-name-count"
                  aria-invalid={!verdict.ok}
                  onChange={(event) => {
                    setName(event.target.value);
                    setEditing(true);
                  }}
                />
                <span
                  id="company-caller-id-name-count"
                  className={`crd-counter${
                    length > CALLER_ID_NAME_MAX
                      ? ' over'
                      : length >= CALLER_ID_NAME_MAX - 2
                        ? ' near'
                        : ''
                  }`}
                  aria-live="polite"
                >
                  {length}/{CALLER_ID_NAME_MAX}
                </span>
              </div>
            </CrField>
            <div className="crd-phone-pre">
              <small>Preview — incoming call</small>
              <div className="crd-phone" aria-label={`Preview: ${shown}`}>
                <div className="crd-phone-n">{shown}</div>
                <div className="crd-phone-s">Your outbound number</div>
                <div className="crd-phone-b" aria-hidden>
                  <span className="x">
                    <PhoneOff size={14} />
                  </span>
                  <span className="ok">
                    <Phone size={14} />
                  </span>
                </div>
              </div>
              <small className="after">
                How it might look. Your name is only sent; whether it is shown is up to the other
                person’s phone company.
              </small>
            </div>
          </div>
        </CrCard>
      </CrSection>

      {CAVEAT_US_CA ? (
        <CrBanner tone="info" compact title="US and Canada">
          {CAVEAT_US_CA}
        </CrBanner>
      ) : null}
    </div>
  );
};

export default CompanyCallerIdName;
