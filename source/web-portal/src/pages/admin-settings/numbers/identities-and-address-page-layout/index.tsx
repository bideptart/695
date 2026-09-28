import { Icon } from '@/assets/icons/icon';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useLocation, useNavigate } from 'react-router-dom';
import Identities from './Identities';
import Addresses from './addresses';
import Verification from './verification';
import { Input } from '@/components/ui/input';
import { useState } from 'react';
import useDebounce from '@/hooks/use-debounce';
// import { Button } from '@/components/ui/button';
// import { Plus, SearchLine } from '@/assets/icons';
import { SearchLine } from '@/assets/icons';
import SideDrawer from '@/components/custom/side-drawer';
import CreateNewAddress from './addresses/create-new-address';
const routeObj = {
  identities: '/admin-settings/numbers/identities',
  addresses: '/admin-settings/numbers/addresses',
  verifications: '/admin-settings/numbers/verifications',
};
const IdentitiesAndAddressesPageLayout = () => {
  const [search, setSearch] = useState<string>('');
  const debouncedSearch = useDebounce(search, 800);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const getActiveTab = pathname?.split('/')[pathname?.split('/')?.length - 1];
  const activeTab = getActiveTab?.toLocaleLowerCase();
  const [drawerState, setDrawerState] = useState({
    addNewAddress: false,
  });
  const handleClose = (drawerName: string) =>
    setDrawerState((prev) => ({ ...prev, [drawerName]: false }));

  const handleTabChange = (route: string) => {
    navigate(routeObj[route as keyof typeof routeObj]);
    setSearch('');
  };

  const RenderTabComponents = {
    identities: <Identities search={debouncedSearch} />,
    addresses: <Addresses search={debouncedSearch} />,
    verifications: <Verification search={debouncedSearch} />,
  };

  const tabList = ['Identities', 'Addresses', 'Verifications'];
  // const handleNewAddress = () => setDrawerState((prev) => ({ ...prev, addNewAddress: true }));
  return (
    <>
      <section className="w-full flex flex-col bg-gray-200/15">
        <div className="flex flex-col sm:flex-row items-center justify-between p-3 border-b border-gray-200 min-h-[65px] bg-white">
          <p className="text-gray-900 font-semibold text-lg flex items-center gap-1">
            Numbers
            <div className="-rotate-90 text-gray-800">
              <Icon name="ChevronIcon" className="w-5 h-5" />
            </div>
            <span className="text-primary text-md capitalize">{activeTab}</span>
          </p>
          <div className="flex gap-2 filters">
            <Input
              placeholder="Search"
              className="pl-10 w-full min-h-9 rounded-lg"
              IconPosition="left-0 pl-2 inset-y-0"
              value={search}
              onChange={(e) => {
                const value = e.target.value;
                if (value.startsWith(' ')) return;
                setSearch(e.target.value);
              }}
              Icon={<SearchLine className=" text-gray-700" />}
            />
            {/* {activeTab == 'addresses' && (
              <Button className="rounded-xl" variant={'outline'} onClick={handleNewAddress}>
                <Plus className="w-3 h-3" /> Add New Address
              </Button>
            )} */}
          </div>
        </div>
        <Tabs
          defaultValue={activeTab}
          value={activeTab}
          onValueChange={handleTabChange}
          className="flex w-full"
        >
          <div className="border-b border-gray-200 w-full bg-white">
            <TabsList className="flex text-sm font-semibold text-center p-0 rounded-none min-h-10">
              {tabList?.map((tab: any) => {
                return (
                  <TabsTrigger
                    className="data-[state=active]:border-b-2 data-[state=active]:border-b-primary data-[state=active]:text-primary border-b-2 px-6 text-gray-700 cursor-pointer h-full rounded-none w-2/4 m-auto relative flex gap-1 bg-transparent font-semibold data-[state=active]:shadow-2xs "
                    value={tab?.toLocaleLowerCase()}
                  >
                    {tab}
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </div>

          <TabsContent value={activeTab}>
            {RenderTabComponents[activeTab as keyof typeof RenderTabComponents]}
          </TabsContent>
        </Tabs>
      </section>
      {drawerState.addNewAddress && (
        <SideDrawer
          title="Add New Address"
          isOpen={drawerState.addNewAddress}
          isTab={false}
          handleClose={() => handleClose('addNewAddress')}
          content={<CreateNewAddress />}
        />
      )}
    </>
  );
};

export default IdentitiesAndAddressesPageLayout;
