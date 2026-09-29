import { useSearchParams } from 'react-router-dom';

export type ComplianceProvider = 'numbers' | 'twilio';

/**
 * "Your numbers | Twilio" switch on Compliance > 10DLC Brands/Campaigns
 * (inbox-api docs/sms-inbox-10dlc-plan.md). Your numbers = the existing
 * registry flow (sms-api); Twilio = brands/campaigns registered through a
 * company's own Twilio account (inbox-api). Kept in the URL (?provider=twilio)
 * so a link from an SMS inbox's 10DLC tab lands on the right view.
 */
export const useComplianceProvider = (): [ComplianceProvider, (p: ComplianceProvider) => void] => {
  const [params, setParams] = useSearchParams();
  const provider: ComplianceProvider = params.get('provider') === 'twilio' ? 'twilio' : 'numbers';
  const setProvider = (p: ComplianceProvider) => {
    const next = new URLSearchParams(params);
    if (p === 'twilio') next.set('provider', 'twilio');
    else next.delete('provider');
    setParams(next, { replace: true });
  };
  return [provider, setProvider];
};

const ProviderSwitch = ({ value, onChange }: { value: ComplianceProvider; onChange: (p: ComplianceProvider) => void }) => (
  <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-xs font-medium">
    {(
      [
        { key: 'numbers', label: 'Your numbers' },
        { key: 'twilio', label: 'Twilio' },
      ] as const
    ).map((option) => (
      <button
        key={option.key}
        type="button"
        onClick={() => onChange(option.key)}
        className={`rounded-md px-3 py-1.5 transition-colors ${
          value === option.key ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800'
        }`}
      >
        {option.label}
      </button>
    ))}
  </div>
);

export default ProviderSwitch;
