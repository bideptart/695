import React from 'react';
import { Navigate } from 'react-router-dom';
import AccessDenied from '@/components/access-denied';
import UpgradeRequired from '@/components/plan-upgrade-required';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useUser } from '@/hooks/use-user';
import { checkFeatureGate, type FeatureGuard } from '@/lib/feature-gate';

interface ProtectedRouteProps {
  element: React.ReactElement;
  guard?: FeatureGuard;
  trialRestricted?: boolean;
  /* What this route is called in the navigation, so a refusal can name it
     rather than saying "this section". */
  sectionName?: string;
}

/* The gate itself moved to lib/feature-gate.ts so the menu row that opens a
   screen asks exactly what the route asks. It used to read both halves from
   `features`, and hid the Video row from non-admins the route let in. */
const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  element,
  guard,
  trialRestricted = false,
  sectionName,
}) => {
  const { features, companyFeatures, IS_ADMIN } = useCompanyFeatures();
  const { user } = useUser();

  if (trialRestricted && user?.company_info?.is_trial === 'Y') {
    return <UpgradeRequired />;
  }

  const outcome = checkFeatureGate(guard, { features, companyFeatures, IS_ADMIN });

  if (outcome.allowed) return element;

  /* An administrator-only page is not an upgrade problem, so this must not
     offer them a bigger plan. It says so in place rather than redirecting: a
     silent bounce to the dashboard reads as a broken link, and the tab strip
     cannot help someone who arrived from a bookmark or a pasted address. */
  if (outcome.refusedBy === 'adminOnly') {
    return <AccessDenied section={sectionName} />;
  }

  return IS_ADMIN ? (
    <UpgradeRequired featureKey={outcome.key ?? undefined} />
  ) : (
    <Navigate to="/dashboard" replace />
  );
};

export default ProtectedRoute;
