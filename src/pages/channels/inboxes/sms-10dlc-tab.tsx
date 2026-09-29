import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { getSms10dlcRegistration } from '@/services/api/inbox-api';
import type { Sms10dlcRegistrationState } from '@/services/api/inbox-api';

/**
 * 10DLC tab of the SMS inbox settings page (inbox-api
 * docs/sms-inbox-10dlc-plan.md). US carriers only deliver business texts from
 * a local (10-digit) number once it's on an approved A2P 10DLC campaign.
 *
 *  - Twilio: live status from GET /api/sms_10dlc/registrations/:inboxId
 *    (inbox-api asks Twilio). Registration itself happens in Admin Settings >
 *    Compliance > 10DLC.
 *  - Your numbers: registered through the platform's own number provider, not
 *    per inbox; the company's brand lives in Compliance.
 */
type Provider = 'twilio' | 'numbers';

const STATE_COPY: Record<Sms10dlcRegistrationState, { label: string; tone: 'ok' | 'wait' | 'bad' | 'none'; help: string }> = {
  registered: {
    label: 'Registered',
    tone: 'ok',
    help: 'This number is on an approved campaign and carriers have confirmed it.',
  },
  campaign_verified_number_status_unknown: {
    label: 'Campaign approved',
    tone: 'ok',
    help: "The number's campaign is approved. Twilio doesn't report each number's carrier status, so this is the latest we can confirm.",
  },
  pending_registration: {
    label: 'Pending',
    tone: 'wait',
    help: 'The number has been added to a campaign and is waiting for carrier approval. This can take a few days.',
  },
  registered_outside_app: {
    label: 'Registered in Twilio',
    tone: 'ok',
    help: "This number is on an approved campaign that was set up directly in Twilio, not from this app.",
  },
  external_pending: {
    label: 'Pending in Twilio',
    tone: 'wait',
    help: 'This number is in a Twilio Messaging Service whose campaign was set up outside this app and is not approved yet.',
  },
  failed: {
    label: 'Failed',
    tone: 'bad',
    help: 'Carriers rejected this number. Check the campaign in Compliance > 10DLC.',
  },
  not_registered: {
    label: 'Not registered',
    tone: 'bad',
    help: 'Texts from this US number may be blocked or filtered until it is added to an approved campaign.',
  },
  unknown: {
    label: 'Unknown',
    tone: 'none',
    help: "We couldn't reach Twilio to check this number.",
  },
};

const TONE_CLASS = {
  ok: 'bg-green-100 text-green-700 dark:bg-green-950/40 dark:text-green-300',
  wait: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  bad: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
  none: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
};

const COMPLIANCE_PATH = '/admin-settings/compliance/brands';

const Sms10dlcTab = ({ inboxId, provider }: { inboxId: string; provider: Provider }) => {
  const navigate = useNavigate();
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['inbox-api', 'sms-10dlc-registration', inboxId],
    queryFn: () => getSms10dlcRegistration(inboxId).then((res) => res.data.data),
    enabled: provider === 'twilio' && Boolean(inboxId),
    staleTime: 60 * 1000,
    retry: false,
  });

  if (provider !== 'twilio') {
    return (
      <div className="flex max-w-xl flex-col gap-3 pt-4">
        <p className="text-sm text-gray-700 dark:text-gray-200">
          {"Numbers bought here are enabled for SMS through the platform's number provider. Your company's own 10DLC brand and campaigns are managed in Compliance."}
        </p>
        <Button type="button" variant="outline" className="w-fit" onClick={() => navigate(COMPLIANCE_PATH)}>
          Open Compliance › 10DLC
        </Button>
      </div>
    );
  }

  const twilioCompliancePath = `${COMPLIANCE_PATH}?provider=twilio`;
  const state = data?.registration_state;
  const copy = state ? STATE_COPY[state] : null;
  const errorMessage =
    (error as any)?.response?.status === 403
      ? 'Only company admins can see 10DLC registration.'
      : (error as any)?.response?.data?.error?.message || "Couldn't load 10DLC status.";

  return (
    <div className="flex max-w-xl flex-col gap-4 pt-4">
      <p className="text-xs text-gray-500">
        US carriers only deliver business texts from a local number once it is on an approved A2P
        10DLC campaign.
      </p>

      <div className="flex flex-col gap-2 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
        <Label>Registration</Label>
        {isLoading && <span className="text-sm text-gray-500">Checking with Twilio…</span>}
        {isError && <span className="text-sm text-red-600">{errorMessage}</span>}
        {copy && (
          <>
            <span className={`w-fit rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${TONE_CLASS[copy.tone]}`}>
              {copy.label}
            </span>
            <p className="text-xs text-gray-500">{copy.help}</p>
          </>
        )}
        {data?.campaign_sid && (
          <p className="text-xs text-gray-500">
            Campaign {data.campaign_sid}
            {data.campaign_status ? ` · ${data.campaign_status}` : ''}
          </p>
        )}
        {data?.assignment?.failure_reason && (
          <p className="text-xs text-red-600">{data.assignment.failure_reason}</p>
        )}
        {data?.error && <p className="text-xs text-gray-400">{data.error}</p>}
      </div>

      <div className="flex gap-2">
        <Button type="button" variant="primary" className="w-fit" onClick={() => navigate(twilioCompliancePath)}>
          {state === 'not_registered' ? 'Register in Compliance' : 'Open Compliance › 10DLC'}
        </Button>
        <Button type="button" variant="outline" className="w-fit" disabled={isFetching} onClick={() => refetch()}>
          {isFetching ? 'Checking…' : 'Check again'}
        </Button>
      </div>
    </div>
  );
};

export default Sms10dlcTab;
