import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { ArrowLeft, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { handleAlert } from '@/lib/utils';
import BroadcastRecipientPicker, { type BroadcastRecipientProfile } from '@/components/broadcasting/broadcast-recipient-picker';
import {
  createCascadeCampaign,
  getCascadeCampaign,
  startCascadeCampaign,
  updateCascadeCampaign,
  type CascadeStack,
} from '@/services/api/cascade-broadcast-api';
import StartNode, { earliestScheduleTime } from './start-node';
import StepNode from './step-node';
import PropertiesPanel from './properties-panel';
import { DEFAULT_TIMEOUT, areStacksConfigured, makeStack, type CascadePreset } from './use-cascade-resources';

type CascadeRecipientProfile = BroadcastRecipientProfile & { phone: string };

const MAX_STACKS = 5;

const pad = (n: number) => String(n).padStart(2, '0');
const toLocalDateTimeValue = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// Port of Floatchat-web-app's CascadeBuilder.vue -- see this feature's plan
// file for the full behavior spec ported here (drag-reorder, presets,
// per-step Incomplete badges, template pickers, schedule validation).
const CascadeBuilderPage = () => {
  const navigate = useNavigate();
  const queryClient: any = useQueryClient();
  const params = useParams<{ campaignId?: string }>();
  const campaignId = params.campaignId ? Number(params.campaignId) : undefined;

  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | undefined>();
  const [recipientChips, setRecipientChips] = useState<CascadeRecipientProfile[]>([]);
  const [showContactsModal, setShowContactsModal] = useState(false);
  const [stacks, setStacks] = useState<CascadeStack[]>([makeStack('sms', 1)]);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [scheduledAt, setScheduledAt] = useState('');
  const [scheduleError, setScheduleError] = useState<string | undefined>();
  // A create-then-failed-start retry must update the same row, not create a
  // second one -- mirrors CascadeBuilder.vue's own persistedCampaignId, which
  // exists specifically for that reason (see its own header comment).
  const [persistedCampaignId, setPersistedCampaignId] = useState<number | null>(null);

  const effectiveCampaignId = campaignId ?? persistedCampaignId ?? undefined;

  const { data: existingCampaignRes } = useQuery({
    queryKey: ['getCascadeCampaign', campaignId],
    queryFn: () => getCascadeCampaign(campaignId as number),
    enabled: Boolean(campaignId),
  });
  useEffect(() => {
    const campaign = existingCampaignRes?.data?.data;
    if (!campaign) return;
    setName(campaign.name);
    // recipients_raw is the only source a draft's picked recipients can be
    // restored from -- a legacy campaign saved against a contact_group_id
    // before this picker existed won't show its old chips here (it still
    // sends fine, since ExecutionService#recipient_profiles still merges
    // contact_group in at start! time -- see that method).
    if (campaign.recipients_raw) {
      try {
        const parsed = JSON.parse(campaign.recipients_raw);
        if (Array.isArray(parsed)) setRecipientChips(parsed.filter((p) => p?.phone));
      } catch {
        // not JSON -- nothing to restore into chips (legacy plain phone list)
      }
    }
    if (campaign.scheduled_at) setScheduledAt(toLocalDateTimeValue(campaign.scheduled_at));
    setStacks(
      campaign.stacks?.length
        ? [...campaign.stacks].sort((a, b) => a.position - b.position).map((s) => ({ ...s, timeout_minutes: s.timeout_minutes || DEFAULT_TIMEOUT }))
        : [makeStack('sms', 1)],
    );
  }, [existingCampaignRes]);

  // contact_group_id is deliberately omitted (not sent as null) -- editing
  // and re-saving a legacy campaign that still has one set must not wipe
  // it out just because this builder no longer has a UI for it. Only
  // recipients_raw is ever written going forward; ExecutionService still
  // merges both at start! time regardless (see that method).
  const buildPayload = () => ({
    name,
    recipients_raw: recipientChips.length ? JSON.stringify(recipientChips) : null,
    scheduled_at: scheduledAt ? new Date(scheduledAt).toISOString() : null,
    stacks: stacks.map((s, i) => ({ ...s, position: i + 1 })),
  });

  const { mutateAsync: saveDraft, isPending: isSaving } = useMutation({
    mutationFn: async () => {
      const payload = buildPayload();
      const res = effectiveCampaignId ? await updateCascadeCampaign(effectiveCampaignId, payload) : await createCascadeCampaign(payload);
      return res.data.data;
    },
    onSuccess: (campaign) => {
      if (!effectiveCampaignId) setPersistedCampaignId(campaign.id);
    },
    onError: (error: any) => handleAlert({ text: error?.response?.data?.error?.message || 'Failed to save campaign', type: 'error' }),
  });

  const goToList = () => {
    queryClient.invalidateQueries({ queryKey: ['getCascadeCampaigns'] });
    navigate('/admin-settings/broadcast/cascade');
  };

  const handleSaveDraft = async () => {
    if (!name.trim()) {
      setNameError('Campaign name is required');
      return;
    }
    await saveDraft();
    handleAlert({ text: 'Draft saved', type: 'success' });
    goToList();
  };

  const handleSubmit = async () => {
    if (!name.trim()) {
      setNameError('Campaign name is required');
      return;
    }
    if (scheduledAt) {
      const candidate = new Date(scheduledAt);
      if (Number.isNaN(candidate.getTime()) || candidate < earliestScheduleTime()) {
        setScheduleError('Pick a time at least 10 minutes from now');
        return;
      }
    }
    setScheduleError(undefined);
    try {
      const campaign = await saveDraft();
      await startCascadeCampaign(campaign.id, !scheduledAt);
      handleAlert({ text: scheduledAt ? 'Broadcast scheduled successfully.' : 'Campaign started', type: 'success' });
      goToList();
    } catch (error: any) {
      handleAlert({ text: error?.response?.data?.error?.message || 'Failed to start campaign', type: 'error' });
    }
  };

  const updateStackAt = (index: number, next: CascadeStack) => {
    setStacks((prev) => prev.map((s, i) => (i === index ? next : s)));
    setActivePresetId(null);
  };

  const removeStackAt = (index: number) => {
    setStacks((prev) => prev.filter((_, i) => i !== index).map((s, i) => ({ ...s, position: i + 1 })));
    setActivePresetId(null);
  };

  const addStep = () => {
    setStacks((prev) => [...prev, makeStack('sms', prev.length + 1)]);
    setActivePresetId(null);
  };

  const applyPreset = (preset: CascadePreset | null) => {
    if (!preset) {
      setActivePresetId(null);
      return;
    }
    setStacks(preset.channels.map((channel, i) => makeStack(channel, i + 1)));
    setActivePresetId(preset.id);
  };

  const sensors = useSensors(useSensor(PointerSensor));
  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = stacks.findIndex((s) => s.position === active.id);
    const newIndex = stacks.findIndex((s) => s.position === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    setStacks(arrayMove(stacks, oldIndex, newIndex).map((s, i) => ({ ...s, position: i + 1 })));
    setActivePresetId(null);
  };

  const canAddStep = stacks.length < MAX_STACKS && areStacksConfigured(stacks);

  return (
    <div className="w-full h-full overflow-y-auto p-6 bg-gray-200/15 dark:bg-muted/15">
      <div className="flex items-center gap-3 mb-5">
        <button
          type="button"
          onClick={() => navigate('/admin-settings/broadcast/cascade')}
          className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-gray-100 dark:hover:bg-muted text-gray-500"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div>
          <p className="text-lg font-semibold text-gray-900 dark:text-foreground">Cascade builder</p>
          <p className="text-xs text-gray-500 dark:text-muted-foreground">
            {stacks.length} step{stacks.length === 1 ? '' : 's'} in this flow
          </p>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-6 items-start">
        <div className="flex-1 w-full flex flex-col gap-3">
          <StartNode scheduledAt={scheduledAt} onChange={setScheduledAt} error={scheduleError} />

          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={stacks.map((s) => s.position)} strategy={verticalListSortingStrategy}>
              <div className="flex flex-col gap-3">
                {stacks.map((stack, index) => (
                  <StepNode
                    key={stack.position}
                    stack={stack}
                    index={index}
                    total={stacks.length}
                    onChange={(next) => updateStackAt(index, next)}
                    onRemove={() => removeStackAt(index)}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>

          <div className="flex flex-col gap-1">
            <Button type="button" variant={'outline'} className="w-fit" disabled={!canAddStep} onClick={addStep}>
              <Plus className="w-4 h-4" /> Add step
            </Button>
            {!canAddStep && stacks.length < MAX_STACKS && (
              <p className="text-xs text-gray-400">Finish this step before adding the next one</p>
            )}
          </div>

          <p className="text-xs font-medium text-gray-400 text-center py-2">End flow</p>
        </div>

        <PropertiesPanel
          name={name}
          onNameChange={(v) => {
            setName(v);
            if (v.trim()) setNameError(undefined);
          }}
          nameError={nameError}
          recipientCount={recipientChips.length}
          onPickRecipients={() => setShowContactsModal(true)}
          stacks={stacks}
          activePresetId={activePresetId}
          onApplyPreset={applyPreset}
          scheduledAt={scheduledAt}
          isSaving={isSaving}
          onSaveDraft={handleSaveDraft}
          onSubmit={handleSubmit}
        />
      </div>

      <BroadcastRecipientPicker
        open={showContactsModal}
        onClose={() => setShowContactsModal(false)}
        mode="phone"
        onAdd={(profiles) => {
          setRecipientChips((prev) => {
            const byPhone = new Map(prev.map((p) => [p.phone, p]));
            profiles.forEach((p) => {
              const phone = (p.phone || '').trim();
              if (!phone) return;
              const next: CascadeRecipientProfile = {
                phone,
                first_name: p.first_name,
                last_name: p.last_name,
                company_name: p.company_name,
                email: p.email,
              };
              const existing = byPhone.get(phone);
              byPhone.set(
                phone,
                existing
                  ? {
                      ...existing,
                      ...next,
                      first_name: next.first_name || existing.first_name,
                      last_name: next.last_name || existing.last_name,
                      company_name: next.company_name || existing.company_name,
                      email: next.email || existing.email,
                    }
                  : next,
              );
            });
            return Array.from(byPhone.values());
          });
        }}
      />
    </div>
  );
};

export default CascadeBuilderPage;
