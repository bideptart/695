import { Input } from '@/components/ui/input';
import { siteDelete, siteList } from '@/services/api';
import { useEffect, useMemo, useState } from 'react';
import CompanyDetails from './company-details';
import CompanyRecord from './company-record';
import CompanySettingsCard from './company-settings-card';
import CompanyLogo from './company-logo';
import SetupGuide from '@/components/mcm/setup-guide';
import { Button } from '@/components/ui/button';
import NewSiteSteps from './new-site-steps';
import AlertConfirm from '@/components/custom/alert-confirm';
import { useDiscardConfirm } from '@/hooks/use-discard-confirm';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { upsertSite, siteList as fetchSiteList } from '@/services/api';
import { handleAlert } from '@/lib/utils';
import { SearchLine } from '@/assets/icons';
import SideDrawer from '@/components/custom/side-drawer';
import { useNavigate, useParams } from 'react-router-dom';
import { Icon } from '@/assets/icons/icon';
import { useCompanyFeatures } from '@/hooks/rbac';
import { Building2, Clock3, MapPin, MapPinIcon, PhoneOutgoing } from 'lucide-react';
import LocationCard from './location-card';
import LocationFacts from './location-facts';
import useDebounce from '@/hooks/use-debounce';
import Loader from '@/components/custom/loader';
import { useUser } from '@/hooks/use-user';

/* A section heading inside the page: icon tile, title, one line. */
const SectionTitle = ({
  icon,
  title,
  text,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
}) => (
  <div className="flex items-start gap-2.5">
    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-ucass-primary-200 text-primary">
      {icon}
    </span>
    <div className="min-w-0">
      <h2 className="text-base font-semibold text-gray-900">{title}</h2>
      <p className="text-xs text-gray-600">{text}</p>
    </div>
  </div>
);

const CompanyInfo = () => {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState<string>('');
  const debouncedSearch = useDebounce(search, 1000);
  const [rowData, setRowData] = useState<any>({});
  const [drawerState, setDrawerState] = useState<any>(false);
  const [drawerState2, setDrawerState2] = useState<any>(false);
  const [isSiteFormDirty, setIsSiteFormDirty] = useState(false);
  const { attemptClose: attemptCloseSiteDrawer, discardConfirmProps: siteDiscardConfirmProps } =
    useDiscardConfirm({
      isDirty: isSiteFormDirty,
      onClose: () => setDrawerState2(false),
      headerText: 'Discard this location?',
      message: "What you've entered for this location hasn't been saved.",
    });

  /* A location is opened from its own URL rather than only from a click, so it
     can be linked to, reloaded and sent to someone. The drawer stays — it is a
     good way to show a location — but it is no longer that location's only
     address. */
  const navigate = useNavigate();
  const { locationId } = useParams();
  const [open, setOpen] = useState(false);
  const { user } = useUser();
  const isTrial = user?.company_info?.is_trial === 'Y';
  const { features } = useCompanyFeatures();
  const siteAccess = features?.plan_features?.account_setting?.access?.SITE?.action;
  const canViewSites = Boolean(siteAccess?.view);
  const canAddSites = Boolean(siteAccess?.add);
  const canEditSites = Boolean(siteAccess?.edit);
  const canDeleteSites = Boolean(siteAccess?.delete);

  const { mutate: mutateSiteDelete, isPending } = useMutation({
    mutationKey: ['siteDelete'],
    mutationFn: siteDelete,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['siteList'] });
      handleAlert({ text: 'Location deleted successfully', type: 'success' });
      setOpen(false);
    },
  });
  const { data: sites = [], isLoading: isSitesLoading } = useQuery({
    queryKey: ['siteList'],
    queryFn: () =>
      siteList({
        page: 1,
        limit: 1000,
      }),
    enabled: canViewSites,
    select: (data: any) => data?.data?.data?.result?.rows || [],
  });

  const defaultSite = useMemo(
    () => sites.find((site: any) => site?.is_default === '1') || null,
    [sites],
  );

  const filteredSites = useMemo(() => {
    const nameSearch = debouncedSearch?.trim()?.toLowerCase();
    const nonDefaultSites = sites.filter((site: any) => site?.is_default !== '1');
    if (!nameSearch) return nonDefaultSites;

    return nonDefaultSites.filter((site: any) => site?.name?.toLowerCase()?.includes(nameSearch));
  }, [sites, debouncedSearch]);

  const handleNewSite = () => {
    if (isTrial) return;

    if (!canAddSites) {
      return handleAlert({
        text: 'This feature is not available in your current plan. Please upgrade',
        type: 'error',
      });
    }
    setDrawerState2(true);
    setRowData({});
  };

  const handleViewSite = (site: any) => {
    if (!canViewSites) {
      return handleAlert({
        text: 'You do not have permission to view locations',
        type: 'error',
      });
    }
    /* Navigating opens the drawer through the effect below, so a click and a
       pasted URL take exactly the same path. */
    navigate(`/admin-settings/company/locations/${site?.uuid}`);
  };

  /* Opens the drawer for whichever location the URL names. Runs once the list
     has arrived, because the drawer needs the whole record and the URL carries
     only an id. An id that matches nothing is ignored rather than opening an
     empty drawer. */
  useEffect(() => {
    if (!locationId || !sites.length) return;
    const match = sites.find((site: any) => site?.uuid === locationId);
    if (!match) return;
    setRowData(match);
    setDrawerState(true);
  }, [locationId, sites]);

  /* Choosing the main location.
     
     Established systems treat this as a real setting; inbound calls fail when
     it is wrong; ours only ever displayed which location was marked. There is no
     dedicated endpoint, so the flag is sent through the ordinary site save.
     
     Whether the API honours an is_default it has never been sent before is not
     knowable from here, so the result is checked rather than assumed: the list is
     re-read and, if the flag did not move, the admin is told it was refused
     instead of being shown a success message for something that did not happen. */
  const { mutate: makeMainLocation, isPending: isSettingMain } = useMutation({
    mutationFn: (site: any) =>
      upsertSite({
        siteUUID: site?.uuid,
        name: site?.name,
        address: site?.address,
        country: site?.country,
        state: site?.state,
        city: site?.city,
        postal_code: site?.postal_code,
        timezone: site?.timezone,
        is_default: '1',
      }),
    onSuccess: async (response: any, site: any) => {
      queryClient.invalidateQueries({ queryKey: ['siteList'] });

      /* Prefer the write's own response. Only re-read if it did not echo the
         updated row, and if that read does not contain the row at all (it can
         sit past the first page on a large org) treat the 2xx write as done
         rather than telling the admin it was refused. */
      const updated = response?.data?.data?.result;
      let moved: boolean | undefined =
        updated?.uuid === site?.uuid ? String(updated?.is_default) === '1' : undefined;

      if (moved === undefined) {
        const fresh: any = await fetchSiteList({ page: 1, limit: 200 });
        const rows: any[] = fresh?.data?.data?.result?.rows || [];
        const row = rows.find((r: any) => r?.uuid === site?.uuid);
        moved = row ? String(row?.is_default) === '1' : true;
      }

      handleAlert({
        text: moved
          ? `${site?.name || 'That location'} is now your main location.`
          : 'The change was not accepted, so your main location is unchanged.',
        type: moved ? 'success' : 'error',
      });
    },
    onError: () => {
      handleAlert({
        text: 'Could not change the main location. Nothing was changed.',
        type: 'error',
      });
    },
  });

  const handleEditSite = (site: any) => {
    if (isTrial || !canEditSites) return;
    setDrawerState2(true);
    setRowData(site);
  };

  const handleOfficeRules = (site: any) => {
    if (!canEditSites || !site?.uuid) return;
    navigate(`/admin-settings/company/locations/${site.uuid}/policies`);
  };

  const handleDeleteSite = (site: any, isDefault: boolean) => {
    if (isDefault || !canDeleteSites) return;
    setRowData(site);
    setOpen(true);
  };

  /* Layout (3 Oct): a left-aligned header, then two sections - Company
     (details and logo side by side, then phone rules) and Locations (what a
     location decides as three short tiles, a compact toolbar, and one card
     style for every location, main first). Same data, actions and rights. */
  return (
    <section className="mcm-company flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-gray-200/15">
      <div className="mcm-company-head flex flex-none items-center gap-3 border-b border-gray-200 bg-white px-5 py-3.5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ucass-primary-200 text-primary">
          <Building2 className="h-5 w-5" />
        </span>
        <div className="min-w-0 text-left">
          <h1 className="text-lg font-bold text-gray-900">Company &amp; Locations</h1>
          <p className="text-xs text-gray-500">
            Your company record and every place it operates from: address, timezone and the people
            who work there.
          </p>
        </div>
      </div>
      {!canViewSites ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-3 sm:px-5">
          <div className="mx-auto flex w-full max-w-[1100px] min-h-0 flex-col gap-4">
            <div className="rounded-xl border border-dashed border-gray-300 bg-white px-4 py-8 text-center">
              <p className="text-sm font-semibold text-gray-900">
                You do not have permission to view sites
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-6 pt-4 sm:px-5">
          <div className="mx-auto flex w-full max-w-[1100px] min-h-0 flex-col gap-4">
            {/* Above the company record: it is the thing a new admin should read
                first, and it disappears once everything is done. */}
            <SetupGuide companyInfo={user?.company_info} />

            {/* The logo sits inside the company card, beside the address: as a
                card of its own beside it, it left an empty gap under the
                shorter company card. No "Company" heading - the page header
                already says it and the card carries the company's name. */}
            <div id="setup-company-record" className="rounded-xl">
              <CompanyRecord
                companyInfo={user?.company_info}
                defaultSite={defaultSite}
                aside={<CompanyLogo inline />}
              />
            </div>

            {/* Company-wide rules belong on the company screen, which is where
                established systems put them and where an admin looks. The editor
                itself stays under Phone System - one editor, one record. */}
            <CompanySettingsCard />

            <div
              id="setup-locations"
              className="mt-2 flex flex-col gap-3 md:flex-row md:items-end md:justify-between"
            >
              <SectionTitle
                icon={<MapPin className="h-4 w-4" />}
                title="Locations"
                text="Each place your company works from, all under one billing account."
              />
              <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center md:w-auto">
                <div className="w-full sm:w-56">
                  <Input
                    placeholder="Search locations"
                    className="h-9 min-h-9 rounded-lg pl-10"
                    IconPosition="left-0 pl-2 inset-y-0"
                    value={search}
                    onChange={(e) => {
                      const value = e.target.value;
                      if (value.startsWith(' ')) return;
                      setSearch(e.target.value);
                    }}
                    Icon={<SearchLine className="text-gray-500" />}
                  />
                </div>
                {/* Comparing locations is a different job from reading one, and
                    it needs a table rather than a column of cards. */}
                <Button
                  className="h-9 min-h-9 rounded-lg"
                  variant={'outline'}
                  onClick={() => navigate('/admin-settings/company/location-management')}
                >
                  <MapPin className="mr-1 h-4 w-4" />
                  Manage all
                </Button>
                {!isTrial && canViewSites && canAddSites && (
                  <Button
                    className="h-9 min-h-9 rounded-lg"
                    variant={'primary'}
                    onClick={() => handleNewSite()}
                  >
                    <Icon name="Plus" className="mr-1 h-4 w-4" />
                    New location
                  </Button>
                )}
              </div>
            </div>

            {/* A location is not a label: it decides how calls behave for
                everyone assigned to it. Three short tiles say what. */}
            <ul className="grid gap-2.5 sm:grid-cols-3">
              {[
                {
                  icon: <Clock3 className="h-4 w-4" />,
                  title: 'The clock',
                  text: 'Opening hours run in its timezone.',
                },
                {
                  icon: <PhoneOutgoing className="h-4 w-4" />,
                  title: 'The number shown',
                  text: 'What people here show when they call out.',
                },
                {
                  icon: <MapPinIcon className="h-4 w-4" />,
                  title: 'The address on record',
                  text: 'Used for local numbers and regulatory checks.',
                },
              ].map((item) => (
                <li
                  key={item.title}
                  className="flex items-start gap-2.5 rounded-xl border border-gray-200 bg-white px-3 py-2.5"
                >
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-ucass-primary-200 text-primary">
                    {item.icon}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-gray-900">{item.title}</span>
                    <span className="block text-xs text-gray-600">{item.text}</span>
                  </span>
                </li>
              ))}
            </ul>

            {/* The main location keeps its original card (blue top edge, its
                own layout) - the user preferred it to the shared card. */}
            {defaultSite ? (
              <div className="rounded-xl border-t-3 border-primary bg-white shadow-sm">
                <div className="flex gap-3 p-4">
                  <div className="relative flex h-12 w-12 items-center justify-center rounded-xl bg-ucass-primary-200 text-primary">
                    <Icon name="CompayIcon" className="h-6 w-6" />
                    <span className="absolute bottom-0 -right-1 h-3 w-3 rounded-full border border-white bg-green-500" />
                  </div>
                  <div className="flex flex-1 flex-col">
                    <div className="flex flex-wrap items-start gap-3 border-b border-gray-200 pb-4">
                      <div className="flex min-w-[220px] flex-1 flex-wrap items-center gap-2">
                        <button
                          type="button"
                          className="cursor-pointer text-left text-sm font-semibold text-primary"
                          onClick={() => handleViewSite(defaultSite)}
                        >
                          {defaultSite?.name || '---'}
                        </button>
                        <span className="rounded-sm bg-ucass-primary-200 px-2 py-1 text-xs font-semibold capitalize text-primary">
                          Main location
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <p className="text-xs text-gray-500">
                          Location ID:{' '}
                          {defaultSite?.site_id || defaultSite?.id || defaultSite?.uuid || '---'}
                        </p>
                        {!isTrial && canEditSites && (
                          <Button
                            type="button"
                            variant="outline"
                            className="h-8 rounded-full px-3 text-xs"
                            onClick={() => handleOfficeRules(defaultSite)}
                          >
                            Office rules
                          </Button>
                        )}
                        {!isTrial && canEditSites && (
                          <button
                            type="button"
                            aria-label="Edit the default location"
                            title="Edit the default location"
                            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-gray-200 bg-gray-100 text-gray-500 hover:bg-primary hover:text-white"
                            onClick={() => handleEditSite(defaultSite)}
                          >
                            <Icon name="EditStrokIcon" className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3">
                      <div className="flex items-start gap-2">
                        <MapPinIcon className="h-4 w-4 text-primary" />
                        <div>
                          <p className="text-[11px] font-semibold capitalize tracking-wide text-gray-500">
                            Primary Address
                          </p>
                          <p className="text-sm font-medium text-gray-700">
                            {defaultSite?.address || '---'}
                          </p>
                        </div>
                      </div>
                    </div>
                    <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                      <div className="space-y-1">
                        <p className="text-[11px] font-semibold capitalize tracking-wide text-gray-500">
                          Country
                        </p>
                        <p className="text-sm font-semibold text-gray-700">
                          {defaultSite?.country || '---'}
                        </p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-[11px] font-semibold capitalize tracking-wide text-gray-500">
                          State
                        </p>
                        <p className="text-sm font-semibold text-gray-700">
                          {defaultSite?.state || '---'}
                        </p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-[11px] font-semibold capitalize tracking-wide text-gray-500">
                          City
                        </p>
                        <p className="text-sm font-semibold text-gray-700">
                          {defaultSite?.city || '---'}
                        </p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-[11px] font-semibold capitalize tracking-wide text-gray-500">
                          Postal Code
                        </p>
                        <p className="text-sm font-semibold text-gray-700">
                          {defaultSite?.postal_code || '---'}
                        </p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-[11px] font-semibold capitalize tracking-wide text-gray-500">
                          Timezone
                        </p>
                        <p className="text-sm font-semibold text-gray-700">
                          {defaultSite?.timezone || '---'}
                        </p>
                      </div>
                    </div>
                    <LocationFacts site={defaultSite} />
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-gray-300 bg-white px-4 py-8 text-center">
                <p className="text-sm font-semibold text-gray-900">No main location yet</p>
              </div>
            )}

            <div className="flex w-full flex-col gap-3">
              {isSitesLoading ? (
                <div className="rounded-xl border border-gray-200 bg-white px-4 py-8">
                  <div className="flex items-center justify-center">
                    <Loader variant="blue" size="md" />
                  </div>
                </div>
              ) : !filteredSites.length ? (
                <div className="flex flex-col items-center gap-1 rounded-xl border border-dashed border-gray-300 bg-white px-4 py-7 text-center">
                  <MapPin className="h-5 w-5 text-gray-400" />
                  <p className="text-sm font-semibold text-gray-900">
                    {search ? 'No locations match your search' : 'No other locations yet'}
                  </p>
                  <p className="text-xs text-gray-600">
                    {search
                      ? 'Try a different name or city.'
                      : 'Add one for each office or region your company works from.'}
                  </p>
                </div>
              ) : (
                filteredSites.map((site: any) => {
                  const isDefault = site?.is_default === '1';
                  const siteId = site?.site_id || site?.id || site?.uuid || '---';
                  return (
                    <LocationCard
                      key={site?.uuid || siteId}
                      site={site}
                      isMain={isDefault}
                      canEdit={canEditSites}
                      canDelete={canDeleteSites}
                      isTrial={isTrial}
                      isSettingMain={isSettingMain}
                      onView={handleViewSite}
                      onOfficeRules={handleOfficeRules}
                      onEdit={handleEditSite}
                      onMakeMain={makeMainLocation}
                      onDelete={handleDeleteSite}
                    />
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
      {drawerState && (
        <SideDrawer
          width="min(1040px, 84vw)"
          isOpen={drawerState}
          isTab={false}
          handleClose={() => setDrawerState(false)}
          content={<CompanyDetails data={rowData} />}
        />
      )}
      {drawerState2 && (
        <SideDrawer
          width="min(1040px, 84vw)"
          isOpen={drawerState2}
          title={rowData?.uuid ? 'Update location' : 'New location'}
          handleClose={attemptCloseSiteDrawer}
          isTab={false}
          enableResponsive
          content={
            <NewSiteSteps
              data={rowData}
              handleClose={() => setDrawerState2(false)}
              onCancel={attemptCloseSiteDrawer}
              onDirtyChange={setIsSiteFormDirty}
            />
          }
        />
      )}

      <AlertConfirm {...siteDiscardConfirmProps} />
      <AlertConfirm
        {...{
          apiLoading: isPending,
          onConfirm: () => {
            if (!canDeleteSites) return;
            mutateSiteDelete(rowData?.uuid);
          },
          open,
          setOpen,
        }}
      />
    </section>
  );
};

export default CompanyInfo;
