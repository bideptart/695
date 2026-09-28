import { Navigate } from 'react-router-dom';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useUser } from '@/hooks/use-user';
import Loader from '@/components/custom/loader';

const AdminSettingsIndexRedirect = () => {
  const { features, user_info } = useCompanyFeatures();
  const { loader } = useUser();

  // If user details are still loading, show a loading spinner
  if (loader || !user_info) {
    return (
      <div className="flex h-full w-full items-center justify-center p-5">
        <Loader variant="blue" size="lg" />
      </div>
    );
  }

  const IS_ADMIN = user_info?.role === 'ADMIN';

  if (IS_ADMIN) {
    return <Navigate to="company-info" replace />;
  }

  const permissions = features?.plan_features;
  if (permissions?.account_setting?.access?.SITE?.action?.view) {
    return <Navigate to="company-info" replace />;
  }

  if (permissions?.account_setting?.access?.USER?.action?.view) {
    return <Navigate to="users/extension" replace />;
  }

  if (permissions?.virtual_numbers?.action?.view) {
    return <Navigate to="numbers/all" replace />;
  }

  if (permissions?.phone_system_action?.action?.view) {
    return <Navigate to="phone/preferences" replace />;
  }

  if (permissions?.ai?.IS_SHOW) {
    return <Navigate to="knowledge/ai-settings" replace />;
  }

  if (permissions?.billing?.action?.view) {
    return <Navigate to="billing/plan" replace />;
  }

  if (permissions?.calling_rates?.action?.view) {
    return <Navigate to="calling-rates/outbound-rates" replace />;
  }

  if (permissions?.omni_channel?.action?.view) {
    return <Navigate to="social-media-channels" replace />;
  }

  return <Navigate to="/403" replace />;
};

export default AdminSettingsIndexRedirect;
