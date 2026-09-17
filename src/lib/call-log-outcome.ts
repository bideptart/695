import { isInternalEndpoint } from '@/lib/call-number';
import { dayTimeText, toMillis, zoneShort } from '@/lib/platform-clock';

export type CallDirection = 'Inbound' | 'Outbound';
export type CallOutcomeKey =
  | 'connected'
  | 'completed'
  | 'busy'
  | 'cancelled'
  | 'rejected'
  | 'no_answer'
  | 'not_connected'
  | 'failed'
  | 'missed'
  | 'abandoned';

export type CallOutcome = {
  key: CallOutcomeKey;
  label:
    | 'Connected'
    | 'Completed'
    | 'Busy'
    | 'Cancelled'
    | 'Rejected'
    | 'No answer'
    | 'Not connected'
    | 'Failed'
    | 'Missed inbound'
    | 'Abandoned';
  detail: string;
  tone: 'pos' | 'neu' | 'neg';
  direction: CallDirection;
};

const secondsFrom = (value: unknown): number => {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.max(0, value) : 0;
  const text = String(value ?? '').trim();
  if (!text) return 0;
  if (/^\d+(?:\.\d+)?$/.test(text)) return Math.max(0, Number(text));
  const parts = text.split(':').map(Number);
  if (parts.some((part) => !Number.isFinite(part))) return 0;
  if (parts.length === 3) return Math.max(0, parts[0] * 3600 + parts[1] * 60 + parts[2]);
  if (parts.length === 2) return Math.max(0, parts[0] * 60 + parts[1]);
  return 0;
};

const talkSeconds = (row: any): number =>
  Math.max(secondsFrom(row?.billsectotal), secondsFrom(row?.billsec), secondsFrom(row?.talk_seconds));

const normal = (value: unknown) =>
  String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');

const CONNECTED = new Set(['ANSWERED', 'SUCCESS', 'COMPLETED', 'CONNECTED', 'BRIDGED']);
const BUSY = new Set(['BUSY', 'USER_BUSY']);
const CANCELLED = new Set(['CANCEL', 'CANCELLED', 'ORIGINATOR_CANCEL']);
const REJECTED = new Set(['CALL_REJECTED', 'REJECTED']);
const NO_ANSWER = new Set(['NO_ANSWER', 'NO_USER_RESPONSE', 'NO_REPLY']);
const FAILED = new Set([
  'AUTHENTICATION_FAILURE',
  'BEARERCAPABILITY_NOTAVAIL',
  'DESTINATION_OUT_OF_ORDER',
  'FACILITY_NOT_SUBSCRIBED',
  'GATEWAY_DOWN',
  'INCOMPATIBLE_DESTINATION',
  'INVALID_NUMBER_FORMAT',
  'NETWORK_OUT_OF_ORDER',
  'NORMAL_TEMPORARY_FAILURE',
  'NUMBER_CHANGED',
  'RECOVERY_ON_TIMER_EXPIRE',
  'ROUTE_NOT_FOUND',
  'SERVICE_UNAVAILABLE',
  'UNALLOCATED_NUMBER',
  'USER_NOT_REGISTERED',
]);

const prettyReason = (status: string): string => {
  const labels: Record<string, string> = {
    BUSY: 'busy',
    CALL_REJECTED: 'rejected',
    CANCEL: 'cancelled before answer',
    INCOMPATIBLE_DESTINATION: 'destination not supported',
    INVALID_NUMBER_FORMAT: 'invalid number',
    NETWORK_OUT_OF_ORDER: 'network unavailable',
    NO_ANSWER: 'no answer',
    NORMAL_TEMPORARY_FAILURE: 'temporary carrier failure',
    NUMBER_CHANGED: 'number changed',
    NORMAL_CLEARING: 'disconnected normally',
    ORIGINATOR_CANCEL: 'cancelled before answer',
    ROUTE_NOT_FOUND: 'no route',
    SERVICE_UNAVAILABLE: 'service unavailable',
    UNALLOCATED_NUMBER: 'number not allocated',
    USER_BUSY: 'busy',
    USER_NOT_REGISTERED: 'endpoint unavailable',
  };
  return labels[status] || status.toLowerCase().replace(/_/g, ' ');
};

/**
 * Direction and outcome are separate facts. In particular, an outbound call
 * that was not answered is never a missed call, and an inbound carrier failure
 * is a failure rather than something the user failed to pick up.
 */
export const callOutcome = (row: any): CallOutcome => {
  const rawDirection = normal(row?.direction);
  const inferredOutbound =
    rawDirection === 'OUTBOUND' ||
    (isInternalEndpoint(row?.caller_id_number) &&
      Boolean(row?.destination_number) &&
      !isInternalEndpoint(row?.destination_number));
  const direction: CallDirection = inferredOutbound ? 'Outbound' : 'Inbound';
  const status = normal(row?.status || row?.disposition);
  const hangupCause = normal(row?.hangup_cause);
  const finalReason = hangupCause || status;
  const source = normal(row?.call_source || row?.source || row?.dialer_mode);
  const isCampaignDialer =
    normal(row?.forward_type) === 'CAMPAIGN' ||
    Boolean(String(row?.campaign_type || '').trim()) ||
    Boolean(String(row?.campaign_number_uuid || '').trim()) ||
    source.includes('CAMPAIGN') ||
    source.includes('DIALER');
  const talkTime = talkSeconds(row);

  /* Predictive/power diallers can have a customer answer before an agent has
     accepted the bridged leg. Industry and regulatory terminology calls this
     an abandoned call, rather than a completed or missed call. */
  if (isCampaignDialer && Boolean(row?.answer_stamp) && talkTime === 0) {
    return {
      key: 'abandoned',
      label: 'Abandoned',
      detail: 'Customer answered · no agent available',
      tone: 'neg',
      direction,
    };
  }
  const connected =
    talkTime > 0 ||
    CONNECTED.has(status) ||
    CONNECTED.has(hangupCause) ||
    Boolean(row?.answer_stamp);
  /* `phone-call-list` currently omits end_stamp/hangup_cause from some response
     shapes. SUCCESS and COMPLETED are nevertheless terminal CDR dispositions,
     never live-call presence states. */
  const ended =
    Boolean(row?.end_stamp) ||
    Boolean(hangupCause) ||
    status === 'SUCCESS' ||
    status === 'COMPLETED';

  if (connected) {
    if (ended) {
      return {
        key: 'completed',
        label: 'Completed',
        detail:
          finalReason === 'NORMAL_CLEARING'
            ? 'Answered · disconnected normally'
            : finalReason === 'SUCCESS' || finalReason === 'COMPLETED'
              ? 'Answered · call ended'
            : finalReason
              ? `Answered · ${prettyReason(finalReason)}`
              : 'Answered · call ended',
        tone: 'pos',
        direction,
      };
    }
    return { key: 'connected', label: 'Connected', detail: 'Call is active', tone: 'pos', direction };
  }

  if (BUSY.has(status) || BUSY.has(hangupCause)) {
    return {
      key: 'busy',
      label: 'Busy',
      detail: 'Destination was busy',
      tone: 'neu',
      direction,
    };
  }

  if (REJECTED.has(status) || REJECTED.has(hangupCause)) {
    return {
      key: 'rejected',
      label: 'Rejected',
      detail: 'Call was rejected',
      tone: 'neg',
      direction,
    };
  }

  if (CANCELLED.has(status) || CANCELLED.has(hangupCause)) {
    if (direction === 'Inbound') {
      return {
        key: 'missed',
        label: 'Missed inbound',
        detail: 'Caller cancelled before answer',
        tone: 'neg',
        direction,
      };
    }
    return {
      key: 'cancelled',
      label: 'Cancelled',
      detail: 'Cancelled before answer',
      tone: 'neu',
      direction,
    };
  }

  if (
    FAILED.has(status) ||
    FAILED.has(hangupCause) ||
    status.includes('FAILURE') ||
    hangupCause.includes('FAILURE') ||
    status.includes('OUT_OF_ORDER') ||
    hangupCause.includes('OUT_OF_ORDER')
  ) {
    return {
      key: 'failed',
      label: 'Failed',
      detail: finalReason ? prettyReason(finalReason) : 'switch or carrier failure',
      tone: 'neg',
      direction,
    };
  }

  if (direction === 'Inbound') {
    return {
      key: 'missed',
      label: 'Missed inbound',
      detail:
        NO_ANSWER.has(status) || NO_ANSWER.has(hangupCause)
          ? 'No answer'
          : finalReason
            ? prettyReason(finalReason)
            : 'Not answered',
      tone: 'neg',
      direction,
    };
  }

  if (NO_ANSWER.has(status) || NO_ANSWER.has(hangupCause)) {
    return {
      key: 'no_answer',
      label: 'No answer',
      detail: 'Customer did not answer',
      tone: 'neu',
      direction,
    };
  }

  return {
    key: 'not_connected',
    label: 'Not connected',
    detail: finalReason ? prettyReason(finalReason) : 'Not answered',
    tone: 'neu',
    direction,
  };
};

/** A CDR timestamp in the same company zone and 24-hour clock as the header. */
export const callTimeText = (
  stamp: unknown,
  timeZone: string,
  options: { withSeconds?: boolean; withYear?: boolean; withZone?: boolean } = {},
): string => {
  const ms = toMillis(stamp as any);
  if (!Number.isFinite(ms)) return '—';
  const text = dayTimeText(ms, timeZone, {
    withSeconds: options.withSeconds,
    withYear: options.withYear,
  });
  return options.withZone ? `${text} ${zoneShort(timeZone, ms)}` : text;
};
