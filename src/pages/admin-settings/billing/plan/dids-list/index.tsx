import { formatDate } from '@/lib/utils';
import TableManager from '@/components/custom/table-manager';
import { allNumbersList } from '@/services/api';
import NumberWithFlag from '@/components/custom/number-with-flag';
import { UNAVAILABLE, knownNumber } from '@/lib/billing-money';
import { isFaxLine } from '@/lib/number-labels';

// const DID_TYPE_MAP = {
//   L: 'LOCAL_DID',
//   M: 'MOBILE_DID',
//   T: 'TOLLFREE_DID',
// } as const;

const DIDList = () => {
  const columnsDIDFree = [
    {
      header: 'DID Number',
      accessorKey: 'did_number',
      cell: ({ row }: any) => <NumberWithFlag number={row?.original?.did_number} />,
    },
    // {
    //   header: 'Site',
    //   accessorKey: 'Site',
    //   cell: ({ row }: any) => <span>{row?.original?.Site?.name || '---'}</span>,
    // },
    {
      header: 'Duration',
      accessorKey: 'buy_date',
      cell: ({ row: { original: data = {} } = {} }: any) => {
        return `${formatDate(data?.buy_date)} - ${formatDate(data?.renewal_date)}`;
      },
    },

    {
      header: 'DID Cost ($)',
      accessorKey: 'monthly_cost',
      cell: ({ row }: any) => {
        const { monthly_cost } = row.original ?? {};

        /* A fax line's own cost is 0 on purpose: its fax licence carries the
           charge (docs/FAX-LICENCE-MODEL.md, "One charge, not two"). Printed as
           "0.00 Free" it told somebody a number they pay a licence for costs
           nothing, so it says where the charge is instead. */
        if (isFaxLine(row.original)) {
          return (
            <div className="flex items-center gap-2" data-testid="did-cost-fax">
              <span className="font-medium">Billed with its fax licence</span>
              <span className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider rounded-full border bg-[var(--color-ucass-active)]/10 text-[var(--color-ucass-active)] border-[var(--color-ucass-active)]/20">
                Fax
              </span>
            </div>
          );
        }

        /* Read before converting. `Number(null)` is 0, and a cost of zero here
           is not a blank — it puts a green "Free" badge on a number the customer
           is being charged for. A cost we were not sent says so instead. */
        const parsedCost = knownNumber(monthly_cost);
        const isValidCost = parsedCost !== null;
        const costValue = isValidCost ? parsedCost.toFixed(2) : UNAVAILABLE;
        const isFree = parsedCost === 0;

        return (
          <div className="flex items-center gap-2">
            <span className="font-medium">{costValue}</span>
            <span
              className={`px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider rounded-full border ${
                isFree
                  ? 'bg-emerald-50 text-emerald-600 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20'
                  : 'bg-[var(--color-ucass-active)]/10 text-[var(--color-ucass-active)] border-[var(--color-ucass-active)]/20'
              }`}
            >
              {isFree ? 'Free' : isValidCost ? 'Paid' : 'Unknown'}
            </span>
          </div>
        );
      },
    },
    // {
    //   header: 'Monthly Cost ',
    //   accessorKey: 'monthly_cost',
    // },
  ];

  return (
    <div className="h-full w-full flex flex-col gap-2">
      <TableManager
        {...{
          emptyTablePlaceholder: 'No numbers on this plan',
          descriptionEmptyTable: 'Numbers you buy will be listed here with what each one costs.',
          fetcherKey: 'freeDID',
          fetcherFn: allNumbersList,
          columns: columnsDIDFree,
          isHeightSet: false,
          customClass: 'h-full',
        }}
      />
    </div>
  );
};

export default DIDList;
