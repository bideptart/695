import PageSidebarLayout from '@/layout/page-sidebar-layout';
import { SuspenseOutlet } from '@/components/custom/route-suspense';
import Sidebar from './sidebar';

const Monitoring = () => {
  return (
    <div className="sm:flex flex-col md:flex-row xs:gap-1 md:gap-0 w-full">
      <PageSidebarLayout title="Monitoring" content={<Sidebar />} isTab={false} />
      <SuspenseOutlet />
    </div>
  );
};

export default Monitoring;
