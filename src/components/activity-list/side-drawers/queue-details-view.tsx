import { Icon } from '@/assets/icons/icon';
import CustomAvatar from '@/components/custom/custom-avatar';
import CustomTooltip from '@/components/custom/custom-tooltip';
import Loader from '@/components/custom/loader';
import CallHistoryLogs from '@/components/call-history-logs';
import { getDepartmentAndCallLogs } from '@/services/api';
import { useQuery } from '@tanstack/react-query';
import { safeJSONParse } from '../constants';
import { PRIORITY_WORD, parseCallRoutingRecord } from '@/lib/call-routing-record';

const QueueDetailsView = ({ rowData }: { rowData: any }) => {
  const { callID, forward_type = '' } = rowData || {};

  const { data: departmentData = {}, isLoading: isPendingDepartmentList } = useQuery({
    queryKey: ['getDepartmentAndCallLogs', callID, forward_type],
    queryFn: () => getDepartmentAndCallLogs({ call_id: callID, type: forward_type }),
    select: (data) => data?.data?.data?.result || {},
    enabled: !!callID,
  });

  const rawQueueResult = Array.isArray(departmentData?.result)
    ? departmentData?.result?.[0] || {}
    : departmentData?.result || {};
  const queueInfo = rawQueueResult?.queue || rawQueueResult || {};
  const hasQueueInfo = Object?.keys(queueInfo || {})?.length > 0;

  const {
    members = '[]',
    manager = '{}',
    forward_call_actions = '{}',
    name = '',
    extension = '',
    description = '',
    site = '{}',
  } = queueInfo;

  const { call_handling = {} } = forward_call_actions || {};
  const { failover = {} } = call_handling;

  const departmentMembers: any = safeJSONParse(members, []);
  const managerInfo: any = safeJSONParse(manager, {});
  const siteInfo: any = safeJSONParse(site, {});
  const transformedCalls = departmentData?.calls || [];
  const routing = parseCallRoutingRecord(rowData?.call_flow);

  return (
    <>
      {isPendingDepartmentList ? (
        <div className="flex items-center justify-center h-full">
          <Loader variant="blue" size="sm" />
        </div>
      ) : (
        <div className="flex flex-col gap-3 pt-3 h-[calc(100vh_-_10.3rem)] overflow-auto">
          {routing && (
            <div className="bg-white p-3 border border-gray-200 rounded-xl">
              <div className="font-semibold text-gray-900 truncate text-md mb-2">
                How this call was routed
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 border border-gray-200 bg-gray-100 rounded-xl p-3 text-sm">
                {routing.callback && (
                  <div>
                    <p className="font-medium text-gray-900">Callback</p>
                    <p className="text-gray-500">
                      {routing.callback.requested
                        ? `Asked to be called back${routing.callback.position ? ` at position ${routing.callback.position}` : ''}${routing.callback.waited !== null ? ` after ${routing.callback.waited}s` : ''}`
                        : routing.callback.accepted
                          ? `Return call${routing.callback.waitBefore ? `, ${routing.callback.waitBefore}s waited before` : ''}${routing.callback.waitAfter !== null ? `, ${routing.callback.waitAfter}s after` : ''}`
                          : routing.callback.outcome === 'declined'
                            ? 'Return call declined by the caller'
                            : 'Return call not accepted'}
                    </p>
                  </div>
                )}
                <div>
                  <p className="font-medium text-gray-900">Round</p>
                  <p className="text-gray-500">
                    {routing.round && routing.rounds ? `${routing.round} of ${routing.rounds}` : '--'}
                  </p>
                </div>
                <div>
                  <p className="font-medium text-gray-900">Skills asked for</p>
                  <p className="text-gray-500">
                    {routing.skills.length
                      ? `${routing.skills.join(', ')}${routing.bar && routing.bar > 1 ? ` at ${routing.bar}+ stars` : ''}`
                      : 'None'}
                    {routing.dropped ? ' (dropped by widening)' : ''}
                    {routing.waived ? ' (nobody held it, ignored)' : ''}
                  </p>
                </div>
                <div>
                  <p className="font-medium text-gray-900">Caller chose</p>
                  <p className="text-gray-500">{routing.caller.length ? routing.caller.join(', ') : '--'}</p>
                </div>
                <div>
                  <p className="font-medium text-gray-900">Priority</p>
                  <p className="text-gray-500">
                    {routing.priority ? PRIORITY_WORD[routing.priority] || String(routing.priority) : '--'}
                    {routing.held > 0
                      ? ` · held for another caller ${routing.held} time${routing.held === 1 ? '' : 's'}`
                      : ''}
                  </p>
                </div>
              </div>
              {routing.reason && (
                <p className="text-xs text-gray-500 mt-2">
                  Last decision: {routing.reason}
                  {routing.polls ? ` (${routing.polls} look${routing.polls === 1 ? '' : 's'} for someone free)` : ''}
                </p>
              )}
            </div>
          )}
          {hasQueueInfo ? (
            <>
              <div className="bg-white p-3 border border-gray-200 rounded-xl">
                <div className="font-semibold text-gray-900 truncate text-md mb-2">Queue Info</div>
                <div className="grid grid-cols-4 gap-4 border border-gray-200 bg-gray-100 rounded-xl p-3">
                  <div>
                    <p className="font-medium text-gray-900">Name</p>
                    <p className="text-sm text-gray-500">{name || '--'}</p>
                  </div>
                  <div>
                    <p className="font-medium text-gray-900">Location</p>
                    <p className="text-sm text-gray-500">
                      {siteInfo?.label || siteInfo?.name || ''}
                    </p>
                  </div>
                  <div>
                    <p className="font-medium text-gray-900">Extension</p>
                    <p className="text-sm text-gray-500">{extension || '--'}</p>
                  </div>
                  <div>
                    <p className="font-medium text-gray-900">Description</p>
                    <p className="text-gray-800 text-sm">
                      {description || 'No description provided'}
                    </p>
                  </div>
                  <div>
                    <p className="font-medium text-gray-900">If no one answers</p>
                    <div className="flex gap-4">
                      <div>
                        <p className="text-sm text-gray-800">Type</p>
                        <p className="text-sm text-gray-500">{failover?.type || '--'}</p>
                      </div>
                      <div>
                        <p className="text-sm text-gray-800">Forward Number</p>
                        <p className="text-sm text-gray-500">{failover?.value || '--'}</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-gray-200 rounded-xl p-3">
                <p className="font-semibold text-gray-900 truncate text-md">Department Manager</p>
                <div className="w-full mt-2">
                  <div className="flex items-center justify-between border border-gray-200 bg-gray-100 rounded-xl p-3">
                    <CustomAvatar
                      name={managerInfo?.label}
                      showPresence
                      size="40"
                      extension={managerInfo?.extension}
                      image={managerInfo?.profile}
                    />
                    <div className="flex flex-col w-[calc(100%_-_3.5rem)]">
                      <div className="flex items-center justify-between gap-2">
                        <p className="capitalize text-md truncate">{managerInfo?.label}</p>
                        <div className="flex gap-1">
                          <Icon name="Grid" className="w-4 h-4 text-gray-500" />
                          <span className="text-gray-500 text-xs">
                            {managerInfo?.extension || managerInfo?.value || '--'}
                          </span>
                        </div>
                      </div>
                      <small className="text-primary text-[10px]">{managerInfo?.role}</small>
                      <small className="text-gray-500 truncate text-sm">
                        <CustomTooltip text={managerInfo?.email}>
                          <span>{managerInfo?.email}</span>
                        </CustomTooltip>
                      </small>
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-gray-200 rounded-xl p-3">
                <p className="font-semibold text-gray-900 truncate text-md mb-2">Members</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {departmentMembers?.length ? (
                    departmentMembers?.map((member: any) => {
                      const isMemberMatched = transformedCalls?.some(
                        (item: { destination_number: string }) =>
                          item?.destination_number === member?.value,
                      );
                      return (
                        <div
                          className={`flex items-center justify-between border ${isMemberMatched ? 'border-green-500' : 'border-red-500'} bg-gray-100 rounded-xl p-3`}
                          key={member?.uuid}
                        >
                          <CustomAvatar
                            name={member?.label}
                            showPresence
                            extension={member?.extension}
                            image={member?.profile}
                          />
                          <div className="flex flex-col w-[calc(100%_-_3.5rem)]">
                            <div className="flex items-center justify-between gap-2">
                              <p className="capitalize text-sm truncate">{member?.label}</p>
                              <div className="flex gap-1">
                                <Icon name="Grid" className="w-4 h-4 text-gray-500" />
                                <span className="text-gray-500 text-xs">
                                  {member?.extension || member?.value || '--'}
                                </span>
                              </div>
                            </div>
                            <small className="text-primary text-[10px]">{member?.role}</small>
                            <small className="text-gray-500 truncate text-sm flex justify-between">
                              <CustomTooltip text={member?.email}>
                                <span>{member?.email}</span>
                              </CustomTooltip>
                              <span
                                className={`${isMemberMatched ? 'text-green-500' : 'text-red-500'} text-xs`}
                              >
                                {isMemberMatched ? 'Call Picked' : 'Call Not Picked'}
                              </span>
                            </small>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <p className="text-sm text-gray-500">No members found in this department.</p>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="bg-white p-3 border border-gray-200 rounded-xl">
              <div className="font-semibold text-gray-900 truncate text-md mb-2">Queue Info</div>
              {transformedCalls?.length ? (
                <p className="text-sm text-gray-500">Queue details for this call.</p>
              ) : (
                <p className="text-sm text-gray-500">
                  Queue details are unavailable for this call.
                </p>
              )}
            </div>
          )}

          {transformedCalls?.length > 0 && <CallHistoryLogs data={transformedCalls || []} />}
        </div>
      )}
    </>
  );
};
export default QueueDetailsView;
