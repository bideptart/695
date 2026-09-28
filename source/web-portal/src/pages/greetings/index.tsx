import PageSidebarLayout from '@/layout/page-sidebar-layout';
import { SuspenseOutlet } from '@/components/custom/route-suspense';
import Sidebar from './sidebar';

const Greetings = () => {
  return (
    <>
      <PageSidebarLayout isTab={false} title="Greetings" content={<Sidebar />} />
      <SuspenseOutlet />
    </>
  );
};

export default Greetings;
