import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CHANNEL_EXTRA_FIELDS } from '@/lib/channels/channel-type-mapping';
import { getChannelTypeDefinition } from '@/mock/inbox/channel-types';
import { asChannelTypeKey, useWizard } from './wizard-context';

/**
 * Generic Create Inbox step for every channel type that just needs a flat
 * form of provider fields — website/email/sms/facebook/instagram/telegram/
 * rcs (WhatsApp has its own three provider-specific steps instead, since
 * its three provider models don't share one field set — see
 * whatsapp-provider-step.tsx). Routed at /channels/inboxes/new/:channelType,
 * so reads the channel type from the URL rather than only from context —
 * that's what makes a direct deep link to e.g. .../new/facebook work even
 * if the user skipped the picker step.
 *
 * No footer Back/Continue pair — matches the reference screenshot's single
 * inline "Create ... Channel" CTA, same treatment as the WhatsApp steps.
 * Back navigation lives in the wizard shell's rail (see wizard-shell.tsx),
 * which is step-aware.
 */
const CreateInboxStep = () => {
  const navigate = useNavigate();
  const { channelType: channelTypeParam } = useParams<{ channelType: string }>();
  const channelType = asChannelTypeKey(channelTypeParam);
  const { draft, setDraft, setChannelField } = useWizard();

  const definition = getChannelTypeDefinition(channelType || undefined);
  const extraFields = channelType ? CHANNEL_EXTRA_FIELDS[channelType] || [] : [];

  useEffect(() => {
    if (channelType && draft.channelType !== channelType) {
      setDraft((prev) => ({ ...prev, channelType, name: '', channelFields: {} }));
    }
  }, [channelType, draft.channelType, setDraft]);

  if (
    !definition ||
    !definition.available ||
    channelType === 'whatsapp' ||
    channelType === 'voice'
  ) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-gray-500">This channel isn't available yet.</p>
        <Button type="button" variant="outline" onClick={() => navigate('/channels/inboxes/new')}>
          Back to Choose Channel
        </Button>
      </div>
    );
  }

  const missingRequiredField = extraFields.some(
    (f) => f.required && !(draft.channelFields[f.key] || '').trim(),
  );
  const canContinue = draft.name.trim().length > 0 && !missingRequiredField;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-6">
      <div className="flex flex-col gap-4">
        <div className="text-base font-bold text-gray-950 dark:text-white">
          {definition.label} channel
        </div>
        <p className="text-xs text-gray-500">{definition.description}</p>
        <div className="flex flex-col gap-1.5">
          <Label>Inbox Name</Label>
          <Input
            type="text"
            value={draft.name}
            onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
            placeholder="e.g. Support, Sales, Billing"
            autoFocus
          />
        </div>
        {extraFields.map((field) => (
          <div key={field.key} className="flex flex-col gap-1.5">
            <Label>
              {field.label}
              {field.required ? ' *' : ''}
            </Label>
            <Input
              type={field.sensitive ? 'password' : 'text'}
              value={draft.channelFields[field.key] || ''}
              onChange={(e) => setChannelField(field.key, e.target.value)}
              placeholder={field.placeholder}
            />
          </div>
        ))}
        <Button
          type="button"
          variant="channelCreate"
          size="lg"
          className="w-fit"
          disabled={!canContinue}
          onClick={() => navigate('/channels/inboxes/new/agents')}
        >
          Create {definition.label} Channel
        </Button>
      </div>
    </div>
  );
};

export default CreateInboxStep;
