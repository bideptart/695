import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { inboxes } from '../db/schema.js';

export interface PublicInbox {
  id: string;
  accountId: string;
  assistantId: string | null;
  isEnabled: boolean;
  name: string;
  welcomeTitle: string;
  welcomeTagline: string;
  greetingMessage: string;
  widgetColor: string;
  avatarUrl: string | null;
  replyTimeText: string;
  launcherTitle: string;
  bubblePosition: 'left' | 'right';
  preChatFormEnabled: boolean;
  preChatFormFields: unknown;
  allowedDomains: string | null;
  allowEndConversation: boolean;
  csatEnabled: boolean;
  csatMessage: string;
  businessHoursEnabled: boolean;
  businessHoursTimezone: string;
  weeklySchedule: unknown;
  awayMessage: string;
}

/** Looks up an inbox by its public widget token. Never returns internal-only fields. */
export async function resolveInboxByToken(widgetToken: string): Promise<PublicInbox | null> {
  if (!widgetToken) return null;
  const inbox = await db.query.inboxes.findFirst({ where: eq(inboxes.widgetToken, widgetToken) });
  if (!inbox) return null;

  return {
    id: inbox.id,
    accountId: inbox.accountId,
    assistantId: inbox.assistantId,
    isEnabled: inbox.isEnabled,
    name: inbox.name,
    welcomeTitle: inbox.welcomeTitle,
    welcomeTagline: inbox.welcomeTagline,
    greetingMessage: inbox.greetingMessage,
    widgetColor: inbox.widgetColor,
    avatarUrl: inbox.avatarUrl,
    replyTimeText: inbox.replyTimeText,
    launcherTitle: inbox.launcherTitle,
    bubblePosition: inbox.bubblePosition,
    preChatFormEnabled: inbox.preChatFormEnabled,
    preChatFormFields: inbox.preChatFormFields,
    allowedDomains: inbox.allowedDomains,
    allowEndConversation: inbox.allowEndConversation,
    csatEnabled: inbox.csatEnabled,
    csatMessage: inbox.csatMessage,
    businessHoursEnabled: inbox.businessHoursEnabled,
    businessHoursTimezone: inbox.businessHoursTimezone,
    weeklySchedule: inbox.weeklySchedule,
    awayMessage: inbox.awayMessage,
  };
}

/**
 * Pulls a bare hostname out of whatever an admin typed — a full URL
 * ("https://www.example.com/"), a bare hostname ("example.com"), or
 * anything in between. `new URL()` requires a scheme, so a schemeless
 * value is retried with `https://` prepended before giving up.
 */
function toHostname(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed).hostname.toLowerCase();
  } catch {
    try {
      return new URL(`https://${trimmed}`).hostname.toLowerCase();
    } catch {
      return null;
    }
  }
}

/**
 * True if `origin`'s hostname is allowed to embed this inbox's widget. No
 * restriction set = allow any.
 *
 * `origin` must be the EMBEDDING page's origin, not the request's own —
 * the widget frame is same-origin with this API, so its fetch/socket
 * `Origin` header is always unified3-ai.mycountrymobile.com regardless of
 * what site it's embedded on. The real value is threaded through
 * explicitly instead (see public/widget.js → widget-frame.html
 * `X-Widget-Origin` header / socket `origin` auth field).
 */
export function isOriginAllowed(inbox: Pick<PublicInbox, 'allowedDomains'>, origin: string | undefined): boolean {
  const allowList = (inbox.allowedDomains ?? '')
    .split(',')
    .map(toHostname)
    .filter((h): h is string => Boolean(h));
  if (!allowList.length) return true;
  if (!origin) return false;

  const hostname = toHostname(origin);
  return hostname !== null && allowList.includes(hostname);
}
