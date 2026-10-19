import { lazy } from 'react';
import type { RouteObject } from 'react-router-dom';
import AnalyticsLayout, { AnalyticsGate } from './layout';
import { CcWorkforceRedirect } from './redirects';

const OverviewPage = lazy(() => import('./shared/overview'));
const DashboardsPage = lazy(() => import('./shared/dashboards'));
const PhoneLivePage = lazy(() => import('./phone/live'));
const PhoneCallsPage = lazy(() => import('./phone/calls'));
const PhonePeoplePage = lazy(() => import('./phone/people'));
const PhoneMeetingsPage = lazy(() => import('./phone/meetings'));
const PhoneMessagesPage = lazy(() => import('./phone/messages'));
const PhoneQualityPage = lazy(() => import('./phone/quality'));
const PhoneCostPage = lazy(() => import('./phone/cost'));
const PhoneHistoryPage = lazy(() => import('./phone/history'));
const PhoneSmsPage = lazy(() => import('./phone/sms'));
const PhoneFaxPage = lazy(() => import('./phone/fax'));
const PhoneParkPage = lazy(() => import('./phone/park'));
const PhoneActivityPage = lazy(() => import('./phone/activity'));
const CcQueuesLivePage = lazy(() => import('./contact-centre/queues-live'));
const CcAgentsLivePage = lazy(() => import('./contact-centre/agents-live'));
const CcMonitoringPage = lazy(() => import('./contact-centre/monitoring'));
const CcCallbacksPage = lazy(() => import('./contact-centre/callbacks'));
const CcCampaignsLivePage = lazy(() => import('./contact-centre/campaigns-live'));
const CcCoachingPage = lazy(() => import('./contact-centre/coaching'));
const CcQueuesPage = lazy(() => import('./contact-centre/queues'));
const CcAgentsPage = lazy(() => import('./contact-centre/agents'));
const CcDigitalPage = lazy(() => import('./contact-centre/digital'));
const CcFlowsPage = lazy(() => import('./contact-centre/flows'));
const CcOutboundPage = lazy(() => import('./contact-centre/outbound'));
const CcQualityPage = lazy(() => import('./contact-centre/quality'));
const WfRtaPage = lazy(() => import('./workforce/rta'));
const WfAdherencePage = lazy(() => import('./workforce/adherence'));
const WfOccupancyPage = lazy(() => import('./workforce/occupancy'));
const WfBreaksPage = lazy(() => import('./workforce/breaks'));
const WfSchedulesPage = lazy(() => import('./workforce/schedules'));
const WfCoveragePage = lazy(() => import('./workforce/coverage'));
const WfTimeOffPage = lazy(() => import('./workforce/time-off'));
const WfManagePage = lazy(() => import('./workforce/manage'));
const AiLivePage = lazy(() => import('./captain/live'));
const AiAssistantsPage = lazy(() => import('./captain/assistants'));
const AiVoicePage = lazy(() => import('./captain/voice'));
const AiChatPage = lazy(() => import('./captain/chat'));
const AiLeadsPage = lazy(() => import('./captain/leads'));
const AiKnowledgePage = lazy(() => import('./captain/knowledge'));
const AiToolsPage = lazy(() => import('./captain/tools'));
const AiGuardrailsPage = lazy(() => import('./captain/guardrails'));
const AiCopilotPage = lazy(() => import('./captain/copilot'));
const LibAllPage = lazy(() => import('./shared/lib-all'));
const LibSavedPage = lazy(() => import('./shared/lib-saved'));
const LibScheduledPage = lazy(() => import('./shared/lib-scheduled'));
const SetDefinitionsPage = lazy(() => import('./shared/set-definitions'));

/* Paths relative to /analytics; nav.ts holds the same paths for the menu. */
const page = (id: string, Page: any) => <AnalyticsGate id={id}><Page /></AnalyticsGate>;

export const analyticsRoute: RouteObject = {
  path: 'analytics',
  element: <AnalyticsLayout />,
  children: [
    { index: true, element: page('overview', OverviewPage) },
    { path: 'dashboards', element: page('dashboards', DashboardsPage) },
    { path: 'phone/live', element: page('phone-live', PhoneLivePage) },
    { path: 'phone/calls', element: page('phone-calls', PhoneCallsPage) },
    { path: 'phone/people', element: page('phone-people', PhonePeoplePage) },
    { path: 'phone/meetings', element: page('phone-meetings', PhoneMeetingsPage) },
    { path: 'phone/messages', element: page('phone-messages', PhoneMessagesPage) },
    { path: 'phone/quality', element: page('phone-quality', PhoneQualityPage) },
    { path: 'phone/cost', element: page('phone-cost', PhoneCostPage) },
    { path: 'phone/history', element: page('phone-history', PhoneHistoryPage) },
    { path: 'phone/sms', element: page('phone-sms', PhoneSmsPage) },
    { path: 'phone/fax', element: page('phone-fax', PhoneFaxPage) },
    { path: 'phone/park', element: page('phone-park', PhoneParkPage) },
    { path: 'phone/activity', element: page('phone-activity', PhoneActivityPage) },
    { path: 'contact-centre/queues-live', element: page('cc-queues-live', CcQueuesLivePage) },
    { path: 'contact-centre/agents-live', element: page('cc-agents-live', CcAgentsLivePage) },
    { path: 'contact-centre/monitoring', element: page('cc-monitoring', CcMonitoringPage) },
    { path: 'contact-centre/callbacks', element: page('cc-callbacks', CcCallbacksPage) },
    { path: 'contact-centre/campaigns-live', element: page('cc-campaigns-live', CcCampaignsLivePage) },
    { path: 'contact-centre/coaching', element: page('cc-coaching', CcCoachingPage) },
    { path: 'contact-centre/queues', element: page('cc-queues', CcQueuesPage) },
    { path: 'contact-centre/queues/:queueId', element: page('cc-queues', CcQueuesPage) },
    { path: 'contact-centre/agents', element: page('cc-agents', CcAgentsPage) },
    { path: 'contact-centre/digital', element: page('cc-digital', CcDigitalPage) },
    { path: 'contact-centre/flows', element: page('cc-flows', CcFlowsPage) },
    { path: 'contact-centre/outbound', element: page('cc-outbound', CcOutboundPage) },
    { path: 'contact-centre/quality', element: page('cc-quality', CcQualityPage) },
    /* Contact centre › Workforce moved to its own section; old links land on the page that took each tab over. */
    { path: 'contact-centre/workforce', element: <CcWorkforceRedirect /> },
    { path: 'workforce', element: <CcWorkforceRedirect /> },
    { path: 'workforce/real-time', element: page('wf-rta', WfRtaPage) },
    { path: 'workforce/adherence', element: page('wf-adherence', WfAdherencePage) },
    { path: 'workforce/occupancy', element: page('wf-occupancy', WfOccupancyPage) },
    { path: 'workforce/breaks', element: page('wf-breaks', WfBreaksPage) },
    { path: 'workforce/schedules', element: page('wf-schedules', WfSchedulesPage) },
    { path: 'workforce/coverage', element: page('wf-coverage', WfCoveragePage) },
    { path: 'workforce/time-off', element: page('wf-timeoff', WfTimeOffPage) },
    { path: 'workforce/manage', element: page('wf-manage', WfManagePage) },
    { path: 'captain/live', element: page('ai-live', AiLivePage) },
    { path: 'captain/assistants', element: page('ai-assistants', AiAssistantsPage) },
    { path: 'captain/voice', element: page('ai-voice', AiVoicePage) },
    { path: 'captain/chat', element: page('ai-chat', AiChatPage) },
    { path: 'captain/leads', element: page('ai-leads', AiLeadsPage) },
    { path: 'captain/knowledge', element: page('ai-knowledge', AiKnowledgePage) },
    { path: 'captain/tools', element: page('ai-tools', AiToolsPage) },
    { path: 'captain/guardrails', element: page('ai-guardrails', AiGuardrailsPage) },
    { path: 'captain/copilot', element: page('ai-copilot', AiCopilotPage) },
    { path: 'library', element: page('lib-all', LibAllPage) },
    { path: 'library/saved', element: page('lib-saved', LibSavedPage) },
    { path: 'library/scheduled', element: page('lib-scheduled', LibScheduledPage) },
    { path: 'settings/definitions', element: page('set-definitions', SetDefinitionsPage) },
  ],
};
