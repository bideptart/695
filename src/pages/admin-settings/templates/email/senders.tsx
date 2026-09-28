import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Icon } from '@/assets/icons/icon';
import { getInboxApiEmailCampaignInboxes } from '@/services/api/inbox-api';
import BroadcastPage from '@/pages/admin-settings/broadcast/shared/broadcast-page';

const ManageSendersPage = () => {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['getInboxApiEmailCampaignInboxes'],
    queryFn: () => getInboxApiEmailCampaignInboxes(),
  });
  const inboxes = data?.data?.data || [];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return inboxes;
    return inboxes.filter(
      (i) =>
        i.name?.toLowerCase().includes(q) ||
        i.email?.toLowerCase().includes(q) ||
        i.business_name?.toLowerCase().includes(q),
    );
  }, [inboxes, search]);

  return (
    <BroadcastPage
      title="Manage Senders"
      description="Email channel inboxes are verified by default. Enable SMTP to send broadcasts."
      actions={
        <>
          <div className="w-56 shrink-0">
            <Input
              type="search"
              placeholder="Search senders…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 min-h-8"
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={() => navigate('/channels/inboxes/new/email')}
          >
            <Icon name="MailIcon" className="w-4 h-4" />
            Add sender email
          </Button>
        </>
      }
    >
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading senders…</p>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-300 dark:border-border px-6 py-16 text-center">
            <p className="text-sm font-medium text-gray-900 dark:text-foreground">
              No email senders yet
            </p>
            <p className="text-sm text-muted-foreground mt-1">
              Add an email channel inbox to send broadcasts. Senders are verified by default.
            </p>
            <Button
              type="button"
              variant="primary"
              className="mt-4"
              onClick={() => navigate('/channels/inboxes/new/email')}
            >
              Add sender email
            </Button>
          </div>
        ) : (
          <ul className="panel-card divide-y divide-gray-100 dark:divide-border">
            {filtered.map((inbox) => (
              <li
                key={inbox.id}
                className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-gray-50 dark:hover:bg-muted/40 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <Icon name="MailIcon" className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate leading-snug">
                      {inbox.business_name || inbox.name}{' '}
                      <span className="font-normal text-muted-foreground">&lt;{inbox.email}&gt;</span>
                    </p>
                    <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-1.5 mt-1">
                      <span className="inline-flex rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200 px-2 py-0.5 text-[11px] font-medium">
                        Verified
                      </span>
                      <span>· Email channel</span>
                      {!inbox.smtp_enabled && (
                        <span className="text-amber-700 dark:text-amber-300">· SMTP not enabled</span>
                      )}
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  onClick={() => navigate(`/channels/inboxes/${inbox.id}/settings`)}
                >
                  Settings
                </Button>
              </li>
            ))}
          </ul>
        )}
    </BroadcastPage>
  );
};

export default ManageSendersPage;
