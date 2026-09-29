import { CircleDollarSign } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useDialpad } from '@/hooks/use-dialpad';
import { checkFeatureGate } from '@/lib/feature-gate';
import { ABSOLUTE } from '@/pages/admin-settings/billing/billing-sections';
import { INSUFFICIENT_INTL_CREDIT_BODY, INSUFFICIENT_INTL_CREDIT_TITLE } from '../session-status';

type DialpadCreditNoticeViewProps = {
  canOpenBilling: boolean;
  onAddFunds: () => void;
};

// Presentational half, kept separate so tests need no router or providers.
export const DialpadCreditNoticeView = ({ canOpenBilling, onAddFunds }: DialpadCreditNoticeViewProps) => (
  <div
    role="alert"
    className="rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2 text-[12px] text-amber-900 max-[380px]:px-2 max-[380px]:text-[11px] sm:px-3"
  >
    <p className="flex items-start gap-2 font-semibold">
      <CircleDollarSign className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 break-words">{INSUFFICIENT_INTL_CREDIT_TITLE}</span>
    </p>
    <p className="mt-1 break-words">{INSUFFICIENT_INTL_CREDIT_BODY}</p>
    {canOpenBilling ? (
      <button
        type="button"
        onClick={onAddFunds}
        className="mt-2 w-full rounded-full bg-primary px-3 py-1.5 text-[12px] font-semibold text-white transition hover:bg-primary sm:w-auto"
      >
        Add funds
      </button>
    ) : (
      <p className="mt-1 text-amber-800">Ask an admin on your account to add funds.</p>
    )}
  </div>
);

// Billing is admin-only, so the button uses the same gate as the billing routes.
const DialpadCreditNotice = () => {
  const navigate = useNavigate();
  const { closeDialpad } = useDialpad();
  const { features, companyFeatures, IS_ADMIN } = useCompanyFeatures();
  const canOpenBilling = checkFeatureGate(
    { adminOnly: true },
    { features, companyFeatures, IS_ADMIN },
  ).allowed;

  return (
    <DialpadCreditNoticeView
      canOpenBilling={canOpenBilling}
      onAddFunds={() => {
        closeDialpad();
        navigate(ABSOLUTE('purchase'));
      }}
    />
  );
};

export default DialpadCreditNotice;
