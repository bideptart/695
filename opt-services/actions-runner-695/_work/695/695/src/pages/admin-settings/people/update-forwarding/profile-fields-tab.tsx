import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { IdCard } from 'lucide-react';
import { Link } from 'react-router-dom';

import CustomSelect from '@/components/custom/custom-select';
import Loader from '@/components/custom/loader';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { COMPANY_DEFAULTS_QUERY_KEY, fetchCompanyDefaults } from '@/lib/company-defaults';
import {
  buildPersonProfileFieldsPayload,
  missingRequired,
  readFieldDefinitions,
  readFieldValues,
} from '@/lib/person-profile-fields';
import { handleAlert } from '@/lib/utils';
import { updateMemberForwading } from '@/services/api';
import { invalidateGlobalUsersDirectory } from '@/lib/invalidate-global-users-directory';

/* Fill in one person's custom profile fields.
 *
 * The shape is defined once, in Company > Profile fields. This tab is where an
 * admin fills the values in for a person.
 *
 * SAVED ON ITS OWN, like the Skills tab next door, and for the same reason: it
 * keeps this feature out of the main form's submit path. That path assembles a
 * large payload from many tabs, and `/api/user/update` replaces the whole
 * record — a mistake there does not produce a wrong profile field, it deletes
 * somebody's voicemail greeting. The payload here is built by
 * `buildPersonProfileFieldsPayload`, which is pure, tested, and echoes every
 * other value on the record back untouched.
 *
 * Scope is deliberate and set by the owner: an ADMIN fills these in. They do not
 * appear in the directory and a person does not edit their own. Anything wider
 * is a decision about publishing staff data, not an implementation detail.
 */

interface ProfileFieldsTabProps {
  /** The person record the panel was hydrated from. Echoed back on save. */
  person: any;
  personName?: string;
  /* Told whenever there are values not yet saved, so closing can ask first. */
  onDirtyChange?: (dirty: boolean) => void;
}

const ProfileFieldsTab = ({ person, personName, onDirtyChange }: ProfileFieldsTabProps) => {
  const queryClient = useQueryClient();
  const [values, setValues] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState(false);

  const { data: companyDefaults = null, isLoading } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
    refetchOnWindowFocus: false,
  });

  const definitions = useMemo(
    () => readFieldDefinitions(companyDefaults?.settings),
    [companyDefaults],
  );

  /* Re-seed whenever the record changes underneath, so opening a second person
     never shows the first person's answers. */
  const savedValues = useMemo(() => readFieldValues(person), [person]);
  useEffect(() => {
    setValues(savedValues);
    setTouched(false);
  }, [savedValues]);

  const stillMissing = missingRequired(definitions, values);

  useEffect(() => {
    onDirtyChange?.(touched);
  }, [touched]);
  useEffect(() => () => onDirtyChange?.(false), []);

  const { mutate: save, isPending } = useMutation({
    mutationFn: (payload: Record<string, any>) => updateMemberForwading(payload),
    onSuccess: () => {
      handleAlert({ text: 'Profile fields saved', type: 'success' });
      setTouched(false);
      /* The whole person is invalidated, not just this tab: forwarding,
         greetings and holidays read the same record, and a stale copy is how a
         later save is built on data that has already moved. */
      queryClient.invalidateQueries({ queryKey: ['fetchUsersList'] });
      invalidateGlobalUsersDirectory(queryClient);
      queryClient.invalidateQueries({ queryKey: ['userTemplateList'] });
    },
    onError: (error: any) => {
      handleAlert({
        text: error?.response?.data?.message || 'Could not save the profile fields',
        type: 'error',
      });
    },
  });

  const onSave = () => {
    if (stillMissing.length) {
      handleAlert({
        text: `Still needed: ${stillMissing.map((f) => f.label || 'a field').join(', ')}`,
        type: 'error',
      });
      return;
    }
    save(buildPersonProfileFieldsPayload({ person, values }));
  };

  if (isLoading) return <Loader />;

  /* No definitions yet is not an error — it is the ordinary state of a company
     that has not set any up. Say where they are set rather than showing an
     empty panel that looks broken. */
  if (!definitions.length) {
    return (
      <section className="pep-sec">
        <h3>Profile fields</h3>
        <div className="pep-empty">
          <IdCard className="h-5 w-5 opacity-60" aria-hidden="true" />
          <p>
            <b>No profile fields have been set up yet.</b>
          </p>
          <p className="pep-note">
            Extra details like Employee ID or Start date are defined once for the whole company,
            then filled in here for each person.
          </p>
          <Link className="mcm-link text-sm" to="/admin-settings/company/profile-fields">
            Set them up in Company &rsaquo; Profile fields
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="pep-sec">
      <h3>
        Profile fields <span className="pk-ro">Saves on its own</span>
      </h3>
      <p className="pep-sec-d">
        Extra details kept on {personName || 'this person'}&rsquo;s record. The list is defined in{' '}
        <Link className="mcm-link" to="/admin-settings/company/profile-fields">
          Company &rsaquo; Profile fields
        </Link>
        . These are visible to administrators here; they do not appear in the company directory.
      </p>

      <div className="pep-pfields">
        {definitions.map((field) => {
          const value = values[field.id] ?? '';
          const isMissing = field.required && !value.trim();

          return (
            <div key={field.id} className="pep-field">
              <Label htmlFor={`pf-${field.id}`}>
                {field.label || 'Untitled field'}
                {field.required ? <span className="pep-req"> *</span> : null}
              </Label>

              {field.type === 'choice' ? (
                <CustomSelect
                  placeholder="Select"
                  options={field.choices.map((choice) => ({ label: choice, value: choice }))}
                  value={value ? { label: value, value } : null}
                  handleChange={(option: any) => {
                    setValues((prev) => ({ ...prev, [field.id]: option?.value || '' }));
                    setTouched(true);
                  }}
                />
              ) : (
                <Input
                  id={`pf-${field.id}`}
                  type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
                  value={value}
                  onChange={(event) => {
                    setValues((prev) => ({ ...prev, [field.id]: event.target.value }));
                    setTouched(true);
                  }}
                />
              )}

              {isMissing ? <span className="pep-note is-bad">This one is required.</span> : null}
            </div>
          );
        })}
      </div>

      <div className="pep-pfsave">
        <button
          type="button"
          className="pk-btn sm primary"
          onClick={onSave}
          disabled={isPending || !touched || !person?.uuid}
        >
          {isPending ? 'Saving…' : 'Save profile fields'}
        </button>
        {touched ? (
          <span className="pep-note">Not saved yet.</span>
        ) : (
          <span className="pep-note">
            Saved straight away with this button; Save changes does not save these.
          </span>
        )}
      </div>
    </section>
  );
};

export default ProfileFieldsTab;
