import PageSidebarLayout from '@/layout/page-sidebar-layout';
import { SuspenseOutlet } from '@/components/custom/route-suspense';
import Sidebar from './sidebar';

const Integration = () => {
  return (
    <div className="sm:flex flex-col md:flex-row xs:gap-1 md:gap-0 w-full min-w-0 overflow-hidden">
      <PageSidebarLayout isTab={false} title="Integration" content={<Sidebar />} />
      <SuspenseOutlet />
    </div>
  );
};

export default Integration;
