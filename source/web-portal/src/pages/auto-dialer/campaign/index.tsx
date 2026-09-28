import { Icon } from '@/assets/icons/icon';
import SideDrawer from '@/components/custom/side-drawer';
import TableManager from '@/components/custom/table-manager';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { capitalizeFirstLetter, convertDateFormateApis, handleAlert } from '@/lib/utils';
import { campaignAnalytics, campaignList, deleteCampaign, playPauseCampaign } from '@/services/api';
import { CAMPAIGN_TYPE_NAME, campaignTypeOptions } from './const';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { IAutoDialer } from '../power-predictive/campaign-list';
import AlertConfirm from '@/components/custom/alert-confirm';
import { useNavigate } from 'react-router-dom';
import AddEditCampaign from './add-edit-campaign';

import AgentDetailsModal from './modal/agent-details-modal';
import CustomTooltip from '@/components/custom/custom-tooltip';
import moment from 'moment';
import { Input } from '@/components/ui/input';
import { SearchLine } from '@/assets/icons';
import useDebounce from '@/hooks/use-debounce';
import CustomSelect from '@/components/custom/custom-select';
import { ISELECTVALUE } from '@/interfaces/api-interfaces';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useCompanyFeatures } from '@/hooks/rbac';
import { Loader2, RefreshCcw } from 'lucide-react';
export interface ModalState {
  open: boolean;
  data: any[];
  type: string | null;
}
const Campaign = () => {
  const campaignStatusBadge: Record<string, { label: string; className: string }> = {
    PROCESSING: {
      label: 'Processing',
      className: 'bg-orange-50 border border-orange-200 text-orange-500',
    },
    COMPLETED: {
      label: 'Completed',
      className: 'bg-emerald-50 border border-emerald-200 text-emerald-600',
    },
    PAUSE: {
      label: 'Pause',
      className: 'bg-rose-50 border border-rose-200 text-rose-600',
    },
    NEW: {
      label: 'New',
      className: 'bg-sky-50 border border-sky-200 text-sky-600',
    },
  };

  const navigate = useNavigate();
  const [search, setSearch] = useState<string>('');
  const [campaignType, setCampaignType] = useState<ISELECTVALUE>();
  const queryClient: any = useQueryClient();
  const { features } = useCompanyFeatures();
  const campaignAccess = features?.plan_features?.campaign?.action;
  const [modalState, setModalState] = useState<ModalState>({
    open: false,
    type: null,
    data: [],
  });
  const debouncedSearch = useDebounce(search, 1000);

  const [drawerState, setDrawerState] = useState<{ isModalOpen: boolean; selectedCampaign: any }>({
    isModalOpen: false,
    selectedCampaign: null,
  });
  const [refreshingCampaignIds, setRefreshingCampaignIds] = useState<Record<string, boolean>>({});

  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState<IAutoDialer | null>(null);
  const { mutate: mutateStatus } = useMutation({
    mutationFn: playPauseCampaign,
    onSuccess: (data, variables) => {
      if (data?.status === 200) {
        queryClient.invalidateQueries(['getCampaignList']);
        if (variables?.campaignStatus === 'RESCHEDULED') {
          const queries = queryClient.getQueriesData({ queryKey: ['getCampaignListForPreview'] });
          let original: any = null;
          if (Array.isArray(queries)) {
            for (const [_, queryData] of queries) {
              console.log(_);

              const rows = (queryData as any)?.data?.data?.result?.rows;
              if (Array.isArray(rows)) {
                const found = rows.find((item: any) => item?._id === variables?.campaignId);
                if (found) {
                  original = found;
                  break;
                }
              }
            }
          }
          const duration = moment(original?.endDate).diff(moment(original?.startDate), 'days');
          const newStart = moment().format('MMM D, YYYY');
          const newEnd = moment().add(duration, 'days').format('MMM D, YYYY');
          console.log(newEnd, 'newEnd', newStart);

          handleAlert({
            // text: `Campaign has been rescheduled for the period: ${newStart} - ${newEnd}`,
            text: 'Campaign has been rescheduled successfully',
            type: 'success',
          });
        }
      }
    },
  });

  const { mutate: mutateDeleteCampaign, isPending: isPendingDeleteCampaign } = useMutation({
    mutationFn: deleteCampaign,
    onSuccess: (data) => {
      if (data?.data?.success) {
        handleAlert({
          text: data?.data?.message || 'Campaign Deleted Successfully!',
          type: 'success',
        });
        setShowDeleteConfirmation(null);
        queryClient.invalidateQueries(['getCampaignList']);
      }
    },
  });

  const { mutate: mutateCampaignAnalytics } = useMutation({
    mutationFn: campaignAnalytics,
    onSuccess: (response, variables) => {
      const analytics = response?.data?.data?.result;
      const campaignId = variables?.campaignId;

      if (!analytics || !campaignId) return;

      queryClient.setQueriesData({ queryKey: ['getCampaignListForPreview'] }, (oldData: any) => {
        if (!oldData?.data?.data?.result) return oldData;

        const existingResult = oldData.data.data.result;
        const rows = Array.isArray(existingResult?.rows) ? existingResult.rows : [];
        const updatedRows = rows.map((campaign: any) =>
          campaign?._id === campaignId ? { ...campaign, campaignAnalytics: analytics } : campaign,
        );

        return {
          ...oldData,
          data: {
            ...oldData.data,
            data: {
              ...oldData.data.data,
              result: {
                ...existingResult,
                rows: updatedRows,
              },
            },
          },
        };
      });
    },
    onSettled: (_response, _error, variables) => {
      const campaignId = variables?.campaignId;
      if (!campaignId) return;

      setRefreshingCampaignIds((prev) => {
        const next = { ...prev };
        delete next[campaignId];
        return next;
      });
    },
  });

  const onPlayPause = (props: IAutoDialer) => {
    const payload = {
      campaignId: props?._id,
      campaignStatus: props?.campaignStatus === 'PROCESSING' ? 'PAUSE' : 'PROCESSING',
    };
    mutateStatus(payload);
  };

  const onReSchedule = (props: IAutoDialer) => {
    const payload = {
      campaignId: props?._id,
      campaignStatus: 'RESCHEDULED',
    };
    mutateStatus(payload as any);
  };

  const handleNavigateToCallLogs = (
    type: 'COMPLETED' | 'DIALED' | 'NO ANSWER' | 'CALLBACK_SCHEDULED' | 'ALL',
    data: any,
  ) => {
    navigate('/campaign/all-campaigns/compaign-call-logs', { state: { type, data } });
  };

  const columns: any = [
    // {
    //   header: 'Date',
    //   accessorKey: 'createdAt',
    //   cell: ({ row }: any) => {
    //     const data = row?.original;
    //     return <div>{convertDateFormateApis(data?.createdAt, 'MMM D, YYYY')}</div>;
    //   },
    // },
    {
      header: 'Campaign Name',
      accessorKey: 'name',
      cell: ({ row }: any) => {
        const data = row?.original;
        return (
          <div>
            <div
              className="truncate sm:max-w-25 inline-block xl:max-w-35"
              title={capitalizeFirstLetter(data?.name)}
            >
              {capitalizeFirstLetter(data?.name)}
            </div>
            {/* <div className="text-xs italic">({CAMPAIGN_TYPE_NAME[data?.dialMethod]})</div> */}
          </div>
        );
      },
    },
    {
      header: 'Type',
      accessorKey: 'dialMethod',
      cell: ({ row }: any) => {
        const data = row?.original;
        return <div>{CAMPAIGN_TYPE_NAME[data?.dialMethod]}</div>;
      },
    },
    {
      header: 'Start/End Date',
      accessorKey: 'startDate',
      cell: ({ row }: any) => {
        const data = row?.original;
        return (
          <div>
            {convertDateFormateApis(data?.startDate, 'MMM D, YYYY')} -{' '}
            {convertDateFormateApis(data?.endDate, 'MMM D, YYYY')}
          </div>
        );
      },
    },
    {
      header: 'Status',
      accessorKey: 'campaignStatus',
      cell: ({ row }: any) => {
        const data = row?.original;
        const statusConfig = campaignStatusBadge[data?.campaignStatus] || {
          label: capitalizeFirstLetter(String(data?.campaignStatus || '').toLowerCase()),
          className: 'bg-slate-50 border border-slate-200 text-slate-600',
        };
        return (
          <div
            className={`xl:px-2 px-2 py-1 w-fit xl:min-w-[92px] text-center rounded-md text-xs font-medium ${statusConfig.className}`}
          >
            {statusConfig.label}
          </div>
        );
      },
    },
    {
      header: 'Leads',
      accessorKey: 'totalCount',
      cell: ({ row }: any) => {
        const count = row?.original?.campaignAnalytics?.assignedLeads || 0;
        return (
          <div
            className={`flex justify-center items-center ${count === 0 ? 'cursor-not-allowed' : 'cursor-pointer'}`}
            onClick={() => {
              if (count === 0) return;
              handleNavigateToCallLogs('ALL', row?.original);
            }}
          >
            <div className="inline-flex items-center justify-center min-w-5 min-h-5 px-1.5 py-0.5 text-xs font-medium text-white bg-primary rounded-full cursor-pointer hover:bg-primary/90">
              {count}
            </div>
          </div>
        );
      },
      meta: {
        textAlign: 'center',
      },
    },
    {
      header: 'Progress',
      accessorKey: 'campaignAnalytics',
      cell: ({ row }: any) => {
        const analytics = row?.original?.campaignAnalytics || {};
        const assignedLeads = Number(analytics?.assignedLeads) || 0;
        const connected = Number(analytics?.answeredLeads) || 0;
        const notAnswered = Number(analytics?.totalCallNotAnswered) || 0;
        const dnc = Number(analytics?.totalDnc) || 0;
        const pending = Number(analytics?.pendingLeads) || 0;
        const pendingPercentage = Number(analytics?.pendingPercentage) || 0;
        const connectedPercentage = Number(analytics?.answeredPercentage) || 0;
        const notAnsweredPercentage = Number(analytics?.notAnsweredPercentage) || 0;
        const dncPercentage = Number(analytics?.dncPercentage) || 0;
        const campaignId = row?.original?._id;
        const isRefreshing = !!refreshingCampaignIds[campaignId];

        return (
          <div className="flex items-center xl:min-w-[160px] w-full gap-2">
            <Popover>
              <PopoverTrigger asChild>
                <div className="flex-1 xl:min-w-[120px] cursor-pointer">
                  <div className="w-full bg-stone-300/50 rounded-xs h-4 relative overflow-hidden flex">
                    {pendingPercentage > 0 && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <div
                            className="h-full bg-slate-400 transition-all duration-300"
                            style={{ width: `${pendingPercentage}%` }}
                          />
                        </TooltipTrigger>
                        <TooltipContent side="top">Pending: {pendingPercentage}%</TooltipContent>
                      </Tooltip>
                    )}
                    {connectedPercentage > 0 && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <div
                            className="h-full bg-green-400 transition-all duration-300"
                            style={{ width: `${connectedPercentage}%` }}
                          />
                        </TooltipTrigger>
                        <TooltipContent side="top">
                          Connected: {connectedPercentage}%
                        </TooltipContent>
                      </Tooltip>
                    )}
                    {notAnsweredPercentage > 0 && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <div
                            className="h-full bg-orange-300 transition-all duration-300"
                            style={{ width: `${notAnsweredPercentage}%` }}
                          />
                        </TooltipTrigger>
                        <TooltipContent side="top">
                          No Answer: {notAnsweredPercentage}%
                        </TooltipContent>
                      </Tooltip>
                    )}
                    {dncPercentage > 0 && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <div
                            className="h-full bg-rose-500 transition-all duration-300"
                            style={{ width: `${dncPercentage}%` }}
                          />
                        </TooltipTrigger>
                        <TooltipContent side="top">DNC: {dncPercentage}%</TooltipContent>
                      </Tooltip>
                    )}
                  </div>
                </div>
              </PopoverTrigger>
              <PopoverContent className="w-80 p-3">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <div className="text-sm text-gray-900 font-semibold capitalize">
                      Dialed In Total
                    </div>
                    <div className="min-w-5 min-h-5 px-1.5 py-0.5 text-xs font-medium border border-300/50 bg-stone-100 hover:bg-stone-50 text-slate-500 rounded-sm">
                      {assignedLeads || 0}
                    </div>
                  </div>
                  <div className="border-t border-stone-300/50 flex flex-col gap-2 pt-2">
                    <div className="flex flex-col gap-0.5">
                      <div className="flex items-center gap-1 justify-between">
                        <span className="text-xs text-slate-500">Pending</span>
                        <div className="flex items-center gap-2 min-w-10">
                          <span className="text-xs text-slate-500 whitespace-nowrap font-medium text-start">
                            {pendingPercentage}%
                          </span>
                          <span className="text-xs text-slate-500 whitespace-nowrap">|</span>
                          <span className="text-xs text-slate-500 whitespace-nowrap font-medium text-start">
                            {pending} of {assignedLeads}
                          </span>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <div className="flex-1 min-w-[100px]">
                          <div className="w-full bg-slate-100 rounded-xs h-4 relative overflow-hidden">
                            <div
                              className="h-full bg-slate-400 rounded-xs transition-all duration-300 flex items-center justify-center"
                              style={{ width: `${pendingPercentage}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col gap-0.5">
                      <div className="flex items-center gap-1 justify-between">
                        <span className="text-xs text-slate-500">Answered</span>
                        <div className="flex items-center gap-2 min-w-10">
                          <span className="text-xs text-slate-500 whitespace-nowrap font-medium text-start">
                            {connectedPercentage}%
                          </span>
                          <span className="text-xs text-slate-500 whitespace-nowrap">|</span>
                          <span className="text-xs text-slate-500 whitespace-nowrap font-medium text-start">
                            {connected} of {assignedLeads}
                          </span>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <div className="flex-1 min-w-[100px]">
                          <div className="w-full bg-green-100 rounded-xs h-4 relative overflow-hidden">
                            <div
                              className="h-full bg-green-400 rounded-xs transition-all duration-300 flex items-center justify-center"
                              style={{ width: `${connectedPercentage}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col gap-0.5">
                      <div className="flex items-center gap-1 justify-between">
                        <span className="text-xs text-slate-500">No Answer</span>
                        <div className="flex items-center gap-2 min-w-10">
                          <span className="text-xs text-slate-500 whitespace-nowrap font-medium text-start">
                            {notAnsweredPercentage}%
                          </span>
                          <span className="text-xs text-slate-500 whitespace-nowrap">|</span>
                          <span className="text-xs text-slate-500 whitespace-nowrap font-medium text-start">
                            {notAnswered} of {assignedLeads}
                          </span>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <div className="flex-1 min-w-[100px]">
                          <div className="w-full bg-orange-100 rounded-xs h-4 relative overflow-hidden">
                            <div
                              className="h-full bg-orange-300 rounded-xs transition-all duration-300 flex items-center justify-center"
                              style={{ width: `${notAnsweredPercentage}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col gap-0.5">
                      <div className="flex items-center gap-1 justify-between">
                        <span className="text-xs text-slate-500">DNC</span>
                        <div className="flex items-center gap-2 min-w-10">
                          <span className="text-xs text-slate-500 whitespace-nowrap font-medium text-start">
                            {dncPercentage}%
                          </span>
                          <span className="text-xs text-slate-500 whitespace-nowrap">|</span>
                          <span className="text-xs text-slate-500 whitespace-nowrap font-medium text-start">
                            {dnc} of {assignedLeads}
                          </span>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <div className="flex-1 min-w-[100px]">
                          <div className="w-full bg-rose-100 rounded-xs h-4 relative overflow-hidden">
                            <div
                              className="h-full bg-rose-500 rounded-xs transition-all duration-300 flex items-center justify-center"
                              style={{ width: `${dncPercentage}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </PopoverContent>
            </Popover>
            <button
              type="button"
              className="w-6 h-6 rounded-full flex items-center justify-center text-slate-500 hover:text-primary hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed"
              disabled={isRefreshing || !campaignId}
              onClick={(event) => {
                event.stopPropagation();
                if (!campaignId || isRefreshing) return;

                setRefreshingCampaignIds((prev) => ({ ...prev, [campaignId]: true }));
                mutateCampaignAnalytics({ campaignId });
              }}
            >
              {isRefreshing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCcw className="w-4 h-4" />
              )}
            </button>
          </div>
        );
      },
      enableSorting: false,
    },
    // {
    //   header: (
    //     <div className="flex justify-between flex-col items-center">
    //       <p className="text-center ">Call Status</p>
    //       <div className="flex justify-center pt-1 w-3/3">
    //         <small className="border-r border-white last:border-0 pr-2 leading-none font-normal text-center w-1/3">
    //           Dialed
    //         </small>
    //         <small className="border-r border-white last:border-0 px-2 leading-none font-normal text-center w-1/3">
    //           Connected
    //         </small>
    //         <small className="border-r border-white last:border-0 pl-2 leading-none font-normal text-center w-1/3">
    //           No Answer
    //         </small>
    //       </div>
    //     </div>
    //   ),
    //   accessorKey: 'passed',
    //   cell: ({ row }: any) => (
    //     <div className="flex items-center justify-around">
    //       <div className="flex items-center w-3/3">
    //         <p className="border-r border-white last:border-0 pr-2 leading-none font-normal w-1/3 flex justify-center ">
    //           <div
    //             className="min-w-6 min-h-6 px-1.5 py-0.5 flex items-center justify-center rounded-full bg-red-100 text-red-500 cursor-pointer text-xs font-medium"
    //             onClick={() => handleNavigateToCallLogs('DIALED', row?.original)}
    //           >
    //             {row?.original?.campaignAnalytics?.dialedLeads || 0}
    //           </div>
    //         </p>
    //         <p className="border-r border-white last:border-0 px-2 leading-none font-normal w-1/3 flex justify-center">
    //           <div
    //             className="min-w-6 min-h-6 px-1.5 py-0.5 flex items-center justify-center rounded-full bg-green-100 text-green-500 cursor-pointer text-xs font-medium"
    //             onClick={() => handleNavigateToCallLogs('COMPLETED', row?.original)}
    //           >
    //             {row?.original?.campaignAnalytics?.answeredLeads || 0}
    //           </div>
    //         </p>
    //         <p className="border-r border-white last:border-0 pl-2 leading-none font-normal w-1/3 flex justify-center">
    //           <div
    //             className="min-w-6 min-h-6 px-1.5 py-0.5 flex items-center justify-center rounded-full bg-orange-100 text-orange-500 cursor-pointer text-xs font-medium"
    //             onClick={() => handleNavigateToCallLogs('NO ANSWER', row?.original)}
    //           >
    //             {row?.original?.campaignAnalytics?.totalCallNotAnswered || 0}
    //           </div>
    //         </p>
    //       </div>
    //     </div>
    //   ),
    // },
    {
      header: 'Members',
      accessorKey: 'members',
      cell: ({ getValue }: any) => {
        let members = [];
        try {
          const parsed =
            typeof getValue() === 'string' ? JSON.parse(getValue() || '[]') : getValue();
          members = Array.isArray(parsed)
            ? Array.from(new Map(parsed?.map((item: any) => [item?.user_uuid, item]))?.values())
            : [];
        } catch (error) {
          console.error('Error parsing members JSON:', error);
        }

        if (!Array.isArray(members) || members?.length === 0) {
          return <div>No members</div>;
        }

        const memberCount = members.length;

        const tooltipContent = (
          <div className="flex flex-col gap-1 max-w-xs">
            <div className="font-semibold text-sm mb-1">
              {memberCount} {memberCount === 1 ? 'Member' : 'Members'}
            </div>
            <div
              className="text-xs max-h-40 overflow-y-auto [&::-webkit-scrollbar]:w-1 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-gray-400 [&::-webkit-scrollbar-thumb]:rounded-full"
              style={{
                scrollbarWidth: 'thin',
                scrollbarColor: '#9ca3af transparent',
              }}
            >
              {members?.map((item: any, index: number) => {
                const memberName = `${item?.first_name} ${item?.last_name}`;
                const username = item?.label || memberName?.trim() || 'Unknown';
                return (
                  <div key={index} className="py-1 border-b border-gray-300 last:border-0">
                    {username}
                  </div>
                );
              })}
            </div>
          </div>
        );

        return (
          <CustomTooltip text={tooltipContent} side="top" className="max-w-xs">
            <div className="flex justify-center items-center cursor-pointer">
              <div className="inline-flex items-center justify-center min-w-5 min-h-5 px-1.5 py-0.5 text-xs font-medium text-white bg-primary rounded-full cursor-pointer hover:bg-primary/90">
                {memberCount || 0}
              </div>
            </div>
          </CustomTooltip>
        );
      },
      meta: {
        textAlign: 'center',
      },
    },
    {
      header: 'Actions',
      accessorKey: 'action',
      cell: ({ row }: any) => {
        const data = row?.original || {};
        const now = moment();
        const start = data?.startDate ? moment.utc(data.startDate).local() : null;
        const end = data?.endDate ? moment.utc(data.endDate).local() : null;
        const isDisabled =
          data?.campaignStatus === 'COMPLETED' ||
          (start && now.isBefore(start, 'day')) ||
          (end && now.isAfter(end, 'day'));
        // Reschedule is active when: campaign is expired OR status is PROCESSING/PAUSE
        // But never for COMPLETED campaigns
        const isExpired = !!(end && now.isAfter(end, 'day'));
        const isRescheduleEnabled = data?.campaignStatus !== 'COMPLETED' && isExpired;
        return (
          <span className="flex gap-1 xl:gap-2 items-center">
            {campaignAccess?.summary && (
              <CustomTooltip text="View Summary" side="top">
                <span
                  onClick={() =>
                    navigate('/campaign/all-campaigns/compaign-record', {
                      state: { campaignDetails: data, campaignId: data?._id },
                    })
                  }
                  className="cursor-pointer flex items-center justify-center rounded-full w-8 h-8 bg-gray-100 text-gray-900/80 hover:bg-primary hover:text-white"
                >
                  <Icon name="EyeLine" className="w-4 h-4" />
                </span>
              </CustomTooltip>
            )}
            {campaignAccess?.pause && (
              <CustomTooltip text={'Reschedule Campaign'} side="top">
                <span
                  onClick={() => {
                    if (isRescheduleEnabled) onReSchedule(data);
                  }}
                  className={`flex items-center justify-center rounded-full w-8 h-8 transition-colors ${!isRescheduleEnabled
                    ? 'cursor-not-allowed opacity-50 bg-gray-100 text-gray-400'
                    : 'cursor-pointer bg-gray-100 text-gray-900/80 hover:bg-primary hover:text-white'
                    }`}
                >
                  <Icon name="CalendarIcon" className="w-4 h-4" />
                </span>
              </CustomTooltip>
            )}
            {campaignAccess?.pause && (
              <CustomTooltip
                text={data?.campaignStatus === 'PROCESSING' ? 'Pause Campaign' : 'Play Campaign'}
                side="top"
              >
                <span
                  onClick={() => {
                    if (!isDisabled) onPlayPause(data);
                  }}
                  className={`flex items-center justify-center rounded-full w-8 h-8 ${isDisabled
                    ? 'cursor-not-allowed opacity-50 bg-gray-100 text-gray-400'
                    : 'cursor-pointer bg-gray-100 text-gray-900/80 hover:bg-primary hover:text-white'
                    }`}
                >
                  <Icon
                    name={data?.campaignStatus === 'PROCESSING' ? 'PauseCircle' : 'PlayLine'}
                    className="w-4 h-4"
                  />
                </span>
              </CustomTooltip>
            )}
            {campaignAccess?.edit && (
              <CustomTooltip text="Edit Campaign" side="top">
                <span
                  // className={`cursor-pointer bg-gray-100 text-gray-900/80 hover:bg-primary hover:text-white flex items-center justify-center rounded-full w-8 h-8 `}
                  className={`flex items-center justify-center rounded-full w-8 h-8 ${data?.campaignStatus === 'PROCESSING' || isDisabled
                    ? 'cursor-not-allowed opacity-50 bg-gray-100 text-gray-400'
                    : 'cursor-pointer bg-gray-100 text-gray-900/80 hover:bg-gray-900/80 hover:text-white'
                    }`}
                  onClick={() => {
                    if (data?.campaignStatus === 'PROCESSING' || isDisabled) return;
                    setDrawerState({ selectedCampaign: data, isModalOpen: true });
                  }}
                >
                  <Icon
                    name="EditStrokIcon"
                    className={`w-4 h-4 ${data?.campaignStatus === 'PROCESSING' ? '' : ''}`}
                  />
                </span>
              </CustomTooltip>
            )}
            {campaignAccess?.delete && (
              <CustomTooltip text="Delete Campaign" side="top">
                <span
                  className={`flex items-center justify-center rounded-full w-8 h-8 ${data?.campaignStatus === 'PROCESSING'
                    ? 'cursor-not-allowed opacity-50 bg-gray-100 text-gray-400'
                    : 'cursor-pointer bg-red-100 text-red-500 hover:bg-red-500 hover:text-white'
                    }`}
                  onClick={() => {
                    if (data?.campaignStatus === 'PROCESSING') return;
                    setShowDeleteConfirmation(data);
                  }}
                >
                  <Icon
                    name="TrashBin"
                    className={`w-5 h-5 ${data?.campaignStatus === 'PROCESSING' ? '' : ''}`}
                  />
                </span>
              </CustomTooltip>
            )}
          </span>
        );
      },
    },
  ];
  return (
    <>
      <section className="flex min-h-0 flex-1 w-full min-w-0 flex-col overflow-hidden bg-gray-200/15">
        <div className="shrink-0 flex min-h-[65px] flex-col sm:flex-row items-start justify-between gap-3 border-b border-gray-200 bg-white p-3 lg:flex-row lg:items-center">
          <p className="text-gray-900 font-semibold text-lg flex items-center gap-1">Campaigns</p>
          <div className="filters flex w-full min-w-0 flex-col gap-2 sm:flex-row sm:flex-nowrap md:items-center lg:flex-1 sm:justify-end">
            <div className="w-full min-w-0  sm:w-[240px] xl:flex-none">
              <Input
                placeholder="Search"
                className="min-h-9 rounded-lg pl-10"
                IconPosition="left-0 pl-2 inset-y-0"
                value={search}
                onChange={(e) => {
                  const value = e.target.value;
                  if (value.startsWith(' ')) return;
                  setSearch(e.target.value);
                }}
                maxLength={50}
                Icon={<SearchLine className=" text-gray-700" />}
              />
            </div>
            <div className="flex gap-2 items-center">
              <CustomSelect
                isClearable
                placeholder="Select campaign type"
                options={campaignTypeOptions || []}
                handleChange={(e: ISELECTVALUE) => setCampaignType(e)}
                value={campaignType}
                inputClass="team_chat"
                className="w-full min-w-0 md:flex-1 md:basis-0 sm:w-[185px] xl:w-[240px] xl:flex-none"
              />
              {campaignAccess?.add && (
                <Button
                  variant={'outline'}
                  onClick={() => setDrawerState((prev) => ({ ...prev, isModalOpen: true }))}
                  className="min-h-9 w-full shrink-0 xs:w-auto"
                >
                  Add Campaign
                </Button>
              )}
            </div>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 w-full min-w-0 flex-col gap-2 overflow-y-auto p-3">
          {/* <div className="grid grid-cols-4 gap-3">
            <Card
              label="NEW"
              status="NEW"
              icon={<ArrowBigUp />}
              bgColor="bg-ucass-primary-200"
              textColor="text-primary"
            />
            <Card
              label="RUNNING"
              status="PROCESSING"
              icon={<LucideBike />}
              bgColor="bg-yellow-100"
              textColor="text-yellow-500"
            />
            <Card
              label="PAUSED"
              status="PAUSE"
              icon={<CirclePause />}
              bgColor="bg-red-100"
              textColor="text-red-500"
            />
            <Card
              label="COMPLETED"
              status="COMPLETED"
              icon={<CircleCheckBig />}
              bgColor="bg-green-100"
              textColor="text-green-500"
            />
          </div> */}
          <div className="flex w-full min-w-0 flex-col gap-2 pb-1">
            <p className="text-gray-900 text-sm md:max-w-3xl">
              A campaign lets you organize and manage outbound calling or messaging activities for
              targeted users or contacts.
            </p>
            <TableManager
              {...{
                columns,
                fetcherKey: 'getCampaignListForPreview',
                fetcherFn: campaignList,
                emptyTablePlaceholder: 'No campaigns found',
                descriptionEmptyTable: 'Create a campaign to start ',
                extraParams: {
                  ...(debouncedSearch ? { search: debouncedSearch } : {}),

                  filters: [
                    ...(campaignType?.value
                      ? [{ key: 'dialMethod', value: campaignType?.value }]
                      : []),
                  ],
                  sort: { key: 'createdAt', desc: true },
                },
                customClass: 'w-full ',
              }}
            />
          </div>
        </div>
      </section>
      {drawerState?.isModalOpen && (
        <SideDrawer
          isOpen={drawerState?.isModalOpen}
          title={
            drawerState?.selectedCampaign
              ? `Update (${drawerState?.selectedCampaign?.name})`
              : `Add Campaign`
          }
          isTab={false}
          enableResponsive
          headerClassName="min-h-8 px-4 sm:px-5"
          handleClose={() => setDrawerState({ selectedCampaign: null, isModalOpen: false })}
          content={
            <div className="h-full ">
              <div className="h-full sm:min-w-[640px] md:min-w-0">
                <AddEditCampaign
                  drawerState={drawerState?.isModalOpen}
                  setDrawerState={() =>
                    setDrawerState({ selectedCampaign: null, isModalOpen: false })
                  }
                  selectedCampaign={drawerState?.selectedCampaign}
                />
              </div>
            </div>
          }
        />
      )}
      {modalState?.open && (
        <AgentDetailsModal modalState={modalState} setModalState={setModalState} />
      )}

      {!!showDeleteConfirmation && (
        <AlertConfirm
          {...{
            apiLoading: isPendingDeleteCampaign,
            onConfirm: () => {
              mutateDeleteCampaign(showDeleteConfirmation?._id);
            },
            open: !!showDeleteConfirmation,
            setOpen: () => {
              setShowDeleteConfirmation(null);
            },
          }}
        />
      )}
    </>
  );
};

export default Campaign;
