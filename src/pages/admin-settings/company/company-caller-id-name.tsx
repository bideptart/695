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
  CALLER_ID_NAME_MAX,
  CALLER_ID_NAME_SECTION,
  checkCallerIdName,
  normaliseCallerIdName,
  readCallerIdNameSettings,
} from '@/lib/caller-id-name';

/* Company › Caller ID name.
 *
 * The business name shown when somebody here calls out. One name for the whole
 * company; a location may override it with its own rule, and a number may
 * override it with its own name.
 *
 * WHAT THIS SCREEN CAN AND CANNOT DO TODAY, said here and on the screen.
 *
 * It saves. The name survives a reload, which is the test C12 asks for. It does
 * NOT yet reach a call, and nothing here pretends it does. Two pieces are
 * packaged and undeployed:
 *   - the switch reads `companies.caller_id_name` in the central database;
 *     this screen writes a company_settings section in the tenant database,
 *     and the endpoint that copies one to the other is not built
 *   - the resolver that applies it lives in
 *     backend-patches/fs-xml-api/c12-caller-id-name/ and has never been
 *     installed on the switch
 * The note under the field says that in one sentence, and it stays there until
 * an auditor has heard the name on a real call.
 *
 * The caveat beneath it is a different kind of honesty and it does NOT come
 * off: even once this is live, whether the person called sees the name is
 * their carrier's decision, and in the United States and Canada the name does
 * not travel with the call at all.
 */

export const CALLER_ID_NAME_QUERY_KEY = ['companySettingsSection', CALLER_ID_NAME_SECTION];

/* Until the service copies this into companies.caller_id_name and the switch
   patch is installed, the name is a decision on file and not a behaviour. */
const NOT_LIVE_YET =
  'Saved here, and not on calls yet. The part of the phone system that puts the '
  + 'name on an outbound call has been written and has not been installed. '
  + 'Until it is, calls go out exactly as they do today.';

const CompanyCallerIdName = () => {
  const queryClient: any = useQueryClient();
  const query = useQuery({
    queryKey: CALLER_ID_NAME_QUERY_KEY,
    queryFn: () => getSection(CALLER_ID_NAME_SECTION),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const saved = useMemo(() => readCallerIdNameSettings(query.data?.settings), [query.data]);
  const [name, setName] = useState('');
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!dirty) setName(saved.name);
  }, [saved.name, dirty]);

  const verdict = checkCallerIdName(name);
  const trimmed = normaliseCallerIdName(name);

  const { mutate: save, isPending } = useMutation({
    mutationFn: () =>
      saveSection({
        section: CALLER_ID_NAME_SECTION,
        settings: { schema_version: 1, name: trimmed },
        ...(typeof query.data?.version === 'number' ? { version: query.data.version } : {}),
      }),
    onSuccess: () => {
      handleAlert({ type: 'success', text: 'Caller ID name saved' });
      setDirty(false);
      queryClient.invalidateQueries({ queryKey: CALLER_ID_NAME_QUERY_KEY });
    },
  });

  if (query.isLoading) return <Loader />;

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
            <strong>{NOT_LIVE_YET}</strong>
          </p>
        </div>

        <div
          id="company-caller-id-name-caveat"
          className="mt-2 rounded-md border border-gray-200 bg-gray-50 p-2.5"
        >
          <p className="text-xs text-gray-700">{CALLER_ID_DISPLAY_CAVEAT}</p>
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
