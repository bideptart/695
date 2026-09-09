/* The signed-in person's own desk phones, on My Phone.
 *
 * The reference products give each person a "your devices" list where the
 * desk phone an admin added for them shows up, with its details. This is that
 * list. Adding a phone from here is an admin's job for now: the company-level
 * "people may add their own desk phone" switch is recorded on the company
 * page but the server still asks for an administrator, so this card does not
 * offer an Add button it cannot honour. */

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import CredentialsDialog from '@/pages/admin-settings/people/desk-phones/credentials-dialog';
import {
  describeError,
  listMyDeskPhones,
  MY_DESK_PHONES_QUERY_KEY,
  type DeskPhone,
} from '@/pages/admin-settings/people/desk-phones/desk-phones-api';

const VENDOR_NAME: Record<string, string> = { yealink: 'Yealink', poly: 'Poly', 'poly-obi': 'Poly OBi', cisco: 'Cisco', grandstream: 'Grandstream' };

const STATE_LABEL: Record<string, string> = {
  unassigned: 'Not set up',
  ready: 'Ready to register',
  registered: 'Registered',
  offline: 'Offline',
};

const MyDeskPhones = ({ isAdmin }: { isAdmin: boolean }) => {
  const [details, setDetails] = useState<DeskPhone | null>(null);
  const { data, isLoading, error } = useQuery({
    queryKey: MY_DESK_PHONES_QUERY_KEY,
    queryFn: listMyDeskPhones,
    retry: false,
    staleTime: 60 * 1000,
  });

  if (data?.kind === 'absent') return null;
  const phones = data?.kind === 'ok' ? data.phones : [];

  return (
    <section className="rounded-xl border border-gray-200 bg-white">
      <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-4 py-3">
        <div>
          <p className="text-sm font-semibold text-gray-900">Your desk phones</p>
          <p className="text-xs text-gray-500">
            Handsets set up for you. They ring with your calls alongside the app.
          </p>
        </div>
        {isAdmin ? (
          <Link to="/admin-settings/desk-phones" className="btn">
            Manage desk phones
          </Link>
        ) : null}
      </div>
      <div className="px-4 py-3 text-sm">
        {isLoading ? <p className="text-gray-500">Loading…</p> : null}
        {error ? (
          <p className="text-red-700" role="alert">
            {describeError(error, 'Could not load your desk phones.')}
          </p>
        ) : null}
        {!isLoading && !error && !phones.length ? (
          <p className="text-gray-500">
            No desk phone yet. {isAdmin ? 'Add one under Company › Desk phones.' : 'Ask an administrator to add one for you.'}
          </p>
        ) : null}
        {phones.length ? (
          <ul className="flex flex-col divide-y divide-gray-100">
            {phones.map((phone) => (
              <li key={phone.uuid} className="flex items-center justify-between gap-3 py-2">
                <div>
                  <div className="font-medium text-gray-900">{phone.label || phone.model}</div>
                  <div className="text-xs text-gray-500">
                    {VENDOR_NAME[phone.vendor] ?? phone.vendor} {phone.model} · {phone.mac_display} ·{' '}
                    {STATE_LABEL[phone.state] ?? phone.state}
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
