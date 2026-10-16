import type { DialpadSession } from '@/context/dialpad-context';
import { cn } from '@/lib/utils';
import { isExtensionDialTarget } from '@/lib/extension-utility';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useDialpad } from '@/hooks/use-dialpad';
import { useUser } from '@/hooks/use-user';
import DialpadCampaignSkipPanel from './dialpad-campaign-skip-panel';
import {
  ContactRound,
  FileText,
  History,
  ListChecks,
  NotebookPen,
  ScrollText,
  Sparkles,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import DialpadMaxiScriptSidebar from './dialpad-maxi-script-sidebar';
import DialpadMaxiTabAiAssist from './dialpad-maxi-tab-ai-assist';
import DialpadMaxiTabCallHistory from './dialpad-maxi-tab-call-history';
import DialpadMaxiTabContactInfo from './dialpad-maxi-tab-contact-info';
import DialpadMaxiTabDispositions from './dialpad-maxi-tab-dispositions';
import DialpadMaxiTabNotes from './dialpad-maxi-tab-notes';
import DialpadMaxiTabTranscript from './dialpad-maxi-tab-transcript';
import { campaignLeadOfSession, sessionPartyNumber } from '../campaign-lead-identity';

type DialpadMaxiSidePanelProps = {
  sessions: DialpadSession[];
  activeSessionId: string | null;
  typedNumber: string;
  activeTabOverride?: DialpadMaxiTab | null;
  onActiveTabOverrideApplied?: () => void;
  onActiveTabChange?: (tab: DialpadMaxiTab) => void;
  /* The full-page campaign dialer borrows the console's flat look: no floating
     card, a tab strip rather than a pill bar. Everywhere else keeps the box. */
  fullPage?: boolean;
  className?: string;
};

export type DialpadMaxiTab =
  'call-history' | 'transcript' | 'notes' | 'ai-assist' | 'contact-info' | 'dispositions';

type DialpadTabButtonProps = {
  icon: ReactNode;
  label: string;
  isActive: boolean;
  onClick: () => void;
  compact?: boolean;
  underline?: boolean;
};

type DialpadTabConfig = {
  key: DialpadMaxiTab;
  title: string;
  icon: ReactNode;
  component: ReactNode;
  access: boolean;
};

/* The campaign call screen's names for the same tabs (the owner's prototype).
   Only the label changes; every tab shows exactly what it showed before. */
const FULL_PAGE_TAB_LABEL: Record<DialpadMaxiTab, string> = {
  'call-history': 'History',
  transcript: 'Transcript',
  notes: 'Notes',
  'ai-assist': 'Copilot',
  'contact-info': 'Contact',
  dispositions: 'Outcome',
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

const DialpadTabButton = ({
  icon,
  label,
  isActive,
  onClick,
  compact = false,
  underline = false,
}: DialpadTabButtonProps) => {
  /* The console's tab strip: plain text on white with the active one
     underlined. A row of filled pills inside a filled bar reads as five
     buttons competing for a press; an underline says "you are here" and
     leaves the panel below as the thing being looked at. */
  if (underline) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`-mb-px inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 pb-2.5 pt-3 text-[12.5px] font-bold transition ${
          isActive
            ? 'border-primary text-primary'
            : 'border-transparent text-[#5f7392] hover:text-[#17385e]'
        }`}
      >
        {icon}
        {label}
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-row lg:whitespace-nowrap w-full max-w-full items-center justify-center rounded-xl font-semibold transition ${
        compact
          ? 'gap-1 px-1.5 py-1 text-[10px] sm:gap-1 sm:px-2 sm:py-1.5 sm:text-[11px] md:gap-1.5 md:px-2.5 md:text-xs'
          : 'gap-1 px-2 py-1.5 text-[11px] max-[380px]:px-1.5 max-[380px]:text-[10px] sm:gap-1.5 sm:px-2.5 sm:py-2 sm:text-xs md:gap-2 md:px-3 md:text-sm'
      } ${
        isActive
          ? 'bg-[#f3f7ff] text-primary'
          : 'bg-transparent text-[#5f7392] hover:bg-[#f3f7ff] hover:primary'
      }`}
    >
      {icon}
      {label}
    </button>
  );
};

const DialpadMaxiSidePanel = ({
  sessions,
  activeSessionId,
  typedNumber,
  activeTabOverride = null,
  onActiveTabOverrideApplied,
  onActiveTabChange,
  fullPage = false,
  className,
}: DialpadMaxiSidePanelProps) => {
  const { features } = useCompanyFeatures();
  /* The agent reading the script, and the company they are reading it for. */
  const { user } = useUser();
  /* Read so the tab order can put the lead first on a campaign, and so the
     Contact Info tab has something to show in preview - where the agent is
     looking at a lead but no call has started yet. */
  const { activeCampaign, campaignContactCards, campaignSkipRequest } = useDialpad();
  const [activeTab, setActiveTab] = useState<DialpadMaxiTab>('call-history');
  const dispositionAutoFocusKeyRef = useRef<string | null>(null);
  /* Campaign call screen only: the script is a tab there instead of a column
     beside the tabs. It stays mounted either way - its answers live inside it -
     and is only hidden. It is "open over" one tab: the one that was showing
     when it was opened. The campaign opens on Contact, so it starts open over
     that; anything that moves the panel to another tab (a click, a Notes
     button, the outcome step at wrap-up) shows that tab instead. */
  const [scriptOverTab, setScriptOverTab] = useState<DialpadMaxiTab | null>('contact-info');
  const [lastTabOverride, setLastTabOverride] = useState<DialpadMaxiTab | null>(activeTabOverride);
  if (activeTabOverride !== lastTabOverride) {
    setLastTabOverride(activeTabOverride);
    if (activeTabOverride) setScriptOverTab(null);
  }

  const sortedSessions = useMemo(
    () => [...sessions].sort((left, right) => right.startedAt - left.startedAt),
    [sessions],
  );

  const activeSession = useMemo(
    () =>
      sortedSessions.find((session) => session.id === activeSessionId) || sortedSessions[0] || null,
    [activeSessionId, sortedSessions],
  );
  console.log('🚀 ~ DialpadMaxiSidePanel ~ activeSession:', activeSession);
  const sessionDialTarget = String(
    activeSession?.remoteNumber || activeSession?.extension || '',
  ).trim();
  const isExtensionCallSession = isExtensionDialTarget(sessionDialTarget);
  const isEndedOrFailedSession = ['ended', 'failed'].includes(
    String(activeSession?.status || '').toLowerCase(),
  );
  const isRejectedCause = String(activeSession?.cause || '')
    .toLowerCase()
    .includes('rejected');
  const liveForwardType = String(activeSession?.liveCallData?.forward_type || '')
    .trim()
    .toUpperCase();
  const liveCampaignType = String(activeSession?.liveCallData?.campaign_type || '')
    .trim()
    .toUpperCase();
  const queueIdFromSession = String(activeSession?.queueMetaData?.id || '').trim();
  const campaignIdFromSession = String(activeSession?.campaignMetaData?.id || '').trim();
  const forwardTypeFromHeader = getHeaderFirstValueFromSessionHeaders(
    activeSession?.headers,
    'x-forwardtype',
  )
    .trim()
    .toUpperCase();
  const shouldForceCampaignFromHeader =
    Boolean(queueIdFromSession && campaignIdFromSession) && forwardTypeFromHeader === 'CAMPAIGN';
  const isCampaignCallSession = shouldForceCampaignFromHeader
    ? true
    : Boolean(campaignIdFromSession || liveForwardType === 'CAMPAIGN' || liveCampaignType);
  const isOutgoingNoAnswerCampaignSession = Boolean(
    isCampaignCallSession &&
    String(activeSession?.direction || '').toLowerCase() === 'outgoing' &&
    !activeSession?.hasAnswered &&
    isEndedOrFailedSession,
  );
  const hasDispositionMetadata = Boolean(
    activeSession?.queueMetaData || activeSession?.campaignMetaData,
  );
  const campaignScriptId = String(
    activeSession?.campaignMetaData?.response?.script ||
      activeSession?.campaignMetaData?.script ||
      '',
  ).trim();
  const queueScriptId = String(activeSession?.queueMetaData?.response?.script || '').trim();
  const fallbackScriptId = String(
    activeSession?.liveCallData?.scriptId || activeSession?.liveCallData?.script || '',
  ).trim();
  const scriptId = shouldForceCampaignFromHeader
    ? campaignScriptId || queueScriptId || fallbackScriptId
    : queueScriptId || campaignScriptId || fallbackScriptId;
  const hasScript = Boolean(scriptId);
  /* Campaign call screen: before the call connects the script is listed to
     read ahead (prototype), and opens step by step once it does. */
  const sessionStatusKey = String(activeSession?.status || '').toLowerCase();
  const scriptReadAhead: 'incoming' | 'preview' | null = [
    'incoming',
    'ringing',
    'connecting',
    'calling',
    'progress',
  ].includes(sessionStatusKey)
    ? String(activeSession?.direction || '').toLowerCase() === 'incoming'
      ? 'incoming'
      : 'preview'
    : null;

  /* What this call can fill a script's placeholders with. The lead's name and
     number on a campaign call, the caller's number on a queue call, and the
     agent and company either way. */
  const scriptCallValues = useMemo(() => {
    const card: any = Array.isArray(campaignContactCards) ? campaignContactCards[0] : null;
    const campaign: any = activeSession?.campaignMetaData?.response || activeSession?.campaignMetaData;
    const queue: any = activeSession?.queueMetaData?.response || activeSession?.queueMetaData;
    return {
      /* The campaign call screen also reads the name the call itself
         carries, so a script still greets the person once the lead card has
         gone (a call the dialler put through, a wrap-up). */
      customerName:
        card?.contactName ||
        (fullPage
          ? campaignLeadOfSession(activeSession).name ||
            activeSession?.liveCallData?.contact_name ||
            [activeSession?.contactInfo?.name?.first, activeSession?.contactInfo?.name?.last]
              .filter(Boolean)
              .join(' ')
          : '') ||
        (activeSession as any)?.remoteName ||
        '',
      customerNumber: card?.contactNumber || sessionPartyNumber(activeSession) || '',
      customerEmail: card?.contactEmail || '',
      agentName: [user?.user_info?.first_name, user?.user_info?.last_name].filter(Boolean).join(' '),
      agentExtension: user?.user_info?.extension || '',
      agentEmail: user?.user_info?.email || '',
      companyName: user?.company_info?.company_name || user?.company_info?.name || '',
      campaignName: campaign?.name || card?.campaignDetail?.campaignName || activeCampaign?.name || '',
      queueName: queue?.name || '',
    };
  }, [activeSession, campaignContactCards, activeCampaign, user, fullPage]);
  const advanceCallManagementAccess =
    features?.plan_features?.advance_call_management?.access || {};
  const canAccessTranscription = Boolean(advanceCallManagementAccess.TRANSCRIPTION);
  // const canAccessAiAssist = false;
  const canAccessAiAssist = Boolean(features?.plan_features?.ai?.IS_SHOW);

  const tabConfigs = useMemo<DialpadTabConfig[]>(
    () => [
      {
        key: 'call-history',
        title: 'Call History',
        icon: <History className="h-4 w-4" />,
        component: <DialpadMaxiTabCallHistory activeSession={activeSession} />,
        access: true,
      },
      {
        key: 'transcript',
        title: 'Transcript',
        icon: <FileText className="h-4 w-4" />,
        component: <DialpadMaxiTabTranscript activeSession={activeSession} />,
        access: !activeSession?.conferenceData && canAccessTranscription && !isExtensionCallSession,
      },
      {
        key: 'notes',
        title: 'Notes',
        icon: <NotebookPen className="h-4 w-4" />,
        component: <DialpadMaxiTabNotes activeSession={activeSession} />,
        access: !isExtensionCallSession,
      },
      {
        key: 'ai-assist',
        title: 'AI Assist',
        icon: <Sparkles className="h-4 w-4" />,
        component: <DialpadMaxiTabAiAssist activeSession={activeSession} />,
        access: canAccessAiAssist,
      },
      {
        key: 'contact-info',
        title: 'Contact Info',
        icon: <ContactRound className="h-4 w-4" />,
        component: (
          <DialpadMaxiTabContactInfo activeSession={activeSession} typedNumber={typedNumber} />
        ),
        access: true,
      },
      {
        key: 'dispositions',
        title: 'Dispositions',
        icon: <ListChecks className="h-4 w-4" />,
        component: <DialpadMaxiTabDispositions activeSession={activeSession} />,
        /* On the campaign call screen the outcome is picked in the middle
           ("What happened?"), with Save beside it; a second copy of the same
           list here split the agent's attention between two places. */
        access:
          !fullPage &&
          hasDispositionMetadata &&
          isEndedOrFailedSession &&
          !isRejectedCause &&
          !isOutgoingNoAnswerCampaignSession,
      },
    ],
    [
      activeSession,
      activeSessionId,
      canAccessAiAssist,
      canAccessTranscription,
      hasDispositionMetadata,
      isExtensionCallSession,
      isOutgoingNoAnswerCampaignSession,
      isEndedOrFailedSession,
      isRejectedCause,
      sortedSessions,
      typedNumber,
      fullPage,
    ],
  );

  /**
   * On a campaign, the lead comes first.
   *
   * Contact Info sat last, behind Call History, Transcript, Notes and AI
   * Assist. On an ordinary call that is the right order - you know who you
   * rang. On a campaign it is backwards: the whole job in preview is to read
   * who you are about to call BEFORE you press Call, and the agent had to hunt
   * to the end of the row to find it, on a screen that gives them a countdown
   * to decide in.
   *
   * Only reordered for a campaign. Everywhere else the order is untouched, so
   * nobody's muscle memory on the normal dialpad is disturbed.
   */
  const isCampaignContext = Boolean(
    activeCampaign || activeSession?.campaignMetaData || campaignContactCards?.length,
  );

  const accessibleTabs = useMemo(() => {
    const allowed = tabConfigs.filter((tabConfig) => tabConfig.access);
    /* The campaign call screen follows the prototype's row: Script (drawn
       separately, first), Copilot, Transcript, Notes, History, Contact. The
       lead is already on the stage in the middle, so Contact goes last. */
    if (fullPage) {
      const ORDER: DialpadMaxiTab[] = ['ai-assist', 'transcript', 'notes', 'call-history', 'contact-info', 'dispositions'];
      return [...allowed].sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
    }
    if (!isCampaignContext) return allowed;
    const contactInfo = allowed.filter((tabConfig) => tabConfig.key === 'contact-info');
    if (!contactInfo.length) return allowed;
    return [...contactInfo, ...allowed.filter((tabConfig) => tabConfig.key !== 'contact-info')];
  }, [tabConfigs, isCampaignContext, fullPage]);

  /* Being first in the row is not the same as being open. The panel starts on
     Call History, so on a campaign the agent still landed on an empty history
     with the lead one click away. Opening the lead is done once per campaign,
     keyed on which campaign it is, so switching to Notes or the script is not
     undone on the next render - and leaving and rejoining primes it again. */
  const campaignTabPrimedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isCampaignContext) {
      campaignTabPrimedRef.current = null;
      return;
    }
    const key = String(activeCampaign?._id || 'campaign');
    if (campaignTabPrimedRef.current === key) return;
    if (!accessibleTabs.some((tabConfig) => tabConfig.key === 'contact-info')) return;
    campaignTabPrimedRef.current = key;
    if (fullPage) {
      /* Full page: the script opens first when there is one (it is drawn
         over the active tab); otherwise the first tab of the prototype's row. */
      const first = accessibleTabs[0]?.key || 'contact-info';
      setActiveTab(first);
      setScriptOverTab(hasScript ? first : null);
      return;
    }
    setActiveTab('contact-info');
  }, [isCampaignContext, activeCampaign?._id, accessibleTabs, fullPage, hasScript]);

  const shouldAutoFocusDispositions =
    hasDispositionMetadata &&
    isEndedOrFailedSession &&
    !isRejectedCause &&
    !isOutgoingNoAnswerCampaignSession;
  const dispositionAutoFocusKey = useMemo(() => {
    if (!shouldAutoFocusDispositions || !activeSession?.id) return null;
    return `${activeSession.id}:${activeSession.endedAt || activeSession.startedAt || ''}`;
  }, [
    activeSession?.endedAt,
    activeSession?.id,
    activeSession?.startedAt,
    shouldAutoFocusDispositions,
    isOutgoingNoAnswerCampaignSession,
    isRejectedCause,
  ]);

  useEffect(() => {
    if (!dispositionAutoFocusKey) return;
    if (dispositionAutoFocusKeyRef.current === dispositionAutoFocusKey) return;
    if (!shouldAutoFocusDispositions) return;
    if (!accessibleTabs.some((tabConfig) => tabConfig.key === 'dispositions')) return;

    dispositionAutoFocusKeyRef.current = dispositionAutoFocusKey;
    setActiveTab('dispositions');
  }, [accessibleTabs, dispositionAutoFocusKey, shouldAutoFocusDispositions]);

  useEffect(() => {
    if (!activeTabOverride) return;
    if (!accessibleTabs.some((tabConfig) => tabConfig.key === activeTabOverride)) return;

    setActiveTab(activeTabOverride);
    onActiveTabOverrideApplied?.();
  }, [accessibleTabs, activeTabOverride, onActiveTabOverrideApplied]);

  useEffect(() => {
    if (accessibleTabs.some((tabConfig) => tabConfig.key === activeTab)) return;
    setActiveTab(accessibleTabs[0]?.key || 'call-history');
  }, [accessibleTabs, activeTab]);

  useEffect(() => {
    onActiveTabChange?.(activeTab);
  }, [activeTab, onActiveTabChange]);

  const activeTabConfig = useMemo(
    () =>
      accessibleTabs.find((tabConfig) => tabConfig.key === activeTab) || accessibleTabs[0] || null,
    [accessibleTabs, activeTab],
  );

  const showScriptTab = fullPage && hasScript && scriptOverTab === activeTab;

  /* A skip in progress takes the whole panel. It is a question the agent has to
     answer before the lead moves, so leaving the tabs reachable underneath would
     invite them to wander off mid-answer and lose what they had typed. */
  if (campaignSkipRequest) {
    return (
      <div
        className={cn(
          'flex h-full min-h-0 w-full flex-col bg-white',
          fullPage
            ? 'cx-dial-rp cx-dial-rp-skip'
            : 'rounded-[32px] border border-white/80',
          className,
        )}
      >
        <DialpadCampaignSkipPanel request={campaignSkipRequest} />
      </div>
    );
  }

  return (
    <div
      /* `overflowX: auto` on the root put a scrollbar down the side of the
         whole panel - visible beside the tab strip on a full-page layout that
         has nothing to scroll. The narrow floating panel still needs it. */
      style={fullPage ? undefined : { overflowX: 'auto' }}
      className={cn(
        'flex h-full min-h-0 w-full flex-col bg-white',
        fullPage
          ? 'cx-dial-rp'
          : 'rounded-[32px] border border-white/80 px-3 pb-3 pt-2.5 max-[380px]:px-2.5 max-[380px]:pb-2.5 max-[380px]:pt-2 sm:px-4 sm:pb-4 sm:pt-3 md:px-2 md:pb-3 md:pt-3 xxl:p-4',
        className,
      )}
    >
      <div className={fullPage ? 'cx-dial-rp-in' : 'min-h-0 flex flex-1 gap-2'}>
        {hasScript ? (
          <div
            className={
              fullPage
                ? cn('cx-dial-rp-script', !showScriptTab && 'cx-dial-hide')
                : 'min-h-0 w-[44%] min-w-[220px] max-w-[320px]'
            }
          >
            <DialpadMaxiScriptSidebar
              scriptId={scriptId}
              sessionId={activeSession?.id}
              call={scriptCallValues}
              disposition={activeSession?.dispositionName || null}
              fullPage={fullPage}
              readAhead={fullPage ? scriptReadAhead : null}
            />
          </div>
        ) : null}

        <div className={fullPage ? 'cx-dial-rp-main' : 'min-h-0 flex flex-1 flex-col'}>
          <div
            className={cn(
              'flex items-center',
              fullPage
                ? 'cx-dial-rtabs no-scrollbar gap-1 overflow-x-auto border-b border-ucass-active-bg'
                : cn(
                    'mb-2.5 rounded-2xl border border-ucass-active-bg bg-ucass-active-bg p-1 max-[380px]:mb-2 sm:mb-3',
                    hasScript
                      ? 'gap-1 max-[380px]:gap-0.5 sm:gap-1'
                      : 'gap-1.5 max-[380px]:gap-1 sm:gap-1',
                  ),
            )}
          >
            {fullPage && hasScript ? (
              <DialpadTabButton
                icon={<ScrollText className="h-4 w-4" />}
                label="Script"
                isActive={showScriptTab}
                onClick={() => setScriptOverTab(activeTab)}
                underline
              />
            ) : null}
            {accessibleTabs.map((tabConfig) => (
              <DialpadTabButton
                key={tabConfig.key}
                icon={tabConfig.icon}
                label={fullPage ? FULL_PAGE_TAB_LABEL[tabConfig.key] || tabConfig.title : tabConfig.title}
                isActive={!showScriptTab && activeTab === tabConfig.key}
                onClick={() => {
                  if (fullPage) setScriptOverTab(null);
                  setActiveTab(tabConfig.key);
                }}
                compact={hasScript}
                underline={fullPage}
              />
            ))}
          </div>

          <div
            className={cn(
              'flex min-h-0 flex-1 flex-col',
              fullPage
                ? cn('cx-dial-rbody no-scrollbar overflow-y-auto', showScriptTab && 'cx-dial-hide')
                : 'pr-1',
            )}
          >
            {activeTabConfig?.component}
          </div>
        </div>
      </div>
    </div>
  );
};

export default DialpadMaxiSidePanel;
