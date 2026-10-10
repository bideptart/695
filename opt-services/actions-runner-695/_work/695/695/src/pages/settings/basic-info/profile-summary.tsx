/* The summary card at the top of the Profile page (3 Oct 2026 redesign).
 *
 * Who you are at a glance, as colleagues see it: the photo, the name and job
 * title as they stand in the form right now, and one line of the facts an
 * administrator sets (role, extension, location, email, phone).
 *
 * Presentation only. The photo buttons open the page's existing file picker,
 * which runs the existing size and type checks, the cropper and the upload;
 * "Remove" does exactly what the old red × did. Nothing here saves anything -
 * the page's "Save profile" button still does that.
 */

import { Camera, Pencil } from 'lucide-react';
import { useFormContext, useWatch } from 'react-hook-form';
import { roleDisplayName } from '@/pages/admin-settings/roles/role-names';
import { siteLabel } from './profile-form';

const initialsOf = (first: string, last: string): string => {
  const letters = `${first.trim().charAt(0)}${last.trim().charAt(0)}`.toUpperCase();
  return letters || '?';
};

/* `user_info.role` is the stored role name (ADMIN, AGENT, a custom role's
   name). Some records carry a uuid or nothing there; those show no role
   rather than "Unknown role". */
const roleNameOf = (userInfo: any): string => {
  for (const stored of [userInfo?.role, userInfo?.role_data?.name]) {
    const name = roleDisplayName(typeof stored === 'string' ? stored : '');
    if (name !== 'No role' && name !== 'Unknown role') return name;
  }
  return '';
};

const ProfileSummary = ({
  userInfo,
  photo,
  onPickPhoto,
  onRemovePhoto,
}: {
  /** The `user_info` object, for the role. */
  userInfo?: any;
  /** The picture to show, already resolved by the page; empty for initials. */
  photo?: string | null;
  onPickPhoto: () => void;
  onRemovePhoto: () => void;
}) => {
  const { control } = useFormContext();
  /* useWatch, not watch(): this card is a child of the form, and watch() here
     only reads the values at render time - the card kept showing "No name set"
     after the form hydrated or the person typed. useWatch subscribes. */
  const basic = (useWatch({ control, name: 'basic' }) || {}) as Record<string, any>;

  const first = String(basic.first_name || '');
  const last = String(basic.last_name || '');
  const name = `${first} ${last}`.trim();
  const pronouns = String(basic.pronouns || '').trim();
  const jobTitle = String(basic.job_title || '').trim();
  const extension = basic.extension ? String(basic.extension) : '';
  const location = siteLabel(basic.site);
  const email = String(basic.email || '').trim();
  const phone = String(basic.phone || '').trim();
  const role = roleNameOf(userInfo);

  const glance: Array<{ key: string; node: React.ReactNode }> = [];
  if (role) glance.push({ key: 'role', node: <span className="acct-role">{role}</span> });
  if (extension) glance.push({ key: 'ext', node: <span>Ext {extension}</span> });
  glance.push({
    key: 'location',
    node: location ? <span>{location}</span> : <span className="muted">Location not set</span>,
  });
  if (email) glance.push({ key: 'email', node: <span className="acct-glance-wrap">{email}</span> });
  if (phone) glance.push({ key: 'phone', node: <span>{phone}</span> });

  return (
    <section className="acct-card acct-sum" aria-label="Your profile at a glance">
      <div className="acct-avwrap">
        <button
          type="button"
          className="acct-av"
          onClick={onPickPhoto}
          aria-label={photo ? 'Change your photo' : 'Add a photo'}
          title={photo ? 'Change photo' : 'Add a photo'}
        >
          {photo ? <img src={photo} alt="" loading="lazy" /> : initialsOf(first, last)}
          <span className="acct-avov" aria-hidden>
            <Camera size={20} />
          </span>
        </button>
        <button
          type="button"
          className="acct-avbadge"
          onClick={onPickPhoto}
          aria-label="Edit image"
          title="Edit image"
        >
          <Pencil aria-hidden />
        </button>
      </div>

      <div className="acct-sum-x">
        <div className="acct-name">{name || 'No name set'}</div>
        {pronouns ? <div className="acct-pron">({pronouns})</div> : null}
        <div className="acct-job">{jobTitle || 'No job title set'}</div>
        <div className="acct-glance">
          {glance.map((item, index) => (
            <span key={item.key} className="acct-glance-item">
              {index ? <i aria-hidden>·</i> : null}
              {item.node}
            </span>
          ))}
        </div>
        <div className="acct-sum-foot">
          <span>JPG or PNG, around 400×400px, up to 2 MB.</span>
          {photo ? (
            <button
              type="button"
              className="acct-remove"
              onClick={onRemovePhoto}
              title="Remove image"
            >
              Remove photo
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
};

export default ProfileSummary;
