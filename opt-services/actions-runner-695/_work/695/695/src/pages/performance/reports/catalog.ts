import type { ReportContext, ReportTable } from './builders';
import {
  abandonInsights,
  agentQueueDetail,
  agentStatusSummary,
  agentSummary,
  callOutcomeSummary,
  campaignPerformance,
  contactListStatus,
  costSummary,
  dailyTrend,
  directionSummary,
  dnisPerformance,
  flowPerformance,
  mediaTypeSummary,
  queueIntervalHourly,
  queueSummary,
  repeatCallers,
  sentimentTopics,
} from './builders';

export type ReportDef = {
  id: string;
  title: string;
  description: string;
  /** Absent when the platform has no real source for this report yet. */
  build?: (context: ReportContext) => ReportTable;
  /** A report with its own screen and its own server query, instead of a
      table built from the fetched call-log rows. */
  custom?: 'queue-series' | 'script-answers' | 'ai-quality';
  /** Why it can't be built, shown instead of fake numbers. */
  unavailableReason?: string;
};

export type ReportGroup = { group: string; reports: ReportDef[] };

/**
 * The report catalog.
 *
 * Reports with a `build` function are backed end-to-end by real platform data.
 * The rest are listed so the gap is visible rather than hidden, each with the
 * specific reason it can't be produced — none of them render invented figures.
 */
export const REPORT_CATALOG: ReportGroup[] = [
  {
    group: 'Queues',
    reports: [
      {
        id: 'queue-summary',
        title: 'Queue Summary',
        description: 'Offered / handled / abandoned, SL, ASA and AHT per queue',
        build: queueSummary,
      },
      {
        id: 'queue-interval',
        title: 'Queue Interval (Hourly)',
        description: 'Volumes and service level by hour of day across the range',
        build: queueIntervalHourly,
      },
      {
        id: 'daily-trend',
        title: 'Daily Trend',
        description: 'Day-by-day volumes, abandon rate, SL and AHT',
        build: dailyTrend,
      },
      {
        id: 'queue-service-level-series',
        title: 'Service Level by Interval',
        description:
          'Service level, abandon rate and ASA by hour or by day, per queue and in total, counted on the server from every call in the range',
        custom: 'queue-series',
      },
      {
        id: 'abandon-insights',
        title: 'Abandon Insights',
        description: 'Where callers give up — abandon wait-time buckets per queue',
        build: abandonInsights,
      },
      {
        id: 'dnis-performance',
        title: 'DNIS Performance',
        description: 'Performance per dialled number (DID → route)',
        build: dnisPerformance,
      },
      {
        id: 'cost-summary',
        title: 'Cost Summary',
        description: 'Billed calls, total and average charge per DID',
        build: costSummary,
      },
    ],
  },
  {
    group: 'Agents',
    reports: [
      {
        id: 'agent-summary',
        title: 'Agent Summary',
        description: 'Handled, incoming / outgoing split and total handle time',
        build: agentSummary,
      },
      {
        id: 'agent-queue-detail',
        title: 'Agent Queue Detail',
        description: 'Which agent handled how much in which queue',
        build: agentQueueDetail,
      },
      {
        id: 'agent-status-summary',
        title: 'Agent Status Summary',
        description:
          'Where each agent\'s day went: signed in, on duty, on calls, wrap-up, breaks by reason, occupancy',
        build: agentStatusSummary,
      },
    ],
  },
  {
    group: 'Interactions',
    reports: [
      {
        id: 'direction-summary',
        title: 'Direction Summary',
        description: 'Inbound vs outbound volumes and handle times',
        build: directionSummary,
      },
      {
        id: 'call-outcome',
        title: 'Call Outcome Summary',
        description: 'Interaction outcomes by the status the platform recorded',
        build: callOutcomeSummary,
      },
      {
        id: 'media-type',
        title: 'Media Type Summary',
        description: 'Voice vs SMS volumes, direction split and cost',
        build: mediaTypeSummary,
      },
      {
        id: 'repeat-callers',
        title: 'Repeat Callers',
        description: 'Numbers that called more than once in the range',
        build: repeatCallers,
      },
      {
        id: 'script-answers',
        title: 'Script Answers',
        description:
          'What agents recorded against each question in a call script: counts per choice, number ranges and the latest written answers',
        custom: 'script-answers',
      },
      {
        id: 'wrapup-by-queue',
        title: 'Wrap-up by Queue',
        description: 'Wrap-up code usage broken down per queue',
        unavailableReason:
          'Queue dispositions can be saved but the platform exposes no endpoint to read them back in aggregate. Call Outcome Summary above is the closest real equivalent.',
      },
    ],
  },
  {
    group: 'Routing & IVR',
    reports: [
      {
        id: 'flow-performance',
        title: 'Flow Performance',
        description: 'Entries, handling and in-flow abandons per IVR flow',
        build: flowPerformance,
      },
      {
        id: 'skills-performance',
        title: 'Skills Performance',
        description: 'Demand and handling per ACD skill, with staffing',
        /* Corrected 19 Sep 2026. The old reason said there is no skills model.
           There is: Admin > Phone system > Skills, twelve /api/campaign/skills
           routes, queue required-skills and widening, and the live picker
           honours them. What is missing is this report, not the capability. */
        unavailableReason:
          'Skills routing is live — see Admin > Phone system > Skills — but this report has not been built yet.',
      },
      {
        id: 'language-performance',
        title: 'Language Performance',
        description: 'Volumes per queue routing language',
        unavailableReason: 'Interactions do not carry a routing language attribute.',
      },
    ],
  },
  {
    group: 'Outbound',
    reports: [
      {
        id: 'campaign-performance',
        title: 'Campaign Performance',
        description: 'Leads, connects, no-answer and DNC per campaign',
        build: campaignPerformance,
      },
      {
        id: 'contact-list-status',
        title: 'Contact List Status',
        description: 'Lead and contact lists with their record counts',
        build: contactListStatus,
      },
    ],
  },
  {
    group: 'Quality & WEM',
    reports: [
      {
        id: 'sentiment-topics',
        title: 'Sentiment & Topics',
        description: 'Interaction share and sentiment per detected topic',
        build: sentimentTopics,
      },
      {
        id: 'ai-quality-scorecard',
        title: 'AI Quality Scorecard',
        description: 'Resolution, policy, factual consistency, escalation risk and predicted CSAT per interaction',
        custom: 'ai-quality',
      },
      {
        id: 'ai-sentiment-csat',
        title: 'Sentiment & Predicted CSAT',
        description: 'Closing sentiment and predicted satisfaction with model confidence',
        custom: 'ai-quality',
      },
      {
        id: 'ai-escalation-risk',
        title: 'Escalation Risk',
        description: 'Interactions needing supervisor follow-up, alongside resolution status',
        custom: 'ai-quality',
      },
      {
        id: 'ai-policy-consistency',
        title: 'Policy & Factual Consistency',
        description: 'Whether agent actions followed policy and statements match supplied evidence',
        custom: 'ai-quality',
      },
      {
        id: 'ai-interaction-tags',
        title: 'AI Interaction Tags',
        description: 'Structured topic and intent labels for filtering interaction trends',
        custom: 'ai-quality',
      },
      {
        id: 'adherence-summary',
        title: 'Adherence Summary',
        description: 'Schedule adherence and exceptions per agent',
        /* Corrected 19 Sep 2026. Schedules do exist, and an adherence screen is
           already built and routed at Reports > Workforce > Adherence. Telling
           an admin the capability is absent while the product ships it is worse
           than saying nothing. */
        unavailableReason:
          'Schedules exist and adherence is already available at Reports > Workforce > Adherence. This summary view has not been built yet.',
      },
      {
        id: 'forecast-vs-actual',
        title: 'Forecast vs Actual',
        description: 'Forecast volumes vs actual interactions per planning group',
        unavailableReason: 'No forecasting data is produced by the platform.',
      },
      {
        id: 'survey-csat',
        title: 'Survey Results (CSAT)',
        description: 'CSAT and NPS per queue from post-interaction surveys',
        unavailableReason:
          'Post-interaction surveys are not configured, so there are no responses to report.',
      },
    ],
  },
];

export const findReport = (id: string): ReportDef | undefined => {
  for (const group of REPORT_CATALOG) {
    const match = group.reports.find((report) => report.id === id);
    if (match) return match;
  }
  return undefined;
};

export const isReportAvailable = (report: ReportDef) => Boolean(report.build || report.custom);

export const AVAILABLE_REPORT_COUNT = REPORT_CATALOG.reduce(
  (count, group) => count + group.reports.filter(isReportAvailable).length,
  0,
);

export const TOTAL_REPORT_COUNT = REPORT_CATALOG.reduce(
  (count, group) => count + group.reports.length,
  0,
);
