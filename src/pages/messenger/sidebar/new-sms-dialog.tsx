import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { handleAlert } from '@/lib/utils';
import {
  createInboxApiConversation,
  createInboxApiMessage,
  type InboxApiInbox,
} from '@/services/api/inbox-api';

/**
 * Agent-started SMS from a shared inbox. inbox-api's
 * POST /api/conversations needs a contact key; the E.164 number is used as
 * both contact_uuid and source_id (exactly what an inbound text would create),
 * and InboundMessageBuilder links the real contact-api contact on the first
 * reply. The first message then goes through the normal messages endpoint.
 */
const toE164 = (value: string) => {
  const digits = value.replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : '';
};

const NewSmsDialog = ({
  inboxes,
  onClose,
  onCreated,
}: {
  inboxes: InboxApiInbox[];
  onClose: () => void;
  onCreated: (conversationId: number, inbox: InboxApiInbox, number: string) => void;
}) => {
  const queryClient = useQueryClient();
  const [inboxId, setInboxId] = useState(inboxes[0] ? String(inboxes[0].id) : '');
  const [phone, setPhone] = useState('');
  const [text, setText] = useState('');
  const number = toE164(phone);
  const inbox = inboxes.find((i) => String(i.id) === inboxId);

  const start = useMutation({
    mutationFn: async () => {
      const res = await createInboxApiConversation({ inbox_id: Number(inboxId), contact_uuid: number, source_id: number });
      const conversationId = res.data.data.id;
      await createInboxApiMessage(conversationId, { content: text.trim() });
      return conversationId;
    },
    onSuccess: (conversationId) => {
      queryClient.invalidateQueries({ queryKey: ['inbox-api', 'sms-conversations'] });
      handleAlert({ type: 'success', text: `Text sent to ${number}.` });
      if (inbox) onCreated(conversationId, inbox, number);
      onClose();
    },
    onError: (error: any) =>
      handleAlert({ type: 'error', text: error?.response?.data?.error?.message || 'Could not start the conversation.' }),
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>New text</DialogTitle>
          <DialogDescription>Send from a shared SMS inbox. Replies come back to that inbox.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          {inboxes.length > 1 && (
            <div className="flex flex-col gap-1.5">
              <Label>From</Label>
              <select
                value={inboxId}
                onChange={(e) => setInboxId(e.target.value)}
                className="min-h-9 rounded-lg border border-gray-300 bg-white px-2 text-sm text-gray-900"
              >
                {inboxes.map((i) => (
                  <option key={i.id} value={String(i.id)}>
                    {i.name}
                    {i.channel?.phone_number ? ` (${i.channel.phone_number})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <Label>To</Label>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+1 555 000 0000" autoFocus />
            {phone && !number && <span className="text-xs text-red-600">Enter the full number with country code.</span>}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>Message</Label>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={4}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
          </div>
          <Button
            type="button"
            variant="primary"
            className="w-fit"
            disabled={!inboxId || !number || !text.trim() || start.isPending}
            onClick={() => start.mutate()}
          >
            {start.isPending ? 'Sending…' : 'Send'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default NewSmsDialog;
