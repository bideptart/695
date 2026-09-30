import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Radio, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import AlertConfirm from '@/components/custom/alert-confirm';
import { handleAlert } from '@/lib/utils';
import { cascadeCampaignMeta } from '@/lib/broadcasting/status';
import {
  cancelCascadeCampaign,
  deleteCascadeCampaign,
  getCascadeCampaigns,
  pauseCascadeCampaign,
  resumeCascadeCampaign,
  startCascadeCampaign,
  type CascadeCampaign,
} from '@/services/api/cascade-broadcast-api';

const TABS: { key: string; label: string }[] = [
  { key: '', label: 'All' },
  { key: 'draft', label: 'Draft' },
  { key: 'running', label: 'Running' },
  { key: 'completed', label: 'Completed' },
  { key: 'scheduled', label: 'Scheduled' },
  { key: 'failed', label: 'Failed' },
];

// "RCS → SMS" -- reading order of the fallback chain, matching the
// reference's own BroadcastCampaignTable#stackChannels (raw channel codes,
// not capitalized labels -- that capitalized form is only used in the
// builder's own Properties panel "Flow" summary).
const stackChannels = (campaign: CascadeCampaign) =>
  [...campaign.stacks].sort((a, b) => a.position - b.position).map((s) => s.channel).join(' → ');

const progressLabel = (campaign: CascadeCampaign) => {
  const total = campaign.stacks.length;
  const reached = Math.min(campaign.furthest_stack_position || 0, total);
  return { reached, total };
};

const CascadeCampaignsPage = () => {
  const navigate = useNavigate();
  const queryClient: any = useQueryClient();
  const [activeTab, setActiveTab] = useState('');
  const [deletingCampaign, setDeletingCampaign] = useState<CascadeCampaign | null>(null);
  const [startingCampaign, setStartingCampaign] = useState<CascadeCampaign | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['getCascadeCampaigns', activeTab],
    queryFn: () => getCascadeCampaigns({ status: activeTab || undefined }),
    refetchInterval: (query) => {
      const rows: CascadeCampaign[] = query.state.data?.data?.data || [];
      return rows.some((c) => c.status === 'running' || c.status === 'scheduled') ? 4000 : false;
    },
  });
  const campaigns: CascadeCampaign[] = data?.data?.data || [];
  const statusCounts: Record<string, number> = data?.data?.meta?.status_counts || {};
  // status_counts always reflects the full, unfiltered account -- a valid
  // signal for "has this account ever had a cascade campaign" regardless of
  // which tab is currently active, matching Cascade.vue's own
  // hasAnyCampaignsEver check.
  const hasAnyCampaignsEver = useMemo(() => Object.values(statusCounts).reduce((sum, n) => sum + n, 0) > 0, [statusCounts]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['getCascadeCampaigns'] });

  const { mutate: mutateStart, isPending: isStarting } = useMutation({
    mutationFn: (id: number) => startCascadeCampaign(id, true),
    onSuccess: () => {
      handleAlert({ text: 'Campaign started', type: 'success' });
      setStartingCampaign(null);
      invalidate();
    },
    onError: (error: any) => handleAlert({ text: error?.response?.data?.error?.message || 'Failed to start campaign', type: 'error' }),
  });

  const { mutate: mutateCancel } = useMutation({
    mutationFn: (id: number) => cancelCascadeCampaign(id),
    onSuccess: () => {
      handleAlert({ text: 'Campaign cancelled', type: 'success' });
      invalidate();
    },
    onError: (error: any) => handleAlert({ text: error?.response?.data?.error?.message || 'Failed to cancel campaign', type: 'error' }),
  });

  const { mutate: mutatePause } = useMutation({
    mutationFn: (id: number) => pauseCascadeCampaign(id),
    onSuccess: () => {
      handleAlert({ text: 'Campaign paused', type: 'success' });
      invalidate();
    },
    onError: (error: any) => handleAlert({ text: error?.response?.data?.error?.message || 'Failed to pause campaign', type: 'error' }),
  });

  const { mutate: mutateResume } = useMutation({
    mutationFn: (id: number) => resumeCascadeCampaign(id),
    onSuccess: () => {
      handleAlert({ text: 'Campaign resumed', type: 'success' });
      invalidate();
    },
    onError: (error: any) => handleAlert({ text: error?.response?.data?.error?.message || 'Failed to resume campaign', type: 'error' }),
  });

  const { mutate: mutateDelete, isPending: isDeleting } = useMutation({
    mutationFn: (id: number) => deleteCascadeCampaign(id),
    onSuccess: () => {
      handleAlert({ text: 'Campaign deleted', type: 'success' });
      setDeletingCampaign(null);
      invalidate();
    },
    onError: (error: any) => handleAlert({ text: error?.response?.data?.error?.message || 'Failed to delete campaign', type: 'error' }),
  });

  const tabsWithCounts = useMemo(
    () =>
      TABS.map((tab) => ({
        ...tab,
        count: tab.key ? statusCounts[tab.key] || 0 : Object.values(statusCounts).reduce((sum, n) => sum + n, 0),
      })),
    [statusCounts],
  );

  const NewCampaignButton = ({ full }: { full?: boolean }) => (
    <Button type="button" variant={'primary'} onClick={() => navigate('new')}>
      <Plus className="w-4 h-4" /> {full ? 'New Cascade Campaign' : 'New cascade'}
    </Button>
  );

  return (
    <div className="w-full h-full overflow-y-auto flex flex-col gap-4 p-5">
      <div className="flex items-center justify-between">
        <p className="text-xl font-semibold text-gray-900 dark:text-foreground">Cascade</p>
        {hasAnyCampaignsEver && <NewCampaignButton full />}
      </div>

      {!isLoading && !hasAnyCampaignsEver ? (
        <div className="flex flex-col items-center justify-center gap-3 py-20 text-center">
          <Radio className="w-10 h-10 text-gray-300" />
          <p className="text-sm font-medium text-gray-900 dark:text-foreground">No campaigns yet</p>
          <p className="text-sm text-gray-500 dark:text-muted-foreground max-w-sm">
            Create your first cascade campaign to try multiple channels in fallback order.
          </p>
          <NewCampaignButton />
        </div>
      ) : (
        <>
          <div className="flex items-center gap-1 border-b border-gray-200 dark:border-border">
            {tabsWithCounts.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px flex items-center gap-1.5 ${
                  activeTab === tab.key
                    ? 'border-primary text-primary'
                    : 'border-transparent text-gray-500 dark:text-muted-foreground hover:text-gray-700'
                }`}
              >
                {tab.label}
                {tab.count > 0 && (
                  <span className="text-xs px-1.5 py-0.5 rounded-full bg-gray-100 dark:bg-muted text-gray-600 dark:text-muted-foreground">
                    {tab.count}
                  </span>
                )}
              </button>
            ))}
          </div>

          <div className="rounded-xl border border-gray-200 dark:border-border bg-white dark:bg-card overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 dark:border-border text-left text-xs font-semibold uppercase tracking-wide text-gray-400">
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Group</th>
                  <th className="px-4 py-3">Stacks</th>
                  <th className="px-4 py-3">Progress</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {!isLoading && campaigns.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-sm text-gray-500 dark:text-muted-foreground">
                      No campaigns in this tab.
                    </td>
                  </tr>
                )}
                {campaigns.map((campaign) => {
                  const meta = cascadeCampaignMeta(campaign.status);
                  const { reached, total } = progressLabel(campaign);
                  const canStart = campaign.status === 'draft';
                  const canCancel = ['running', 'scheduled', 'paused'].includes(campaign.status);
                  const canPause = campaign.status === 'scheduled';
                  const canResume = campaign.status === 'paused';
                  const canEdit = ['draft', 'scheduled', 'paused'].includes(campaign.status);
                  const canDelete = ['draft', 'failed', 'cancelled', 'paused'].includes(campaign.status);

                  return (
                    <tr key={campaign.id} className="border-b border-gray-100 dark:border-border last:border-b-0">
                      <td className="px-4 py-3 font-medium text-gray-900 dark:text-foreground">{campaign.name}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium ${meta.badge}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                          {meta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-gray-600 dark:text-muted-foreground">{campaign.contact_group?.name || '—'}</td>
                      <td className="px-4 py-3 text-gray-600 dark:text-muted-foreground font-mono text-xs">{stackChannels(campaign)}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2 w-32">
                          <div className="flex-1 h-1.5 rounded-full bg-gray-100 dark:bg-muted overflow-hidden">
                            <div
                              className="h-full bg-primary rounded-full"
                              style={{ width: total ? `${Math.min((reached / total) * 100, 100)}%` : '0%' }}
                            />
                          </div>
                          <span className="text-xs text-gray-500 dark:text-muted-foreground shrink-0">
                            {reached}/{total}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-gray-500 dark:text-muted-foreground">{new Date(campaign.created_at).toLocaleString()}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          {canStart && (
                            <Button type="button" variant={'primary'} className="h-8 px-2.5 text-xs" onClick={() => setStartingCampaign(campaign)}>
                              Start
                            </Button>
                          )}
                          {canPause && (
                            <Button type="button" variant={'outline'} className="h-8 px-2.5 text-xs" onClick={() => mutatePause(campaign.id)}>
                              Pause
                            </Button>
                          )}
                          {canResume && (
                            <Button type="button" variant={'outline'} className="h-8 px-2.5 text-xs" onClick={() => mutateResume(campaign.id)}>
                              Resume
                            </Button>
                          )}
                          {canCancel && (
                            <Button type="button" variant={'transparent'} className="h-8 px-2.5 text-xs" onClick={() => mutateCancel(campaign.id)}>
                              Cancel
                            </Button>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-gray-100 dark:hover:bg-muted text-gray-500"
                              onClick={() => navigate(`${campaign.id}/edit`)}
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-red-50 dark:hover:bg-red-950/30 text-red-500"
                              onClick={() => setDeletingCampaign(campaign)}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <AlertConfirm
        open={Boolean(deletingCampaign)}
        setOpen={(open) => !open && setDeletingCampaign(null)}
        headerText="Delete campaign"
        descriptionTextComp={`Delete "${deletingCampaign?.name}"? This cannot be undone.`}
        confirmBtnText="Delete"
        apiLoading={isDeleting}
        onConfirm={() => deletingCampaign && mutateDelete(deletingCampaign.id)}
      />

      <AlertConfirm
        open={Boolean(startingCampaign)}
        setOpen={(open) => !open && setStartingCampaign(null)}
        headerText="Start campaign"
        descriptionTextComp={`Start sending "${startingCampaign?.name}" now? Recipients will be dispatched through the first stack immediately.`}
        confirmBtnText="Start now"
        apiLoading={isStarting}
        onConfirm={() => startingCampaign && mutateStart(startingCampaign.id)}
      />
    </div>
  );
};

export default CascadeCampaignsPage;
