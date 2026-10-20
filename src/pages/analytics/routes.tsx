import { lazy } from 'react';
import type { RouteObject } from 'react-router-dom';
import AnalyticsLayout, { AnalyticsGate } from './layout';
import { CcWorkforceRedirect } from './redirects';
import { PAGE_LOADERS } from './page-loaders';

const OverviewPage = lazy(PAGE_LOADERS['overview']);
const DashboardsPage = lazy(PAGE_LOADERS['dashboards']);
const PeoplePage = lazy(PAGE_LOADERS['people']);
const PhoneLivePage = lazy(PAGE_LOADERS['phone-live']);
const PhoneCallsPage = lazy(PAGE_LOADERS['phone-calls']);
const PhonePeoplePage = lazy(PAGE_LOADERS['phone-people']);
const PhoneMeetingsPage = lazy(PAGE_LOADERS['phone-meetings']);
const PhoneMessagesPage = lazy(PAGE_LOADERS['phone-messages']);
const PhoneQualityPage = lazy(PAGE_LOADERS['phone-quality']);
const PhoneCostPage = lazy(PAGE_LOADERS['phone-cost']);
const PhoneHistoryPage = lazy(PAGE_LOADERS['phone-history']);
const PhoneSmsPage = lazy(PAGE_LOADERS['phone-sms']);
const PhoneFaxPage = lazy(PAGE_LOADERS['phone-fax']);
const PhoneParkPage = lazy(PAGE_LOADERS['phone-park']);
const PhoneActivityPage = lazy(PAGE_LOADERS['phone-activity']);
const CcQueuesLivePage = lazy(PAGE_LOADERS['cc-queues-live']);
const CcAgentsLivePage = lazy(PAGE_LOADERS['cc-agents-live']);
const CcMonitoringPage = lazy(PAGE_LOADERS['cc-monitoring']);
const CcCallbacksPage = lazy(PAGE_LOADERS['cc-callbacks']);
const CcCampaignsLivePage = lazy(PAGE_LOADERS['cc-campaigns-live']);
const CcCoachingPage = lazy(PAGE_LOADERS['cc-coaching']);
const CcQueuesPage = lazy(PAGE_LOADERS['cc-queues']);
const CcAgentsPage = lazy(PAGE_LOADERS['cc-agents']);
const CcDigitalPage = lazy(PAGE_LOADERS['cc-digital']);
const CcFlowsPage = lazy(PAGE_LOADERS['cc-flows']);
const CcOutboundPage = lazy(PAGE_LOADERS['cc-outbound']);
const CcQualityPage = lazy(PAGE_LOADERS['cc-quality']);
const WfRtaPage = lazy(PAGE_LOADERS['wf-rta']);
const WfAdherencePage = lazy(PAGE_LOADERS['wf-adherence']);
const WfOccupancyPage = lazy(PAGE_LOADERS['wf-occupancy']);
const WfBreaksPage = lazy(PAGE_LOADERS['wf-breaks']);
const WfSchedulesPage = lazy(PAGE_LOADERS['wf-schedules']);
const WfCoveragePage = lazy(PAGE_LOADERS['wf-coverage']);
const WfTimeOffPage = lazy(PAGE_LOADERS['wf-timeoff']);
const WfManagePage = lazy(PAGE_LOADERS['wf-manage']);
const AiLivePage = lazy(PAGE_LOADERS['ai-live']);
const AiAssistantsPage = lazy(PAGE_LOADERS['ai-assistants']);
const AiVoicePage = lazy(PAGE_LOADERS['ai-voice']);
const AiChatPage = lazy(PAGE_LOADERS['ai-chat']);
const AiLeadsPage = lazy(PAGE_LOADERS['ai-leads']);
const AiKnowledgePage = lazy(PAGE_LOADERS['ai-knowledge']);
const AiToolsPage = lazy(PAGE_LOADERS['ai-tools']);
const AiGuardrailsPage = lazy(PAGE_LOADERS['ai-guardrails']);
const AiCopilotPage = lazy(PAGE_LOADERS['ai-copilot']);
const LibAllPage = lazy(PAGE_LOADERS['lib-all']);
const LibSavedPage = lazy(PAGE_LOADERS['lib-saved']);
const LibScheduledPage = lazy(PAGE_LOADERS['lib-scheduled']);
const SetDefinitionsPage = lazy(PAGE_LOADERS['set-definitions']);

/* Paths relative to /analytics; nav.ts holds the same paths for the menu. */
const page = (id: string, Page: any) => <AnalyticsGate id={id}><Page /></AnalyticsGate>;

export const analyticsRoute: RouteObject = {
  path: 'analytics',
  element: <AnalyticsLayout />,
  children: [
    { index: true, element: page('overview', OverviewPage) },
    { path: 'dashboards', element: page('dashboards', DashboardsPage) },
    /* The list, and one person's reports (people/links.ts names both addresses). */
    { path: 'people', element: page('people', PeoplePage) },
    { path: 'people/:userUuid', element: page('people', PeoplePage) },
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
