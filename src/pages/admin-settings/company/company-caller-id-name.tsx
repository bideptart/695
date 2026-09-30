import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeInfo } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import Loader from '@/components/custom/loader';
import { SectionHeading } from './section-heading';
import { handleAlert } from '@/lib/utils';
import { getSection, saveSection } from '@/lib/company-settings-api';
import {
  CALLER_ID_DISPLAY_CAVEAT,
  CALLER_ID_NAME_PRECEDENCE,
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
const NOT_LIVE_NO_API =
  'Saved here, and not on calls yet. This is being kept as a decision, not as a '
  + 'setting the phone system reads: the part that stores it where a call can '
  + 'find it has been written and has not been installed. Calls go out exactly '
  + 'as they do today.';

const NOT_LIVE_NO_SWITCH =
  'Saved where a call would read it, and not on calls yet. The last piece - the '
  + 'part of the phone system that puts the name on an outbound call - has been '
  + 'written and has not been installed. Calls go out exactly as they do today.';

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
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!dirty) setName(saved.name);
  }, [saved.name, dirty]);

  const verdict = checkCallerIdName(name);
  const trimmed = normaliseCallerIdName(name);

  const { mutate: save, isPending } = useMutation<unknown, any, void>({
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
      setDirty(false);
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

  if (availability.isLoading || query.isLoading) return <Loader />;

  /* A failed load is not a state this screen may save from: the field would be
     showing its own empty default, and one click would write that over the real
     name. The same rule the other company sections follow. */
  if (query.isError) {
    return (
      <div className="p-4 text-sm text-red-600">
        Could not load the caller ID name.{' '}
        <button type="button" className="underline" onClick={() => query.refetch()}>
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <SectionHeading
        icon={<BadgeInfo size={20} />}
        title="Caller ID name"
        description="The business name sent when somebody here calls out. A location with its own caller ID rule overrides this, and a number with its own name overrides both."
      />

      <div className="rounded-xl border border-gray-200 bg-white p-4 max-w-xl">
        <div className="mcm-field-h">
          <Label htmlFor="company-caller-id-name">Name to send</Label>
          <span className="text-[11px] text-gray-500">
            {trimmed.length}/{CALLER_ID_NAME_MAX}
          </span>
        </div>
        <Input
          id="company-caller-id-name"
          type="text"
          value={name}
          maxLength={CALLER_ID_NAME_MAX + 5}
          placeholder="Acme Ltd"
          aria-describedby="company-caller-id-name-help company-caller-id-name-caveat"
          aria-invalid={!verdict.ok}
          onChange={(event) => {
            setName(event.target.value);
            setDirty(true);
          }}
        />
        {verdict.ok ? (
          <span id="company-caller-id-name-help" className="mcm-field-note">
            Leave it empty to send no name at all, which is what happens today.
          </span>
        ) : (
          <span id="company-caller-id-name-help" role="alert" className="mcm-field-note text-red-600">
            {verdict.message}
          </span>
        )}

        <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-2.5">
          <p className="text-xs text-amber-900">
            <strong>{hasApi ? NOT_LIVE_NO_SWITCH : NOT_LIVE_NO_API}</strong>
          </p>
          {!hasApi ? (
            <p className="mt-1 text-[11px] text-amber-800">{NOT_YET_LABEL}</p>
          ) : null}
        </div>

        <div
          id="company-caller-id-name-caveat"
          className="mt-2 rounded-md border border-gray-200 bg-gray-50 p-2.5"
        >
          <p className="text-xs text-gray-700">{CALLER_ID_DISPLAY_CAVEAT}</p>
          <p className="text-xs text-gray-700">{CALLER_ID_NAME_PRECEDENCE}</p>
        </div>

        <div className="mt-4 flex items-center gap-2">
          <Button
            type="button"
            disabled={!dirty || !verdict.ok || isPending}
            onClick={() => save()}
          >
            {isPending ? 'Saving…' : 'Save'}
          </Button>
          {dirty ? (
            <Button
              type="button"
              variant="outline"
              disabled={isPending}
              onClick={() => {
                setName(saved.name);
                setDirty(false);
              }}
            >
              Cancel
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
};

export default CompanyCallerIdName;
