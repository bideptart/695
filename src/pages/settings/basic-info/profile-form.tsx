/* The fields on your own Profile page.
 *
 * This used to reuse the admin "Basic Information" step from the People
 * editor. That step is written for an admin editing somebody else: it lets a
 * job title run to 80 characters when the column holds 30 (so a long title
 * failed the whole save, name and photo included), it fetches the site list
 * for a select that is locked on this page, and it talks about "the user".
 *
 * A person's own page needs less and says it differently, so it has its own
 * form. Only first name, last name and job title are editable; the rest is
 * shown so the person can check it, and says who to ask.
 *
 * The form fields and their names are unchanged (`basic.first_name` and so
 * on), so the page's schema and payload builder read exactly what they did.
 */

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useFormContext } from 'react-hook-form';
import {
  PRONOUNS_MAX,
  PRONOUNS_PLACEHOLDER,
  languageOption,
} from './interface-languages';

/* `users.job_title` is varchar(30). The database is strict, so a longer title
   rejects the whole row rather than trimming it. */
export const JOB_TITLE_MAX = 30;

const ReadOnly = ({ label, value, note }: { label: string; value?: string; note?: string }) => (
  <div className="mcm-fitem">
    <div className="mcm-field-h">
      <Label>{label}</Label>
      <span className="mcm-lock">Read only</span>
    </div>
    <Input placeholder="—" disabled value={value || ''} readOnly />
    {note ? <span className="mcm-field-note">{note}</span> : null}
  </div>
);

/* `selfProfile` says whether this server can save pronouns and language:
   null while the page is still asking, false on a server without the
   /api/profile/update-self endpoint, true when it is there. The two fields
   are shown either way so a person can see what the page holds, and are
   locked with a note when the save cannot reach them. */
const ProfileForm = ({ selfProfile = null }: { selfProfile?: boolean | null }) => {
  const {
    register,
    formState: { errors },
    watch,
  } = useFormContext();

  const jobTitle = String(watch('basic.job_title') || '');
  const pronouns = String(watch('basic.pronouns') || '');
  const fieldErrors = (errors.basic as any) || {};
  const aboutLocked = selfProfile === false;

  return (
    <div className="flex flex-col pr-1 pt-1">
      <section className="mcm-fsec">
        <div className="mcm-fsec-h">
          <div className="mcm-fsec-t">Identity</div>
          <div className="mcm-fsec-d">
            Your name as it shows across the console, the directory and on caller ID.
          </div>
        </div>
        <div className="mcm-fgrid">
          <div className="mcm-fitem">
            <Input
              label="First Name"
              placeholder="Enter first name"
              {...register('basic.first_name')}
              error={fieldErrors?.first_name?.message}
              maxLength={50}
            />
          </div>
          <div className="mcm-fitem">
            <Input
              label="Last Name"
              placeholder="Enter last name"
              {...register('basic.last_name')}
              error={fieldErrors?.last_name?.message}
              maxLength={50}
            />
          </div>
          <div className="mcm-fitem wide">
            <Input
              label="Job Title"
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
        </div>
      </section>

      <section className="mcm-fsec">
        <div className="mcm-fsec-h">
          <div className="mcm-fsec-t">About you</div>
          <div className="mcm-fsec-d">
            How colleagues see you.
          </div>
        </div>
        {aboutLocked ? (
          <span className="mcm-setrow-note">
            Pronouns and language are not saved on this server yet. Your name and job title still
            save as before.
          </span>
        ) : null}
        <div className="mcm-fgrid">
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
          {/* English is the only language, so there is nothing to choose: shown
              as a fact, not a control. The stored value stays 'en'. */}
          <ReadOnly label="Interface language" value={languageOption(watch('basic.interface_language')).label} />
        </div>
      </section>

      <section className="mcm-fsec">
        <div className="mcm-fsec-h">
          <div className="mcm-fsec-t">Workplace</div>
          <div className="mcm-fsec-d">
            Your location and extension are set by an administrator under People.
          </div>
        </div>
        <div className="mcm-fgrid">
          <ReadOnly label="Location" value={watch('basic.site')?.label} />
          <ReadOnly
            label="Extension"
            value={watch('basic.extension') ? String(watch('basic.extension')) : ''}
            note="Set when your account was created."
          />
        </div>
      </section>

      <section className="mcm-fsec">
        <div className="mcm-fsec-h">
          <div className="mcm-fsec-t">Contact</div>
          <div className="mcm-fsec-d">
            How the company reaches you. Ask an administrator to change either of these.
          </div>
        </div>
        <div className="mcm-fgrid">
          <ReadOnly label="Phone" value={watch('basic.phone')} />
          <ReadOnly label="Email" value={watch('basic.email')} note="Also the sign-in address." />
        </div>
      </section>
    </div>
  );
};

export default ProfileForm;
