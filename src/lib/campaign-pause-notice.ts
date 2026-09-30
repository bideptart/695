/**
 * Why a campaign is paused, in one sentence a person can act on.
 *
 * Three different things stop a campaign and they need three different
 * answers:
 *
 *   HOURS   the dialer closed it because the calling window shut. It starts
 *           itself again; nobody has to do anything.
 *   SYSTEM  the dialer stopped it and will NOT start it again: the wallet has
 *           no credit, no carrier would take the calls, or the routing
 *           service kept failing. Somebody has to fix that and press Start.
 *   USER    a person paused it. It stays paused until a person starts it.
 *
 * Until now only the HOURS case was labelled, so a wallet problem and an
 * administrator's pause looked identical on the page and in the list: a grey
 * "Paused" chip with nothing else. The money case is the one that costs an
 * afternoon, and it was the one with no words at all.
 *
 * Nothing here invents a reason. The sentence the server stored in
 * `pausedReason` is printed as it stands - it already names the cause and the
 * fix - and when the server stored nothing, this says only what `pausedBy`
 * proves.
 *
 * One exception, and it is a correction rather than an invention: an HOURS
 * reason is a snapshot of the moment the dialer stopped, so a campaign paused
 * at 23:59 on Friday still carries "Calling hours are 00:00-23:59 today."
 * on Saturday, when the truth is that Saturday is closed. When the campaign's
 * own window (campaignWindow, the port of the server's rule) currently says
 * something different, the live reading wins and the day is named.
 */

import { campaignWindow, nextOpening } from './campaign-window';

export type PauseTone = 'warn' | 'crit' | 'neu';

export type CampaignPauseNotice = {
  /** USER | HOURS | SYSTEM, upper case. */
  by: string;
  tone: PauseTone;
  /** Short heading for the chip or the line: "Stopped by calling hours". */
  title: string;
  /** The sentence(s) under it. Never empty. */
  text: string;
  /** True when a person has to do something before it runs again. */
  needsAction: boolean;
};

const clean = (value: unknown): string => String(value ?? '').trim();
const noDot = (value: string): string => value.replace(/\.\s*$/, '');

/** The paused-at instant as words in the campaign's own zone: "12 Sep at 14:32". */
export const pausedAtWords = (
  pausedAt: unknown,
  timezone: string | null | undefined,
): string => {
  const raw = clean(pausedAt);
  if (!raw) return '';
  const instant = new Date(raw);
  if (Number.isNaN(instant.getTime())) return '';
  const zone = clean(timezone);
  const options: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  };
  if (zone) options.timeZone = zone;
  try {
    /* en-US so the month reads "Sep"; en-GB writes "Sept" on some engines. */
    const parts = new Intl.DateTimeFormat('en-US', options).formatToParts(instant);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
    const day = get('day');
    const month = get('month');
    const hour = get('hour');
    const minute = get('minute');
    if (!day || !hour) return '';
    return `${day} ${month} at ${hour}:${minute}`;
  } catch {
    return '';
  }
};

/**
 * The line for a paused campaign, or null when it is not paused (or when the
 * server said nothing about who paused it, in which case the plain status
 * pill is still the honest answer).
 */
export const campaignPauseNotice = (
  campaign: any,
  nowUtc: Date = new Date(),
): CampaignPauseNotice | null => {
  if (!campaign) return null;
  const status = clean(campaign.campaignStatus).toUpperCase();
  if (status !== 'PAUSE' && status !== 'PAUSED') return null;

  const by = clean(campaign.pausedBy).toUpperCase();
  const zone = clean(campaign.timezone);
  const zoneSuffix = zone ? ` (${zone})` : '';
  const stored = noDot(clean(campaign.pausedReason));

  if (by === 'HOURS') {
    /* The stored reason is from the moment it stopped; the live window is
       what is true now. Prefer the live one when the two disagree, so a
       closed Saturday is never described as a set of Friday's hours. */
    const live = campaignWindow(campaign, nowUtc);
    const reason = !live.open && live.reason ? noDot(live.reason) : stored;
    const next = nextOpening(campaign, nowUtc);
    const pastEnd = /end date/i.test(reason);
    return {
      by,
      tone: 'warn',
      title: 'Stopped by calling hours',
      text: `${reason ? `${reason}${zoneSuffix}. ` : ''}${
        pastEnd
          ? 'The campaign is past its end date, so it will not start again on its own. Change the dates to run it again.'
          : next
            ? `It starts again on its own ${next}.`
            : 'No day is switched on in the calling hours, so it will not start again on its own.'
      }`,
      needsAction: pastEnd || !next,
    };
  }

  if (by === 'SYSTEM') {
    return {
      by,
      tone: 'crit',
      title: 'Stopped by the dialer',
      /* The server's sentence already names the cause and the fix. When it
         sent none, say only what is certain. */
      text: stored
        ? `${stored}.`
        : 'The dialer stopped this campaign and will not start it again on its own. Check the campaign, then press Start.',
      needsAction: true,
    };
  }

  if (by === 'USER') {
    const when = pausedAtWords(campaign.pausedAt, zone);
    return {
      by,
      tone: 'neu',
      title: 'Paused by hand',
      text: `${when ? `Paused on ${when}${zoneSuffix}. ` : ''}It stays paused until somebody presses Start.`,
      needsAction: true,
    };
  }

  return null;
};
