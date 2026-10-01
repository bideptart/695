import TwilioChannelStep from './twilio-channel-step';
import { useWizard } from './wizard-context';

/**
 * /channels/inboxes/new/sms/twilio — SMS via the customer's own Twilio account
 * (Channel::TwilioSms, medium: "sms"). US numbers also need A2P 10DLC, which is
 * registered from Admin Settings > Compliance > 10DLC once the inbox exists.
 */
const SmsTwilioStep = () => {
  const { setDraft, setSmsProvider } = useWizard();

  return (
    <TwilioChannelStep
      title="SMS via Twilio"
      description="Connect a Twilio number or Messaging Service from your own Twilio account."
      namePlaceholder="e.g. Support SMS (Twilio)"
      numberLabel="Twilio Phone Number"
      ctaLabel="Create SMS Channel"
      onMount={() => {
        setSmsProvider('twilio');
        setDraft((prev) => ({ ...prev, channelType: 'sms' }));
      }}
    />
  );
};

export default SmsTwilioStep;
