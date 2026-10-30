import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import moment from 'moment';
import { addContactPhone, callQueueCallbacksList } from '@/services/api';
import { QuickContactDrawer } from '@/components/custom/contact-number';
import NumberWithFlag from '@/components/custom/number-with-flag';
import type { CountryCode } from 'libphonenumber-js/max';
import { handleAlert } from '@/lib/utils';
import { Ic } from '../icons';
import { DialNumber } from '../dial-number';
import type { ConsoleTurn } from '../copilot-adapter';
import { findHeardNumbers, isSavableNumber, toSavableNumber } from '../heard-numbers';

/**
 * The three Customer 360 blocks that need their own state, after the "MCM Phone
 * Workspace22" prototype: a number the customer says out loud, callbacks still
 * owed to this caller, and the contact's other numbers with an Add control.
 * All three read or write real platform data - nothing here is demo content.
 */

export type SavedNumber = { label: string; number: string };

const tailOf = (value: unknown) => String(value ?? '').replace(/\D/g, '').slice(-10);

/** Extra numbers kept on the contact record (the edit sheet's "other numbers"). */
export const extraPhonesOf = (contact: any): SavedNumber[] => {
  const list = Array.isArray(contact?.contact?.phones)
    ? contact.contact.phones
    : Array.isArray(contact?.phones)
      ? contact.phones
      : [];
  return list
    .filter((p: any) => p?.number)
    .map((p: any) => ({ label: String(p.label || 'other'), number: String(p.number) }));
};

export const contactIdOf = (contact: any) => String(contact?._id || contact?.id || '').trim();

const failure = (error: any) =>
  error?.response?.data?.message || error?.message || 'Could not add the number.';

const useAddNumber = (
  contactId: string,
  firstName: string,
  onSaved: (number: string) => void,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (number: string) => addContactPhone({ contact_id: contactId, phone: number, label: 'other' }),
    onSuccess: (_res, number) => {
      handleAlert({ text: `Number added to ${firstName || 'the contact'}.`, type: 'success' });
      queryClient.invalidateQueries({ queryKey: ['getContactList'] });
      onSaved(number);
    },
    onError: (error: any) => handleAlert({ text: failure(error), type: 'error' }),
  });
};

/* -------------------------------------------- heard in this call: a number ---- */

export const HeardNumbers = ({
  turns,
  known,
  callerNumber,
  accountCountry,
  contactId,
  firstName,
  onSaved,
}: {
  turns: ConsoleTurn[];
  /** Numbers the agent already has: the one calling in and the contact's saved ones. */
  known: string[];
  /** The number they are calling from: its country is how a bare number is read. */
  callerNumber: string;
  accountCountry: CountryCode | null;
  contactId: string;
  firstName: string;
  onSaved: (number: string) => void;
}) => {
  const [ignored, setIgnored] = useState<Set<string>>(new Set());
  const [drawerFor, setDrawerFor] = useState<string | null>(null);
  const add = useAddNumber(contactId, firstName, onSaved);

  const knownKey = known.join('|');
  const heard = useMemo(
    () =>
      findHeardNumbers(turns, known)
        .filter((h) => !ignored.has(h.number))
        .filter((h) => isSavableNumber(toSavableNumber(h.number, callerNumber, accountCountry)))
        .slice(0, 2),
    [turns, knownKey, ignored, callerNumber, accountCountry],
  );
  if (!heard.length) return null;

  return (
    <>
      {heard.map((h) => {
        /* Saved and dialled as full international, the way the platform keeps
           every other number - not as the bare digits the customer said. */
        const savable = toSavableNumber(h.number, callerNumber, accountCountry);
        const saving = add.isPending && add.variables === savable;
        return (
          <div className="c360-heard" key={h.number}>
            <div className="c360-heard-head">
              <Ic n="spark" size={12} fill /> Heard in this call: a new number
              <span className="src" style={{ marginLeft: 'auto' }}>
                live transcript · derived
              </span>
            </div>
            <p className="c360-heard-quote">“{h.quote.length > 150 ? `${h.quote.slice(0, 150)}…` : h.quote}”</p>
            <div className="c360-heard-row">
              <b className="num">{h.display}</b>
              {contactId ? (
                <button
                  type="button"
                  className="btn primary sm"
                  disabled={saving}
                  onClick={() => add.mutate(savable)}
                >
                  {saving ? 'Saving…' : `Save to ${firstName ? `${firstName}’s` : 'the'} profile`}
                </button>
              ) : (
                <button type="button" className="btn primary sm" onClick={() => setDrawerFor(savable)}>
                  Save as a new contact
                </button>
              )}
              <DialNumber number={savable} className="btn ghost sm contact-call">
                <Ic n="phone" size={12} />
                Call
              </DialNumber>
              <button
                type="button"
                className="btn ghost sm"
                onClick={() => setIgnored((prev) => new Set(prev).add(h.number))}
              >
                Ignore
              </button>
            </div>
          </div>
        );
      })}
      {drawerFor
        ? createPortal(
            <QuickContactDrawer number={drawerFor} contactId={null} onClose={() => setDrawerFor(null)} />,
            document.body,
          )
        : null}
    </>
  );
};

/* ------------------------------------------------ callbacks still owed ---- */

const CALLBACK_STATE: Record<string, string> = {
  pending: 'Waiting for a callback',
  dialing: 'Being called back now',
};

/** Queue callback requests still open for this caller. Nothing shown when none. */
export const CallbackRequests = ({ phone }: { phone: string }) => {
  const key = tailOf(phone);
  const { data } = useQuery({
    queryKey: ['console-360-callbacks'],
    queryFn: () => callQueueCallbacksList({}),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as any[],
    enabled: key.length >= 7,
    staleTime: 30_000,
    retry: false,
  });
  const open = useMemo(
    () =>
      (data || []).filter((r) => tailOf(r?.number) === key && CALLBACK_STATE[String(r?.status)]),
    [data, key],
  );
  if (!open.length) return null;

  return (
    <div className="c360-cb">
      <div className="c360-cb-head">
        <Ic n="clock" size={12} /> We owe this caller a callback
        <span className="src live" style={{ marginLeft: 'auto' }}>
          call queue · live
        </span>
      </div>
      {open.map((r) => {
        const asked = moment(String(r.requested_at || ''));
        return (
          <div className="c360-cb-row" key={r.id ?? `${r.queue_uuid}-${r.requested_at}`}>
            <span>
              <b>{r.queue_name || 'Queue'}</b>
              <span className="c360-cb-sub">
                {asked.isValid() ? `asked ${asked.fromNow()}` : 'asked earlier'}
                {r.max_attempts ? ` · attempt ${r.attempts ?? 0} of ${r.max_attempts}` : ''}
              </span>
            </span>
            <span className={`tag ${r.status === 'dialing' ? 'pos' : 'warn'}`}>{CALLBACK_STATE[String(r.status)]}</span>
          </div>
        );
      })}
    </div>
  );
};

/* ----------------------------------------- the contact's other numbers ---- */

export const OtherNumbers = ({
  numbers,
  callerNumber,
  accountCountry,
  contactId,
  firstName,
  onSaved,
}: {
  numbers: SavedNumber[];
  callerNumber: string;
  accountCountry: CountryCode | null;
  contactId: string;
  firstName: string;
  onSaved: (number: string) => void;
}) => {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const add = useAddNumber(contactId, firstName, (number) => {
    onSaved(number);
    setValue('');
    setOpen(false);
  });
  const digits = value.replace(/\D/g, '');
  const savable = toSavableNumber(value, callerNumber, accountCountry);
  const valid = isSavableNumber(savable);
  /* Told off only once there is enough typed to be a number, not on the first key. */
  const looksIncomplete = digits.length >= 6 && !valid;

  return (
    <>
      {numbers.map((p) => (
        <div className="kv" key={p.number}>
          <span className="k">{`${p.label.charAt(0).toUpperCase()}${p.label.slice(1)} number`}</span>
          <span className="v num">
            <NumberWithFlag number={p.number} />
          </span>
        </div>
      ))}
      {contactId ? (
        open ? (
          <>
          <form
            className="c360-addnum"
            onSubmit={(e) => {
              e.preventDefault();
              if (valid && !add.isPending) add.mutate(savable);
            }}
          >
            <input
              type="tel"
              inputMode="tel"
              autoFocus
              placeholder="+1 407 555 0000"
              aria-label="Number to add"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
            <button type="submit" className="btn primary sm" disabled={!valid || add.isPending}>
              {add.isPending ? 'Saving…' : 'Save'}
            </button>
            <button type="button" className="btn ghost sm" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </form>
          {looksIncomplete ? (
            <p className="c360-addnum-hint" role="status">
              That is not a full number yet. Add the country code or the area code.
            </p>
          ) : null}
          </>
        ) : (
          <button type="button" className="mini c360-addnum-btn" onClick={() => setOpen(true)}>
            <Ic n="plus" size={11} /> Add a number
          </button>
        )
      ) : null}
    </>
  );
};
