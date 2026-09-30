import { Icon } from '@/assets/icons/icon';
import { Button } from '@/components/ui/button';
import { listWhatsappBroadcastChannels } from '@/services/api/whatsapp-broadcast-api';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import BroadcastPage from '@/pages/admin-settings/broadcast/shared/broadcast-page';

/* Manage Numbers — the registered WhatsApp senders (Channel::Whatsapp rows
 * in inbox-api), like the Floatchat app's Account > Manage Numbers screen.
 * Registration itself happens in the channel wizard; this is the overview. */

const ManageNumbers = () => {
  const navigate = useNavigate();

  const { data, isLoading } = useQuery({
    queryKey: ['whatsappBroadcastChannels'],
    queryFn: listWhatsappBroadcastChannels,
  });
  const channels = data?.data?.data || [];

  return (
    <BroadcastPage
      title="Manage Numbers"
      description="Registered WhatsApp senders for this workspace."
      actions={
        <Button
          type="button"
          variant="primary"
          onClick={() => navigate('/channels/inboxes/new/whatsapp/infobip')}
        >
          <Icon name="Plus" className="w-4 h-4" />
          Register a number
        </Button>
      }
    >
      <div className="panel-card">
        {isLoading ? (
          <p className="text-sm text-gray-500 dark:text-muted-foreground p-8 text-center">
            Loading numbers…
          </p>
        ) : !channels.length ? (
          <div className="p-10 flex flex-col items-center gap-3 text-center">
            <div className="w-12 h-12 rounded-full bg-white dark:bg-muted border border-gray-100 dark:border-transparent flex items-center justify-center">
              <Icon name="WhatsappIcon" className="w-7 h-7" />
            </div>
            <p className="text-gray-900 dark:text-foreground font-medium">
              No WhatsApp numbers registered.
            </p>
            <p className="text-sm text-gray-500 dark:text-muted-foreground max-w-sm">
              Register a WhatsApp Business number to start sending broadcasts. You'll connect it
              through Meta's embedded signup.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate('/channels/inboxes/new/whatsapp/infobip')}
            >
              <Icon name="Plus" className="w-4 h-4" />
              Register a number
            </Button>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 dark:border-border text-left text-xs uppercase text-gray-500 dark:text-muted-foreground">
                <th className="px-4 py-3">Number</th>
                <th className="px-4 py-3">Provider</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-border">
              {channels.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 font-mono text-gray-900 dark:text-foreground">
                    {c.phone_number}
                  </td>
                  <td className="px-4 py-3 text-gray-600 dark:text-muted-foreground capitalize">
                    {String(c.provider || 'whatsapp_cloud').replace(/_/g, ' ')}
                  </td>
                  <td className="px-4 py-3">
                    <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-700">
                      Connected
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </BroadcastPage>
  );
};

export default ManageNumbers;
