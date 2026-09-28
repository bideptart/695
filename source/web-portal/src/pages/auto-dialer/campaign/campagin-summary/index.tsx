import { campaignAnalytics } from '@/services/api';
import { useMutation } from '@tanstack/react-query';
import { ArrowLeft, Loader2, RefreshCcw } from 'lucide-react';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Cell, Pie, PieChart, Tooltip } from 'recharts';

function CampaignRecord() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const { campaignDetails, campaignId } = state || {};
  const resolvedCampaignId = campaignId || campaignDetails?._id;
  const [analytics, setAnalytics] = useState(campaignDetails?.campaignAnalytics || {});

  const { mutate: mutateCampaignAnalytics, isPending: isRefreshingAnalytics } = useMutation({
    mutationFn: campaignAnalytics,
    onSuccess: (response) => {
      const nextAnalytics = response?.data?.data?.result;
      if (!nextAnalytics) return;
      setAnalytics(nextAnalytics);
    },
  });

  const pendingLeads = Number(
    analytics?.pendingLeads ?? 0,
  );
  const answeredLeads = Number(
    analytics?.answeredLeads ?? 0,
  );
  const notAnsweredLeads = Number(
    analytics?.totalCallNotAnswered ?? 0,
  );
  const dncLeads = Number(analytics?.totalDnc ?? 0);

  const pendingPercentage = Number(
    Number(
      analytics?.pendingPercentage ?? 0,
    ).toFixed(0),
  );
  const answeredPercentage = Number(
    Number(
      analytics?.answeredPercentage ?? 0,
    ).toFixed(0),
  );
  const notAnsweredPercentage = Number(
    Number(
      analytics?.notAnsweredPercentage ?? 0,
    ).toFixed(0),
  );
  const dncPercentage = Number(
    Number(
      analytics?.dncPercentage ?? 0,
    ).toFixed(0),
  );

  const chartData = [
    { name: 'Pending', uv: pendingLeads },
    { name: 'Answered', uv: answeredLeads },
    { name: 'Not Answered', uv: notAnsweredLeads },
    { name: 'DNC', uv: dncLeads },
  ];

  const COLORS = ['#90a1b9', '#05df72', '#ffb86a', '#EF4444'];

  return (
    <div className="w-full bg-gray-200/15 flex flex-col overflow-x-auto overflow-y-hidden h-full">
      <div className="w-full border-b border-stone-300/70 flex items-center justify-between gap-3 px-4 py-3 bg-white">
        <div className="flex items-center gap-1">
          <ArrowLeft className="cursor-pointer" onClick={() => navigate(-1)} />
          <h3 className="text-gray-900 text-lg font-medium inline-flex items-center gap-2">
            {campaignDetails?.name || ''}
          </h3>
        </div>
        <button
          type="button"
          className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:text-primary hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed"
          disabled={!resolvedCampaignId || isRefreshingAnalytics}
          onClick={() => {
            if (!resolvedCampaignId || isRefreshingAnalytics) return;
            mutateCampaignAnalytics({ campaignId: resolvedCampaignId });
          }}
        >
          {isRefreshingAnalytics ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <RefreshCcw className="w-4 h-4" />
          )}
        </button>
      </div>

      <div className="w-full h-[calc(100vh-10rem)] p-3 flex flex-col gap-3 overflow-y-auto">
        <div className="w-full flex flex-col gap-2">
          <h3 className="text-gray-900 text-sm font-medium">Campaign Statistics Details</h3>
          <div className="w-full rounded-lg border border-stone-300/70 flex bg-white">
            <div className="w-3/6 xxl:w-5/12 p-4">
              <div className="w-full flex items-center justify-center">
                <PieChart width={320} height={320}>
                  <Pie
                    data={chartData}
                    dataKey="uv"
                    cx="50%"
                    cy="50%"
                    outerRadius={150}
                    isAnimationActive
                  >
                    {chartData?.map((_, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </div>
            </div>
            <div className="w-3/6 xxl:w-7/12 h-full border-s border-stone-300/50">
              <div className="w-full">
                <div className="flex bg-stone-100 border-b border-stone-300/70 px-3 py-2 items-center">
                  <p className="w-full text-sm">Status</p>
                  <p className="w-full text-sm">Total</p>
                  <p className="w-full text-sm">Percentage%</p>
                </div>

                <div className="grid grid-cols-3 border-b border-stone-300/70 last-of-type:border-b-0 px-3 py-2 items-center">
                  <p className="w-full text-sm text-gray-900">Pending</p>
                  <p className="w-full text-sm text-slate-500">{pendingLeads}</p>
                  <p className="w-full text-sm text-slate-500">{pendingPercentage}%</p>
                </div>

                <div className="grid grid-cols-3 border-b border-stone-300/70 last-of-type:border-b-0 px-3 py-2 items-center">
                  <p className="text-sm text-gray-900">Answered</p>
                  <p className="text-sm text-slate-500">{answeredLeads}</p>
                  <p className="text-sm text-slate-500">{answeredPercentage}%</p>
                </div>

                <div className="grid grid-cols-3 border-b border-stone-300/70 last-of-type:border-b-0 px-3 py-2 items-center">
                  <p className="w-full text-sm text-gray-900">Not Answered</p>
                  <p className="w-full text-sm text-slate-500">{notAnsweredLeads}</p>
                  <p className="w-full text-sm text-slate-500">{notAnsweredPercentage}%</p>
                </div>

                <div className="grid grid-cols-3 border-b border-stone-300/70 last-of-type:border-b-0 px-3 py-2 items-center">
                  <p className="w-full text-sm text-gray-900">DNC</p>
                  <p className="w-full text-sm text-slate-500">{dncLeads}</p>
                  <p className="w-full text-sm text-slate-500">{dncPercentage}%</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default CampaignRecord;
