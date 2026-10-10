import { Plus, SearchLine } from '@/assets/icons';
import { isFaxLine } from '@/lib/number-labels';
import { Icon } from '@/assets/icons/icon';
import Loader from '@/components/custom/loader';
import NumberWithFlag from '@/components/custom/number-with-flag';
import { invalidateNumberLists } from '@/lib/number-list-cache';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { handleAlert } from '@/lib/utils';
import { allNumbersList, assignNumberUser, removeForwarding } from '@/services/api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FC, useEffect, useMemo, useState } from 'react';
import AlertConfirm from '@/components/custom/alert-confirm';
import { fetchAllPages } from '@/lib/fetch-all-pages';
import { formatDid } from './number-helpers';

/* Rows drawn at a time; the rest come with "Show more". */
const PAGE_SIZE = 25;
import InlineAddNumberDrawer, {
  useCanBuyNumbers,
} from '@/pages/admin-settings/numbers/all-numbers/add-number-new/inline-add-number-drawer';
import { invalidateGlobalUsersDirectory } from '@/lib/invalidate-global-users-directory';

interface AssignCallerIdModalProps {
  open: boolean;
  onClose: () => void;
  userData: any;
  /* No longer used (16 Sep 2026). It opened the old country / state / area
     code picker, which reserves a number before ordering it - the carrier
     refuses a number reserved that way. Every screen now gets the in-place
     Add Number drawer below. Kept so existing callers still compile. */
  onOpenMultipleAssignModal?: (users: any[]) => void;
}

const AssignCallerIdModal: FC<AssignCallerIdModalProps> = ({ open, onClose, userData }) => {
  const queryClient = useQueryClient();
  /* "Add Additional Number" buys a number in place. It used to navigate to
     /admin-settings/numbers/all?openAddNumber=1, which left the person's page
     altogether - from Directory > People it landed back on People with no
     number list, and for a trial company the query was ignored anyway. The
     buy drawer opens here instead (inline-add-number-drawer.tsx); the Assign
     list is hidden while it is up (a modal dialog would trap the drawer's
     clicks) and comes back with the new number in it. */
  const [buyOpen, setBuyOpen] = useState(false);
  const canBuyNumbers = useCanBuyNumbers();
  const [search, setSearch] = useState('');
  const [removingForwardingUuid, setRemovingForwardingUuid] = useState('');
  /* Removing forwarding can unroute a main line, so it is asked first. */
  const [confirmRemove, setConfirmRemove] = useState<{ uuid: string; number: string } | null>(null);
  const [shown, setShown] = useState(PAGE_SIZE);
  const [reassignData, setReassignData] = useState<{
    open: boolean;
    didNumber: string;
    assignedTo: string;
  }>({
    open: false,
    didNumber: '',
    assignedTo: '',
  });

  /* Every page: one request for 9,999,999 rows was cut to 200 by the request layer. */
  const { data: dataGetAllNumbers = [], isLoading: isLoadingGetAllNumbers } = useQuery({
    queryKey: ['numbers-list-modal', 'all-pages'],
    queryFn: () => fetchAllPages(allNumbersList, {}),
    /* Fax lines are left out: this modal gives somebody a number to make and
       take calls on, through the number-assign that writes call handling onto
       it. A fax line takes no calls, and the server refuses that call for one. */
    select: (rows: any[]) => ((rows || []) as unknown[]).filter((row) => !isFaxLine(row)),
    enabled: open,
  });

  const { mutate: mutateAssignNumber, isPending: isPendingAssignNumber } = useMutation({
    mutationFn: assignNumberUser,
    onSuccess: ({ data }: any) => {
      queryClient.invalidateQueries({ queryKey: ['fetchUsersList'] });
      invalidateGlobalUsersDirectory(queryClient);
      queryClient.invalidateQueries({ queryKey: ['numbers-list-modal'] });
      handleAlert({
        text: data?.data?.message || 'Number assigned successfully',
        type: 'success',
      });
      setSearch('');
      setReassignData({
        open: false,
        didNumber: '',
        assignedTo: '',
      });
      onClose();
    },
  });

  const { mutate: mutateRemoveForwarding, isPending: isPendingRemoveForwarding } = useMutation({
    mutationFn: removeForwarding,
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['numbers-list-modal'] });
      invalidateNumberLists(queryClient);
      handleAlert({
        text: data?.data?.data?.message || 'Forwarding Removed Successfully.',
        type: 'success',
      });
    },
    onSettled: () => {
      setRemovingForwardingUuid('');
    },
  });

  const targetUserUuid = userData?.user_uuid || userData?.uuid;
  const fullName =
    `${userData?.first_name || ''}${userData?.last_name ? ` ${userData?.last_name}` : ''}`.trim() ||
    'this person';

  /* Search by number (any formatting), by the number's name, or by who has it. */
  const filteredNumbers = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return dataGetAllNumbers;
    const digits = keyword.replace(/\D/g, '');

    return dataGetAllNumbers?.filter((item: any) => {
      const assignedName = `${item?.User?.first_name || ''} ${item?.User?.last_name || ''}`
        .trim()
        .toLowerCase();

      return (
        (digits.length > 0 && String(item?.did_number || '').replace(/\D/g, '').includes(digits)) ||
        String(item?.did_name || '')
          .toLowerCase()
          .includes(keyword) ||
        assignedName.includes(keyword)
      );
    });
  }, [dataGetAllNumbers, search]);
  useEffect(() => setShown(PAGE_SIZE), [search, open]);
  const visibleNumbers = (filteredNumbers || []).slice(0, shown);

  const handleAssignNumber = (didNumber: string, type?: 're-assign') => {
    if (!didNumber || !targetUserUuid) return;

    mutateAssignNumber({
      user_uuid: targetUserUuid,
      did_number: didNumber,
      ...(type ? { type } : {}),
    });
  };

  const handleRemoveForwarding = (uuid?: string) => {
    if (!uuid) return;

    setRemovingForwardingUuid(uuid);
    mutateRemoveForwarding({ uuid });
  };

  return (
    <>
      <Dialog
        open={open && !buyOpen}
        onOpenChange={(val) => {
          if (!val) {
            setSearch('');
            setReassignData({
              open: false,
              didNumber: '',
              assignedTo: '',
            });
            onClose();
          }
        }}
      >
        <DialogContent className="w-[680px] p-0 gap-0" showCloseButton={false}>
          <div className="p-5 border-b border-gray-200 flex items-start justify-between gap-4">
            <div className="flex flex-col gap-0.5">
              {/* It changes who owns a number and where it rings, not only the caller ID. */}
              <h4 className="text-gray-900 font-semibold text-xl">Give a number</h4>
              <p className="text-sm text-gray-500">
                The number you pick rings <span className="text-primary font-semibold">{fullName}</span> and
                becomes their caller ID.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setReassignData({
                  open: false,
                  didNumber: '',
                  assignedTo: '',
                });
                onClose();
              }}
              className="text-gray-500 hover:text-gray-900 cursor-pointer"
            >
              <Icon name="XIcon" className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 flex flex-col gap-4">
            <Input
              placeholder="Search by number, name or person"
              aria-label="Search numbers"
              className="pl-10"
              IconPosition="left-0 pl-3 inset-y-0"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              Icon={<SearchLine className="text-gray-500" />}
            />

            <div className="flex flex-col gap-3 max-h-[calc(100vh_-_23rem)] overflow-y-auto pr-1 min-h-[240px]">
              {isLoadingGetAllNumbers ? (
                <div className="w-full h-full min-h-[200px] flex items-center justify-center">
                  <Loader variant="blue" />
                </div>
              ) : filteredNumbers?.length > 0 ? (
                visibleNumbers.map((item: any) => {
                  const assignedName =
                    `${item?.User?.first_name || ''}${item?.User?.last_name ? ` ${item?.User?.last_name}` : ''}`.trim();
                  const isAssigned = Boolean(item?.user_uuid || assignedName);
                  const isForwarded = Boolean(item?.forward_call_actions);
                  const isRemovingThisForwarding =
                    isPendingRemoveForwarding && removingForwardingUuid === item?.uuid;

                  return (
                    <div
                      key={item?.uuid || item?.did_number}
                      className="w-full border border-gray-200 rounded-2xl px-4 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex flex-col gap-1">
                        <NumberWithFlag number={item?.did_number} />
                        {isAssigned ? (
                          <p className="text-xs font-medium flex items-center gap-1 text-gray-500">
                            <span className="w-1.5 h-1.5 rounded-full bg-gray-400 inline-block" />
                            Assigned to
                            {assignedName ? (
                              <span className="text-gray-700">{assignedName}</span>
                            ) : (
                              <span className="text-gray-700">someone else</span>
                            )}
                          </p>
                        ) : isForwarded ? (
                          <p className="text-primary text-xs font-medium flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-primary inline-block" />
                            Forwarded
                          </p>
                        ) : (
                          <p className="text-green-600 text-xs font-medium flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-green-500 inline-block" />
                            {item?.type === 'F' ? 'Free' : 'Paid'}
                          </p>
                        )}
                      </div>

                      {isAssigned ? (
                        <Button
                          size="sm"
                          variant="destructiveOutline"
                          className="min-w-[110px]"
                          disabled={isPendingAssignNumber}
                          onClick={() => {
                            setReassignData({
                              open: true,
                              didNumber: item?.did_number || '',
                              assignedTo: assignedName || 'someone else',
                            });
                          }}
                        >
                          <Icon name="Refresh" className="w-4 h-4" />
                          Re-assign
                        </Button>
                      ) : isForwarded ? (
                        <Button
                          size="sm"
                          variant="destructiveOutline"
                          className="min-w-[150px] shrink-0"
                          disabled={isPendingAssignNumber || isPendingRemoveForwarding}
                          onClick={() =>
                            setConfirmRemove({ uuid: item?.uuid, number: item?.did_number || '' })
                          }
                        >
                          {isRemovingThisForwarding ? (
                            <Loader variant="blue" />
                          ) : (
                            <>
                              <Icon name="CallCancelLine" className="w-4 h-4" />
                              Remove Forwarding
                            </>
                          )}
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          className="min-w-[110px]"
                          disabled={isPendingAssignNumber || isPendingRemoveForwarding}
                          onClick={() => handleAssignNumber(item?.did_number)}
                        >
                          <Icon name="AssignNumberLine" className="w-4 h-4" />
                          Assign
                        </Button>
                      )}
                    </div>
                  );
                })
              ) : (
                <div className="w-full h-full min-h-[200px] flex items-center justify-center text-sm text-gray-500">
                  No numbers found.
                </div>
              )}
              {!isLoadingGetAllNumbers && filteredNumbers?.length > shown ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="self-center"
                  onClick={() => setShown((current) => current + PAGE_SIZE)}
                >
                  Show more ({filteredNumbers.length - shown} left)
                </Button>
              ) : null}
            </div>
          </div>
          <div className="flex items-center justify-between border-t border-gray-200 px-4 py-3">
            <Button
              type="button"
              variant="outline"
              className="rounded-xl"
              onClick={() => {
                setSearch('');
                setReassignData({
                  open: false,
                  didNumber: '',
                  assignedTo: '',
                });
                if (!canBuyNumbers()) return;
                setBuyOpen(true);
              }}
            >
              <Plus className="w-3 h-3" />
              Add Additional Number
            </Button>
            <Button
              type="button"
              variant="transparent"
              className="text-gray-700"
              onClick={() => {
                setSearch('');
                setReassignData({
                  open: false,
                  didNumber: '',
                  assignedTo: '',
                });
                onClose();
              }}
            >
              Done
            </Button>
          </div>
        </DialogContent>

        <Dialog
          open={reassignData.open}
          onOpenChange={(val) =>
            setReassignData((prev) => ({
              ...prev,
              open: val,
            }))
          }
        >
          <DialogContent className="w-[460px] max-w-[calc(100%-2rem)] p-6" showCloseButton={false}>
            <div className="flex flex-col items-center text-center gap-4">
              <div className="w-16 h-16 rounded-full bg-red-50 flex items-center justify-center text-red-500">
                <Icon name="AlertIcon" className="w-8 h-8" />
              </div>

              <h5 className="text-gray-900 text-[34px] leading-none font-semibold">
                Re-assign this number?
              </h5>

              <p className="text-gray-500 text-sm leading-6">
                The number{' '}
                <span className="text-gray-800 font-semibold">{reassignData.didNumber}</span> is
                currently assigned to{' '}
                <span className="text-primary font-semibold">{reassignData.assignedTo}</span>.{' '}
                Re-assigning it will remove it from them and assign it to{' '}
                <span className="text-green-600 font-semibold">{fullName}</span>. Proceed?
              </p>

              <div className="w-full flex items-center gap-3 pt-1">
                <Button
                  type="button"
                  variant="secondary"
                  className="flex-1 min-w-0"
                  onClick={() =>
                    setReassignData({
                      open: false,
                      didNumber: '',
                      assignedTo: '',
                    })
                  }
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  className="flex-1 min-w-0"
                  disabled={isPendingAssignNumber}
                  onClick={() => {
                    handleAssignNumber(reassignData.didNumber, 're-assign');
                    setReassignData({
                      open: false,
                      didNumber: '',
                      assignedTo: '',
                    });
                  }}
                >
                  {isPendingAssignNumber ? <Loader variant="blue" /> : 'Yes, Re-assign'}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </Dialog>
      <AlertConfirm
        open={Boolean(confirmRemove)}
        setOpen={(value) => {
          if (!value) setConfirmRemove(null);
        }}
        headerText="Remove forwarding?"
        descriptionTextComp={
          <div className="text-md">
            Calls to {formatDid(confirmRemove?.number)} will stop going where they go now. If this is a main
            line or menu number, callers will no longer reach it.
          </div>
        }
        closeBtnText="Keep forwarding"
        confirmBtnText="Remove forwarding"
        onConfirm={() => {
          const uuid = confirmRemove?.uuid;
          setConfirmRemove(null);
          handleRemoveForwarding(uuid);
        }}
        onCancel={() => setConfirmRemove(null)}
        onClose={() => setConfirmRemove(null)}
      />
      <InlineAddNumberDrawer
        open={open && buyOpen}
        title={`Add a number for ${fullName}`}
        refreshKeys={[['numbers-list-modal']]}
        onClose={() => setBuyOpen(false)}
      />
    </>
  );
};

export default AssignCallerIdModal;
