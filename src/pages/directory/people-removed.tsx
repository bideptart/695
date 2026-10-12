import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { listDeletedMembers, restoreMember } from '@/services/api';
import { handleAlert } from '@/lib/utils';
import { invalidateGlobalUsersDirectory } from '@/lib/invalidate-global-users-directory';
import AlertConfirm from '@/components/custom/alert-confirm';
import CustomAvatar from '@/components/custom/custom-avatar';
import { Ic } from '@/components/mcm/icons';
import { Button } from '@/components/ui/button';
import { roleDisplayName } from '@/pages/admin-settings/roles/role-names';
import {
  ACCEPT_OFFER_BODY,
  decideRestoreRefusal,
  type RestoreOffer,
} from '@/lib/restore-offer';
import { EmptyRow } from './page-shell';

/**
 * Directory ▸ People ▸ Removed — people removed in the last 72 hours.
 *
 * Removing a person is a soft delete: the record stays, and for 72 hours an
 * administrator can bring it back with one click. After that the e-mail and
 * phone are freed and the person has to be added again from scratch. This
 * tab is the only place that window is visible.
 *
 * Restore puts the person back with their extension, e-mail and role, and
 * gives them a licence. It does NOT put back any call routing that pointed
 * at them (a number that forwarded to them, a menu key, a queue seat) — that
 * was removed from other people's records when they were removed, and there
 * is no copy of it. The reply says so, and so does the confirm dialog.
 *
 * Reads `POST /api/user/list-deleted`, restores with `POST /api/user/restore/:uuid`.
 * Both are administrators-only on the server; `canRestore` only hides the
 * button from people the server would refuse anyway.
 */

export type RemovedPerson = {
  uuid: string;
  name: string;
  email: string;
  extension: string;
  roleLabel: string;
  removedAt: Date | null;
  restoreUntil: Date | null;
  raw: any;
};

const toRow = (row: any): RemovedPerson => {
  const name = `${row?.first_name || ''} ${row?.last_name || ''}`.trim() || 'Unknown';
  const role = row?.role || '';
  return {
    uuid: String(row?.uuid || ''),
    name,
    email: row?.email || '',
    extension: String(row?.extension || ''),
    roleLabel: role ? roleDisplayName(role) : '—',
    removedAt: row?.deleted_at ? new Date(row.deleted_at) : null,
    restoreUntil: row?.restore_until ? new Date(row.restore_until) : null,
    raw: row,
  };
};

/** "2 days 3 hours" / "40 minutes" / "less than a minute", from now to `until`. */
export const timeLeft = (until: Date | null, now: Date = new Date()): string => {
  if (!until) return '—';
  const ms = until.getTime() - now.getTime();
  if (ms <= 0) return 'expired';
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return 'less than a minute';
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return `${days} day${days === 1 ? '' : 's'}${hours ? ` ${hours} hour${hours === 1 ? '' : 's'}` : ''}`;
  if (hours > 0) return `${hours} hour${hours === 1 ? '' : 's'}${mins ? ` ${mins} min` : ''}`;
  return `${mins} min`;
};

const when = (date: Date | null) =>
  date ? date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';

/** `kit` is Admin › People's look (the owner's prototype, 9 Oct 2026):
    Person / Had role / Removed / Restore in the People kit's card. Directory ›
    People leaves it unset and keeps the table it always had. Data, actions
    and dialogs are the same in both. */
export type RemovedPeopleVariant = 'directory' | 'kit';

const RemovedPeople = ({
  canRestore,
  variant = 'directory',
}: {
  canRestore: boolean;
  variant?: RemovedPeopleVariant;
}) => {
  const queryClient = useQueryClient();
  const [restoring, setRestoring] = useState<RemovedPerson | null>(null);
  /* The server's offer of a different extension, when it has made one. The
     dialog it replaces is the ordinary confirm, so there is never a moment
     with two of them open. */
  const [offer, setOffer] = useState<RestoreOffer | null>(null);
  /* Which extension we have already put a button behind for this person. The
     loop guard in decideRestoreRefusal reads it: an offer that comes back
     naming the same number is shown as a message, never as another button. */
  const [offeredExtension, setOfferedExtension] = useState('');

  const { data, isLoading, isError } = useQuery({
    queryKey: ['directoryRemovedPeople', variant],
    /* The admin People screen ('kit') asks for the scope-filtered list. */
    queryFn: () => listDeletedMembers(variant === 'kit' ? { admin_view: true } : undefined),
    select: (res: any) => {
      const result = res?.data?.data?.result || {};
      const rows = Array.isArray(result?.rows) ? result.rows : [];
      return {
        rows: rows.map(toRow) as RemovedPerson[],
        windowHours: Number(result?.restore_window_hours) || 72,
      };
    },
    retry: false,
  });

  const rows = data?.rows || [];
  const windowHours = data?.windowHours || 72;

  const closeAll = () => {
    setRestoring(null);
    setOffer(null);
    setOfferedExtension('');
  };

  const { mutate: restore, isPending } = useMutation({
    mutationKey: ['restoreMember'],
    mutationFn: ({ uuid, accept }: { uuid: string; accept?: boolean }) =>
      restoreMember(uuid, accept ? { ...ACCEPT_OFFER_BODY } : undefined),
    onSuccess: ({ data: reply }: any) => {
      queryClient.invalidateQueries({ queryKey: ['directoryRemovedPeople'] });
      queryClient.invalidateQueries({ queryKey: ['directoryPeople'] });
      queryClient.invalidateQueries({ queryKey: ['directoryPersonStates'] });
      queryClient.invalidateQueries({ queryKey: ['fetchUsersList'] });
      invalidateGlobalUsersDirectory(queryClient);
      handleAlert({ text: reply?.data?.message || 'Person restored', type: 'success' });
      closeAll();
    },
    /* The API client toasts every failed request, which is the whole behaviour
       on an older server. What is added here is the ONE refusal that has an
       answer: the old extension is gone, and the server has offered another. */
    onError: (error: any) => {
      const decision = decideRestoreRefusal(error, offeredExtension);
      if (decision.kind === 'offer') {
        setOffer(decision);
        setOfferedExtension(decision.nextExtension);
        return;
      }
      if (decision.kind === 'message') {
        /* Said here rather than left to the client's own toast, because on the
           stale-offer path the sentence is this screen's, not the server's. */
        handleAlert({ text: decision.text, type: 'error' });
      }
      closeAll();
    },
  });

  /* The server refuses once the window has passed, so the button says so
     instead of offering it. Shared by both layouts. */
  const restoreButton = (row: RemovedPerson) => {
    const passed = Boolean(row.restoreUntil && row.restoreUntil.getTime() <= Date.now());
    return (
      <Button
        type="button"
        size="sm"
        variant="primary"
        disabled={passed}
        title={passed ? 'Restore window has passed' : `Restore ${row.name}`}
        aria-label={
          passed ? `Restore ${row.name}: restore window has passed` : `Restore ${row.name}`
        }
        onClick={() => setRestoring(row)}
      >
        <Ic n="refresh" size={12} />
        {passed ? 'Window passed' : 'Restore'}
      </Button>
    );
  };

  const intro = `People removed in the last ${windowHours} hours. Restore brings back their extension, e-mail and role. Call routing that pointed at them is not put back.`;

  const kitTable = (
    <>
      <p className="ppl-hint">{intro}</p>
      <div className="pk-card ppl-listcard">
        <div className="pk-tblwrap" data-people-scroll>
          <table className="pk-tbl ppl-tbl">
            <thead>
              <tr>
                <th>Person</th>
                <th>Had role</th>
                <th className="ppl-hide-sm">Removed</th>
                <th className="ppl-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={4} className="ppl-msg">
                    Loading removed people…
                  </td>
                </tr>
              ) : isError ? (
                <tr>
                  <td colSpan={4} className="ppl-msg">
                    Could not load removed people. Only an administrator can see this list.
                  </td>
                </tr>
              ) : rows.length ? (
                rows.map((row) => {
                  const sub = [row.extension ? `Ext ${row.extension}` : '', row.email]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <tr key={row.uuid}>
                      <td>
                        <div className="pk-who">
                          <span className="pk-av" aria-hidden="true">
                            {row.name
                              .split(/\s+/)
                              .filter(Boolean)
                              .slice(0, 2)
                              .map((part) => part[0]?.toUpperCase() || '')
                              .join('')}
                          </span>
                          <div className="ppl-whotext">
                            <b className="ppl-name">{row.name}</b>
                            {sub ? (
                              <span className="ppl-sub" title={sub}>
                                {sub}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="pk-tag">{row.roleLabel}</span>
                      </td>
                      <td className="ppl-hide-sm">
                        <span className="ppl-cell2">
                          <span>{when(row.removedAt)}</span>
                          <span
                            className="ppl-sub"
                            title={row.restoreUntil ? `Until ${when(row.restoreUntil)}` : undefined}
                          >
                            {timeLeft(row.restoreUntil) === 'expired'
                              ? 'Restore window has passed'
                              : `Restore within ${timeLeft(row.restoreUntil)}`}
                          </span>
                        </span>
                      </td>
                      <td className="ppl-right">{canRestore ? restoreButton(row) : null}</td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={4}>
                    <div className="pk-empty">
                      <Ic n="users" size={28} />
                      <b>Nobody removed</b>
                      <span>
                        Nobody has been removed in the last {windowHours} hours. Removed people
                        appear here, and can be restored.
                      </span>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );

  return (
    <>
      {variant === 'kit' ? (
        kitTable
      ) : (
        <>
          <p style={{ fontSize: 12, color: 'var(--ink-3)', padding: '10px 12px 0' }}>
            People removed in the last {windowHours} hours. Restore brings back their extension,
            e-mail and role. Call routing that pointed at them is not put back.
          </p>
          <table>
            <thead>
              <tr>
                <th>Person</th>
                <th>Role</th>
                <th>Extension</th>
                <th>Removed</th>
                <th>Restore within</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <EmptyRow span={6} message="Loading removed people…" />
              ) : isError ? (
                <EmptyRow
                  span={6}
                  message="Could not load removed people. Only an administrator can see this list."
                />
              ) : rows.length ? (
                rows.map((row) => (
                  <tr key={row.uuid}>
                    <td>
                      <span className="flex items-center gap-2.5">
                        <CustomAvatar name={row.name} size="30" />
                        <span style={{ minWidth: 0 }}>
                          <span style={{ fontWeight: 700, display: 'block' }}>{row.name}</span>
                          {row.email ? (
                            <span style={{ fontSize: 11, color: 'var(--ink-4)' }}>{row.email}</span>
                          ) : null}
                        </span>
                      </span>
                    </td>
                    <td>{row.roleLabel}</td>
                    <td className="num">{row.extension || '—'}</td>
                    <td>{when(row.removedAt)}</td>
                    <td title={row.restoreUntil ? `Until ${when(row.restoreUntil)}` : undefined}>
                      {timeLeft(row.restoreUntil)}
                    </td>
                    <td>
                      {canRestore ? (
                        restoreButton(row)
                      ) : (
                        <span style={{ color: 'var(--ink-4)' }}>—</span>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <EmptyRow
                  span={6}
                  message={`Nobody has been removed in the last ${windowHours} hours.`}
                />
              )}
            </tbody>
          </table>
        </>
      )}

      <AlertConfirm
        {...{
          apiLoading: isPending,
          open: Boolean(restoring) && !offer,
          setOpen: (value: boolean) => !value && closeAll(),
          onConfirm: () => restoring?.uuid && restore({ uuid: restoring.uuid }),
          onCancel: closeAll,
          onClose: closeAll,
          confirmBtnText: 'Restore',
          closeBtnText: 'Cancel',
          descriptionTextComp: (
            <div className="text-md">
              Restore <strong>{restoring?.name}</strong>? They get their extension
              {restoring?.extension ? ` (${restoring.extension})` : ''}, e-mail and role back, and a
              licence. Any call routing that pointed at them is not put back — set it again if you
              need it.
            </div>
          ),
        }}
      />

      {/* THE OFFER. Their old extension was given to somebody else inside the
          72 hours, and the server has named who has it and what is free
          instead. Nothing has been restored at this point — `planRestore` is
          read-only — so Cancel really does leave everything as it was. The
          button names the number it will use, so nobody presses "Restore" and
          discovers afterwards that the extension moved. */}
      <AlertConfirm
        {...{
          apiLoading: isPending,
          open: Boolean(offer),
          setOpen: (value: boolean) => !value && closeAll(),
          onConfirm: () => restoring?.uuid && restore({ uuid: restoring.uuid, accept: true }),
          onCancel: closeAll,
          onClose: closeAll,
          headerText: 'That extension is taken',
          confirmBtnText: offer?.acceptLabel || 'Restore',
          closeBtnText: 'Cancel',
          /* No role attribute below: this is already the dialog's own
             description, and a second dialog role nested inside one is not a
             thing a screen reader can make sense of. */
          descriptionTextComp: (
            <div className="text-md">
              {offer?.question}
              <span className="mt-2 block text-xs text-gray-500">
                Nothing has been restored yet. Cancel leaves {restoring?.name || 'them'} removed,
                with {offer?.oldExtension ? `extension ${offer.oldExtension}` : 'their extension'}{' '}
                still belonging to {offer?.holderName || 'somebody else'}.
              </span>
            </div>
          ),
        }}
      />
    </>
  );
};

export default RemovedPeople;
