import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import moment from 'moment';
import { MoreVertical } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import AlertConfirm from '@/components/custom/alert-confirm';
import { Icon } from '@/assets/icons/icon';
import { handleAlert } from '@/lib/utils';
import Loader from '@/components/custom/loader';
import {
  cancelInboxApiEmailCampaign,
  getInboxApiEmailCampaigns,
  pauseInboxApiEmailCampaign,
  rescheduleInboxApiEmailCampaign,
  resumeInboxApiEmailCampaign,
  updateInboxApiEmailCampaign,
  type InboxApiEmailCampaign,
} from '@/services/api/inbox-api';
import BroadcastPage from '@/pages/admin-settings/broadcast/shared/broadcast-page';

const DATETIME_INPUT_FORMAT = 'YYYY-MM-DDTHH:mm';

const stripHtml = (html?: string) =>
  (html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '').trim();

const formatWhen = (value?: string | null) =>
  value ? moment(value).format('ddd, DD MMM YYYY [at] h:mm A') : '—';

const statusBadge = (status: string) => {
  if (status === 'paused') {
    return 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200';
  }
  return 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200';
};

const ScheduledPage = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [rescheduling, setRescheduling] = useState<InboxApiEmailCampaign | null>(null);
  const [rescheduleAt, setRescheduleAt] = useState('');
  const [rescheduleError, setRescheduleError] = useState('');
  const [cancelling, setCancelling] = useState<InboxApiEmailCampaign | null>(null);
  const [editing, setEditing] = useState<InboxApiEmailCampaign | null>(null);
  const [editSubject, setEditSubject] = useState('');
  const [editBody, setEditBody] = useState('');
  const [editRecipients, setEditRecipients] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['getInboxApiEmailCampaigns', 'scheduled'],
    // Backend folds paused into status=scheduled (Floatchat Scheduled tab).
    queryFn: () => getInboxApiEmailCampaigns({ status: 'scheduled' }),
    refetchInterval: 15000,
  });
  const campaigns = data?.data?.data || [];

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['getInboxApiEmailCampaigns'] });
  };

  const onError = (fallback: string) => (error: any) =>
    handleAlert({
      text:
        error?.response?.data?.error?.message || error?.response?.data?.message || fallback,
      type: 'error',
    });

  const { mutate: mutateReschedule, isPending: isRescheduling } = useMutation({
    mutationFn: ({ id, scheduledAt }: { id: number; scheduledAt: string }) =>
      rescheduleInboxApiEmailCampaign(id, scheduledAt),
    onSuccess: (res) => {
      handleAlert({
        text: res?.data?.data?.message || 'Campaign rescheduled',
        type: 'success',
      });
      setRescheduling(null);
      invalidate();
    },
    onError: onError('Failed to reschedule campaign'),
  });

  const { mutate: mutatePause, isPending: isPausing } = useMutation({
    mutationFn: (id: number) => pauseInboxApiEmailCampaign(id),
    onSuccess: (res) => {
      handleAlert({ text: res?.data?.data?.message || 'Campaign paused', type: 'success' });
      invalidate();
    },
    onError: onError('Failed to pause campaign'),
  });

  const { mutate: mutateResume, isPending: isResuming } = useMutation({
    mutationFn: (id: number) => resumeInboxApiEmailCampaign(id),
    onSuccess: (res) => {
      handleAlert({ text: res?.data?.data?.message || 'Campaign resumed', type: 'success' });
      invalidate();
    },
    onError: onError('Failed to resume campaign'),
  });

  const { mutate: mutateCancel, isPending: isCancelling } = useMutation({
    mutationFn: (id: number) => cancelInboxApiEmailCampaign(id),
    onSuccess: (res) => {
      handleAlert({
        text: res?.data?.data?.message || 'Campaign cancelled',
        type: 'success',
      });
      setCancelling(null);
      invalidate();
    },
    onError: onError('Failed to cancel campaign'),
  });

  const { mutate: mutateEdit, isPending: isEditing } = useMutation({
    mutationFn: () => {
      const body = editBody.trim();
      return updateInboxApiEmailCampaign(editing!.id, {
        name: editSubject.trim().slice(0, 200) || editing!.name,
        subject: editSubject.trim(),
        body_html: body.replace(/\n/g, '<br>'),
        body_text: body,
        recipients_raw: editRecipients.trim(),
      });
    },
    onSuccess: () => {
      handleAlert({ text: 'Scheduled email updated', type: 'success' });
      setEditing(null);
      invalidate();
    },
    onError: onError('Failed to update scheduled email'),
  });

  const openReschedule = (campaign: InboxApiEmailCampaign) => {
    setRescheduleAt(moment(campaign.scheduled_at || undefined).format(DATETIME_INPUT_FORMAT));
    setRescheduleError('');
    setRescheduling(campaign);
  };

  const openEdit = (campaign: InboxApiEmailCampaign) => {
    setEditSubject(campaign.subject || '');
    setEditBody(stripHtml(campaign.body_html) || campaign.body_text || '');
    setEditRecipients(campaign.recipients_raw || '');
    setEditing(campaign);
  };

  const confirmReschedule = () => {
    const at = moment(rescheduleAt, DATETIME_INPUT_FORMAT, true);
    if (!rescheduleAt || !at.isValid()) {
      setRescheduleError('Pick a date and time.');
      return;
    }
    if (!at.isAfter(moment())) {
      setRescheduleError('Pick a time in the future.');
      return;
    }
    mutateReschedule({ id: rescheduling!.id, scheduledAt: at.toISOString() });
  };

  const confirmEdit = () => {
    if (!editSubject.trim()) {
      handleAlert({ text: 'Subject is required.', type: 'error' });
      return;
    }
    if (!editBody.trim()) {
      handleAlert({ text: 'Message body is required.', type: 'error' });
      return;
    }
    if (!editRecipients.trim()) {
      handleAlert({ text: 'At least one recipient is required.', type: 'error' });
      return;
    }
    mutateEdit();
  };

  const actionBusy = isPausing || isResuming;

  return (
    <BroadcastPage
      title="Scheduled"
      description="Emails waiting to go out (including paused). They move to Delivery Reports once sent."
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => navigate('/admin-settings/templates/email/send')}
        >
          <Icon name="MailIcon" className="w-4 h-4" />
          Compose email
        </Button>
      }
    >
        {isLoading ? (
          <div className="flex items-center justify-center p-6"><Loader variant="blue" size="md" /></div>
        ) : campaigns.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-300 dark:border-border px-6 py-16 text-center">
            <p className="text-sm font-medium text-gray-900 dark:text-foreground">
              No scheduled emails
            </p>
            <p className="text-sm text-muted-foreground mt-1 max-w-md mx-auto">
              Use &quot;Schedule message&quot; on the Send Email page to queue an email for later.
            </p>
          </div>
        ) : (
          <div className="panel-card">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-muted/40 text-left">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Message</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 font-medium">From</th>
                    <th className="px-4 py-2.5 font-medium">Recipients</th>
                    <th className="px-4 py-2.5 font-medium">Sends</th>
                    <th className="px-4 py-2.5 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {campaigns.map((c) => (
                    <tr key={c.id} className="border-t border-gray-100 dark:border-border">
                      <td className="px-4 py-3.5 align-middle">
                        <p className="font-medium leading-snug">{c.name}</p>
                        <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">
                          {c.subject}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 align-middle">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium capitalize ${statusBadge(
                            c.status,
                          )}`}
                        >
                          {c.status}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 align-middle text-muted-foreground">
                        {c.from_email}
                      </td>
                      <td className="px-4 py-3.5 align-middle tabular-nums">
                        {c.total_recipients}
                      </td>
                      <td className="px-4 py-3.5 align-middle whitespace-nowrap">
                        <p className="leading-snug">{formatWhen(c.scheduled_at)}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {c.scheduled_at ? moment(c.scheduled_at).fromNow() : '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 align-middle text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-8"
                              disabled={actionBusy}
                              aria-label="Campaign actions"
                            >
                              <MoreVertical className="size-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-44">
                            <DropdownMenuItem onClick={() => openEdit(c)}>Edit</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => openReschedule(c)}>
                              Reschedule
                            </DropdownMenuItem>
                            {c.status === 'paused' ? (
                              <DropdownMenuItem
                                disabled={actionBusy}
                                onClick={() => mutateResume(c.id)}
                              >
                                Resume
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem
                                disabled={actionBusy}
                                onClick={() => mutatePause(c.id)}
                              >
                                Pause
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              variant="destructive"
                              onClick={() => setCancelling(c)}
                            >
                              Cancel
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit scheduled email</DialogTitle>
            <DialogDescription>
              Change the content before it sends. The scheduled time stays the same unless you
              reschedule separately.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 text-sm">
            <div className="flex flex-col gap-1.5">
              <label className="font-medium">Subject</label>
              <Input
                value={editSubject}
                onChange={(e) => setEditSubject(e.target.value)}
                maxLength={998}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="font-medium">Recipients</label>
              <textarea
                value={editRecipients}
                onChange={(e) => setEditRecipients(e.target.value)}
                rows={3}
                placeholder="One email per line, or comma-separated"
                className="w-full rounded-lg border border-gray-200 dark:border-border bg-white dark:bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="font-medium">Message body</label>
              <textarea
                value={editBody}
                onChange={(e) => setEditBody(e.target.value)}
                rows={8}
                className="w-full rounded-lg border border-gray-200 dark:border-border bg-white dark:bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="transparent"
              onClick={() => setEditing(null)}
              disabled={isEditing}
            >
              Close
            </Button>
            <Button type="button" variant="primary" onClick={confirmEdit} disabled={isEditing}>
              {isEditing ? 'Saving…' : 'Save changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(rescheduling)}
        onOpenChange={(open) => !open && setRescheduling(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reschedule email</DialogTitle>
            <DialogDescription>{rescheduling?.subject}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-gray-700 dark:text-foreground">
              Send at
            </label>
            <input
              type="datetime-local"
              value={rescheduleAt}
              min={moment().format(DATETIME_INPUT_FORMAT)}
              onChange={(e) => {
                setRescheduleAt(e.target.value);
                setRescheduleError('');
              }}
              className="w-full rounded-lg border border-gray-200 dark:border-border bg-white dark:bg-card px-3 py-2 text-sm min-h-9 outline-none focus:ring-2 focus:ring-primary/30"
            />
            {rescheduleError ? (
              <p className="text-xs text-destructive">{rescheduleError}</p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Currently {formatWhen(rescheduling?.scheduled_at)}.
                {rescheduling?.status === 'paused' ? ' Rescheduling will also resume it.' : ''}
              </p>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="transparent"
              onClick={() => setRescheduling(null)}
              disabled={isRescheduling}
            >
              Close
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={confirmReschedule}
              disabled={isRescheduling}
            >
              {isRescheduling ? 'Saving…' : 'Save new time'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {cancelling && (
        <AlertConfirm
          {...{
            apiLoading: isCancelling,
            onConfirm: () => mutateCancel(cancelling.id),
            open: Boolean(cancelling),
            setOpen: () => setCancelling(null),
            headerText: 'Cancel scheduled email',
            descriptionTextComp: `"${cancelling.name}" will not be sent. This cannot be undone.`,
            closeBtnText: 'Keep scheduled',
            confirmBtnText: 'Cancel email',
          }}
        />
      )}
    </BroadcastPage>
  );
};

export default ScheduledPage;
