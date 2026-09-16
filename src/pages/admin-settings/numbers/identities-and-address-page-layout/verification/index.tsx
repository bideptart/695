import TableManager from '@/components/custom/table-manager';
import NumberWithFlag from '@/components/custom/number-with-flag';
import { getVerificationList } from '@/services/api';

/**
 * Numbers ▸ Identities & addresses ▸ Verifications.
 *
 * A registration is the carrier's record that a given number is served against a
 * verified identity and service address. Some countries will not carry calls on a
 * number without one, so this is the screen that answers "is this number allowed
 * to take calls yet".
 *
 * Every column here used to name a field the table does not have. `did_address_
 * verifications` holds uuid, company_uuid, user_uuid, did_id, did_number,
 * identity_id, identity_address_id, address_verification_id,
 * address_verification_data and the timestamps — and the screen asked for
 * `country`, `awaiting_registration` and `expires_at`, none of which exist. The
 * first column was headed "DID Number" and rendered the address's country and
 * state. Two action buttons sat beside every row: View opened nothing, and
 * Delete called a mutation with no `mutationFn` behind a handler that returned
 * before reaching it. Nothing here had ever run, because the table has never held
 * a row on production.
 *
 * So this is rebuilt against the shape the endpoint actually returns, and it
 * claims nothing it cannot show. The carrier's own payload is kept in
 * `address_verification_data` as free-form JSON; a status is read out of it when
 * one is recognisably there and otherwise the row says it has been submitted,
 * rather than inventing a state. The actions are gone until there is an endpoint
 * behind them — a button that does nothing is worse than no button, because it
 * teaches an admin that the screen is broken and leaves them unsure what else is.
 */

/* The carrier's payload, parsed defensively: it is longtext holding whatever the
   provider returned, arrives as a string or already-parsed object depending on
   the caller, and one malformed row must not blank the table. */
const parseCarrierData = (raw: unknown): any => {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
};

/* Provider payloads name this field a few different ways and there is no live row
   to settle which we get, so several are tried and none is guessed at. */
const STATUS_KEYS = ['status', 'state', 'verification_status', 'approval_status'];

const READABLE: Record<string, { label: string; tone: string }> = {
  approved: { label: 'Approved', tone: 'bg-green-100 text-green-800' },
  verified: { label: 'Approved', tone: 'bg-green-100 text-green-800' },
  completed: { label: 'Approved', tone: 'bg-green-100 text-green-800' },
  pending: { label: 'With the carrier', tone: 'bg-amber-100 text-amber-800' },
  processing: { label: 'With the carrier', tone: 'bg-amber-100 text-amber-800' },
  in_progress: { label: 'With the carrier', tone: 'bg-amber-100 text-amber-800' },
  rejected: { label: 'Rejected', tone: 'bg-red-100 text-red-700' },
  declined: { label: 'Rejected', tone: 'bg-red-100 text-red-700' },
  failed: { label: 'Rejected', tone: 'bg-red-100 text-red-700' },
};

const statusOf = (row: any): { label: string; tone: string } => {
  const data = parseCarrierData(row?.address_verification_data);
  for (const key of STATUS_KEYS) {
    const value = String(data?.[key] ?? '')
      .trim()
      .toLowerCase();
    if (value && READABLE[value]) return READABLE[value];
    /* A status we do not have a word for is shown as the carrier wrote it rather
       than flattened into "Unknown" — the raw value is at least actionable. */
    if (value) return { label: value.replace(/_/g, ' '), tone: 'bg-gray-100 text-gray-800' };
  }
  return { label: 'Submitted', tone: 'bg-gray-100 text-gray-800' };
};

const dateOf = (value: unknown): string => {
  if (!value) return '--';
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? '--' : parsed.toLocaleDateString();
};

const Verification = ({ search }: { search: string }) => {
  const columns = [
    {
      header: 'Number',
      accessorKey: 'did_number',
      cell: ({ row }: any) => {
        const number = row?.original?.did_number;
        return number ? (
          <NumberWithFlag number={number} />
        ) : (
          <span className="text-gray-500">--</span>
        );
      },
    },
    {
      header: 'Registered to',
      accessorKey: 'identity',
      cell: ({ row }: any) => {
        const data = row?.original || {};
        const name = String(data?.identity || '').trim();
        if (!name) return <span className="text-gray-500">--</span>;
        const kind = String(data?.type || '').trim();
        return (
          <div className="flex flex-col">
            <span>{name}</span>
            {kind ? <small className="text-gray-500 capitalize">{kind}</small> : null}
          </div>
        );
      },
    },
    {
      header: 'Service address',
      accessorKey: 'identity_address',
      cell: ({ row }: any) => {
        const address = String(row?.original?.identity_address || '').trim();
        return address || <span className="text-gray-500">--</span>;
      },
    },
    {
      header: 'Status',
      accessorKey: 'address_verification_data',
      cell: ({ row }: any) => {
        const { label, tone } = statusOf(row?.original);
        return (
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${tone}`}
          >
            {label}
          </span>
        );
      },
    },
    {
      header: 'Submitted',
      accessorKey: 'created_at',
      cell: ({ row }: any) => dateOf(row?.original?.created_at),
    },
    {
      /* The carrier's own reference. It is the only thing that identifies this
         registration when someone has to raise it with the provider, which is
         the single most likely reason an admin opens this screen at all. */
      header: 'Carrier reference',
      accessorKey: 'address_verification_id',
      cell: ({ row }: any) => {
        const reference = String(row?.original?.address_verification_id || '').trim();
        return reference ? (
          <span className="font-mono text-xs">{reference}</span>
        ) : (
          <span className="text-gray-500">--</span>
        );
      },
    },
  ];

  return (
    <div>
      <div className="w-full p-3 flex flex-col gap-2">
        <TableManager
          {...{
            columns,
            search,
            fetcherKey: 'getVerificationList',
            fetcherFn: getVerificationList,
            emptyTablePlaceholder: 'No registrations yet',
            descriptionEmptyTable:
              'Some countries will not carry calls on a number until it is registered against a verified identity and service address. Those registrations are created while buying a number that needs one, and appear here. Numbers that need no registration never appear on this screen.',
          }}
        />
      </div>
    </div>
  );
};

export default Verification;
