/* No-login preview harness for the Licensing screens. It is a separate Vite entry
   (licensing-preview.html), published as a public sample-data preview; nothing
   in the app imports it. Mounts the shell, the Super Admin pages and the sign-up flow with the
   in-memory driver (the dev server selects it). Routes use a hash so a single
   html file serves every screen:
     /licensing-preview.html#/admin-settings/licensing/subscription/people
     /licensing-preview.html#/admin-settings/licensing-admin/dashboard
     /licensing-preview.html#/sign-up/licensing?planId=...&isTrial=true */
import { createRoot } from 'react-dom/client';
import { HashRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import '@/index.css';
import '@/components/mcm/mcm-page.css';

import Licensing from '../index';
import LicensingSuperAdmin from '../super-admin';
import SignUpLicensing from '@/pages/signup-licensing';
import { forcePreviewDriver, loadDriver } from '../driver';

forcePreviewDriver();

/* The live app sets --primary from the organisation's brand colour; use the 695 blue. */
document.documentElement.style.setProperty('--primary', '#2563eb');
document.documentElement.style.setProperty('--primary-foreground', '#ffffff');

/* The live app renders these pages inside the Admin area wrapper. */
function AdminWrap({ children }: { children: React.ReactNode }) {
  return <div className="mcm-page mcm-admin" style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>{children}</div>;
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

/* Handy for the screenshot script: window.__lic.demo is the in-memory api. */
loadDriver().then((d) => {
  (window as unknown as { __lic: unknown }).__lic = d;
});

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <HashRouter>
      <Routes>
        <Route path="/admin-settings/billing/:tab?/:sub?" element={<AdminWrap><Licensing /></AdminWrap>} />
        <Route path="/admin-settings/licensing-admin/:page?/:sub?" element={<LicensingSuperAdmin />} />
        <Route path="/sign-up/licensing" element={<SignUpLicensing />} />
        <Route path="*" element={<AdminWrap><Licensing /></AdminWrap>} />
      </Routes>
    </HashRouter>
    <ToastContainer />
  </QueryClientProvider>,
);
