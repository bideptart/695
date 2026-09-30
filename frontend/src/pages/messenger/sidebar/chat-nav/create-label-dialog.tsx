import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label as FormLabel } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { createInboxApiLabel } from '@/services/api/inbox-api';

/** Preset swatches for Label#color — inbox-api's Label model just stores
 * whatever hex string is sent (Api::LabelsController#label_params
 * permits :color with no format validation), so this is a UI affordance
 * rather than something the backend enforces. */
const COLOR_SWATCHES = [
  '#ef4444',
  '#f97316',
  '#f59e0b',
  '#10b981',
  '#06b6d4',
  '#3b82f6',
  '#6366f1',
  '#8b5cf6',
  '#ec4899',
  '#64748b',
];

/**
 * Chat sidebar's "Create Label" dialog — POSTs to POST /api/labels
 * (Api::LabelsController#create, params: title/color/description/
 * show_on_sidebar). Triggered from the LABELS section's "+" button in
 * ./index.tsx. On success, invalidates the same `['inbox-api', 'labels']`
 * query key hooks/messenger/use-chat-nav.ts reads, so the new label shows
 * up in the sidebar immediately without a manual refetch call here.
 */
const CreateLabelDialog = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(COLOR_SWATCHES[0]);
  const [showOnSidebar, setShowOnSidebar] = useState(true);

  useEffect(() => {
    if (!open) return;
    setTitle('');
    setDescription('');
    setColor(COLOR_SWATCHES[0]);
    setShowOnSidebar(true);
  }, [open]);

  const createMutation = useMutation({
    mutationFn: () =>
      createInboxApiLabel({
        label: {
          title: title.trim(),
          color,
          description: description.trim() || undefined,
          show_on_sidebar: showOnSidebar,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['inbox-api', 'labels'] });
      onClose();
    },
  });

  const errorMessage =
    (createMutation.error as any)?.response?.data?.error?.message ||
    (createMutation.error as any)?.message;

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="w-full max-w-sm rounded-2xl p-5">
        <DialogTitle className="text-sm font-bold text-gray-950 dark:text-white">
          Create Label
        </DialogTitle>
        <div className="mt-4 flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <FormLabel>Title</FormLabel>
            <Input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Billing, VIP, Urgent"
              autoFocus
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <FormLabel>Description</FormLabel>
            <Input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <FormLabel>Color</FormLabel>
            <div className="flex flex-wrap gap-2">
              {COLOR_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  onClick={() => setColor(swatch)}
                  className={`size-6 rounded-full ring-offset-2 transition-all ${
                    color === swatch ? 'ring-2 ring-gray-900 dark:ring-white' : ''
                  }`}
                  style={{ backgroundColor: swatch }}
                  title={swatch}
                />
              ))}
            </div>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
            <Checkbox checked={showOnSidebar} onCheckedChange={() => setShowOnSidebar((v) => !v)} />
            Show on sidebar
          </label>
          {errorMessage && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
              {errorMessage}
            </div>
          )}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={createMutation.isPending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={!title.trim() || createMutation.isPending}
            onClick={() => createMutation.mutate()}
          >
            {createMutation.isPending ? 'Creating…' : 'Create Label'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default CreateLabelDialog;
