/* The signed-in person's own desk phones, on My Phone.
 *
 * The reference products give each person a "your devices" list where the
 * desk phone an admin added for them shows up, with its details. This is that
 * list. Since 9 Sep 2026 it can also ADD one: the company-level "people may
 * set up their own desk phone" switch (Company > Desk phones) is answered by
 * the server on the same call that lists the phones, and "Add a desk phone"
 * appears only when it says yes. The server refuses the add on its own when
 * the switch is off, so the button is a convenience, not the gate. */

import { useEffect, useState } from 'react';
import { PhoneLine } from '@/assets/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import CredentialsDialog from '@/pages/admin-settings/people/desk-phones/credentials-dialog';
import {
  describeError,
  deskPhoneCatalogue,
  MY_DESK_PHONES_QUERY_KEY,
  type DeskPhone,
} from '@/pages/admin-settings/people/desk-phones/desk-phones-api';
import {
  addMyDeskPhone,
  listMyDeskPhonesWithRule,
  MY_DESK_PHONES_RULE_QUERY_KEY,
} from '@/pages/admin-settings/company/desk-phones-self-api';
import { handleAlert } from '@/lib/utils';

const VENDOR_NAME: Record<string, string> = { yealink: 'Yealink', poly: 'Poly', 'poly-obi': 'Poly OBi', cisco: 'Cisco', grandstream: 'Grandstream' };

const STATE_LABEL: Record<string, string> = {
  unassigned: 'Not set up',
  ready: 'Ready to register',
  registered: 'Registered',
  offline: 'Offline',
};

/* Presentation only, keyed by the same states as the labels above: the colour
   each word is shown in. The state used to be the last item in a grey run-on
   line with the model and the MAC, so a working phone and a dead one read
   exactly alike. */
const STATE_TONE: Record<string, string> = {
  unassigned: 'bg-gray-100 text-gray-600 ring-gray-200',
  ready: 'bg-amber-50 text-amber-700 ring-amber-200',
  registered: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  offline: 'bg-rose-50 text-rose-700 ring-rose-200',
};

const STATE_DOT: Record<string, string> = {
  unassigned: 'bg-gray-400',
  ready: 'bg-amber-500',
  registered: 'bg-emerald-500',
  offline: 'bg-rose-500',
};

/* `PhoneLine` is the icon the device rows in Call Rules already use for a desk
   phone, so the two places now show the same object. Two hand-drawn attempts
   before this read as a computer monitor and then as a printer. */
const PhoneIcon = ({ className }: { className: string }) => <PhoneLine className={className} />;

/* Twelve hex digits, with or without separators, is what every phone prints
   on its label; anything else is refused here before the server sees it. */
const MAC_PATTERN = /^([0-9a-f]{2}[:-]?){5}[0-9a-f]{2}$/i;

const VENDOR_LABEL: Record<string, string> = VENDOR_NAME;

/* The add form. Small on purpose: MAC, make and model are all a phone needs
   to be given its settings; the label is optional. Everything else - the
   owner, the SIP login, the passwords - the server decides from the session. */
const AddMyPhone = ({ onDone }: { onDone: () => void }) => {
  const queryClient = useQueryClient();
  const [mac, setMac] = useState('');
  const [vendor, setVendor] = useState('');
  const [model, setModel] = useState('');
  const [label, setLabel] = useState('');
  const [problem, setProblem] = useState('');

  const catalogue = useQuery({ queryKey: ['desk-phone-catalogue'], queryFn: deskPhoneCatalogue, staleTime: 10 * 60 * 1000 });
  const vendors = catalogue.data?.vendors ?? [];
  const models = vendor ? (catalogue.data?.models as Record<string, string[]> | undefined)?.[vendor] ?? [] : [];

  useEffect(() => {
    if (!vendor && vendors.length) setVendor(vendors[0]);
  }, [vendor, vendors]);
  useEffect(() => {
    if (models.length && !models.includes(model)) setModel(models[0]);
  }, [models, model]);

  const { mutate, isPending } = useMutation({
    mutationFn: addMyDeskPhone,
    onSuccess: (device) => {
      handleAlert({ text: `${device?.label || device?.model || 'Your phone'} added. Plug it in and it will pick up its settings.`, type: 'success' });
      queryClient.invalidateQueries({ queryKey: MY_DESK_PHONES_RULE_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: MY_DESK_PHONES_QUERY_KEY });
      onDone();
    },
    onError: (error: any) => {
      const firstProblem = error?.response?.data?.data?.problems?.[0]?.message;
      setProblem(typeof firstProblem === 'string' ? firstProblem : describeError(error, 'Could not add the phone.'));
    },
  });

  const submit = () => {
    const cleanMac = mac.trim();
    if (!MAC_PATTERN.test(cleanMac)) {
      setProblem('Enter the 12-character MAC address printed on the phone, for example 00:15:65:AB:CD:EF.');
      return;
    }
    if (!vendor || !model) {
      setProblem('Choose the make and model.');
      return;
    }
    setProblem('');
    mutate({ mac_address: cleanMac, vendor, model, label: label.trim() || undefined });
  };

  return (
    <div className="mt-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
      <p className="text-sm font-semibold text-gray-900">Add a desk phone</p>
      <p className="text-xs text-gray-500">
        It will be yours and ring with your calls. The MAC address is on the label on the back of the phone.
      </p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs text-gray-700">
          MAC address
          <input
            className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
            value={mac}
            placeholder="00:15:65:AB:CD:EF"
            onChange={(event) => setMac(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-gray-700">
          Name (optional)
          <input
            className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
            value={label}
            placeholder="My desk"
            onChange={(event) => setLabel(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-gray-700">
          Make
          <select
            className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
            value={vendor}
            onChange={(event) => setVendor(event.target.value)}
          >
            {vendors.map((v) => (
              <option key={v} value={v}>
                {VENDOR_LABEL[v] ?? v}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-gray-700">
          Model
          <select
            className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
            value={model}
            onChange={(event) => setModel(event.target.value)}
          >
            {models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
      </div>
      {problem ? (
        <p className="mt-2 text-xs font-semibold text-red-600" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn" disabled={isPending || catalogue.isLoading} onClick={submit}>
          {isPending ? 'Adding…' : 'Add phone'}
        </button>
        <button type="button" className="btn ghost" disabled={isPending} onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  );
};

/* Desk phones are not an agent's to manage. These are the roles that administer
   the company - an agent or a plain user never sees this card, whatever the
   company's self-setup switch says, and whether or not a handset is already
   assigned to them.
   Say it plainly: this is a CLEANER SCREEN, NOT A PERMISSION. Hiding a card in
   a browser stops nobody - the request can still be made by hand. The only real
   gate is the server, which refuses to add a phone when the company switch is
   off. If agents must be genuinely barred from desk phones, that rule has to be
   written on the server as well, and that is backend work. */
const DESK_PHONE_ROLES = ['ADMIN', 'MANAGER', 'SUB-ADMIN', 'SUPERVISOR'];

const MyDeskPhones = ({ isAdmin, role }: { isAdmin: boolean; role?: string }) => {
  const [details, setDetails] = useState<DeskPhone | null>(null);
  const [adding, setAdding] = useState(false);
  const { data, isLoading, error } = useQuery({
    queryKey: MY_DESK_PHONES_RULE_QUERY_KEY,
    queryFn: listMyDeskPhonesWithRule,
    retry: false,
    staleTime: 60 * 1000,
  });

  if (data?.kind === 'absent') return null;
  const phones = data?.kind === 'ok' ? data.value.phones : [];
  const canAdd = data?.kind === 'ok' && data.value.selfSetupAllowed;

  /* Agents and plain users: gone entirely, by role. Everyone else: only if there
     is something here they can actually do - a handset of their own, permission
     to set one up, or the admin rights to manage them. It used to tell a person
     with none of those "Add one under Company > Desk phones", naming a screen
     they cannot open.
     Nothing is drawn until the answer is in, so the card cannot appear and then
     vanish. On an error only an admin is told - they are the one who can act
     on it. */
  const mayManageDeskPhones = DESK_PHONE_ROLES.includes(String(role || '').toUpperCase());
  if (!mayManageDeskPhones) return null;
  if (isLoading) return null;
  if (error) return isAdmin ? renderError() : null;
  if (!isAdmin && !canAdd && !phones.length) return null;

  function renderError() {
    return (
      <section className="min-w-0 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
        <p
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700"
          role="alert"
        >
          {describeError(error, 'Could not load your desk phones.')}
        </p>
      </section>
    );
  }

  return (
    <section className="min-w-0 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
      {/* The dividing line only when something sits below it. */}
      <div
        className={`flex flex-wrap items-start justify-between gap-3 px-4 py-3.5 ${
          phones.length || adding ? 'border-b border-gray-100' : ''
        }`}
      >
        <div className="flex min-w-0 items-start gap-3">
          <span
            aria-hidden="true"
            className="mt-0.5 flex size-8 flex-none items-center justify-center rounded-lg bg-blue-50 text-blue-600"
          >
            <PhoneIcon className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-900">Desk phones</p>
            <p className="mt-0.5 text-xs leading-relaxed text-gray-500">
              Physical handsets assigned to you. They ring at the same time as the app.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {canAdd && !adding ? (
            <button type="button" className="btn" onClick={() => setAdding(true)}>
              Add a desk phone
            </button>
          ) : null}
          {isAdmin ? (
            <Link to="/admin-settings/desk-phones" className="btn ghost">
              Manage desk phones
            </Link>
          ) : null}
        </div>
      </div>
      {/* No empty-state row. "No handset assigned to you. Assign one under
          Company > Desk phones." sat directly under a header that already says
          "Desk phones - physical handsets assigned to you", with the same icon
          again and a "Manage desk phones" button beside it: the same sentence
          three ways in two centimetres. With nothing assigned the card is now
          just its header, and the body appears when there is something real in
          it - a handset, or the add form.
          Loading and failure are settled before the card is drawn at all, so
          neither needs a state in here either. */}
      <div className={phones.length || adding ? 'px-4 py-3 text-sm' : 'hidden'}>
        {adding ? <AddMyPhone onDone={() => setAdding(false)} /> : null}
        {phones.length ? (
          <ul className="flex flex-col divide-y divide-gray-100">
            {phones.map((phone) => (
              <li
                key={phone.uuid}
                className="-mx-2 flex flex-wrap items-center justify-between gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-gray-50"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-medium text-gray-900">
                      {phone.label || phone.model}
                    </span>
                    <span
                      className={`inline-flex flex-none items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                        STATE_TONE[phone.state] ?? 'bg-gray-100 text-gray-600 ring-gray-200'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`size-1.5 rounded-full ${STATE_DOT[phone.state] ?? 'bg-gray-400'}`}
                      />
                      {STATE_LABEL[phone.state] ?? phone.state}
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-gray-500">
                    <span>
                      {VENDOR_NAME[phone.vendor] ?? phone.vendor} {phone.model}
                    </span>
                    <span aria-hidden="true" className="text-gray-300">
                      ·
                    </span>
                    <span className="font-mono tracking-tight">{phone.mac_display}</span>
                  </div>
                </div>
                <button type="button" className="btn ghost" onClick={() => setDetails(phone)}>
                  Details
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <CredentialsDialog device={details} onClose={() => setDetails(null)} own />
    </section>
  );
};

export default MyDeskPhones;
