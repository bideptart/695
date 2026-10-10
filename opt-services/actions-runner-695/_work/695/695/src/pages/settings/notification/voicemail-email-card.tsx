import { forwardRef } from 'react';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { NotAppliedFlag, NotAppliedNote } from '../not-applied-note';
import type { VoicemailEmailContent, VoicemailEmailForm } from '@/lib/personal-voicemail-notify';

/* "Email me my voicemails" (My Account › Notifications › Delivery, round 2).
 *
 * Saved for real, to `settings.voicemail_notify` (lib/personal-voicemail-notify.ts),
 * by the page's Save button. Nothing on the server reads the personal key yet,
 * so the card carries the amber flag and says exactly what does happen today:
 * the matrix's Voicemail -> Email switch sends the email, to the account
 * address, with the recording.
 */

const CONTENT_OPTIONS: { value: VoicemailEmailContent; title: string; text: string }[] = [
  {
    value: 'both',
    title: 'Audio and transcript',
    text: 'The recording attached, with the transcript written in the email.',
  },
  {
    value: 'text',
    title: 'Transcript only',
    text: 'Just the words. Nothing is attached, so the recording stays in this system.',
  },
  {
    value: 'audio',
    title: 'Audio only',
    text: 'The recording attached, without a transcript.',
  },
];

interface VoicemailEmailCardProps {
  form: VoicemailEmailForm;
  onChange: (next: VoicemailEmailForm) => void;
  error: string | null;
  accountEmail: string;
  /** The matrix's Voicemail -> Email switch, as it stands on the form. */
  liveEmailOn: boolean;
  disabled?: boolean;
}

export const VoicemailEmailCard = forwardRef<HTMLInputElement, VoicemailEmailCardProps>(
  function VoicemailEmailCard({ form, onChange, error, accountEmail, liveEmailOn, disabled }, ref) {
    const set = (patch: Partial<VoicemailEmailForm>) => onChange({ ...form, ...patch });
    return (
      <div className="acct-card acct-nt-vm">
        <div className="acct-nt-master acct-nt-master-top">
          <div className="acct-nt-master-text">
            <h3 className="acct-card-title">
              <label htmlFor="acct-nt-vm-on">Email me my voicemails</label>
              <NotAppliedFlag>Saved, not followed yet</NotAppliedFlag>
            </h3>
            <p className="acct-card-sub">Sends a new email each time you get a voicemail.</p>
          </div>
          <Switch
            id="acct-nt-vm-on"
            checked={form.enabled}
            disabled={disabled}
            onCheckedChange={(checked) => set({ enabled: checked })}
          />
        </div>

        {form.enabled ? (
          <div className="acct-nt-vm-body">
            <div className="acct-nt-vm-field">
              <Input
                ref={ref}
                id="acct-nt-vm-address"
                label="Send voicemail emails to"
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder={accountEmail || 'name@company.com'}
                value={form.address}
                error={error || ''}
                aria-label="Send voicemail emails to"
                disabled={disabled}
                onChange={(event) => set({ address: event.target.value })}
              />
              <p className="acct-nt-hint">
                Defaults to your account email. Change it to send these somewhere else, like a
                shared inbox.
              </p>
            </div>

            <fieldset className="acct-nt-vm-content">
              <legend>Choose what that email contains.</legend>
              <div className="acct-nt-radios">
                {CONTENT_OPTIONS.map((option) => {
                  const checked = form.content === option.value;
                  return (
                    <label key={option.value} className={`acct-nt-radio${checked ? ' is-on' : ''}`}>
                      <input
                        type="radio"
                        name="acct-nt-vm-content"
                        value={option.value}
                        checked={checked}
                        disabled={disabled}
                        onChange={() => set({ content: option.value })}
                      />
                      <span className="acct-nt-radio-text">
                        <b>{option.title}</b>
                        <span>{option.text}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </div>
        ) : null}

        <NotAppliedNote title="Right now">
          {liveEmailOn
            ? `Voicemail emails go to your account email${accountEmail ? ` (${accountEmail})` : ''} with the recording attached. That follows the Voicemail › Email switch above, not this card. What you choose here, including turning it off, a different address and what the email contains, is saved but not followed yet.`
            : 'The Voicemail › Email switch above is off, so no voicemail emails are sent and this card has no effect until it is on. What you choose here is saved but not followed yet.'}
        </NotAppliedNote>
      </div>
    );
  },
);

export default VoicemailEmailCard;
