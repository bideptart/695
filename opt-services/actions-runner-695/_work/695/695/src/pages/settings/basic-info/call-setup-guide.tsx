import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Check, Clock } from 'lucide-react';
import { useGetAssignedDIDNumbers } from '@/hooks/common';
import { LiveFlag, NotAppliedFlag } from '../not-applied-note';

/**
 * "Call readiness" — the setup this profile is actually for.
 *
 * On its own this screen is a name, a photo and an extension, with nothing
 * saying what any of it does. The questions people arrive with are which number
 * rings them, what happens when they miss a call, and what a caller hears — and
 * every one of those is answered somewhere else in Admin.
 *
 * So rather than explaining the settings in the abstract, this reads the
 * person's own configuration and tells them where they stand, with a link to
 * the screen that changes each one. A checklist that reports real state is
 * worth more than help text, because it can say "this one is not set up" — and
 * that is the failure people cannot otherwise see. A number that drops calls
 * looks identical to one that works until somebody rings it.
 *
 * 3 Oct 2026 redesign: this is now the side card of the Profile page, in the
 * prototype's "Call readiness" look. The four checks, their wording and their
 * destinations are the ones the old "How your calls reach you" checklist had.
 * It also took over what the old "How calls reach you" panel above the form
 * said, so nothing that panel told a person is lost:
 *
 *   - Direct number: the panel's three states. While the person's numbers
 *     are still loading, or could not be loaded, the check says so and is
 *     neither a tick nor a warning - "No outside number points here yet" is
 *     the answer to "why do outside callers never reach me", so it is only
 *     said when it is true. Numbers are shown with their leading +.
 *   - Voicemail: the panel's "Active" voicemail paragraph, word for word, as
 *     the note at the foot of the card. Live for a call dialled straight to
 *     the person since the switch patch of 3 Sep 2026 (proven by offline tests
 *     and by reading the running switch, not yet by a real call); missed-call
 *     email alerts are still not sent, so the note says so.
 *   - Extension and location now sit in the summary card's glance line and
 *     the read-only Workplace & contact rows.
 */

type Step = {
  title: string;
  /** What is true right now, in the person's own configuration. */
  status: string;
  ok: boolean;
  /** True for a step the switch does not act on yet. It is shown, so the
      person can see what they have saved, but it is neither a tick nor a
      warning, and it is not counted as something left for them to finish.
      Since 3 Sep 2026 only one case is left: an after-ring destination of an
      outside number, a queue or a menu. */
  soon?: boolean;
  /** True while the answer is not known yet (still loading, or the lookup
      failed). Neutral, and not counted as something left to finish. */
  unknown?: boolean;
  /** Why this step exists at all, for someone meeting it the first time. */
  explain: string;
  action?: { label: string; to: string };
};

const asObject = (value: unknown): any => {
  if (!value) return {};
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(String(value) || '{}');
  } catch {
    return {};
  }
};

const withPlus = (number: string) => (number.startsWith('+') ? number : `+${number}`);

const CallSetupGuide = ({ userInfo }: { userInfo: any }) => {
  const info = userInfo?.user_info || {};
  const extension = String(info?.extension || '').trim();

  /* No argument: this screen is always the signed-in user's own profile, so the
     "own numbers" call is correct - the same call the dialler makes for its
     caller-ID list. Read-only here. */
  const {
    data: assignedNumbers = [],
    isPending: numbersPending,
    isError: numbersFailed,
  } = useGetAssignedDIDNumbers();

  const rules = asObject(userInfo?.call_forwarding);
  const greetings = asObject(userInfo?.greetings);

  /* What happens after ringing, as the switch has followed it for a call
     dialled straight to the person since the patch of 3 Sep 2026 (proven by
     offline tests and by reading the running switch, not yet by a real call):
     nothing saved means voicemail; voicemail, an extension or hang up is
     followed; an outside number, a queue or a menu is saved and not followed
     after the ring. */
  const failureAction = rules?.incoming_calls?.failure_action;
  const fallbackSet = Boolean(failureAction?.type) && failureAction?.enabled !== false;
  const fallbackType = String(failureAction?.type || '').toUpperCase();
  const fallbackFollowed =
    !fallbackSet || ['VOICEMAIL', 'EXTENSION', 'HANGUP'].includes(fallbackType);
  const fallbackStatus = !fallbackSet
    ? 'Callers go to your voicemail. That is what happens when nothing else is chosen.'
    : fallbackType === 'VOICEMAIL'
      ? 'Callers go to your voicemail.'
      : fallbackType === 'EXTENSION'
        ? `Callers go to ${failureAction?.name || failureAction?.value_label || `extension ${failureAction?.value || ''}`.trim()}.`
        : fallbackType === 'HANGUP'
          ? 'The call ends.'
          : `Saved: send callers to ${
              failureAction?.type_label?.toLowerCase() || fallbackType.toLowerCase()
            }. Not followed after the ring yet.`;

  const voicemailGreeting = greetings?.voicemail;
  const greetingSet = Boolean(voicemailGreeting?.value) && voicemailGreeting?.enabled !== false;

  const numbers = ((assignedNumbers as any[]) || [])
    .map((row: any) => String(row?.did_number || '').trim())
    .filter(Boolean)
    .map(withPlus);
  const numbersUnknown = numbersPending || numbersFailed;

  const steps: Step[] = [
    {
      title: 'Your extension',
      status: extension ? `Colleagues reach you on ${extension}` : 'No extension assigned yet',
      ok: Boolean(extension),
      explain: 'Dialled directly by anyone inside the company.',
      action: extension ? undefined : { label: 'Ask an admin', to: '/admin-settings/people' },
    },
    {
      title: 'Numbers that ring you',
      status: numbersPending
        ? 'Checking…'
        : numbersFailed
          ? 'Could not load your numbers just now. Try again in a moment.'
          : numbers.length
            ? numbers.slice(0, 3).join(', ') +
              (numbers.length > 3 ? ` and ${numbers.length - 3} more` : '')
            : 'No outside number points here yet',
      ok: !numbersUnknown && numbers.length > 0,
      unknown: numbersUnknown,
      explain: numbersPending
        ? 'Looking up the numbers assigned to you.'
        : numbersFailed || numbers.length
          ? 'Public numbers outside callers dial to reach you.'
          : 'No number is assigned to you, so outside callers cannot dial you straight.',
      action: { label: 'See your numbers', to: '/admin-settings/numbers/in-use' },
    },
    /* Both of these are followed by the switch for a call straight to the
       person, so they are a tick or a warning again. The one exception is an
       after-ring destination the switch does not follow yet (an outside
       number, a queue or a menu): that stays "Coming soon", neither a tick
       nor something the person can finish. */
    {
      title: 'When you do not answer',
      status: fallbackStatus,
      ok: fallbackFollowed,
      soon: !fallbackFollowed,
      explain: 'For a missed, rejected, or offline call straight to you.',
      action: { label: 'Set it on My Phone', to: '/admin-settings/account/phone' },
    },
    {
      title: 'What callers hear',
      status: greetingSet
        ? `Callers hear: ${voicemailGreeting?.label || 'your greeting'}.`
        : 'No greeting of your own is saved yet.',
      ok: greetingSet,
      explain: 'Plays before a caller leaves you a voicemail.',
      action: {
        label: greetingSet ? 'Change the greeting' : 'Add a greeting',
        to: '/admin-settings/account/greetings',
      },
    },
  ];

  /* Only the steps the switch acts on, and whose answer is known, can be
     "left to finish". */
  const outstanding = steps.filter((step) => !step.soon && !step.unknown && !step.ok).length;
  const ready = steps.filter((step) => step.ok).length;
  const chipClass = outstanding ? ' warn' : ready === steps.length ? ' on' : '';

  return (
    <section className="acct-card" aria-labelledby="acct-readiness-title">
      <div className="acct-card-h">
        <h3 id="acct-readiness-title" className="acct-card-title">
          Call readiness
        </h3>
        <span className={`acct-chip${chipClass}`}>
          {ready} of {steps.length} ready
        </span>
      </div>
      <p className="acct-card-sub">
        {outstanding
          ? 'Until these are set up, some callers will not get through.'
          : 'Everything is set up. Calls reach you.'}
      </p>

      <ol className="acct-ready">
        {steps.map((step) => {
          /* A coming-soon or still-unknown step gets a neutral grey clock: not
             green (it is not confirmed) and not amber (nothing is waiting on
             the person). */
          const neutral = Boolean(step.soon || step.unknown);
          return (
            <li
              key={step.title}
              className={`acct-ready-item${step.ok ? ' done' : neutral ? ' neutral' : ''}`}
            >
              <span className="acct-st" aria-hidden>
                {step.ok ? <Check /> : neutral ? <Clock /> : <AlertTriangle />}
              </span>
              <div className="acct-ready-x">
                <div className="acct-ready-t">
                  <b>{step.title}</b>
                  {step.soon ? <NotAppliedFlag>Coming soon</NotAppliedFlag> : null}
                </div>
                <p className={`bv${!step.ok && !neutral ? ' warn' : ''}`}>{step.status}</p>
                <p>{step.explain}</p>
                {step.action ? (
                  <Link className="acct-go" to={step.action.to}>
                    {step.action.label}
                    <ArrowRight aria-hidden />
                  </Link>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>

      {/* What happens to a missed call is the part people are unsure about.
          For a call straight to the person, voicemail is live; the two limits
          (queue and menu calls, and the missing email alert) are said here
          rather than left for somebody to find out. */}
      <div className="acct-note soft acct-ready-vm">
        <span className="acct-note-l acct-ready-vm-l">
          Voicemail
          <LiveFlag>Active</LiveFlag>
        </span>
        <p>
          A call straight to you that you do not answer goes to your voicemail, unless you chose
          something else under My Phone. Your own voicemail greeting plays first. Calls through a
          queue or a menu follow that queue&rsquo;s or menu&rsquo;s own rules. Email alerts for a
          missed call are not sent yet.
        </p>
      </div>
    </section>
  );
};

export default CallSetupGuide;
