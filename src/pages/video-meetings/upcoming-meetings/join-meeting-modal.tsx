import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { validateMeet } from '@/services/api';
import { getApiErrorMessage } from '../lib/list-feedback';
import { HubModal } from '../hub/primitives';
import { openMeeting } from '../hub/meeting-utils';
import '@/styles/video-redesign.css';
import '../hub/hub.css';

interface IJoinMeeting {
  modalState: boolean;
  setModalState: (state: boolean) => void;
  formInstance?: any;
  /** Called with the confirmed meeting instead of opening it directly (the hub opens its join popup). */
  onValidated?: (meeting: { meetingId: string; name?: string; hostName?: string }) => void;
}

/** Accepts a bare meeting ID or a pasted meeting link (…/video-meet?meetCode=ID). */
export const parseMeetingInput = (raw: string): string | null => {
  const value = raw.trim();
  if (!value) return null;
  const fromQuery = value.match(/[?&]meetCode=([^&#\s]+)/i);
  if (fromQuery) return decodeURIComponent(fromQuery[1]);
  if (/^https?:\/\//i.test(value) || value.includes('/')) {
    try {
      const url = new URL(value.includes('://') ? value : `https://${value}`);
      const code = url.searchParams.get('meetCode') || url.pathname.split('/').filter(Boolean).pop();
      return code && /^[\w-]{3,120}$/.test(code) ? code : null;
    } catch {
      return null;
    }
  }
  return /^[\w-]{3,120}$/.test(value) ? value : null;
};

/** Prototype "Join Meeting" modal (step 1). The password step happens in the meeting itself. */
const JoinMeetingModal = ({ modalState, setModalState, onValidated }: IJoinMeeting) => {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');

  const { mutate, isPending } = useMutation({
    mutationFn: validateMeet,
    mutationKey: ['validateMeeting'],
    onSuccess: (data: any) => {
      const result = data?.data?.data?.result || {};
      const { meetingId } = result;
      if (!meetingId) {
        setError('No meeting with that ID or link is available to you.');
        return;
      }
      setModalState(false);
      if (onValidated) onValidated({ meetingId, name: result.name || result.meetingName, hostName: result.hostName });
      else openMeeting(meetingId);
    },
    // Only ever open a meeting the server has confirmed.
    onError: (err: any) =>
      setError(getApiErrorMessage(err, 'No meeting with that ID or link is available to you.')),
  });

  const submit = () => {
    if (!value.trim()) return setError('Please enter a meeting ID or link.');
    const id = parseMeetingInput(value);
    if (!id) return setError("That doesn't look like a valid meeting ID or link.");
    setError('');
    mutate({ meetingId: id });
  };

  return (
    <HubModal
      open={modalState}
      onOpenChange={(open) => !isPending && setModalState(open)}
      title="Join Meeting"
      size="sm"
      footer={
        <>
          <button type="button" className="vmx-btn vmx-btn-outline" onClick={() => setModalState(false)}>
            Cancel
          </button>
          <button type="submit" form="vmx-join-form" className="vmx-btn vmx-btn-primary" disabled={isPending}>
            {isPending ? 'Checking…' : 'Join Meeting'}
          </button>
        </>
      }
    >
      <form
        id="vmx-join-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="vmx-form-group">
          <label className="vmx-label" htmlFor="vmx-join-input">
            Meeting ID or meeting link
          </label>
          <input
            id="vmx-join-input"
            className="vmx-input"
            placeholder="e.g. 123-456-789 or a meeting link"
            value={value}
            maxLength={500}
            data-autofocus
            aria-invalid={!!error}
            aria-describedby={error ? 'vmx-join-error' : undefined}
            onChange={(e) => {
              setValue(e.target.value);
              setError('');
            }}
          />
          <span className="vmx-field-error" id="vmx-join-error" role={error ? 'alert' : undefined}>
            {error}
          </span>
        </div>
      </form>
    </HubModal>
  );
};

export default JoinMeetingModal;
