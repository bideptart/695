import { useState } from 'react';
import { ShieldCheck, Voicemail } from 'lucide-react';

import { SettingCard, SettingRow } from '@/components/mcm/setting-card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface VoicemailPinSettingsProps {
  configured: boolean;
  minimumLength: number;
  /* AUDIT D-1. "At least N digits - set by <office|company>." The rule had no
     screen consumer at all: this page read the COMPANY minimum directly, so an
     office exception - the whole of the spec's test 1 - could never reach the
     person typing the PIN. It now comes from the one cascade, with the level
     that set it named, because a number with no author looks like a bug. */
  requirement?: string;
  saving: boolean;
  onSave: (pin: string) => Promise<unknown>;
  /**
   * Set when the page's settings could not be loaded. Saving a PIN rewrites the
   * whole `settings` column, so it is blocked for the same reason the main Save
   * is, and the sentence is shown here rather than only after a click.
   */
  blockedReason?: string | null;
}

const MAXIMUM_PIN_LENGTH = 10;

export const VoicemailPinSettings = ({
  configured,
  minimumLength,
  requirement = '',
  saving,
  onSave,
  blockedReason = null,
}: VoicemailPinSettingsProps) => {
  const [pin, setPin] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');

  const setDigits = (value: string, setter: (next: string) => void) => {
    setter(value.replace(/\D/g, '').slice(0, MAXIMUM_PIN_LENGTH));
    setError('');
  };

  const save = async () => {
    if (pin.length < minimumLength || pin.length > MAXIMUM_PIN_LENGTH) {
      setError(
        `${requirement || `At least ${minimumLength} digits.`} `
        + `Use ${minimumLength} to ${MAXIMUM_PIN_LENGTH} digits for your voicemail PIN.`,
      );
      return;
    }
    if (pin !== confirmation) {
      setError('The two PIN entries do not match.');
      return;
    }

    try {
      await onSave(pin);
      setPin('');
      setConfirmation('');
      setError('');
    } catch (requestError: any) {
      /* A refusal raised before the request has no `response`; its own message
         is the sentence to show. An axios failure does have one, and its
         `.message` ("Request failed with status code 500") is worse than the
         fallback, so it is not used. */
      const refusal = requestError?.response ? '' : String(requestError?.message || '');
      setError(
        requestError?.response?.data?.message ||
          refusal ||
          'The PIN could not be saved. Check the digits and try again.',
      );
    }
  };

  const saveOnEnter = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    void save();
  };

  return (
    <SettingCard
      title="Voicemail settings"
      icon={<Voicemail size={18} />}
      description="Create or change the private PIN you use to open voicemail from a phone."
      aside={
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
            configured ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
          }`}
        >
          <ShieldCheck size={14} />
          {configured ? 'PIN configured' : 'PIN not configured'}
        </span>
      }
      note="Your PIN is masked and is never displayed back on this screen. Use a number only you know."
    >
      <SettingRow
        label={configured ? 'Change voicemail PIN' : 'Create voicemail PIN'}
        description={`${requirement || `At least ${minimumLength} digits.`} Up to ${MAXIMUM_PIN_LENGTH} digits. Do not reuse an easy sequence such as 1234.`}
      >
        <div className="grid max-w-2xl gap-3 md:grid-cols-2">
          <Input
            type="password"
            showEye
            label="New PIN"
            required
            inputMode="numeric"
            autoComplete="new-password"
            pattern="[0-9]*"
            minLength={minimumLength}
            maxLength={MAXIMUM_PIN_LENGTH}
            value={pin}
            onChange={(event) => setDigits(event.target.value, setPin)}
            onKeyDown={saveOnEnter}
            aria-describedby={error ? 'voicemail-pin-error' : undefined}
          />
          <Input
            type="password"
            showEye
            label="Confirm new PIN"
            required
            inputMode="numeric"
            autoComplete="new-password"
            pattern="[0-9]*"
            minLength={minimumLength}
            maxLength={MAXIMUM_PIN_LENGTH}
            value={confirmation}
            onChange={(event) => setDigits(event.target.value, setConfirmation)}
            onKeyDown={saveOnEnter}
            aria-describedby={error ? 'voicemail-pin-error' : undefined}
          />
        </div>
        {blockedReason ? (
          <p className="mt-2 text-sm font-medium text-red-700" role="alert">
            {blockedReason}
          </p>
        ) : null}
        {error ? (
          <p
            id="voicemail-pin-error"
            className="mt-2 text-sm font-medium text-red-600"
            role="alert"
          >
            {error}
          </p>
        ) : null}
        <div className="mt-3 flex justify-end">
          <Button
            type="button"
            variant="primary"
            disabled={saving || !pin || !confirmation || Boolean(blockedReason)}
            onClick={() => void save()}
          >
            {saving ? 'Saving PIN...' : configured ? 'Change PIN' : 'Set PIN'}
          </Button>
        </div>
      </SettingRow>
    </SettingCard>
  );
};
