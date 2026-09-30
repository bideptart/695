import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label as FormLabel } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import type { TeamFormValues } from '@/hooks/channels/use-teams';

interface TeamFormProps {
  initialValues?: TeamFormValues;
  submitButtonText: string;
  submitInProgress?: boolean;
  onSubmit: (values: TeamFormValues) => void;
}

/**
 * Name / description / "auto-assign" fields -- the React equivalent of
 * Floatchat-web-app's TeamForm.vue, used by both create-team.tsx and
 * edit-team.tsx. Deliberately just this step (no member picking) --
 * member-selector.tsx is a separate step/page, same split the reference
 * draws between its Create/CreateTeam.vue and Create/AddAgents.vue.
 */
const TeamForm = ({ initialValues, submitButtonText, submitInProgress, onSubmit }: TeamFormProps) => {
  const [name, setName] = useState(initialValues?.name || '');
  const [description, setDescription] = useState(initialValues?.description || '');
  const [allowAutoAssign, setAllowAutoAssign] = useState(
    initialValues?.allowAutoAssign ?? true,
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSubmit({ name: name.trim(), description: description.trim(), allowAutoAssign });
  };

  return (
    <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
      <div className="flex flex-col gap-1.5">
        <FormLabel>Name</FormLabel>
        <Input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Support, Sales, Onboarding"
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
      <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
        <Checkbox
          checked={allowAutoAssign}
          onCheckedChange={() => setAllowAutoAssign((v) => !v)}
        />
        Automatically assign conversations to team members
      </label>
      <div className="flex justify-end pt-2">
        <Button type="submit" variant="primary" disabled={!name.trim() || submitInProgress}>
          {submitInProgress ? 'Saving…' : submitButtonText}
        </Button>
      </div>
    </form>
  );
};

export default TeamForm;
