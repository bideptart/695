/* The fields on your own Profile page.
 *
 * This used to reuse the admin "Basic Information" step from the People
 * editor. That step is written for an admin editing somebody else: it lets a
 * job title run to 80 characters when the column holds 30 (so a long title
 * failed the whole save, name and photo included), it fetches the site list
 * for a select that is locked on this page, and it talks about "the user".
 *
 * A person's own page needs less and says it differently, so it has its own
 * form. Only first name, last name, job title and pronouns are editable; the
 * rest is shown so the person can check it, and says who to ask.
 *
 * The form fields and their names are unchanged (`basic.first_name` and so
 * on), so the page's schema and payload builder read exactly what they did.
 *
 * 3 Oct 2026 redesign: two cards in the prototype's look. "Personal" holds
 * the fields a person edits; "Workplace & contact" holds what an
 * administrator sets, as compact read-only rows. The fields, their names,
 * limits, notes and disabled rules are the ones the old Identity / About
 * you / Workplace / Contact sections had.
 */

import { Input } from '@/components/ui/input';
import { useFormContext, useWatch } from 'react-hook-form';
import {
  PRONOUNS_MAX,
  PRONOUNS_PLACEHOLDER,
  languageOption,
} from './interface-languages';

/* `users.job_title` is varchar(30). The database is strict, so a longer title
   rejects the whole row rather than trimming it. */
export const JOB_TITLE_MAX = 30;

/* `basic.site.label` is filled with the word "Select" when the person has no
   location (the admin form's placeholder), which is not a place. */
export const siteLabel = (site: any): string => {
  const label = String(site?.label || '').trim();
  return label && label !== 'Select' ? label : '';
};

/* An administrator's value shown for checking, not editing: one compact row
   with the small "Read only" pill the old disabled inputs carried. */
const ReadOnlyRow = ({ label, value, note }: { label: string; value?: string; note?: string }) => (
  <div className="acct-ro-row">
    <span className="acct-ro-l">{label}</span>
    <span className="acct-ro-v">
      <span className={value ? undefined : 'muted'}>{value || 'Not set'}</span>
      {note ? <span className="acct-ro-note">{note}</span> : null}
    </span>
    <span className="mcm-lock">Read only</span>
  </div>
);

/* `selfProfile` says whether this server can save pronouns and language:
   null while the page is still asking, false on a server without the
   /api/profile/update-self endpoint, true when it is there. Pronouns are
   shown either way so a person can see what the page holds, and are locked
   with a note when the save cannot reach them. */
const ProfileForm = ({ selfProfile = null }: { selfProfile?: boolean | null }) => {
  const {
    register,
    control,
    formState: { errors },
  } = useFormContext();
  /* useWatch, not watch(): read through the form context, watch() only reads
     at render time, so the counters and the read-only rows kept their first,
     empty values after the record arrived (Extension read "Not set" while the
     readiness card showed it). useWatch re-renders this form when they change. */
  const basic = (useWatch({ control, name: 'basic' }) || {}) as Record<string, any>;
  const watch = (path: string) => basic[path.replace(/^basic\./, '')];

  const jobTitle = String(watch('basic.job_title') || '');
  const pronouns = String(watch('basic.pronouns') || '');
  const fieldErrors = (errors.basic as any) || {};
  const aboutLocked = selfProfile === false;

  return (
    <>
      <section className="acct-card" aria-labelledby="acct-personal-title">
        <h3 id="acct-personal-title" className="acct-card-title">
          Personal
        </h3>
        <p className="acct-card-sub">The name shown across the console, directory and caller ID.</p>
        <div className="mcm-fgrid acct-fgrid">
          <div className="mcm-fitem">
            <Input
              label="First name"
              placeholder="Enter first name"
              {...register('basic.first_name')}
              error={fieldErrors?.first_name?.message}
              maxLength={50}
            />
          </div>
          <div className="mcm-fitem">
            <Input
              label="Last name"
              placeholder="Enter last name"
              {...register('basic.last_name')}
              error={fieldErrors?.last_name?.message}
              maxLength={50}
            />
          </div>
          <div className="mcm-fitem">
            <Input
              label="Job title"
              placeholder="e.g. Support Team Lead"
              {...register('basic.job_title')}
              error={fieldErrors?.job_title?.message}
              maxLength={JOB_TITLE_MAX}
            />
            {/* The counter is the only warning a person gets before the limit
                stops their typing; without it the field just goes quiet. */}
            <span className="mcm-field-note" aria-live="polite">
              {jobTitle.length}/{JOB_TITLE_MAX} characters
            </span>
          </div>
          <div className="mcm-fitem">
            <Input
              label="Pronouns"
              placeholder={PRONOUNS_PLACEHOLDER}
              {...register('basic.pronouns')}
              error={fieldErrors?.pronouns?.message}
              maxLength={PRONOUNS_MAX}
              disabled={aboutLocked}
            />
            <span className="mcm-field-note" aria-live="polite">
              Optional. Shown next to your name where colleagues see it. {pronouns.length}/
              {PRONOUNS_MAX} characters
            </span>
          </div>
        </div>
        {aboutLocked ? (
          <span className="mcm-setrow-note acct-personal-note">
            Pronouns and language are not saved on this server yet. Your name and job title still
            save as before.
          </span>
        ) : null}
      </section>

      <section className="acct-card" aria-labelledby="acct-workplace-title">
        <h3 id="acct-workplace-title" className="acct-card-title">
          Workplace &amp; contact
        </h3>
        <p className="acct-card-sub">
          Your location and extension are set by an administrator under People. Ask an
          administrator to change your phone or email.
        </p>
        <div className="acct-ro">
          <ReadOnlyRow label="Location" value={siteLabel(watch('basic.site'))} />
          <ReadOnlyRow
            label="Extension"
            value={watch('basic.extension') ? String(watch('basic.extension')) : ''}
            note="Set when your account was created."
          />
          <ReadOnlyRow label="Phone" value={String(watch('basic.phone') || '')} />
          <ReadOnlyRow
            label="Email"
            value={String(watch('basic.email') || '')}
            note="Also the sign-in address."
          />
          {/* English is the only language, so there is nothing to choose: shown
              as a fact, not a control. The stored value stays 'en'. */}
          <ReadOnlyRow
            label="Interface language"
            value={languageOption(watch('basic.interface_language')).label}
          />
        </div>
      </section>
    </>
  );
};

export default ProfileForm;
