import TwilioChannelStep from './twilio-channel-step';
import { useWizard } from './wizard-context';

/**
 * /channels/inboxes/new/whatsapp/twilio — WhatsApp via Twilio
 * (Channel::TwilioSms, medium: "whatsapp"). The form itself is shared with
 * SMS via Twilio -- see twilio-channel-step.tsx.
 */
const WhatsappTwilioStep = () => {
  const { setDraft, setSelectedProvider } = useWizard();

  return (
    <TwilioChannelStep
      title="WhatsApp via Twilio"
      description="Connect a WhatsApp-enabled Twilio number or service."
      namePlaceholder="e.g. WhatsApp (Twilio)"
      numberLabel="WhatsApp Phone Number"
      ctaLabel="Create WhatsApp Channel"
      onMount={() => {
        setSelectedProvider('twilio');
        setDraft((prev) => ({ ...prev, channelType: 'whatsapp' }));
      }}
    />
  );
};

export default WhatsappTwilioStep;
