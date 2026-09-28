import PageSidebarLayout from '@/layout/page-sidebar-layout';
import Sidebar from './sidebar';
import { SuspenseOutlet } from '@/components/custom/route-suspense';

const AdminSettings = () => {
  return (
    <div className="flex h-full min-h-0 w-full flex-col gap-1 lg:flex-row lg:gap-0">
      <PageSidebarLayout isTab={false} title="Admin Hub" content={<Sidebar />} />
      <div className="flex min-h-0 min-w-0 flex-1">
        <SuspenseOutlet />
      </div>
    </div>
  );
};

export default AdminSettings;
