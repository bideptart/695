import { SearchLine } from '@/assets/icons';
import { isServerDialed } from '@/lib/campaign-dial-mode';
import {
  CAMPAIGN_RING_STORAGE_KEY,
  clearCampaignRingContact,
  describeCampaignJoin,
  readCampaignRingContact,
  writeCampaignRingContact,
} from '@/lib/campaign-join-state';
import { describeCampaignActivity } from '@/lib/campaign-live-activity';
import { emitWithAck } from '@/lib/socket-ack';
import { Icon } from '@/assets/icons/icon';
import Loader from '@/components/custom/loader';
import type { DialpadSession } from '@/context/dialpad-context';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import useDebounce from '@/hooks/use-debounce';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useDialpad } from '@/hooks/use-dialpad';
import { useUser } from '@/hooks/use-user';
import { handleAlert } from '@/lib/utils';
import { CAMPAIGN_STATUS_CONST, CAMPAIGN_TYPE_NAME } from '@/pages/auto-dialer/campaign/const';
import CallQueueCard from '@/pages/dashboard/call-dashboard/Call-queue-content/call-queue-card';
import NotFound from '@/assets/images/not-found-img.svg';
import {
  campaignAnalytics,
  getCallQueueInvolvements,
  getRunningCampaigns,
  makeCallQueueAvailable,
} from '@/services/api';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Info, Loader2, Mic, RefreshCcw, X } from 'lucide-react';

type TabKey = 'running-campaign' | 'assigned-queues';

const getCampaignPayload = (response: any) =>
  Array.isArray(response)
    ? response?.[0]?.response || response?.[0]
    : response?.response || response;

const getCampaignStatus = (response: any) => {
  const payload = getCampaignPayload(response);
  const items = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.rows)
      ? payload.rows
      : payload
        ? [payload]
        : [];

  return String(
    payload?.campaignStatus ||
      items.find((item: any) => item?.campaignStatus)?.campaignStatus ||
      response?.campaignStatus ||
      '',
  )
    .trim()
    .toUpperCase();
};

const getCampaignRows = (response: any) => {
  const payload = getCampaignPayload(response);
  return Array.isArray(payload?.rows) ? payload.rows : [];
};

const getRandomCallerId = (campaign: any) => {
  if (!Array.isArray(campaign?.callerId) || campaign.callerId.length === 0) return null;
  const randomIndex = Math.floor(Math.random() * campaign.callerId.length);
  return campaign.callerId[randomIndex];
};

const getHeaderFirstValueFromSessionHeaders = (
  headers: DialpadSession['headers'] | undefined,
  headerName: string,
): string => {
  if (!headers) return '';

  const normalizedHeaderName = headerName.trim().toLowerCase();
  const matchingHeaderEntry = Object.entries(headers).find(
    ([name]) => name.trim().toLowerCase() === normalizedHeaderName,
  );
  if (!matchingHeaderEntry) return '';

  const [, values] = matchingHeaderEntry;
  if (!Array.isArray(values) || values.length === 0) return '';
  return String(values[0] || '').trim();
};

const getSessionCampaignId = (session: DialpadSession | null | undefined): string => {
  if (!session) return '';

  const liveForwardType = String(session?.liveCallData?.forward_type || '')
    .trim()
    .toUpperCase();
  const headerCampaignId = getHeaderFirstValueFromSessionHeaders(
    session?.headers,
    'x-campaignuuid',
  );
  const liveCampaignId = String(
    session?.liveCallData?.campaign_uuid ||
      (liveForwardType === 'CAMPAIGN' ? session?.liveCallData?.forward_value : '') ||
      '',
  ).trim();

  return String(session?.campaignMetaData?.id || liveCampaignId || headerCampaignId || '').trim();
};

const MyCampaignListStandalone = () => {
  const { socketEventsManager } = useSocketEvents();
  const {
    setCampaignContactCards,
    openDialpad,
    joinedCampaignId,
    activeCampaign,
    setJoinedCampaignId,
    setActiveCampaign,
    startCampaignClearingTimer,
    sessions,
    isRegistered,
    sipContact,
  } = useDialpad();
  const { user } = useUser();

  const userDetailsPayload = useMemo(
    () => ({
      first_name: String(user?.user_info?.first_name || user?.first_name || '').trim(),
      last_name: String(user?.user_info?.last_name || user?.last_name || '').trim(),
      email: String(user?.user_info?.email || user?.email || '').trim(),
      extension: String(user?.user_info?.extension || '').trim(),
      user_uuid: String(user?.uuid || '').trim(),
      company_uuid: String(user?.company_info?.uuid || user?.company_uuid || '').trim(),
      domain: String(user?.sip_credentials?.domain || user?.user_info?.domain || '').trim(),
      role: String(user?.role || user?.user_info?.role || '').trim(),
      caller_id: String(user?.user_info?.caller_id || user?.caller_id || '').trim(),
    }),
    [user],
  );

  const [activeTab, setActiveTab] = useState<TabKey>('running-campaign');
  const [queueSearch, setQueueSearch] = useState('');
  const [campaignActionPendingId, setCampaignActionPendingId] = useState<string | null>(null);
  const [refreshingCampaignIds, setRefreshingCampaignIds] = useState<Record<string, boolean>>({});
  const [campaignAnalyticsMap, setCampaignAnalyticsMap] = useState<Record<string, any>>({});
  const [micPermissionDialogOpen, setMicPermissionDialogOpen] = useState(false);
  const [pendingCampaign, setPendingCampaign] = useState<any>(null);
  const [micPermissionState, setMicPermissionState] = useState<
    'prompt' | 'granted' | 'denied' | 'unsupported'
  >('prompt');
  const [micPermissionMessage, setMicPermissionMessage] = useState('');
  /* The campaign the SERVER's roster puts this person on, which is not the
     same question as "did this tab press Join". */
  const [rosterCampaignId, setRosterCampaignId] = useState<string | null>(null);
  /* Bumped whenever the browser's record of which tab holds the ring changes -
     here, or in another tab (the `storage` event fires in the OTHER tabs). It
     is what makes a second window stop offering Join the moment the first one
     takes the ring. */
  const [ringRecordVersion, setRingRecordVersion] = useState(0);
  /* The engine's board, so a joined agent can see what the campaign is doing
     without opening the dialer. Pushed on the socket that is already open; no
     new request and no polling. */
  const [liveStats, setLiveStats] = useState<any>(null);

  const debouncedQueueSearch = useDebounce(queueSearch, 1000);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key && event.key !== CAMPAIGN_RING_STORAGE_KEY) return;
      setRingRecordVersion((version) => version + 1);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    if (!socketEventsManager) return;
    const onStats = (payload: any) => {
      if (!payload || typeof payload !== 'object') return;
      setLiveStats({ ...payload, receivedAt: Date.now() });
    };
    socketEventsManager.on('campaign-live-stats', onStats);
    return () => {
      socketEventsManager.off('campaign-live-stats', onStats);
    };
  }, [socketEventsManager]);

  /* Re-judges the board's age and the in-flight timers; nothing is fetched. */
  const [boardClock, setBoardClock] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setBoardClock((clock) => clock + 1), 5000);
    return () => clearInterval(id);
  }, []);

  const { data: campaignList = [], isLoading: isCampaignListLoading } = useQuery({
    queryKey: ['getRunningCampaignsList'],
    queryFn: () => getRunningCampaigns(),
    select: (data) => data?.data?.data?.result?.rows || [],
  });

  const {
    data: callQueueData = [],
    isError: isQueueError,
    isLoading: isQueueLoading,
    refetch: refetchCallQueue,
  } = useQuery({
    queryKey: ['getCallQueueInvolvements', debouncedQueueSearch],
    queryFn: () =>
      getCallQueueInvolvements({
        search: debouncedQueueSearch,
      }),
    select: (res) => res?.data?.data?.result ?? [],
    enabled: activeTab === 'assigned-queues',
  });

  // const { mutateAsync: mutateCampaignJoinUpsert } = useMutation({
  //   mutationFn: upsertCampaignJoin,
  // });

  /* Who the SERVER thinks is joined, asked once when the workspace loads.
     "Joined" was browser state only, so a reload - or a second tab - offered
     Join Campaign again on a campaign the agent was already on the roster of,
     and the dialer went on ringing them for it. campaign-event-logs returns
     the company's whole roster for any eventType it does not recognise, so
     this reads without writing anything. */
  const rosterRestoredRef = useRef(false);
  useEffect(() => {
    if (rosterRestoredRef.current) return;
    if (!socketEventsManager || isCampaignListLoading || !campaignList.length) return;
    if (!userDetailsPayload.user_uuid || !userDetailsPayload.company_uuid) return;
    if (joinedCampaignId) {
      rosterRestoredRef.current = true;
      return;
    }
    rosterRestoredRef.current = true;

    emitWithAck(
      (onAck) =>
        socketEventsManager.emit(
          'campaign-event-logs',
          { campaignDetail: {}, eventType: 'ROSTER', userDetail: userDetailsPayload },
          onAck,
        ),
      {
        retries: 0,
        what: 'check which campaign you are on',
        /* Silent on failure: this only restores a convenience, and a toast on
           every slow load would be noise. The agent can still press Join. */
        onTimeout: () => {},
        onAck: (res: any) => {
          const rosterRows: any[] = Array.isArray(res) ? (Array.isArray(res[0]) ? res[0] : res) : [];
          const mine = rosterRows.find(
            (row: any) =>
              Array.isArray(row?.userDetail) &&
              row.userDetail.some(
                (member: any) =>
                  String(member?.user_uuid || '') === userDetailsPayload.user_uuid,
              ),
          );
          const rosterCampaignId = String(mine?.campaignDetail?.campaignId || '').trim();
          if (!rosterCampaignId) return;
          /* Only a campaign this agent can actually work right now: the list
             already holds only PROCESSING campaigns they are a member of. */
          const campaign = campaignList.find(
            (row: any) => String(row?._id || '').trim() === rosterCampaignId,
          );
          if (!campaign) return;
          /* Kept whether or not this tab is the one being rung: the card needs
             to know "joined" and "rung here" separately, because they came
             apart every time a second window pressed Join. */
          setRosterCampaignId(rosterCampaignId);
          setJoinedCampaignId(rosterCampaignId);
          setActiveCampaign({ ...campaign, selectedCallerId: getRandomCallerId(campaign) });
        },
      },
    );
  }, [
    campaignList,
    isCampaignListLoading,
    joinedCampaignId,
    setActiveCampaign,
    setJoinedCampaignId,
    socketEventsManager,
    userDetailsPayload,
  ]);

  useEffect(() => {
    if (!joinedCampaignId || isCampaignListLoading) return;

    const isJoinedCampaignAvailable = campaignList.some(
      (campaign: any) => String(campaign?._id || '').trim() === joinedCampaignId,
    );
    if (!isJoinedCampaignAvailable) {
      setJoinedCampaignId(null);
      setRosterCampaignId(null);
      setActiveCampaign(null);
      clearCampaignRingContact();
      setRingRecordVersion((version) => version + 1);
    }
  }, [
    campaignList,
    isCampaignListLoading,
    joinedCampaignId,
    setActiveCampaign,
    setJoinedCampaignId,
  ]);

  useEffect(() => {
    if (activeCampaign !== null) return;
    setJoinedCampaignId(null);
    setActiveCampaign(null);
  }, [activeCampaign, setActiveCampaign, setJoinedCampaignId]);

  const toNumber = (value: any) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };

  const getCampaignMemberAnalytics = (campaign: any) => campaignAnalyticsMap[campaign?._id] || {};

  const getPercentage = (rawPercentage: any, value: number, total: number) => {
    const parsed = Number(rawPercentage);
    if (Number.isFinite(parsed)) return Number(parsed.toFixed(2));
    if (!total) return 0;
    return Number(((value / total) * 100).toFixed(2));
  };

  const getStatusBadgeConfig = (status: string) => {
    const statusMap: Record<string, { label: string; className: string }> = {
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

    return (
      statusMap[status] || {
        label: String(status || 'Unknown')
          .toLowerCase()
          .replace(/\b\w/g, (char) => char.toUpperCase()),
        className: 'bg-slate-50 border border-slate-200 text-slate-600',
      }
    );
  };

  const { mutateAsync: mutateCampaignAnalytics } = useMutation({
    mutationFn: campaignAnalytics,
  });

  const refreshCampaignAnalytics = async (campaignId?: string) => {
    if (!campaignId || refreshingCampaignIds[campaignId]) return;
    setRefreshingCampaignIds((prev) => ({ ...prev, [campaignId]: true }));
    try {
      const response: any = await mutateCampaignAnalytics({ campaignId });
      const analytics = response?.data?.data?.result;
      if (!analytics) return;
      setCampaignAnalyticsMap((prev) => ({ ...prev, [campaignId]: analytics }));
    } catch (error) {
      console.error('Failed to fetch campaign analytics:', error);
    } finally {
      setRefreshingCampaignIds((prev) => {
        const next = { ...prev };
        delete next[campaignId];
        return next;
      });
    }
  };

  useEffect(() => {
    if (activeTab !== 'running-campaign') return;
    if (isCampaignListLoading || !campaignList?.length) return;

    setCampaignAnalyticsMap((prev) => {
      const allowedIds = new Set(
        campaignList.map((campaign: any) => campaign?._id).filter(Boolean),
      );
      return Object.fromEntries(
        Object.entries(prev).filter(([campaignId]) => allowedIds.has(campaignId)),
      );
    });

    campaignList.forEach((campaign: any) => {
      if (campaign?._id) {
        refreshCampaignAnalytics(campaign._id);
      }
    });
  }, [activeTab, campaignList, isCampaignListLoading]);

  const getMicrophonePermissionState = useCallback(async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      return 'unsupported' as const;
    }

    if (!navigator.permissions?.query) return 'prompt' as const;

    try {
      const result = await navigator.permissions.query({
        name: 'microphone' as PermissionName,
      });

      if (result.state === 'granted') return 'granted' as const;
      if (result.state === 'denied') return 'denied' as const;
      return 'prompt' as const;
    } catch {
      return 'prompt' as const;
    }
  }, []);

  const ensureMicrophonePermission = useCallback(async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setMicPermissionState('unsupported');
      setMicPermissionMessage('Microphone access is not supported in this browser.');
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      setMicPermissionState('granted');
      setMicPermissionMessage('');
      return true;
    } catch (error: any) {
      const errorName = String(error?.name || '').toLowerCase();
      const isDenied = errorName === 'notallowederror' || errorName === 'permissiondeniederror';

      setMicPermissionState(isDenied ? 'denied' : 'prompt');
      setMicPermissionMessage(
        isDenied
          ? 'Microphone access is blocked. Please enable microphone permission from the browser site settings near the address bar, then try again.'
          : 'Unable to access your microphone. Please check microphone permission and try again.',
      );
      return false;
    }
  }, []);

  /* Undo a join that never took. The browser marks the agent joined before
     anything is confirmed, which is what keeps the card responsive; when the
     confirmation never comes, this is what puts it back rather than leaving a
     workspace waiting on a dialer that has never heard of them. */
  const rollBackJoin = useCallback(
    (message: string) => {
      setJoinedCampaignId(null);
      setRosterCampaignId(null);
      setActiveCampaign(null);
      setCampaignContactCards(null);
      /* The ring was never moved, so the browser must not claim it was. */
      clearCampaignRingContact();
      setRingRecordVersion((version) => version + 1);
      handleAlert({ text: message, type: 'error' });
    },
    [setActiveCampaign, setCampaignContactCards, setJoinedCampaignId],
  );

  /* Remember that THIS tab's contact is the one the campaign now rings, so a
     second window can say "you are joined in another tab" instead of offering
     a Join that quietly steals the call. */
  const recordRingHere = useCallback(
    (campaignId: string) => {
      writeCampaignRingContact(campaignId, sipContact);
      setRingRecordVersion((version) => version + 1);
    },
    [sipContact],
  );

  const launchCampaign = async (campaign: any) => {
    const { _id } = campaign || {};

    if (!_id) return;
    if (campaignActionPendingId) return;
    if (joinedCampaignId && joinedCampaignId !== _id) return;

    if (!userDetailsPayload.user_uuid || !userDetailsPayload.company_uuid) {
      handleAlert({
        text: 'Unable to join campaign. User details are missing.',
        type: 'error',
      });
      return;
    }

    setCampaignActionPendingId(_id);
    setActiveCampaign({
      ...campaign,
      selectedCallerId: getRandomCallerId(campaign),
    });
    setJoinedCampaignId(_id);
    setRosterCampaignId(_id);
    socketEventsManager?.emit('campaign-event-logs', {
      campaignDetail: {
        campaignName: campaign?.name,
        campaignId: _id,
        companyId: campaign?.companyId,
      },
      eventType: 'INSERT',
      userDetail: {
        first_name: userDetailsPayload.first_name,
        last_name: userDetailsPayload.last_name,
        email: userDetailsPayload.email,
        extension: userDetailsPayload.extension,
        user_uuid: userDetailsPayload.user_uuid,
        company_uuid: userDetailsPayload.company_uuid,
        domain: userDetailsPayload.domain,
        role: userDetailsPayload.role,
        caller_id: campaign?.callerId,
      },
    });

    /* Predictive and (once the server dials it) progressive: the agent goes
       available in the campaign's queue and waits for the dialer to ring them.
       Preview: the agent pulls records and dials from their own phone. */
    const isPredictiveCampaign = isServerDialed(campaign?.dialMethod);

    if (isPredictiveCampaign) {
      try {
        const availabilityResponse = await makeCallQueueAvailable({
          campaign_uuid: _id,
          status: 'Available',
          state: 'Waiting',
          /* This tab's SIP identity: the queue rings this tab, not every tab of the login. */
          sip_contact: sipContact,
        });
        console.log('makeCallQueueAvailable response:', availabilityResponse);
        recordRingHere(_id);
        openDialpad('maxi');
      } catch (error: any) {
        /* This write is what makes the agent callable. It used to be swallowed
           to the console and the dialer opened anyway, so a failed join sat on
           "Waiting for call - connecting you to the next campaign contact"
           forever while the dialer had never heard of the agent. */
        console.error('makeCallQueueAvailable failed for predictive campaign:', error);
        rollBackJoin(
          `Could not join ${campaign?.name || 'the campaign'}: ${
            error?.response?.data?.error?.message || error?.message || 'the server refused'
          }. Try again.`,
        );
      } finally {
        setCampaignActionPendingId(null);
      }
    } else {
      if (!socketEventsManager) {
        setCampaignActionPendingId(null);
        return;
      }

      emitWithAck(
        (onAck) =>
          socketEventsManager.emit(
            'campaign-preview-contact-list',
            {
              body: {
                campaignId: _id,
                user_uuid: userDetailsPayload.user_uuid,
                company_uuid: userDetailsPayload.company_uuid,
                userDetail: userDetailsPayload,
              },
            },
            onAck,
          ),
        {
          what: `join ${campaign?.name || 'the campaign'}`,
          /* The campaign service never reports a failure on this socket - an
             answer arrives or nothing does - so the timeout has to be ours.
             Without it "Joining..." sat on the card for the rest of the shift. */
          onTimeout: (message) => {
            setCampaignActionPendingId(null);
            rollBackJoin(message);
          },
          onAck: (res: any) => {
          const campaignStatus = getCampaignStatus(res);
          if (['COMPLETED', 'COMPLETE', 'PAUSE'].includes(campaignStatus)) {
            socketEventsManager.emit('campaign-event-logs', {
              campaignDetail: {
                campaignName: campaign?.name,
                campaignId: _id,
                companyId: campaign?.companyId,
              },
              eventType: 'DELETE',
              userDetail: {
                first_name: userDetailsPayload.first_name,
                last_name: userDetailsPayload.last_name,
                email: userDetailsPayload.email,
                extension: userDetailsPayload.extension,
                user_uuid: userDetailsPayload.user_uuid,
                company_uuid: userDetailsPayload.company_uuid,
                domain: userDetailsPayload.domain,
                role: userDetailsPayload.role,
                caller_id: campaign?.callerId,
              },
            });
            setActiveCampaign(null);
            setJoinedCampaignId(null);
            setCampaignContactCards(null);
            setCampaignActionPendingId(null);
            handleAlert({
              text:
                campaignStatus === 'PAUSE'
                  ? 'Campaign has been paused.'
                  : 'Campaign has been completed. No more contacts are available.',
              type: campaignStatus === 'PAUSE' ? 'info' : 'success',
            });
            return;
          }

            setActiveCampaign((prev: any) => ({ ...prev, manualStatus: campaignStatus }));
            const rows = getCampaignRows(res);
            setCampaignContactCards(rows);
            /* A preview campaign hands records to this tab, so this tab is the
               one working it; the other windows must say so. */
            recordRingHere(_id);
            openDialpad('maxi');
            setCampaignActionPendingId(null);
          },
        },
      );
    }
  };

  const handleMicPermissionConfirm = useCallback(async () => {
    if (!pendingCampaign) return;

    setMicPermissionMessage('');
    const currentPermissionState = await getMicrophonePermissionState();
    setMicPermissionState(currentPermissionState);

    if (currentPermissionState === 'denied') {
      setMicPermissionMessage(
        'Microphone access is blocked. Please click the site settings icon near the address bar, allow microphone access for this site, then click the button again.',
      );
      return;
    }

    const hasPermission = await ensureMicrophonePermission();
    if (!hasPermission) return;

    setMicPermissionDialogOpen(false);
    await launchCampaign(pendingCampaign);
    setPendingCampaign(null);
  }, [ensureMicrophonePermission, getMicrophonePermissionState, launchCampaign, pendingCampaign]);

  /**
   * Move the ring to this tab, deliberately.
   *
   * Joining is per browser tab: the join writes this tab's SIP contact onto
   * the agent's row and the queue script rings that contact only. So a second
   * tab pressing "Join" does not add itself, it takes the call away from the
   * first tab, which then waits for a call that rings somewhere else - the
   * condition behind the 12 Sep dropped-customer blocker. The card therefore
   * never offers a bare Join to somebody who is already joined; it offers
   * this, and says what it does.
   */
  const handleRingThisTab = async (campaign: any) => {
    const { _id } = campaign || {};
    if (!_id || campaignActionPendingId) return;
    if (!isRegistered || !sipContact) {
      handleAlert({
        text: 'This window is not registered for calls yet. Wait for the phone to connect, then try again.',
        type: 'warning',
      });
      return;
    }

    setCampaignActionPendingId(_id);
    try {
      if (isServerDialed(campaign?.dialMethod)) {
        await makeCallQueueAvailable({
          campaign_uuid: _id,
          status: 'Available',
          state: 'Waiting',
          sip_contact: sipContact,
        });
      }
      recordRingHere(_id);
      setJoinedCampaignId(_id);
      setRosterCampaignId(_id);
      setActiveCampaign((prev: any) =>
        String(prev?._id || '') === String(_id)
          ? prev
          : { ...campaign, selectedCallerId: getRandomCallerId(campaign) },
      );
      handleAlert({ text: 'Campaign calls now ring this window.', type: 'success' });
      openDialpad('maxi');
    } catch (error: any) {
      handleAlert({
        text: `Could not move the ring to this window: ${
          error?.response?.data?.error?.message || error?.message || 'the server refused'
        }.`,
        type: 'error',
      });
    } finally {
      setCampaignActionPendingId(null);
    }
  };

  const handleJoinCampaign = async (campaign: any) => {
    if (joinedCampaignId === campaign?._id || campaignActionPendingId) return;
    if (joinedCampaignId && joinedCampaignId !== campaign?._id) return;

    if (!isRegistered) {
      handleAlert({
        text: 'You are not registered to start the campaign',
        type: 'warning',
      });
      return;
    }

    if (campaign?.campaignStatus !== CAMPAIGN_STATUS_CONST.PROCESSING) return;

    const currentPermissionState = await getMicrophonePermissionState();
    setMicPermissionState(currentPermissionState);

    if (currentPermissionState === 'granted') {
      await launchCampaign(campaign);
      return;
    }

    setPendingCampaign(campaign);
    setMicPermissionDialogOpen(true);
  };

  useEffect(() => {
    if (!micPermissionDialogOpen) {
      setMicPermissionMessage('');
      return;
    }

    void getMicrophonePermissionState().then((state) => {
      setMicPermissionState(state);
      if (state === 'denied') {
        setMicPermissionMessage(
          'Microphone access is currently blocked for this site. Enable it from the browser site settings near the address bar.',
        );
      } else if (state === 'unsupported') {
        setMicPermissionMessage('Microphone access is not supported in this browser.');
      } else {
        setMicPermissionMessage('');
      }
    });
  }, [getMicrophonePermissionState, micPermissionDialogOpen]);

  const handleLeaveCampaign = async (campaign: any) => {
    const { _id } = campaign || {};
    if (!_id || joinedCampaignId !== _id) return;
    if (campaignActionPendingId) return;

    const hasActiveCallForThisCampaign = Object.values(sessions || {}).some((sessionItem) => {
      const sessionCampaignId = getSessionCampaignId(sessionItem);
      return Boolean(sessionCampaignId && sessionCampaignId === _id);
    });

    if (hasActiveCallForThisCampaign) {
      handleAlert({
        text: 'There is an active call going on. Disposition the call first.',
        type: 'error',
      });
      return;
    }

    setCampaignActionPendingId(_id);
    socketEventsManager?.emit('campaign-event-logs', {
      campaignDetail: {
        campaignName: campaign?.name,
        campaignId: _id,
        companyId: campaign?.companyId,
      },
      eventType: 'DELETE',
      userDetail: {
        first_name: userDetailsPayload.first_name,
        last_name: userDetailsPayload.last_name,
        email: userDetailsPayload.email,
        extension: userDetailsPayload.extension,
        user_uuid: userDetailsPayload.user_uuid,
        company_uuid: userDetailsPayload.company_uuid,
        domain: userDetailsPayload.domain,
        role: userDetailsPayload.role,
        caller_id: campaign?.callerId,
      },
    });
    const isPredictiveCampaign = isServerDialed(campaign?.dialMethod);

    /* Leaving a campaign is not a break: the leave event below is what the
       engine reads, and the person's duty on every queue stays as it is.
       (isPredictiveCampaign is still read above for the other branches.) */
    void isPredictiveCampaign;
    try {
      /* nothing to write before the leave event */
    } finally {
      startCampaignClearingTimer();
      setJoinedCampaignId(null);
      setRosterCampaignId(null);
      setActiveCampaign(null);
      setCampaignContactCards(null);
      setCampaignActionPendingId(null);
      clearCampaignRingContact();
      setRingRecordVersion((version) => version + 1);
    }
  };

  return (
    <>
      <section className="w-full bg-[#F7F9FC] flex flex-col overflow-x-auto overflow-y-hidden h-full">
        <div className="flex items-center justify-between p-4 border-b border-gray-200/90 min-h-[68px] bg-white">
          <div className="flex flex-col">
            <p className="text-gray-900 font-semibold text-lg leading-tight">Campaign Workspace</p>
            <p className="text-xs text-gray-500">
              Running campaigns with quick join and assigned queues.
            </p>
          </div>
        </div>

        <div className="p-3 w-full h-full gap-2 flex flex-col">
          <div className="bg-white w-full rounded-2xl border border-gray-200/90 h-[calc(100vh-11rem)] overflow-hidden flex flex-col">
            <div className="border-b border-gray-200 bg-gradient-to-r from-slate-50 via-white to-slate-50 w-full">
              <div className="sm:px-3 sm:pt-3 sm:pb-2 flex-col sm:flex items-center justify-between gap-3 w-full ">
                <div className="inline-flex items-center sm:rounded-xl bg-gray-100 p-1 gap-1 w-full">
                  <button
                    type="button"
                    onClick={() => setActiveTab('running-campaign')}
                    className={`relative flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold ${
                      activeTab === 'running-campaign'
                        ? 'bg-white text-slate-900'
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    <Icon name="Grid2" className="w-4 h-4" />
                    <span>Running Campaign</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('assigned-queues')}
                    className={`relative flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold ${
                      activeTab === 'assigned-queues'
                        ? 'bg-white text-slate-900'
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    <Icon name="CallQueue" className="w-4 h-4" />
                    <span>Assigned Queues</span>
                  </button>
                </div>

                <div />
              </div>
            </div>

            <div className="flex-1 p-3 overflow-hidden">
              {activeTab === 'running-campaign' ? (
                <div className="w-full h-full overflow-y-auto">
                  {isCampaignListLoading ? (
                    <div className="w-full h-full flex items-center justify-center">
                      <Loader variant="blue" />
                    </div>
                  ) : campaignList?.length ? (
                    <div className="w-full grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {campaignList.map((campaign: any) => {
                        const isRefreshingAnalytics = !!refreshingCampaignIds[campaign?._id];
                        const isActionPending = campaignActionPendingId === campaign?._id;
                        const hasActionPending = Boolean(campaignActionPendingId);
                        /* ringRecordVersion is read so the card re-renders when
                           another tab takes the ring; its value is not used. */
                        void ringRecordVersion;
                        const join = describeCampaignJoin({
                          campaignId: campaign?._id,
                          joinedCampaignId,
                          rosterCampaignId,
                          lastJoinedContact: readCampaignRingContact(campaign?._id),
                          myContact: sipContact,
                          isPending: isActionPending,
                        });
                        const isJoined = join.isJoined;
                        const hasJoinedAnotherCampaign = join.state === 'joined_other_campaign';
                        /* What the campaign is doing this second, for the
                           campaign this person is actually on. boardClock is
                           read only to re-judge the board's age. */
                        void boardClock;
                        const activity = isJoined
                          ? describeCampaignActivity({
                              live: liveStats,
                              campaignId: campaign?._id,
                              myExtension: userDetailsPayload.extension,
                            })
                          : null;
                        const hasAnalytics = Boolean(campaignAnalyticsMap[campaign?._id]);
                        const analytics = getCampaignMemberAnalytics(campaign);
                        const assignedLeads = toNumber(analytics?.assignedLeads ?? 0);
                        const connected = toNumber(
                          analytics?.answeredLeads ?? analytics?.connected ?? 0,
                        );
                        const notAnswered = toNumber(
                          analytics?.totalCallNotAnswered ??
                            analytics?.notAnswered ??
                            analytics?.noAnswer ??
                            0,
                        );
                        const pending = toNumber(analytics?.pendingLeads ?? 0);
                        const pendingPercentage = getPercentage(
                          analytics?.pendingPercentage,
                          pending,
                          assignedLeads,
                        );
                        const connectedPercentage = getPercentage(
                          analytics?.answeredPercentage,
                          connected,
                          assignedLeads,
                        );
                        const notAnsweredPercentage = getPercentage(
                          analytics?.notAnsweredPercentage,
                          notAnswered,
                          assignedLeads,
                        );
                        const statusBadge = getStatusBadgeConfig(campaign?.campaignStatus);
                        return (
                          <div
                            key={campaign?._id}
                            className="flex flex-col justify-between min-h-32 group rounded-xl border border-slate-200 bg-white px-4 py-3 hover:border-slate-300"
                          >
                            <div className="gap-3  items-start justify-between sm:gap-3 xs:flex-col sm:flex-row flex">
                              <div className="min-w-0 flex-1 sm:mb-0 mb-2">
                                <div className="flex items-center gap-2 mb-1">
                                  <p className="text-base font-semibold text-slate-900 truncate">
                                    {campaign?.name || 'Untitled Campaign'}
                                  </p>
                                  <div
                                    className={`px-3 py-1 w-fit whitespace-nowrap  text-center rounded-md text-xs font-medium ${statusBadge.className}`}
                                  >
                                    {statusBadge.label}
                                  </div>
                                  {isJoined && (
                                    <span
                                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                                        join.ringsHere
                                          ? 'bg-ucass-active-bg text-ucass-active border-ucass-active-bg'
                                          : 'bg-amber-50 text-amber-700 border-amber-200'
                                      }`}
                                    >
                                      {join.ringsHere ? 'Joined' : 'Joined elsewhere'}
                                    </span>
                                  )}
                                </div>

                                <p className="text-xs text-slate-500">
                                  {CAMPAIGN_TYPE_NAME[campaign?.dialMethod] ||
                                    campaign?.dialMethod ||
                                    'Preview'}
                                </p>

                                {/* Joining is per tab and the button never used
                                    to say so, so the same person joined from
                                    three windows and only the last one was
                                    rung. Say which window holds the call. */}
                                {join.note ? (
                                  <p className="mt-1 text-[11px] font-medium text-amber-700">
                                    {join.note}
                                  </p>
                                ) : null}

                                {/* What the campaign is doing right now, the
                                    same states the supervisor's dial log
                                    shows. Without it a joined agent saw only
                                    "waiting" while calls were being placed. */}
                                {activity && activity.headline ? (
                                  <p
                                    className={`mt-1 flex items-center gap-1.5 text-[11px] font-semibold ${
                                      activity.tone === 'live'
                                        ? 'text-emerald-700'
                                        : activity.tone === 'warn'
                                          ? 'text-amber-700'
                                          : 'text-slate-500'
                                    }`}
                                  >
                                    {activity.tone === 'idle' ? null : (
                                      <span className="inline-block h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-current" />
                                    )}
                                    <span className="truncate">{activity.headline}</span>
                                  </p>
                                ) : null}
                                {activity && activity.detail ? (
                                  <p className="text-[11px] leading-snug text-slate-500">
                                    {activity.detail}
                                  </p>
                                ) : null}
                              </div>

                              {isJoined ? (
                                <div className="flex shrink-0 items-center gap-2">
                                  {/* Leaving is not the only thing you might
                                      want to do to a campaign you are in. An
                                      agent who closed the dialer had no way
                                      back to it from here - the only button on
                                      a joined campaign was the one that quits
                                      it. */}
                                  {join.action === 'ring_here' ? (
                                    <button
                                      onClick={() => handleRingThisTab(campaign)}
                                      disabled={hasActionPending}
                                      className="shrink-0 cursor-pointer rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-60"
                                    >
                                      {isActionPending ? 'Moving the ring...' : 'Ring this tab instead'}
                                    </button>
                                  ) : null}
                                  <button
                                    onClick={() => openDialpad('maxi')}
                                    className="shrink-0 cursor-pointer rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-100"
                                  >
                                    Open dialer
                                  </button>
                                  <button
                                    onClick={() => handleLeaveCampaign(campaign)}
                                    disabled={hasActionPending}
                                    className="shrink-0 px-4 py-2 rounded-lg border text-sm font-semibold cursor-pointer bg-rose-50 text-rose-700 border-rose-200 disabled:opacity-60 disabled:cursor-not-allowed"
                                  >
                                    {isActionPending ? 'Leaving...' : 'Leave'}
                                  </button>
                                </div>
                              ) : hasJoinedAnotherCampaign ? null : (
                                <button
                                  onClick={() => handleJoinCampaign(campaign)}
                                  disabled={hasActionPending || join.action !== 'join'}
                                  className="shrink-0 px-4 py-2 rounded-lg border text-sm font-semibold cursor-pointer bg-emerald-600 text-white border-emerald-600 disabled:opacity-60 disabled:cursor-not-allowed"
                                >
                                  {join.buttonLabel}
                                </button>
                              )}
                            </div>

                            <div className="mt-3 flex flex-col gap-1">
                              <div className="flex items-center min-w-[160px] w-full gap-2">
                                {!hasAnalytics ? (
                                  <div className="flex-1 min-w-[120px]">
                                    <div className="w-full bg-stone-200 rounded-xs h-4 animate-pulse" />
                                  </div>
                                ) : (
                                  <Popover>
                                    <PopoverTrigger asChild>
                                      <div className="flex-1 min-w-[120px] cursor-pointer">
                                        <div className="w-full bg-stone-300/50 rounded-xs h-3 relative overflow-hidden flex">
                                          {pendingPercentage > 0 && (
                                            <Tooltip>
                                              <TooltipTrigger asChild>
                                                <div
                                                  className="h-full bg-slate-400 transition-all duration-300"
                                                  style={{ width: `${pendingPercentage}%` }}
                                                />
                                              </TooltipTrigger>
                                              <TooltipContent side="top">
                                                Pending: {pendingPercentage}%
                                              </TooltipContent>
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
                                              <span className="text-xs text-slate-500">
                                                Pending
                                              </span>
                                              <div className="flex items-center gap-2 min-w-10">
                                                <span className="text-xs text-slate-500 whitespace-nowrap font-medium text-start">
                                                  {pendingPercentage}%
                                                </span>
                                                <span className="text-xs text-slate-500 whitespace-nowrap">
                                                  |
                                                </span>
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
                                              <span className="text-xs text-slate-500">
                                                Answered
                                              </span>
                                              <div className="flex items-center gap-2 min-w-10">
                                                <span className="text-xs text-slate-500 whitespace-nowrap font-medium text-start">
                                                  {connectedPercentage}%
                                                </span>
                                                <span className="text-xs text-slate-500 whitespace-nowrap">
                                                  |
                                                </span>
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
                                              <span className="text-xs text-slate-500">
                                                No Answer
                                              </span>
                                              <div className="flex items-center gap-2 min-w-10">
                                                <span className="text-xs text-slate-500 whitespace-nowrap font-medium text-start">
                                                  {notAnsweredPercentage}%
                                                </span>
                                                <span className="text-xs text-slate-500 whitespace-nowrap">
                                                  |
                                                </span>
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
                                        </div>
                                      </div>
                                    </PopoverContent>
                                  </Popover>
                                )}
                                <button
                                  type="button"
                                  className="w-6 h-6 rounded-full flex items-center justify-center text-slate-500 hover:text-primary hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed"
                                  disabled={!campaign?._id || isRefreshingAnalytics}
                                  onClick={() => {
                                    if (!campaign?._id || isRefreshingAnalytics) return;
                                    refreshCampaignAnalytics(campaign._id);
                                  }}
                                  title="Refresh analytics"
                                >
                                  {isRefreshingAnalytics ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <RefreshCcw className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="w-full h-full flex justify-center flex-col gap-2 items-center py-10 text-gray-500">
                      <img src={NotFound} alt="BusyImage" className="min-w-36 max-w-36" />
                      <p className="text-gray-900 text-sm whitespace-normal text-center">
                        No campaigns found
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="w-full h-full flex flex-col gap-3 relative">
                  <div className="relative w-full">
                    <Input
                      placeholder="Search assigned queue"
                      className="pl-10 w-full bg-slate-50 border-slate-200 focus-visible:bg-white"
                      IconPosition="left-0 pl-2 inset-y-0"
                      value={queueSearch}
                      onChange={(e) => {
                        const value = e.target.value;
                        if (value.startsWith(' ')) return;
                        setQueueSearch(value);
                      }}
                      Icon={<SearchLine className="text-gray-700" />}
                    />
                    {isQueueLoading && (
                      <div className="absolute right-3 top-1/2 -translate-y-1/2">
                        <Loader variant="blue" size="sm" />
                      </div>
                    )}
                  </div>

                  <div className="w-full flex-1 overflow-y-auto pr-1">
                    {isQueueError ? (
                      <div className="w-full flex justify-center items-center py-10 text-gray-500">
                        Failed to load call queue data.
                      </div>
                    ) : isQueueLoading ? null : callQueueData?.length ? (
                      <div className="w-full grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
                        {callQueueData?.map((queue: any, index: number) => (
                          <div key={queue?.uuid || index}>
                            <CallQueueCard queue={queue} refetch={refetchCallQueue} />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="w-full h-full flex justify-center flex-col gap-2 items-center py-10 text-gray-500">
                        <img src={NotFound} alt="BusyImage" className="min-w-36 max-w-36" />
                        <p className="flex items-center justify-center text-gray-900">
                          No call queue found.
                        </p>
                        <p className="text-sm text-gray-700">
                          Call queues assigned to you will appear here.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <Dialog
        open={micPermissionDialogOpen}
        onOpenChange={(open) => {
          setMicPermissionDialogOpen(open);
          if (!open) setPendingCampaign(null);
        }}
      >
        <DialogContent
          className="w-[calc(100vw-2rem)] max-w-[520px] gap-0 rounded-xl border border-gray-200 bg-white p-0 shadow-2xl"
          showCloseButton={false}
        >
          <div className="w-full px-5 py-4 sm:px-7 sm:py-6">
            <div className="flex items-center justify-between gap-4 border-b border-gray-200 pb-4">
              <h3 className="text-lg font-semibold text-gray-900 sm:text-xl">
                Microphone Permission Required
              </h3>
              <button
                type="button"
                aria-label="Close microphone permission dialog"
                className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-gray-500 transition hover:bg-gray-100 hover:text-gray-700"
                onClick={() => {
                  setMicPermissionDialogOpen(false);
                  setPendingCampaign(null);
                }}
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            <div className="flex flex-col gap-3.5 py-5">
              <div className="flex items-center gap-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-ucass-active-bg text-primary">
                  <Mic className="h-5 w-5" />
                </span>
                <p className="text-sm font-semibold leading-6 text-gray-800 sm:text-base">
                  Campaign calling needs microphone access before it can start.
                </p>
              </div>

              <div className="flex items-center gap-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                  <Info className="h-5 w-5" />
                </span>
                <p className="text-sm font-semibold leading-6 text-gray-800 sm:text-base">
                  {micPermissionState === 'denied'
                    ? 'Microphone permission is blocked in browser site settings. Please allow microphone for this site, then continue.'
                    : 'Click Allow Microphone and accept the browser permission prompt to continue.'}
                </p>
              </div>

              {micPermissionMessage ? (
                <div className="flex items-start gap-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600">
                    <AlertTriangle className="h-5 w-5" />
                  </span>
                  <p className="text-sm font-semibold leading-6 text-red-700">
                    {micPermissionMessage}
                  </p>
                </div>
              ) : null}
            </div>

            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setMicPermissionDialogOpen(false);
                  setPendingCampaign(null);
                }}
                className="h-12 rounded-xl"
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={() => void handleMicPermissionConfirm()}
                className="h-12 rounded-xl"
              >
                {micPermissionState === 'denied' ? 'I Enabled Microphone' : 'Allow Microphone'}
                <Mic className="h-5 w-5" />
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default MyCampaignListStandalone;
