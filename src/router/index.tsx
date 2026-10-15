import { createBrowserRouter, Outlet, Navigate } from 'react-router-dom';
import {
  ABSOLUTE,
  BILLING_REDIRECTS,
  BILLING_SECTIONS,
} from '@/pages/admin-settings/billing/billing-sections';
import { JitsiContextProvider } from '@/context/jitsi-context';
import { lazy, type ReactElement } from 'react';
import ProtectedRoute from './protected-route';
import LegacyRedirect from './legacy-redirect';
import { ACCOUNT_TREE_FALLBACK, ACCOUNT_URL_TWINS } from './account-url-tree';
import { SocketEventsProvider } from '@/context/socket-events-context';
import { QUEUE_TYPE } from '@/pages/monitoring/constants';
import VideoSection from '@/pages/meetings/video-section';

const PLAN_ROUTE_RELOAD_KEY = 'billing_plan_dynamic_import_reload_at';
const DYNAMIC_IMPORT_ERROR_PATTERNS = [
  'Failed to fetch dynamically imported module',
  'Importing a module script failed',
  'error loading dynamically imported module',
  'Loading chunk',
  'ChunkLoadError',
];

const loadBillingPlan = async () => {
  try {
    const module = await import('@/pages/admin-settings/billing/plan');
    sessionStorage.removeItem(PLAN_ROUTE_RELOAD_KEY);
    return module;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const isDynamicImportError = DYNAMIC_IMPORT_ERROR_PATTERNS.some((pattern) =>
      message.toLowerCase().includes(pattern.toLowerCase()),
    );
    const now = Date.now();
    const lastReloadAt = Number(sessionStorage.getItem(PLAN_ROUTE_RELOAD_KEY) || 0);

    if (isDynamicImportError && now - lastReloadAt >= 10000) {
      sessionStorage.setItem(PLAN_ROUTE_RELOAD_KEY, String(now));
      window.location.reload();

      // Keep the lazy component pending while the browser reloads.
      return new Promise<never>(() => {});
    }

    throw error;
  }
};

const AdminSettings = lazy(() => import('@/pages/admin-settings'));
const CompanyInfo = lazy(() => import('@/pages/admin-settings/company'));
/* Sits beside the location list rather than inside the settings sections: it is
   a view of the locations themselves, so it is guarded by the same location
   permission the list is, not by the phone-system one. */
const LocationManagement = lazy(() => import('@/pages/admin-settings/company/location-management'));
const OfficePolicy = lazy(() => import('@/pages/admin-settings/company/office-policy'));
const VoicemailPinRollout = lazy(
  () => import('@/pages/admin-settings/company/voicemail-pin-rollout'),
);
const CaptainPlayground = lazy(() => import('@/pages/admin-settings/captain/playground'));
/* Captain's original agent playground, which embeds the real chat/call widget
   in a sandbox preview. Kept alongside CaptainPlayground rather than replacing
   it: that one is an assistant test chat against captain-api, this one is a
   widget sandbox, so they answer different questions. */
const AgentPlayground = lazy(() => import('@/pages/admin-settings/knowledge-base/playground'));
const CaptainAssistants = lazy(() => import('@/pages/admin-settings/captain/assistants'));
const CaptainDocuments = lazy(() => import('@/pages/admin-settings/captain/documents'));
const CaptainFaqs = lazy(() => import('@/pages/admin-settings/captain/faqs'));
const CaptainScenarios = lazy(() => import('@/pages/admin-settings/captain/scenarios'));
const CaptainActions = lazy(() => import('@/pages/admin-settings/captain/actions'));
const CaptainInboxes = lazy(() => import('@/pages/admin-settings/captain/inboxes'));
const CaptainSettings = lazy(() => import('@/pages/admin-settings/captain/settings'));
const CaptainToolkitDetail = lazy(() => import('@/pages/admin-settings/captain/toolkit-detail'));
const CaptainToolWizard = lazy(() => import('@/pages/admin-settings/captain/tool-wizard'));
const CaptainWidgets = lazy(() => import('@/pages/admin-settings/captain/widgets'));
const CaptainWidgetBuilder = lazy(() => import('@/pages/admin-settings/captain/widget-builder'));
const CaptainSubmissions = lazy(() => import('@/pages/admin-settings/captain/submissions'));
const CaptainInboxConversations = lazy(() => import('@/pages/admin-settings/captain/inbox-conversations'));
const CaptainConversations = lazy(() => import('@/pages/admin-settings/captain/conversations'));
const CaptainGuardrails = lazy(() => import('@/pages/admin-settings/captain/guardrails'));
const CaptainResponseGuidelines = lazy(() => import('@/pages/admin-settings/captain/response-guidelines'));
const CaptainVoiceCalls = lazy(() => import('@/pages/admin-settings/captain/voice-calls'));
const CompanyLayout = lazy(() => import('@/pages/admin-settings/company/company-layout'));
const CompanyPhoneRules = lazy(() => import('@/pages/admin-settings/company/page-phone-rules'));
const CompanyGreetings = lazy(() => import('@/pages/admin-settings/company/page-greetings'));
const CompanyVoicemailPage = lazy(() => import('@/pages/admin-settings/company/page-voicemail'));
const CompanyCalling = lazy(
  () => import('@/pages/admin-settings/company/company-calling-permissions'),
);
const CompanyHolidaysPage = lazy(() => import('@/pages/admin-settings/company/page-holidays'));
const CompanyEmergency = lazy(
  () => import('@/pages/admin-settings/company/company-emergency-address'),
);
const CompanyMessagingPage = lazy(() => import('@/pages/admin-settings/company/company-messaging'));
const CompanyPoliciesPage = lazy(() => import('@/pages/admin-settings/company/company-policies'));
const CompanyBreakReasonsPage = lazy(() => import('@/pages/admin-settings/company/company-break-reasons'));
const CompanyDutyPolicyPage = lazy(() => import('@/pages/admin-settings/company/company-duty-policy'));
const CompanyCampaignTimersPage = lazy(() => import('@/pages/admin-settings/company/company-campaign-timers'));
const CompanyAlertsPage = lazy(() => import('@/pages/admin-settings/company/company-alerts'));
const CompanySecurityPage = lazy(() => import('@/pages/admin-settings/company/company-security'));
const CompanyProfileFieldsPage = lazy(() => import('@/pages/admin-settings/company/company-profile-fields'));
const CompanyCallerIdNamePage = lazy(() => import('@/pages/admin-settings/company/company-caller-id-name'));
const CompanyDeskPhonesPage = lazy(() => import('@/pages/admin-settings/company/company-desk-phones'));
const CompanyChangeLogPage = lazy(() => import('@/pages/admin-settings/company/company-change-log'));
const Dashboard = lazy(() => import('@/pages/dashboard'));
const Performance = lazy(() => import('@/pages/performance'));
const Login = lazy(() => import('@/pages/login'));
const Messenger = lazy(() => import('@/pages/messenger'));
// `/phone` renders the MCM Unified Console (three-zone phone console).
// The legacy page module stays in place — components/custom/contact-call-log-content
// and the activity lists still import LogContent / initialDrawerState from it,
// and the console itself renders that same call-log content in its History tab.
const Phone = lazy(() => import('@/pages/phone/console'));
const CallPark = lazy(() => import('@/pages/call-park'));
// `/video-console` renders the MCM Unified Video console — the replacement for
// the current `/video` meetings hub, parked on its own path while it is
// reviewed. Flipping `/video` over to it is a one-line change here.
const VideoConsole = lazy(() => import('@/pages/video/console'));
const NewContact = lazy(() => import('@/pages/new-contact'));
const Directory = lazy(() => import('@/pages/directory'));
const ErrorPage = lazy(() => import('@/pages/error'));
const UserDepartment = lazy(() => import('@/pages/admin-settings/phone-systems/departments'));
const NumberList = lazy(() => import('@/pages/admin-settings/numbers/number-list'));
const IvrMenus = lazy(() => import('@/pages/admin-settings/phone-systems/ivr-menus'));
const Inbox = lazy(() => import('@/pages/inbox'));
const VideoMeetings = lazy(() => import('@/pages/video-meetings'));
const UpcomingMeetings = lazy(() => import('@/pages/video-meetings/upcoming-meetings'));
const PastMeetings = lazy(() => import('@/pages/video-meetings/past-meetings'));
const AllRecording = lazy(() => import('@/pages/video-meetings/recordings/all-recording'));
const MyRecording = lazy(() => import('@/pages/video-meetings/recordings/my-recording'));
const CallQueues = lazy(() => import('@/pages/admin-settings/phone-systems/call-queue'));
const SkillsPage = lazy(() => import('@/pages/admin-settings/phone-systems/skills'));
const CoachingTeamsPage = lazy(() => import('@/pages/admin-settings/phone-systems/coaching-teams'));
const CoachingPage = lazy(() => import('@/pages/coaching'));
const GreetingDetailsPage = lazy(() => import('@/pages/greetings'));
const GreetingContent = lazy(() => import('@/pages/greetings/greetings-content'));
const Plan = lazy(loadBillingPlan);
const Purchase = lazy(() => import('@/pages/admin-settings/billing/purchase'));
const Invoice = lazy(() => import('@/pages/admin-settings/billing/invoice'));
const AddOns = lazy(() => import('@/pages/admin-settings/billing/add-ons'));
const BasicInfoSettings = lazy(() => import('@/pages/settings/basic-info'));
const General = lazy(() =>
  import('@/pages/settings/general').then((module) => ({ default: module.General })),
);
const SettingsVideo = lazy(() => import('@/pages/settings/video'));
const IncomingCalls = lazy(() => import('@/pages/settings/phone'));
const SettingsNotification = lazy(() => import('@/pages/settings/notification'));
const Greetings = lazy(() => import('@/pages/settings/greetings'));
const Monitoring = lazy(() => import('@/pages/monitoring'));
const CallQueueMonitoring = lazy(() => import('@/pages/monitoring/call-queue'));
const DepartmentMonitoring = lazy(() => import('@/pages/monitoring/department'));
const AllUserMonitoring = lazy(() => import('@/pages/monitoring/all-users'));

const SMSLogs = lazy(() => import('@/pages/reports/sms-logs'));
const Reports = lazy(() => import('@/pages/reports'));
const Departments = lazy(() => import('@/pages/departments'));
const DepartmentDetails = lazy(
  () => import('@/pages/departments/department-list/department-details'),
);
const UserDetails = lazy(() => import('@/pages/departments/users-list/user-details'));
const CannedResponsesPage = lazy(() => import('@/pages/admin-settings/canned-responses'));
const UserSettings = lazy(() => import('@/pages/admin-settings/templates/user-settings'));
const OutboundRates = lazy(() => import('@/pages/admin-settings/calling-rates/outbound-rates'));
const Destinations = lazy(() => import('@/pages/admin-settings/calling-rates/destinations'));
const CallHandling = lazy(() => import('@/pages/admin-settings/templates/call-handling'));
/* Broadcasting > SMS is a workspace, not one screen: the layout supplies the
   grouped rail the Admin Hub sidebar cannot, being two levels deep. */
const SmsBroadcastingLayout = lazy(() => import('@/pages/admin-settings/templates/sms/layout'));
const SmsTemplates = lazy(() => import('@/pages/admin-settings/templates/sms'));
const SmsCompose = lazy(() => import('@/pages/admin-settings/templates/sms/compose'));
const SmsCompliance = lazy(() => import('@/pages/admin-settings/templates/sms/compliance'));
const SmsDelivery = lazy(() => import('@/pages/admin-settings/templates/sms/delivery'));
const SmsScheduled = lazy(() => import('@/pages/admin-settings/templates/sms/scheduled'));
const WhatsappBroadcast = lazy(() => import('@/pages/admin-settings/templates/whatsapp'));
const Pricing = lazy(() => import('@/pages/pricing'));
const SignUp = lazy(() => import('@/pages/signup'));
const SignUpPayment = lazy(() => import('@/pages/signup/payment'));
const GetStarted = lazy(() => import('@/pages/get-started'));
const PaymentSuccess = lazy(() => import('@/pages/signup/payment-success'));
const PhoneLines = lazy(() => import('@/pages/signup/phone-lines'));
const AllCallMonitoring = lazy(() => import('@/pages/monitoring/all-calls'));
const RecordingDetails = lazy(() => import('@/pages/video-meetings/recordings/recording-details'));
const ForgotPassword = lazy(() => import('@/pages/login/forget-password'));
const ResetPassword = lazy(() => import('@/pages/login/reset-password'));
const AcceptInvite = lazy(() => import('@/pages/login/accept-invite'));
const SocialMediaChannels = lazy(() => import('@/pages/admin-settings/social-media-channels'));
/* Points at the templates-view screen, which talks to inbox-api through
   whatsapp-broadcast-api. The older page under admin-settings/whatsapp-templates
   called /api/omni/whatsapp-templates/* on default-api - seven endpoints that
   have never existed, so every request 404'd. */
const WhatsappTemplates = lazy(
  () => import('@/pages/admin-settings/templates/whatsapp/templates-view'),
);
const Integration = lazy(() => import('@/pages/integration'));
const CRMIntegration = lazy(() => import('@/pages/integration/crm'));
const CalendarPage = lazy(() => import('@/pages/video-meetings/Calender'));
const SharedWithMe = lazy(() => import('@/pages/video-meetings/recordings/shared-wth-me'));
const GeneralSettings = lazy(() => import('@/pages/integration/data-reporting/general-settings'));
const UserActivity = lazy(() => import('@/pages/activity/user-activity'));
const AutoDialer = lazy(() => import('@/pages/auto-dialer'));
const CallScripts = lazy(() => import('@/pages/auto-dialer/call-scripts'));
const DispositionsList = lazy(() => import('@/pages/auto-dialer/dispositions'));
const Leads = lazy(() => import('@/pages/leads'));
const CampaignRecord = lazy(() => import('@/pages/auto-dialer/campaign/campagin-summary'));
const CampaignCallLogs = lazy(() => import('@/pages/auto-dialer/campaign/campaign-call-logs'));
const Campaign = lazy(() => import('@/pages/auto-dialer/campaign'));
const CampaignLogs = lazy(() => import('@/pages/auto-dialer/campaign-logs'));
const CampaignCompliance = lazy(() => import('@/pages/auto-dialer/compliance'));
const DispositionLogs = lazy(() => import('@/pages/auto-dialer/disposition-logs'));
const Security = lazy(() => import('@/pages/settings/security'));
const RenewPlan = lazy(() => import('@/pages/login/renew-plan'));
const VerifyAccessToken = lazy(() => import('@/pages/verify-access-token'));
const NoOrganization = lazy(() => import('@/pages/no-organization'));
/* Internal sign-up leads review: a stopgap until the admin console has its
   own tab. Deliberately not in any navigation - see the page's own header. */
const LeadsReview = lazy(() => import('@/pages/internal/leads-review'));
const InvitedMeetings = lazy(() => import('@/pages/video-meetings/invited-meetings'));
const MyCampaignListStandalone = lazy(
  () => import('@/components/running-campaign-outer/my-campaigns-list-standalone'),
);
const LeadContactLogs = lazy(() => import('@/pages/leads/lead-contact-logs'));
const DLCCompaigns = lazy(() => import('@/pages/admin-settings/compliance/10DLC-compaigns'));
const IdentitiesAndAddressesPageLayout = lazy(
  () => import('@/pages/admin-settings/numbers/identities-and-address-page-layout'),
);
const Reseller = lazy(() => import('@/pages/admin-settings/compliance/reseller'));
const DLCBrands = lazy(() => import('@/pages/admin-settings/compliance/10DLC-brands'));
const DNC = lazy(() => import('@/pages/auto-dialer/dnc'));
const CampaignCallbacks = lazy(() => import('@/pages/auto-dialer/callbacks'));
const CampaignReports = lazy(() => import('@/pages/auto-dialer/reports'));
const AdminHome = lazy(() => import('@/pages/admin-settings/admin-home'));
const CallCoverage = lazy(() => import('@/pages/admin-settings/call-coverage'));
const FaxTestRun = lazy(() => import('@/pages/admin-settings/fax-test-run'));
const StatementOfAccount = lazy(() => import('@/pages/admin-settings/billing/statement'));
const BillingSummary = lazy(() => import('@/pages/admin-settings/billing/summary'));
const CostCentres = lazy(() => import('@/pages/admin-settings/billing/cost-centres'));
const BillingUsage = lazy(() => import('@/pages/admin-settings/billing/usage'));
const BillingResources = lazy(() => import('@/pages/admin-settings/billing/resources'));
const BillingModules = lazy(() => import('@/pages/admin-settings/billing/modules'));
const PlansPricing = lazy(() => import('@/pages/admin-settings/billing/plans-pricing'));

/* Which page each billing section renders.
 *
 * Keyed by the section's path so the shared list and the pages stay tied
 * together: add a section without a page here and TypeScript stops the build,
 * which is a great deal better than shipping a menu item that opens nothing. */
const BILLING_ELEMENTS: Record<string, ReactElement> = {
  summary: <BillingSummary />,
  usage: <BillingUsage />,
  plan: <Plan />,
  'plans-pricing': <PlansPricing />,
  resources: <BillingResources />,
  purchase: <Purchase />,
  invoices: <Invoice />,
  statement: <StatementOfAccount />,
  modules: <BillingModules />,
  'cost-centres': <CostCentres />,
  'add-ons': <AddOns />,
};
/* Admin ▸ Users reuses the Directory screens rather than keeping a second,
   older implementation of the same lists. Same components, same actions. */
/* Admin › People is the single People screen (10 Sep 2026); Directory › People stays the lookup. */
const AdminPeople = lazy(() => import('@/pages/admin-settings/people'));
const DeskPhones = lazy(() => import('@/pages/admin-settings/people/desk-phones'));
const DirectoryGroups = lazy(() => import('@/pages/directory/groups'));
const DirectoryRoles = lazy(() => import('@/pages/directory/roles'));
const RoleEditor = lazy(() => import('@/pages/admin-settings/roles/editor'));
const CompareRoles = lazy(() => import('@/pages/admin-settings/roles/compare'));
const CheckAccess = lazy(() => import('@/pages/admin-settings/roles/check-access'));
const RoleChangeHistory = lazy(() => import('@/pages/admin-settings/roles/history'));
const AdminScope = lazy(() => import('@/pages/admin-settings/roles/admin-scope'));
const Authentication = lazy(() => import('@/pages/admin-settings/people/authentication'));
const DefaultPermissions = lazy(() => import('@/pages/admin-settings/roles/default-permissions'));
const OngoingMeetings = lazy(() => import('@/pages/video-meetings/ongoing-meetings'));
const AccessControl = lazy(() => import('@/pages/admin-settings/roles/access-control'));
const CapabilityMatrix = lazy(() => import('@/pages/admin-settings/roles/capability-matrix'));
const CallHistory = lazy(() => import('@/pages/reports/call-logs/call-history'));
const LocalCallList = lazy(() => import('@/pages/reports/call-logs/local-call-list'));
const CallRecording = lazy(() => import('@/pages/reports/call-logs/call-recording'));
const Voicemail = lazy(() => import('@/pages/reports/call-logs/voicemail'));
const CallVolume = lazy(() => import('@/pages/reports/call-logs/call-volumn'));
const CallParkReport = lazy(() => import('@/pages/reports/call-logs/call-park'));
const QueueCallLogs = lazy(() => import('@/pages/reports/call-logs/queue'));
const Inbound = lazy(() => import('@/pages/reports/call-logs/inbound'));
const Outbound = lazy(() => import('@/pages/reports/call-logs/outbound'));
const ActivityCallLogs = lazy(() => import('@/pages/reports/call-logs/activity'));
const AgentReports = lazy(() => import('@/pages/reports/call-logs/agentReports'));
const WorkforceSchedules = lazy(() => import('@/pages/reports/workforce/schedules'));
const WorkforceAdherence = lazy(() => import('@/pages/reports/workforce/adherence'));
const WorkforceTimeOff = lazy(() => import('@/pages/reports/workforce/time-off'));
const WorkforceCoverage = lazy(() => import('@/pages/reports/workforce/coverage'));
const CallAnalytics = lazy(() => import('@/pages/reports/analytics'));
const ScheduledReports = lazy(() => import('@/pages/reports/scheduled'));
const ContactActivity = lazy(() => import('@/pages/new-contact/contact-activity'));
const AgentChatMessenger = lazy(() => import('@/pages/agent-chat'));
const OmniChannelConnect = lazy(() => import('@/pages/omni-channel-connect'));

const AuthProvider = lazy(() => import('@/auth/auth-provider'));
const AuthRemover = lazy(() => import('@/auth/auth-remover'));
const AuthLayout = lazy(() => import('@/layout/auth-layout'));
const PlanPendingGuard = lazy(() => import('@/auth/plan-pending-guard'));
const HubspotDialer = lazy(() => import('@/pages/hubspot-dialer'));
const CrmWidget = lazy(() => import('@/pages/crm-widget/widget-shell'));

/**
 * Composio OAuth popup lands here after a successful connection. It only has to
 * close itself, so it is a plain component rather than a lazy import.
 */
function OAuthSuccess() {
  window.close();
  return (
    <p style={{ fontFamily: 'sans-serif', textAlign: 'center', marginTop: '40px', color: '#555' }}>
      Connected! You can close this window.
    </p>
  );
}

const AdminHubShell = lazy(() => import('@/pages/admin-settings/admin-hub-shell'));
const Channels = lazy(() => import('@/pages/channels'));
const AddInboxWizardShell = lazy(() => import('@/pages/channels/inboxes/wizard-shell'));
const ChooseChannelStep = lazy(() => import('@/pages/channels/inboxes/choose-channel-step'));
const FacebookStep = lazy(() => import('@/pages/channels/inboxes/facebook-step'));
const InstagramStep = lazy(() => import('@/pages/channels/inboxes/instagram-step'));
const WhatsappProviderStep = lazy(() => import('@/pages/channels/inboxes/whatsapp-provider-step'));
const WhatsappCloudStep = lazy(() => import('@/pages/channels/inboxes/whatsapp-cloud-step'));
const WhatsappInfobipStep = lazy(() => import('@/pages/channels/inboxes/whatsapp-infobip-step'));
const WhatsappTwilioStep = lazy(() => import('@/pages/channels/inboxes/whatsapp-twilio-step'));
const SmsProviderStep = lazy(() => import('@/pages/channels/inboxes/sms-provider-step'));
const SmsNumbersStep = lazy(() => import('@/pages/channels/inboxes/sms-numbers-step'));
const SmsTwilioStep = lazy(() => import('@/pages/channels/inboxes/sms-twilio-step'));
const TelegramStep = lazy(() => import('@/pages/channels/inboxes/telegram-step'));
const WebsiteStep = lazy(() => import('@/pages/channels/inboxes/website-step'));
const EmailStep = lazy(() => import('@/pages/channels/inboxes/email-step'));
const InboxSettingsRoute = lazy(() => import('@/pages/channels/inboxes/inbox-settings-route'));
const CreateInboxStep = lazy(() => import('@/pages/channels/inboxes/create-inbox-step'));
const AddAgentsStep = lazy(() => import('@/pages/channels/inboxes/add-agents-step'));
const InboxDoneStep = lazy(() => import('@/pages/channels/inboxes/done-step'));

const Teams = lazy(() => import('@/pages/teams'));
const CreateTeam = lazy(() => import('@/pages/teams/create-team'));
const EditTeam = lazy(() => import('@/pages/teams/edit-team'));
const TeamMembersPage = lazy(() => import('@/pages/teams/team-members'));
const RcsBroadcast = lazy(() => import('@/pages/admin-settings/broadcast/rcs'));
const CascadeCampaignsPage = lazy(() => import('@/pages/admin-settings/broadcast/cascade/campaigns-page'));
const CascadeBuilderPage = lazy(() => import('@/pages/admin-settings/broadcast/cascade/builder-page'));
const CSATSurveyPage = lazy(() => import('@/pages/survey/CSATSurveyPage').then(m => ({ default: m.CSATSurveyPage })));

export const router = createBrowserRouter([
  {
    // Composio OAuth popup lands here after a successful connection. Must be
    // outside the auth wrapper so the popup can close itself without needing a
    // logged-in session.
    path: '/oauth-success',
    element: <OAuthSuccess />,
    id: 'oauth-success',
  },
  {
    // No AuthProvider here on purpose -- see widget-shell.tsx. A redirect out of
    // this route lands somewhere the embedding CRM is not allowed to frame.
    path: '/crm-widget',
    element: <CrmWidget />,
    errorElement: <ErrorPage text="Error Occurred" />,
  },
  {
    path: '/hubspot-dialer',
    element: (
      <PlanPendingGuard>
        <AuthProvider>
          <SocketEventsProvider>
            <JitsiContextProvider>
              <HubspotDialer />
            </JitsiContextProvider>
          </SocketEventsProvider>
        </AuthProvider>
      </PlanPendingGuard>
    ),
    errorElement: <ErrorPage text="Error Occurred" />,
  },
  {
    path: '/no-organization',
    element: <NoOrganization />,
    id: 'no-organization',
  },
  {
    /* Its own top-level route on purpose: it authenticates against the
       internal admin API itself, so it must inherit none of the
       company-scoped providers the signed-in shell wraps its pages in. */
    path: '/internal/leads-review',
    element: <LeadsReview />,
    id: 'internal-leads-review',
  },
  {
    path: '/403',
    element: <ErrorPage text="Access Denied! You do not have permission to access this page. 😔" />,
    id: 'forbidden',
  },
  {
    path: '/',
    element: (
      <AuthRemover>
        <Outlet />
      </AuthRemover>
    ),
    errorElement: <ErrorPage text="Error Occurred 😔" />,
    children: [
      {
        index: true,
        element: <Login />,
        id: 'login',
      },
      {
        path: 'verify-access-token',
        element: <VerifyAccessToken />,
        id: 'verify-access-token',
      },
      {
        path: 'pricing',
        element: <Pricing />,
        id: 'pricing',
      },
      {
        path: 'sign-up',
        element: <SignUp />,
        id: 'sign-up',
      },
      {
        /* The new sign-up, trial and purchase flow. Lives beside /sign-up until
           the pricing page's switch sends people here. */
        path: 'get-started',
        element: <GetStarted />,
        id: 'get-started',
      },
      {
        path: 'payment',
        element: <SignUpPayment />,
        id: 'payment',
      },
      {
        path: 'payment-success',
        element: <PaymentSuccess />,
        id: 'payment-success',
      },
      {
        path: 'phone-lines',
        element: <PhoneLines />,
        id: 'phone-lines',
      },
      {
        path: 'forgot-password',
        element: <ForgotPassword />,
      },
      {
        path: 'reset-password',
        element: <ResetPassword />,
      },
      {
        /* Public: a new person lands here from the invite e-mail. */
        path: 'accept-invite',
        element: <AcceptInvite />,
      },
      {
        path: 'renew-plan',
        element: <RenewPlan />,
      },
    ],
  },
  {
    path: '/phone-lines-auth',
    element: (
      <AuthProvider>
        <PhoneLines />
      </AuthProvider>
    ),
    id: 'phone-lines-authenticated',
  },
  {
    path: '/',
    element: (
      <PlanPendingGuard>
        <AuthProvider>
          <SocketEventsProvider>
            <JitsiContextProvider>
              <AuthLayout />
            </JitsiContextProvider>
          </SocketEventsProvider>
        </AuthProvider>
      </PlanPendingGuard>
    ),
    errorElement: <ErrorPage text="Error Occurred 😔" />,
    children: [
      {
        path: 'dashboard',
        element: <Dashboard />,
        id: 'Dashboard',
      },
      {
        path: 'performance',
        element: <Performance />,
        id: 'Performance',
      },
      {
        path: 'phone',
        element: <Phone />,
        id: 'Phone',
      },
      {
        path: 'call-park',
        element: <CallPark />,
        id: 'call-park',
      },
      {
        path: 'video-console',
        element: (
          <ProtectedRoute
            element={<VideoConsole />}
            guard={{
              feature: 'video.IS_SHOW',
              permission: 'video.action.view',
            }}
          />
        ),
        id: 'VideoConsole',
      },
      {
        path: 'messenger',
        element: (
          <ProtectedRoute
            element={<Messenger />}
            guard={{
              feature: 'chat.IS_SHOW',
              permission: 'chat.action.view',
            }}
          />
        ),
        id: 'messenger',
      },
      {
        // Channels is free on every plan - no feature/permission guard.
        path: 'channels',
        id: 'channels',
        element: <AdminHubShell />,
        children: [
          { index: true, element: <Channels /> },
          {
            // Settings for an EXISTING inbox - a sibling of the wizard below,
            // so it renders without the wizard's step rail.
            path: 'inboxes/:inboxId/settings/:tab?',
            id: 'channels-inbox-settings',
            element: <InboxSettingsRoute />,
          },
          {
            // Add Inbox wizard; the shell stays mounted so the in-progress
            // draft survives moving between steps.
            path: 'inboxes',
            id: 'channels-inboxes',
            element: <AddInboxWizardShell />,
            children: [
              { index: true, element: <Navigate to="new" replace /> },
              { path: 'new', id: 'inboxes-new', element: <ChooseChannelStep /> },
              { path: 'new/facebook', id: 'inboxes-new-facebook', element: <FacebookStep /> },
              { path: 'new/instagram', id: 'inboxes-new-instagram', element: <InstagramStep /> },
              { path: 'new/whatsapp', id: 'inboxes-new-whatsapp', element: <WhatsappProviderStep /> },
              { path: 'new/whatsapp/cloud', id: 'inboxes-new-whatsapp-cloud', element: <WhatsappCloudStep /> },
              { path: 'new/whatsapp/infobip', id: 'inboxes-new-whatsapp-infobip', element: <WhatsappInfobipStep /> },
              { path: 'new/whatsapp/twilio', id: 'inboxes-new-whatsapp-twilio', element: <WhatsappTwilioStep /> },
              { path: 'new/sms', id: 'inboxes-new-sms', element: <SmsProviderStep /> },
              { path: 'new/sms/numbers', id: 'inboxes-new-sms-numbers', element: <SmsNumbersStep /> },
              { path: 'new/sms/twilio', id: 'inboxes-new-sms-twilio', element: <SmsTwilioStep /> },
              { path: 'new/telegram', id: 'inboxes-new-telegram', element: <TelegramStep /> },
              { path: 'new/website', id: 'inboxes-new-website', element: <WebsiteStep /> },
              { path: 'new/email/:provider?', id: 'inboxes-new-email', element: <EmailStep /> },
              { path: 'new/agents', id: 'inboxes-new-agents', element: <AddAgentsStep /> },
              // Catch-all for the rest; the static paths above are matched first.
              { path: 'new/:channelType', id: 'inboxes-new-channel-type', element: <CreateInboxStep /> },
              { path: ':inboxId/done', id: 'inboxes-done', element: <InboxDoneStep /> },
            ],
          },
        ],
      },
      {
        // Teams is inbox-api backed like Inboxes; free on every plan.
        path: 'teams',
        id: 'teams',
        element: <AdminHubShell />,
        children: [
          { index: true, element: <Teams /> },
          { path: 'new', id: 'teams-new', element: <CreateTeam /> },
          { path: ':teamId/edit', id: 'teams-edit', element: <EditTeam /> },
          { path: ':teamId/members', id: 'teams-members', element: <TeamMembersPage /> },
        ],
      },
      {
        path: 'agent-chat',
        element: (
          <ProtectedRoute
            element={<AgentChatMessenger />}
            guard={{
              feature: 'ai.IS_SHOW',
              permission: 'ai.action.agent.view',
            }}
          />
        ),
        id: 'agent-chat',
      },
      {
        path: 'video',
        element: (
          <ProtectedRoute
            element={<VideoMeetings />}
            guard={{
              feature: 'video.IS_SHOW',
              permission: 'video.action.view',
            }}
          />
        ),
        id: 'meetings',
        children: [
          {
            index: true,
            element: <UpcomingMeetings />,
          },
          {
            path: 'ongoing-meetings',
            element: <OngoingMeetings />,
          },
          {
            path: 'invited-meetings',
            element: <InvitedMeetings />,
          },
          {
            path: 'past-meetings',
            element: <PastMeetings />,
          },
          // Dashboard, Directory, Analytics and Settings live in the app's own
          // header, not inside Video; old links land back on Meetings.
          { path: 'dashboard', element: <Navigate to="/video" replace /> },
          { path: 'directory', element: <Navigate to="/video" replace /> },
          { path: 'analytics', element: <Navigate to="/video" replace /> },
          { path: 'settings', element: <Navigate to="/video" replace /> },
          {
            path: 'recordings',
            children: [
              {
                path: 'all',
                element: (
                  <ProtectedRoute
                    element={<AllRecording />}
                    guard={{
                      feature: 'video.access.RECORDING',
                      permission: 'video.access.RECORDING',
                    }}
                  />
                ),
              },
              {
                path: 'my',
                element: (
                  <ProtectedRoute
                    element={<MyRecording />}
                    guard={{
                      feature: 'video.access.RECORDING',
                      permission: 'video.access.RECORDING',
                    }}
                  />
                ),
              },
              {
                path: 'shared-with-me',
                element: (
                  <ProtectedRoute
                    element={<SharedWithMe />}
                    guard={{
                      feature: 'video.access.RECORDING',
                      permission: 'video.access.RECORDING',
                    }}
                  />
                ),
              },
            ],
          },
        ],
      },
      {
        // Directory is the console's grouping of People, Groups, Locations,
        // External and Favourites. The individual platform routes below stay
        // reachable so existing links keep working.
        path: 'directory',
        element: <Directory />,
        id: 'directory',
      },
      {
        path: 'contact',
        element: (
          <ProtectedRoute
            element={<NewContact />}
            guard={{
              feature: 'contact.IS_SHOW',
              permission: 'contact.action.view',
            }}
          />
        ),
        id: 'contact',
      },
      {
        path: 'contact-activity',
        element: (
          <ProtectedRoute
            element={<ContactActivity />}
            guard={{
              feature: 'contact.IS_SHOW',
              permission: 'contact.action.view',
            }}
          />
        ),
        id: 'contact-activity',
      },
      {
        path: 'department',
        element: <Departments />,
        children: [
          {
            path: 'extension',
            element: (
              <ProtectedRoute
                element={<UserDetails />}
                guard={{
                  permission: 'account_setting.access.USER.action.view',
                }}
              />
            ),
            children: [
              {
                index: true,
                path: ':id',
                element: <UserDetails />,
              },
            ],
          },
          {
            path: 'organization',
            children: [
              {
                path: ':id',
                element: (
                  <ProtectedRoute
                    element={<DepartmentDetails />}
                    guard={{
                      feature: 'phone_system_action.access.DEPARTMENT',
                      permission: 'phone_system_action.action.view',
                    }}
                  />
                ),
              },
            ],
          },
        ],
      },
      {
        path: 'admin-settings',
        element: <AdminSettings />,
        id: 'admin-settings',
        children: [
          {
            index: true,
            /* Admin opens on its own landing page now, rather than bouncing to
               whichever screen the person happened to have access to. */
            element: <AdminHome />,
            id: 'company-info-1',
          },
          {
            /* The company area. `company`, not `company-info`: the word a
              {
                /* The company area. `company`, not `company-info`: the word a
                   customer uses. Old paths redirect below.

                   The settings sections are children of a pathless layout route,
                   so each one is /admin-settings/company/<section> — the address
                   the sub-nav links to and the one people will bookmark. The
                   overview and the locations screens are siblings, outside that
                   layout, because they are not settings sections. */
            path: 'company',
            children: [
              {
                index: true,
                element: (
                  <ProtectedRoute
                    element={<CompanyInfo />}
                    guard={{ permission: 'account_setting.access.SITE.action.view' }}
                  />
                ),
              },
              {
                /* A location has its own address, so it can be linked to and
                       reloaded. The list and a single location render the same
                       screen; the id decides whether that location's panel opens. */
                path: 'locations',
                element: (
                  <ProtectedRoute
                    element={<CompanyInfo />}
                    guard={{ permission: 'account_setting.access.SITE.action.view' }}
                  />
                ),
              },
              {
                path: 'locations/:locationId',
                element: (
                  <ProtectedRoute
                    element={<CompanyInfo />}
                    guard={{ permission: 'account_setting.access.SITE.action.view' }}
                  />
                ),
              },
              {
                /* The middle policy level has its own linkable page. Editing it
                   requires the same site permission as editing the location;
                   the API repeats both the admin and edit checks. */
                path: 'locations/:locationId/policies',
                element: (
                  <ProtectedRoute
                    element={<OfficePolicy />}
                    guard={{ permission: 'account_setting.access.SITE.action.edit' }}
                  />
                ),
              },
              {
                /* Every location in one table, for comparing and exporting.
                       The card list next door is still the place to read one
                       location; this is the place to run all of them. */
                path: 'location-management',
                element: (
                  <ProtectedRoute
                    element={<LocationManagement />}
                    guard={{ permission: 'account_setting.access.SITE.action.view' }}
                  />
                ),
              },
              {
                path: 'voicemail-pin-rollout',
                element: (
                  <ProtectedRoute
                    element={<VoicemailPinRollout />}
                    guard={{ permission: 'account_setting.access.SITE.action.edit' }}
                  />
                ),
              },
              {
                /* Each settings section is its own route rather than a tab held
                       in state. One screen, one URL: it can be linked to,
                       bookmarked, reloaded, and later given its own permission.

                       Phase 1 deliberately reuses the EXISTING permission strings.
                       A permission the backend does not return reads as "no
                       permission" and would lock every admin out, so a section
                       cannot get its own key until the API ships it. Security is
                       the exception and is tightened now, because today it opens
                       for anyone who can view the phone system. */
                element: (
                  <ProtectedRoute
                    element={<CompanyLayout />}
                    guard={{ permission: 'phone_system_action.action.view' }}
                  />
                ),
                children: [
                  { path: 'phone-rules', element: <CompanyPhoneRules /> },
                  { path: 'greetings', element: <CompanyGreetings /> },
                  { path: 'voicemail', element: <CompanyVoicemailPage /> },
                  { path: 'emergency-address', element: <CompanyEmergency /> },
                  { path: 'holidays', element: <CompanyHolidaysPage /> },
                  { path: 'calling', element: <CompanyCalling /> },
                  { path: 'messaging', element: <CompanyMessagingPage /> },
                  { path: 'policies', element: <CompanyPoliciesPage /> },
                  { path: 'break-reasons', element: <CompanyBreakReasonsPage /> },
                  { path: 'duty-policy', element: <CompanyDutyPolicyPage /> },
                  { path: 'campaign-timers', element: <CompanyCampaignTimersPage /> },
                  { path: 'alerts', element: <CompanyAlertsPage /> },
                  { path: 'desk-phone-settings', element: <CompanyDeskPhonesPage /> },
                  {
                    /* Administrator-only. It holds the sign-in policy, and the
                           phone-system permission is far too wide a key for that. */
                    path: 'security',
                    element: (
                      <ProtectedRoute
                        element={<CompanySecurityPage />}
                        guard={{ adminOnly: true }}
                        sectionName="Security"
                      />
                    ),
                  },
                  {
                    /* C12. Administrator-only: it decides what every outbound
                       call from this company presents. The screen says plainly
                       that the switch half is written and not installed. */
                    path: 'caller-id-name',
                    element: (
                      <ProtectedRoute
                        element={<CompanyCallerIdNamePage />}
                        guard={{ adminOnly: true }}
                        sectionName="Caller ID name"
                      />
                    ),
                  },
                  {
                    /* Administrator-only, matching Security next door. These
                       definitions shape every person's record, so they are not
                       a phone-system setting — and the values are filled in by
                       an admin on a person, never by the person themselves. */
                    path: 'profile-fields',
                    element: (
                      <ProtectedRoute
                        element={<CompanyProfileFieldsPage />}
                        guard={{ adminOnly: true }}
                        sectionName="Profile fields"
                      />
                    ),
                  },
                  {
                    /* Administrator-only like Security: it shows who changed
                       what, which is nobody else's business. */
                    path: 'change-log',
                    element: (
                      <ProtectedRoute
                        element={<CompanyChangeLogPage />}
                        guard={{ adminOnly: true }}
                        sectionName="Change log"
                      />
                    ),
                  },
                ],
              },
            ],
          },
          {
            path: 'company-info',
            element: <Navigate to="/admin-settings/company" replace />,
          },
          {
            path: 'company-info/rules',
            element: <Navigate to="/admin-settings/company/policies" replace />,
          },
          {
            /* Integrations are set up once for the whole account, so they belong
               with the other administered settings rather than as a top-level
               destination of their own. */
            path: 'integration',
            id: 'admin-integration',
            /* Guarded at the parent, the way the top-level `/integration` twin
               below already is. Without an element of its own this subtree fell
               through to a bare Outlet, so every integration screen under Admin
               was reachable on a plan the sidebar hides the section for. */
            element: (
              <ProtectedRoute
                element={<Outlet />}
                guard={{
                  feature: 'integration.IS_SHOW',
                  permission: 'integration.action.view',
                }}
              />
            ),
            children: [
              { index: true, element: <CRMIntegration /> },
              { path: 'crm', element: <CRMIntegration /> },
              {
                path: 'data-reporting',
                element: <Outlet />,
                children: [
                  { index: true, element: <GeneralSettings /> },
                  { path: 'general-settings', element: <GeneralSettings /> },
                ],
              },
            ],
          },
          {
            /* The signed-in person's own settings. They used to be a separate
               top-level area with its own sidebar, reachable only from the
               avatar menu — which put personal settings and company settings in
               two different places. Nested here, they render inside the Admin
               shell alongside everything else you administer. */
            path: 'account',
            id: 'account',
            children: [
              /* `profile` and `preferences`: the words the navigation already
                 uses for these two screens. `basic-info` and `general` said
                 nothing and disagreed with their own labels. Old paths redirect. */
              { path: 'profile', element: <BasicInfoSettings /> },
              { path: 'preferences', element: <General /> },
              { path: 'phone', element: <IncomingCalls /> },
              { path: 'notifications', element: <SettingsNotification /> },
              /* Plural, like every other section. The singular stays as a
                 redirect because it is what the sidebar shipped with. */
              { path: 'notification', element: <Navigate to="../notifications" replace /> },
              {
                /* Video settings existed only under the old `/settings` tree, so
                   once the navigation moved to `/admin-settings/account` there
                   was no way to reach them. */
                path: 'video',
                element: (
                  <ProtectedRoute
                    element={<SettingsVideo />}
                    guard={{
                      feature: 'video.IS_SHOW',
                      permission: 'video.action.view',
                    }}
                  />
                ),
              },
              { path: 'basic-info', element: <Navigate to="../profile" replace /> },
              { path: 'general', element: <Navigate to="../preferences" replace /> },
              {
                path: 'greetings',
                element: (
                  <ProtectedRoute
                    element={<Greetings />}
                    guard={{ permission: 'settings.action.greeting.view' }}
                  />
                ),
              },
              {
                /* The media library moved to Phone System > Media Files
                   (`/admin-settings/phone/media`) on 3 Sep 2026: it is the
                   company's audio, not one person's. These paths are in
                   bookmarks and support articles, so every one of them still
                   lands on the same screen at its new address. The `type-`
                   slugs are the older spelling of the same three libraries. */
                path: 'media',
                element: <Outlet />,
                children: [
                  {
                    index: true,
                    element: <Navigate to="/admin-settings/phone/media" replace />,
                  },
                  {
                    path: 'greetings',
                    element: <Navigate to="/admin-settings/phone/media/greetings" replace />,
                  },
                  {
                    path: 'prompts',
                    element: <Navigate to="/admin-settings/phone/media/prompts" replace />,
                  },
                  {
                    path: 'voicemail',
                    element: <Navigate to="/admin-settings/phone/media/voicemail" replace />,
                  },
                  {
                    path: 'type-greeting',
                    element: <Navigate to="/admin-settings/phone/media/greetings" replace />,
                  },
                  {
                    path: 'type-prompt',
                    element: <Navigate to="/admin-settings/phone/media/prompts" replace />,
                  },
                  {
                    path: 'type-voicemail',
                    element: <Navigate to="/admin-settings/phone/media/voicemail" replace />,
                  },
                ],
              },
              { path: 'security', element: <Security /> },
            ],
          },
          /* Captain is administrator-only: its screens edit, and captain-api does not check role. */
          {
            path: 'captain/agent-playground',
            id: 'captain-agent-playground',
            element: (
              <ProtectedRoute
                element={<AgentPlayground />}
                guard={{ feature: 'ai.IS_SHOW', permission: 'ai.IS_SHOW' }}
              />
            ),
          },
          {
            /* The hand-run fax test plan, kept on the site it tests.
               Administrator-only, and the screen itself refuses to show on a
               production site: it tells its reader to pay with a real card. */
            path: 'fax-test-run',
            id: 'fax-test-run',
            element: (
              <ProtectedRoute
                element={<FaxTestRun />}
                guard={{ adminOnly: true }}
                sectionName="Fax test run"
              />
            ),
          },
          {
            path: 'captain/playground',
            id: 'captain-playground',
            element: (
              <ProtectedRoute
                element={<CaptainPlayground />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/assistants',
            id: 'captain-assistants',
            element: (
              <ProtectedRoute
                element={<CaptainAssistants />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/documents',
            id: 'captain-documents',
            element: (
              <ProtectedRoute
                element={<CaptainDocuments />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/faqs',
            id: 'captain-faqs',
            element: (
              <ProtectedRoute
                element={<CaptainFaqs />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/scenarios',
            id: 'captain-scenarios',
            element: (
              <ProtectedRoute
                element={<CaptainScenarios />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/actions',
            id: 'captain-actions',
            element: (
              <ProtectedRoute
                element={<CaptainActions />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/actions/toolkit/:slug',
            id: 'captain-toolkit-detail',
            element: (
              <ProtectedRoute
                element={<CaptainToolkitDetail />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/tools/new',
            id: 'captain-tool-new',
            element: (
              <ProtectedRoute
                element={<CaptainToolWizard />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/tools/edit',
            id: 'captain-tool-edit',
            element: (
              <ProtectedRoute
                element={<CaptainToolWizard />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/widgets',
            id: 'captain-widgets',
            element: (
              <ProtectedRoute
                element={<CaptainWidgets />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/widgets/:widgetId',
            id: 'captain-widget-builder',
            element: (
              <ProtectedRoute
                element={<CaptainWidgetBuilder />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/submissions',
            id: 'captain-submissions',
            element: (
              <ProtectedRoute
                element={<CaptainSubmissions />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/inboxes',
            id: 'captain-inboxes',
            element: (
              <ProtectedRoute
                element={<CaptainInboxes />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/inboxes/:inboxId/conversations',
            id: 'captain-inbox-conversations',
            element: (
              <ProtectedRoute
                element={<CaptainInboxConversations />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/inboxes/:inboxId/conversations/:conversationId',
            id: 'captain-inbox-conversation-detail',
            element: (
              <ProtectedRoute
                element={<CaptainInboxConversations />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/inboxes/:inboxId',
            id: 'captain-inbox-detail',
            element: (
              <ProtectedRoute
                element={<CaptainInboxes />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/inboxes/:inboxId/:tab',
            id: 'captain-inbox-detail-tab',
            element: (
              <ProtectedRoute
                element={<CaptainInboxes />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/conversations',
            id: 'captain-conversations',
            element: (
              <ProtectedRoute
                element={<CaptainConversations />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/conversations/:conversationId',
            id: 'captain-conversation-detail',
            element: (
              <ProtectedRoute
                element={<CaptainConversations />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
          path: 'captain/settings',
            id: 'captain-settings',
            element: (
              <ProtectedRoute
                element={<CaptainSettings />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/settings/guardrails',
            id: 'captain-guardrails',
            element: (
              <ProtectedRoute
                element={<CaptainGuardrails />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/settings/response-guidelines',
            id: 'captain-response-guidelines',
            element: (
              <ProtectedRoute
                element={<CaptainResponseGuidelines />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/voice-calls',
            id: 'captain-voice-calls',
            element: (
              <ProtectedRoute
                element={<CaptainVoiceCalls />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            path: 'captain/voice-calls/:inboxId',
            id: 'captain-voice-calls-detail',
            element: (
              <ProtectedRoute
                element={<CaptainVoiceCalls />}
                guard={{ adminOnly: true }}
                sectionName="Captain"
              />
            ),
          },
          {
            /* People, not "users/extension". An extension is a number a person
               happens to have; the screen is a list of people. */
            path: 'people',
            id: 'people',
            element: (
              <ProtectedRoute
                element={<AdminPeople />}
                guard={{
                  permission: 'account_setting.access.USER.action.view',
                }}
              />
            ),
          },
          {
            /* The company's desk phones (Yealink, Poly) and who each belongs
               to. Administrator-only: it hands out SIP credentials. */
            path: 'desk-phones',
            id: 'desk-phones',
            element: <ProtectedRoute element={<DeskPhones />} guard={{ adminOnly: true }} />,
          },
          {
            /* First shipped under People on 7 Sep 2026; moved beside Company
               the same day because a phone is a thing in a place (room phones
               have no person). Old address still opens. */
            path: 'people/desk-phones',
            element: <Navigate to="/admin-settings/desk-phones" replace />,
          },
          {
            /* This page defines what every role in the company may do, and it
               carried no guard at all: `ProtectedRoute` returns its element
               unchanged when `guard` is undefined, so any signed-in person could
               open it. Administrator-only until the backend ships a permission
               key of its own — a key it does not return reads as "no permission"
               and would lock every admin out. */
            path: 'roles',
            id: 'roles',
            element: <ProtectedRoute element={<DirectoryRoles />} guard={{ adminOnly: true }} />,
          },
          {
            /* The rest of the Roles area (the owner's prototype, 9 Oct 2026):
               the role editor and new-role wizard as full pages, Compare
               roles, Check access and Change history. Same guard as the list:
               roles management has no tree key of its own yet. */
            path: 'roles/new',
            id: 'roles-new',
            element: <ProtectedRoute element={<RoleEditor />} guard={{ adminOnly: true }} />,
          },
          {
            path: 'roles/compare',
            id: 'roles-compare',
            element: <ProtectedRoute element={<CompareRoles />} guard={{ adminOnly: true }} />,
          },
          {
            path: 'roles/check',
            id: 'roles-check',
            element: <ProtectedRoute element={<CheckAccess />} guard={{ adminOnly: true }} />,
          },
          {
            path: 'roles/history',
            id: 'roles-history',
            element: <ProtectedRoute element={<RoleChangeHistory />} guard={{ adminOnly: true }} />,
          },
          {
            path: 'roles/:roleId',
            id: 'roles-edit',
            element: <ProtectedRoute element={<RoleEditor />} guard={{ adminOnly: true }} />,
          },
          {
            /* Saved replies agents reuse. Came back from Captain on 30 Sep: the
               screen was removed with AI Tools on 19 Sep but the feature is a
               messaging one, not an AI one. */
            path: 'canned-responses',
            id: 'canned-responses',
            element: <ProtectedRoute element={<CannedResponsesPage />} guard={{ adminOnly: true }} />,
          },
          {
            path: 'canned-responses/new',
            id: 'canned-responses-new',
            element: <ProtectedRoute element={<CannedResponsesPage />} guard={{ adminOnly: true }} />,
          },
          {
            /* The front door to the four screens that decide access, and the
               only one that says what order they go in. */
            path: 'access-control',
            id: 'access-control',
            element: <ProtectedRoute element={<AccessControl />} guard={{ adminOnly: true }} />,
          },
          {
            /* The whole model on one page: every capability against every kind
               of person. Describes, saves nothing. */
            path: 'capability-matrix',
            id: 'capability-matrix',
            element: <ProtectedRoute element={<CapabilityMatrix />} guard={{ adminOnly: true }} />,
          },
          {
            /* Who each administrator covers, as opposed to what they may do.
               The account owner and account admins set scopes (the server
               refuses anybody else), so the gate is the people-edit box rather
               than owner-only; the screen itself is read-only for the rest. */
            path: 'admin-scope',
            id: 'admin-scope',
            element: (
              <ProtectedRoute
                element={<AdminScope />}
                guard={{ permission: 'account_setting.access.USER.action.edit' }}
              />
            ),
          },
          {
            /* Sign-in, sessions, allowed domains and provisioning. Owner only:
               each one is a company-wide security rule. */
            path: 'authentication',
            id: 'authentication',
            element: <ProtectedRoute element={<Authentication />} guard={{ adminOnly: true }} />,
          },
          {
            /* What each kind of person should be able to do on their first day.
               Administrator-only for the same reason as the two above: it sets
               the shape of authority for everybody in the company. */
            path: 'default-permissions',
            id: 'default-permissions',
            element: (
              <ProtectedRoute element={<DefaultPermissions />} guard={{ adminOnly: true }} />
            ),
          },
          {
            /* Kept permanently: bookmarked, and linked from support articles. */
            path: 'users/extension',
            element: <Navigate to="/admin-settings/people" replace />,
          },
          {
            path: 'users/role',
            element: <Navigate to="/admin-settings/roles" replace />,
          },
          {
            path: 'users/department',
            element: <Navigate to="/admin-settings/phone/departments" replace />,
          },
          {
            path: 'numbers',
            id: 'numbers',
            children: [
              {
                /* Every sibling under `numbers` is gated on this permission.
                   This one was not wrapped at all. */
                path: 'coverage',
                id: 'numbers-coverage',
                element: (
                  <ProtectedRoute
                    element={<CallCoverage />}
                    guard={{
                      permission: 'virtual_numbers.action.view',
                    }}
                  />
                ),
              },
              {
                /* `/admin-settings/numbers` on its own is the list, so the
                   section has a home to link to. The three views below are the
                   same screen with a different filter. */
                index: true,
                element: <Navigate to="all" replace />,
              },
              {
                path: 'all',
                id: 'all',
                element: (
                  <ProtectedRoute
                    element={<NumberList />}
                    guard={{
                      permission: 'virtual_numbers.action.view',
                    }}
                  />
                ),
              },
              {
                path: 'in-use',
                id: 'in-use',
                element: (
                  <ProtectedRoute
                    element={<NumberList />}
                    guard={{
                      permission: 'virtual_numbers.action.view',
                    }}
                  />
                ),
              },
              {
                /* Same numbers, gathered under the shared line each one rings.
                   A line does not store its numbers, so this is the only place
                   that relationship can be seen from the line's side. */
                path: 'by-line',
                id: 'by-line',
                element: (
                  <ProtectedRoute
                    element={<NumberList />}
                    guard={{
                      permission: 'virtual_numbers.action.view',
                    }}
                  />
                ),
              },
              {
                path: 'identities',
                id: 'identities',
                element: (
                  <ProtectedRoute
                    element={<IdentitiesAndAddressesPageLayout />}
                    guard={{
                      permission: 'virtual_numbers.action.view',
                    }}
                  />
                ),
              },
              {
                path: 'addresses',
                id: 'addresses',
                element: (
                  <ProtectedRoute
                    element={<IdentitiesAndAddressesPageLayout />}
                    guard={{
                      permission: 'virtual_numbers.action.view',
                    }}
                  />
                ),
              },
              {
                path: 'verifications',
                id: 'verifications',
                element: (
                  <ProtectedRoute
                    element={<IdentitiesAndAddressesPageLayout />}
                    guard={{
                      permission: 'virtual_numbers.action.view',
                    }}
                  />
                ),
              },
              {
                /* The archive of numbers that have left the account. Served by
                   an endpoint that already existed and was never called. */
                path: 'released',
                id: 'released',
                element: (
                  <ProtectedRoute
                    element={<NumberList />}
                    guard={{
                      permission: 'virtual_numbers.action.view',
                    }}
                  />
                ),
              },
              {
                path: 'inventory',
                id: 'inventory',
                element: (
                  <ProtectedRoute
                    element={<NumberList />}
                    guard={{
                      permission: 'virtual_numbers.action.view',
                    }}
                  />
                ),
              },
            ],
          },
          {
            path: 'phone',
            id: 'phone',
            children: [
              {
                /* Kept permanently. The company rules moved out of Phone System
                   into Company, where an admin looks for them, but this path is
                   bookmarked and linked from support articles. */
                path: 'preferences',
                element: <Navigate to="/admin-settings/company/policies" replace />,
              },
              {
                /* Same shape as queues: the list is always rendered and the id
                   decides whether the editor opens over it. */
                path: 'ivr',
                id: 'ivr',
                element: (
                  <ProtectedRoute
                    element={<IvrMenus />}
                    guard={{
                      feature: 'phone_system_action.access.IVR',
                      permission: 'phone_system_action.action.view',
                    }}
                  />
                ),
              },
              {
                path: 'ivr/new',
                element: (
                  <ProtectedRoute
                    element={<IvrMenus />}
                    guard={{
                      feature: 'phone_system_action.access.IVR',
                      permission: 'phone_system_action.action.view',
                    }}
                  />
                ),
              },
              {
                path: 'ivr/:ivrId',
                element: (
                  <ProtectedRoute
                    element={<IvrMenus />}
                    guard={{
                      feature: 'phone_system_action.access.IVR',
                      permission: 'phone_system_action.action.view',
                    }}
                  />
                ),
              },
              {
                path: 'ivr/:ivrId/:tab',
                element: (
                  <ProtectedRoute
                    element={<IvrMenus />}
                    guard={{
                      feature: 'phone_system_action.access.IVR',
                      permission: 'phone_system_action.action.view',
                    }}
                  />
                ),
              },
              {
                path: 'ivr-menus',
                element: <Navigate to="/admin-settings/phone/ivr" replace />,
              },
              {
                /* The company's audio library — IVR prompts, greetings,
                   voicemail — beside the menus that play it. Moved here from
                   My Account > Media Files; the old address redirects. Not
                   wrapped in a phone-system guard on purpose: the old route
                   had none, and the screen's own greeting permission already
                   decides who may add or delete. `?mine=1` narrows the list
                   to files the signed-in person added, so My Account >
                   Greetings can open it on their own files. */
                path: 'media',
                element: <Outlet />,
                children: [
                  { index: true, element: <GreetingContent /> },
                  { path: 'greetings', element: <GreetingContent /> },
                  { path: 'prompts', element: <GreetingContent /> },
                  { path: 'voicemail', element: <GreetingContent /> },
                  { path: 'type-greeting', element: <Navigate to="../greetings" replace /> },
                  { path: 'type-prompt', element: <Navigate to="../prompts" replace /> },
                  { path: 'type-voicemail', element: <Navigate to="../voicemail" replace /> },
                ],
              },
              {
                /* A queue, and the tab inside it, each have their own address.
                   All four paths render the same screen: the list is always
                   there, and the id decides whether the editor opens over it.

                   Phase 1 deliberately keeps the EXISTING permission key. A
                   permission the backend does not return reads as "no
                   permission" and would lock every admin out, so a queue tab
                   cannot get its own key until the API ships one. */
                path: 'queues',
                id: 'queues',
                element: (
                  <ProtectedRoute
                    element={<CallQueues />}
                    guard={{
                      feature: 'phone_system_action.access.QUEUE',
                      permission: 'phone_system_action.action.view',
                    }}
                  />
                ),
              },
              {
                /* Coaching teams are a kind of team, like groups, so they
                   share the group permission rather than waiting on a key of
                   their own. */
                path: 'coaching-teams',
                id: 'coaching-teams',
                element: (
                  <ProtectedRoute
                    element={<CoachingTeamsPage />}
                    guard={{
                      feature: 'phone_system_action.access.DEPARTMENT',
                      permission: 'phone_system_action.action.view',
                    }}
                  />
                ),
              },
              {
                /* Skills exist for queue routing, so they share the queue
                   permission rather than waiting on a key of their own. */
                path: 'skills',
                id: 'skills',
                element: (
                  <ProtectedRoute
                    element={<SkillsPage />}
                    guard={{
                      feature: 'phone_system_action.access.QUEUE',
                      permission: 'phone_system_action.action.view',
                    }}
                  />
                ),
              },
              {
                path: 'queues/new',
                element: (
                  <ProtectedRoute
                    element={<CallQueues />}
                    guard={{
                      feature: 'phone_system_action.access.QUEUE',
                      permission: 'phone_system_action.action.view',
                    }}
                  />
                ),
              },
              {
                path: 'queues/:queueId',
                element: (
                  <ProtectedRoute
                    element={<CallQueues />}
                    guard={{
                      feature: 'phone_system_action.access.QUEUE',
                      permission: 'phone_system_action.action.view',
                    }}
                  />
                ),
              },
              {
                path: 'queues/:queueId/:tab',
                element: (
                  <ProtectedRoute
                    element={<CallQueues />}
                    guard={{
                      feature: 'phone_system_action.access.QUEUE',
                      permission: 'phone_system_action.action.view',
                    }}
                  />
                ),
              },
              {
                /* Kept for good. Admins bookmark these screens and support
                   articles link to them. */
                path: 'call-queue',
                element: <Navigate to="/admin-settings/phone/queues" replace />,
              },
              {
                /* A department is a group calls are routed to, not a kind of
                   person. It sat under People while being gated on a
                   phone-system permission; now it sits with the other routing
                   groups it belongs beside. */
                path: 'departments',
                id: 'departments',
                element: (
                  <ProtectedRoute
                    element={<DirectoryGroups />}
                    guard={{
                      feature: 'phone_system_action.access.DEPARTMENT',
                      permission: 'phone_system_action.action.view',
                    }}
                  />
                ),
              },
              {
                path: 'shared-line',
                element: (
                  <ProtectedRoute
                    element={<UserDepartment />}
                    guard={{
                      feature: 'phone_system_action.access.DEPARTMENT',
                      permission: 'phone_system_action.action.view',
                    }}
                  />
                ),
              },
            ],
          },

          {
            path: 'social-media-channels',
            element: (
              <ProtectedRoute
                element={<SocialMediaChannels />}
                guard={{
                  feature: 'omni_channel.IS_SHOW',
                  permission: 'omni_channel.action.view',
                }}
              />
            ),
          },
          {
            /* Billing's children are generated from the one shared list, so a
               screen cannot exist in the menu and be missing here, or the other
               way round. Each section names the page it renders in
               BILLING_ELEMENTS below; a section with no page is a build error
               rather than a blank screen somebody finds in production.

               Every one is admin-only. Billing used to sit behind the calling
               module's feature flag, which asked whether the company had bought
               phone features when the real question is whether this person is
               allowed to see the company's money. */
            path: 'billing',
            id: 'billing',
            children: [
              {
                /* Admin-only like every section below: it is the company's money. */
                index: true,
                element: <ProtectedRoute element={<BillingSummary />} guard={{ adminOnly: true }} />,
              },
              ...BILLING_SECTIONS.map((section) => ({
                path: section.path,
                element: (
                  <ProtectedRoute
                    element={BILLING_ELEMENTS[section.path]}
                    guard={{ adminOnly: true }}
                  />
                ),
              })),
              /* Addresses that used to work and are sitting in somebody's
                 bookmarks or a finance ticket. They move rather than break. */
              ...BILLING_REDIRECTS.map((moved) => ({
                path: moved.from,
                element: <Navigate to={ABSOLUTE(moved.to)} replace />,
              })),
            ],
          },
          {
            path: 'compliance',
            id: 'compliance',
            children: [
              {
                path: 'brands',
                id: 'brands',
                element: (
                  <ProtectedRoute
                    element={<DLCBrands />}
                    guard={{ adminOnly: true }}
                    trialRestricted
                  />
                ),
              },
              {
                path: 'brands/campaigns',
                id: 'brands/campaigns',
                element: (
                  <ProtectedRoute
                    element={<DLCCompaigns />}
                    guard={{ adminOnly: true }}
                    trialRestricted
                  />
                ),
              },
              {
                path: 'brands/reseller',
                id: 'brands/reseller',
                element: (
                  <ProtectedRoute
                    element={<Reseller />}
                    guard={{ adminOnly: true }}
                    trialRestricted
                  />
                ),
              },
            ],
          },
          {
            path: 'templates',
            children: [
              {
                path: 'sms',
                element: (
                  <ProtectedRoute element={<SmsBroadcastingLayout />} guard={{ adminOnly: true }} />
                ),
                children: [
                  { index: true, element: <Navigate to="compose" replace /> },
                  { path: 'compose', element: <SmsCompose /> },
                  { path: 'dlt-verify', element: <SmsCompliance tab="entities" /> },
                  { path: 'sender-ids', element: <SmsCompliance tab="senders" /> },
                  { path: 'templates', element: <SmsTemplates /> },
                  { path: 'delivery', element: <SmsDelivery /> },
                  { path: 'scheduled', element: <SmsScheduled /> },
                ],
              },
              {
                path: 'whatsapp',
                children: [
                  {
                    index: true,
                    element: <Navigate to="/admin-settings/templates/whatsapp/send" replace />,
                  },
                  { path: 'send', element: <ProtectedRoute element={<WhatsappBroadcast />} guard={{ adminOnly: true }} /> },
                  { path: 'numbers', element: <ProtectedRoute element={<WhatsappBroadcast />} guard={{ adminOnly: true }} /> },
                  { path: 'templates', element: <ProtectedRoute element={<WhatsappBroadcast />} guard={{ adminOnly: true }} /> },
                  { path: 'delivery', element: <ProtectedRoute element={<WhatsappBroadcast />} guard={{ adminOnly: true }} /> },
                  { path: 'scheduled', element: <ProtectedRoute element={<WhatsappBroadcast />} guard={{ adminOnly: true }} /> },
                ],
              },
              {
                index: true,
                path: 'user-settings',
                element: <ProtectedRoute element={<UserSettings />} guard={{ adminOnly: true }} />,
              },
              {
                /* Moved here from /admin-settings/whatsapp-templates on 30 Sep so the
                   template screens sit together, as they do on Captain. */
                path: 'whatsapp',
                element: (
                  <ProtectedRoute
                    element={<WhatsappTemplates />}
                    guard={{
                      feature: 'omni_channel.IS_SHOW',
                      permission: 'omni_channel.action.view',
                    }}
                  />
                ),
              },
              {
                path: 'call-handling',
                element: (
                  <ProtectedRoute
                    element={<CallHandling />}
                    guard={{
                      feature: 'phone_system_action.access.DEPARTMENT',
                      permission: 'phone_system_action.action.view',
                    }}
                  />
                ),
              },
            ],
          },
          {
            path: 'broadcast',
            children: [
              {
                // Old bookmarks; superseded by the broadcasting/* tabs below.
                path: 'rcs',
                element: <Navigate to="/admin-settings/broadcasting/send-sms?channel=rcs" replace />,
              },
              {
                path: 'cascade',
                children: [
                  { index: true, element: <ProtectedRoute element={<CascadeCampaignsPage />} guard={{ adminOnly: true }} /> },
                  { path: 'new', element: <ProtectedRoute element={<CascadeBuilderPage />} guard={{ adminOnly: true }} /> },
                  { path: ':campaignId/edit', element: <ProtectedRoute element={<CascadeBuilderPage />} guard={{ adminOnly: true }} /> },
                ],
              },
            ],
          },
          {
            // Five routes on one RcsBroadcast shell; it reads its tab from the
            // path so a refresh stays put.
            path: 'broadcasting',
            children: [
              { path: 'send-sms', element: <ProtectedRoute element={<RcsBroadcast />} guard={{ adminOnly: true }} /> },
              { path: 'rcs-brands', element: <ProtectedRoute element={<RcsBroadcast />} guard={{ adminOnly: true }} /> },
              { path: 'templates', element: <ProtectedRoute element={<RcsBroadcast />} guard={{ adminOnly: true }} /> },
              { path: 'delivery', element: <ProtectedRoute element={<RcsBroadcast />} guard={{ adminOnly: true }} /> },
              { path: 'schedule', element: <ProtectedRoute element={<RcsBroadcast />} guard={{ adminOnly: true }} /> },
            ],
          },
          {
            path: 'calling-rates',
            id: 'calling-rates',
            children: [
              {
                index: true,
                path: 'outbound-rates',
                id: 'outbound-rates',
                element: (
                  <ProtectedRoute
                    element={<OutboundRates />}
                    guard={{
                      feature: 'calling_rates.IS_SHOW',
                      permission: 'calling_rates.action.view',
                    }}
                  />
                ),
              },
              {
                path: 'destinations',
                id: 'destinations',
                element: (
                  <ProtectedRoute
                    element={<Destinations />}
                    guard={{
                      feature: 'calling_rates.IS_SHOW',
                      permission: 'calling_rates.action.view',
                    }}
                  />
                ),
              },
            ],
          },
        ],
      },
      {
        path: 'campaign',
        element: <AutoDialer />,
        children: [
          {
            /* Bare /campaign used to fall through to the optional :type? route
               below and render the legacy dialer with a monitor of hard-coded
               zeros. The campaign list is the page people mean. */
            index: true,
            element: <Navigate to="all-campaigns" replace />,
          },
          {
            path: 'all-campaigns',
            element: <Outlet />,
            children: [
              {
                index: true,
                element: (
                  <ProtectedRoute
                    element={<Campaign />}
                    guard={{
                      feature: 'campaign.IS_SHOW',
                      permission: 'campaign.action.view',
                    }}
                  />
                ),
              },
              {
                path: 'compaign-record',
                element: (
                  <ProtectedRoute
                    element={<CampaignRecord />}
                    guard={{
                      feature: 'campaign.IS_SHOW',
                      permission: 'campaign.action.view',
                    }}
                  />
                ),
              },
              {
                path: 'compaign-call-logs',
                element: (
                  <ProtectedRoute
                    element={<CampaignCallLogs />}
                    guard={{
                      feature: 'campaign.IS_SHOW',
                      permission: 'campaign.action.view',
                    }}
                  />
                ),
              },
            ],
          },
          {
            path: 'call-scripts',
            id: 'call-scripts',
            element: (
              <ProtectedRoute
                element={<CallScripts />}
                guard={{
                  feature: 'campaign.IS_SHOW',
                  permission: 'campaign.action.view',
                }}
              />
            ),
          },
          {
            path: 'leads',
            element: <Outlet />,
            children: [
              {
                index: true,
                element: (
                  <ProtectedRoute
                    element={<Leads />}
                    guard={{
                      feature: 'campaign.IS_SHOW',
                      permission: 'campaign.action.view',
                    }}
                  />
                ),
              },
              {
                path: 'contact-logs',
                element: (
                  <ProtectedRoute
                    element={<LeadContactLogs />}
                    guard={{
                      feature: 'campaign.IS_SHOW',
                      permission: 'campaign.action.view',
                    }}
                  />
                ),
              },
            ],
          },
          {
            path: 'logs',
            element: (
              <ProtectedRoute
                element={<CampaignLogs />}
                guard={{
                  feature: 'campaign.IS_SHOW',
                  permission: 'campaign.action.view',
                }}
              />
            ),
          },
          {
            path: 'compliance',
            element: (
              <ProtectedRoute
                element={<CampaignCompliance />}
                guard={{
                  feature: 'campaign.IS_SHOW',
                  permission: 'campaign.action.view',
                }}
              />
            ),
          },
          {
            path: 'disposition-logs',
            element: (
              <ProtectedRoute
                element={<DispositionLogs />}
                guard={{
                  feature: 'campaign.IS_SHOW',
                  permission: 'campaign.action.view',
                }}
              />
            ),
          },
          {
            path: 'dispositions',
            element: (
              <ProtectedRoute
                element={<DispositionsList />}
                guard={{
                  feature: 'campaign.IS_SHOW',
                  permission: 'campaign.action.view',
                }}
              />
            ),
          },
          {
            /* Every sibling campaign route passes a guard; this one did not, and
               ProtectedRoute returns the element unconditionally when `guard` is
               undefined. So /campaign/<anything> rendered the dialer while
               bypassing both the plan-feature check and the view permission. */
            path: ':type?',
            /* Any other /campaign/<word> lands on the list too, never on the
               legacy dialer stack (kept on disk, no longer routed). */
            element: <Navigate to="/campaign/all-campaigns" replace />,
          },
          {
            path: 'dnc',
            element: (
              <ProtectedRoute
                element={<DNC />}
                guard={{
                  feature: 'campaign.IS_SHOW',
                  permission: 'campaign.action.view',
                }}
              />
            ),
          },
          {
            /* "Campaign Workspace" in this same sidebar (campaignMenuItems)
               links here rather than to the standalone `/my-campaigns` below,
               so the sidebar it was clicked from stays on screen instead of
               unmounting with the rest of this layout. Same component either
               way - `/my-campaigns` stays for the other places that already
               navigate straight to it (leaving a campaign, global search). */
            path: 'my-campaigns',
            element: <MyCampaignListStandalone />,
          },
          {
            /* The owner's campaigns-role prototype: callbacks are campaign
               work, so they have their own page in this rail. Like the
               workspace above, an agent's own work is not behind the view
               permission. */
            path: 'callbacks',
            element: <CampaignCallbacks />,
          },
          {
            /* "Reports" (an agent sees "My results"). The old Statistics log
               stays at /campaign/logs and is linked from here. */
            path: 'reports',
            element: (
              <ProtectedRoute
                element={<CampaignReports />}
                guard={{
                  feature: 'campaign.IS_SHOW',
                  permission: 'campaign.action.view',
                }}
              />
            ),
          },
        ],
      },

      {
        path: 'settings',
        /* The old tree. Every path here is the same screen as one under
           `/admin-settings/account`, which is the tree the navigation, the
           prefetcher, the global search and `ACCOUNT_PAGES` all point at, and
           the one that renders inside the Admin shell. The table and the
           reasoning are in `router/account-url-tree.ts`; this loop is only the
           wiring, so a screen cannot be added to one tree and forgotten in the
           other.

           `LegacyRedirect` rather than `Navigate`: a plain Navigate to a fixed
           string drops `?tab=…` and `#…`, and old links are exactly the ones
           that carry them. */
        children: [
          { index: true, element: <LegacyRedirect to={ACCOUNT_TREE_FALLBACK} /> },
          ...ACCOUNT_URL_TWINS.map(({ legacy, target }) => ({
            path: legacy,
            element: <LegacyRedirect to={target} />,
          })),
          /* Anything under /settings nobody listed. It used to fall through to
             "not found", outside the shell, with no navigation to leave by. */
          { path: '*', element: <LegacyRedirect to={ACCOUNT_TREE_FALLBACK} /> },
        ],
      },
      {
        /* Plain, not wrapped in ProtectedRoute. ProtectedRoute checks
           `guard?.feature`, `guard?.permission` and `guard?.adminOnly`, so a
           wrapper with no guard object checks nothing at all — it reads as a
           lock and is not one. Twelve routes carried that empty wrapper. None
           was an open hole: ten sat under /reports, which guards its children,
           and this one and account/phone are a person's own inbox and own phone
           settings, which everybody should reach. They are unwrapped rather than
           given guards so that a ProtectedRoute in this file always means a real
           check, and an empty one is never mistaken for protection again. */
        path: 'inbox',
        element: <Inbox />,
        id: 'inbox',
      },
      {
        path: 'greetings',
        element: <GreetingDetailsPage />,
        children: [
          {
            index: true,
            element: <GreetingContent />,
          },
          /* Same slugs as under My Account > Media Files. This area's own
             sidebar links to them, so without these three the tabs led nowhere. */
          { path: 'greetings', element: <GreetingContent /> },
          { path: 'prompts', element: <GreetingContent /> },
          { path: 'voicemail', element: <GreetingContent /> },
          /* Kept for good — these are in bookmarks. */
          { path: 'type-greeting', element: <Navigate to="../greetings" replace /> },
          { path: 'type-prompt', element: <Navigate to="../prompts" replace /> },
          { path: 'type-voicemail', element: <Navigate to="../voicemail" replace /> },
        ],
      },
      {
        /* The coach's own page. No plan or permission key: being named a
           coach on a team is the permission, and the page says so when the
           signed-in person coaches nobody. */
        path: 'coaching',
        element: <ProtectedRoute element={<CoachingPage />} />,
      },
      {
        path: 'monitoring',
        element: (
          <ProtectedRoute
            element={<Monitoring />}
            guard={{
              permission: 'monitoring.action.view',
            }}
          />
        ),
        children: [
          {
            path: 'call-queue',
            element: (
              <ProtectedRoute
                element={<CallQueueMonitoring queueType={QUEUE_TYPE.queue} />}
                guard={{
                  feature: 'phone_system_action.access.QUEUE',
                  permission: 'phone_system_action.action.view',
                }}
              />
            ),
          },
          {
            path: 'campaign',
            element: (
              <ProtectedRoute
                element={<CallQueueMonitoring queueType={QUEUE_TYPE.campaign} />}
                guard={{
                  feature: 'campaign.IS_SHOW',
                  permission: 'campaign.action.view',
                }}
              />
            ),
          },
          {
            path: 'department',
            element: (
              <ProtectedRoute
                element={<DepartmentMonitoring />}
                guard={{
                  feature: 'phone_system_action.access.DEPARTMENT',
                  permission: 'phone_system_action.action.view',
                }}
              />
            ),
          },
          {
            path: 'all-extensions',
            element: (
              <ProtectedRoute
                element={<AllUserMonitoring />}
                guard={{
                  permission: 'monitoring.action.view',
                }}
              />
            ),
          },
          {
            path: 'all-calls',
            element: (
              <ProtectedRoute
                element={<AllCallMonitoring />}
                guard={{
                  permission: 'monitoring.action.view',
                }}
              />
            ),
          },
        ],
      },
      {
        path: 'reports',
        element: (
          <ProtectedRoute
            element={<Reports />}
            guard={{
              feature: 'reports.IS_SHOW',
              permission: 'reports.IS_SHOW',
            }}
          />
        ),
        children: [
          {
            index: true,
            element: <Navigate to="call-history" replace />,
          },
          {
            path: 'call-history',
            element: <CallHistory />,
          },
          {
            path: 'local-call-list',
            element: <LocalCallList />,
          },
          {
            path: 'call-recording',
            element: (
              <ProtectedRoute
                element={<CallRecording />}
                guard={{
                  feature: 'reports.IS_SHOW',
                  permission: 'reports.action.call_recording_listen',
                }}
              />
            ),
          },
          {
            path: 'voicemail',
            element: <Voicemail />,
          },
          {
            path: 'call-park',
            element: <CallParkReport />,
          },
          {
            path: 'call-volume',
            element: <CallVolume />,
          },
          {
            path: 'queue',
            element: <QueueCallLogs />,
          },
          {
            path: 'inbound',
            element: <Inbound />,
          },
          {
            path: 'outbound',
            element: <Outbound />,
          },
          {
            path: 'activity',
            element: <ActivityCallLogs />,
          },
          {
            path: 'agent-reports',
            element: <AgentReports />,
          },
          { path: 'workforce/schedules', element: <WorkforceSchedules /> },
          { path: 'workforce/adherence', element: <WorkforceAdherence /> },
          { path: 'workforce/time-off', element: <WorkforceTimeOff /> },
          { path: 'workforce/coverage', element: <WorkforceCoverage /> },
          {
            path: 'sms-log',
            element: (
              <ProtectedRoute
                element={<SMSLogs />}
                guard={{
                  feature: 'reports.IS_SHOW',
                  permission: 'reports.action.sms',
                }}
              />
            ),
          },
          {
            path: 'analytics',
            element: <CallAnalytics />,
          },
          {
            path: 'scheduled',
            element: <ScheduledReports />,
          },
        ],
      },
      {
        path: 'integration',
        element: (
          <ProtectedRoute
            element={<Integration />}
            guard={{
              feature: 'integration.IS_SHOW',
              permission: 'integration.action.view',
            }}
          />
        ),
        children: [
          {
            index: true,
            element: <CRMIntegration />,
          },
          {
            path: 'data-reporting',
            children: [
              {
                path: 'general-settings',
                element: <GeneralSettings />,
              },
            ],
          },
        ],
      },
      {
        path: 'activity/:id',
        element: <UserActivity />,
        id: 'UserActivity',
      },
      // {
      //   path: 'activity',
      //   element: <Outlet />,
      //   children: [
      //     {
      //       index: true,
      //       element: <Activity />,
      //       id: 'Activity',
      //     },
      //     {
      //       path: ':id',
      //       element: <UserActivity />,
      //       id: 'UserActivity',
      //     },
      //   ],
      // },
      /* /running-campaign retired 21 Sep 2026: a second agent console nothing
         linked to. A bookmark to it lands on the live path instead of a 404. */
      {
        path: 'running-campaign',
        element: <Navigate to="/my-campaigns" replace />,
      },

      {
        path: 'my-campaigns',
        element: <MyCampaignListStandalone />,
      },
      {
        path: 'calendar',
        element: <CalendarPage />,
      },
    ],
  },
  {
    path: 'recording-details',
    element: <RecordingDetails />,
    id: 'recording-details',
  },
  {
    path: 'omni-channel-connect',
    element: (
      <PlanPendingGuard>
        <AuthProvider>
          <SocketEventsProvider>
            <AuthLayout />
          </SocketEventsProvider>
        </AuthProvider>
      </PlanPendingGuard>
    ),
    id: 'omni-channel-connect',
    children: [
      {
        path: '',
        element: <AdminSettings />,
        children: [
          {
            index: true,
            element: <OmniChannelConnect />,
          },
        ],
      },
    ],
  },
  {
    path: 'video-meet',
    element: (
      <SocketEventsProvider>
        <JitsiContextProvider>
          <VideoSection />
        </JitsiContextProvider>
      </SocketEventsProvider>
    ),
    id: 'video-meet',
  },
  {
    // Public CSAT response page - outside the app shell on purpose.
    path: 'survey/responses/:conversationId',
    element: <CSATSurveyPage />,
    id: 'csat-survey',
  },
  {
    path: '*',
    element: <ErrorPage text="Page Not Found! 😔" />,
  },
]);
