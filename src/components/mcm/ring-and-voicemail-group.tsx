/* Ring time and where the call lands, as ONE control group.
 *
 * §6.1 rule 1: "How long a phone rings before the call gives up, and where it
 * lands when it does, must be set on the same screen. Split them and an admin
 * sets half a rule and believes they set all of it."
 *
 * So this is one component, used at company, office and person level rather
 * than three screens each owning half the question. It carries:
 *
 *   the sentence   "Ring for 30 seconds — about 6 rings — then go to voicemail"
 *   the source     which level decided each half, through the shared C5 tag
 *   the lock       each half independently, because they can be locked apart
 *   the warning    when something shorter than the ring time ends the call
 *                  first, so the destination is never reached
 *
 * THE LAST ONE IS WHY THE PAIR IS WORTH COMBINING. A ring time is a maximum,
 * not a promise. When a carrier or a queue gives up sooner, the voicemail an
 * admin just chose is never reached, and nothing on this platform says so.
 *
 * 375px first: one column, 44px touch targets, no horizontal scroll. The two
 * halves stack on a phone and sit side by side from `sm` up.
 */

import { type FC, useId } from 'react';
import { SettingSource, LockedFieldNote } from '@/components/mcm/setting-source';
import type { ResolvedSetting } from '@/lib/settings-resolver';
/* The one wording of the not-yet label. Typed out here before, which is the
   softer-version drift c12-api's comment exists to stop. */
import { NOT_YET_LABEL } from '@/lib/c12-api';
import {
  RING_SECONDS_MAX,
  RING_SECONDS_MIN,
  type AfterRing,
  type PreemptingTimeout,
  checkRingSeconds,
  describeRingAndVoicemail,
  preemption,
  ringAndVoicemailGroup,
  ringTimeAdvisory,
} from '@/lib/ring-and-voicemail';

export interface RingAndVoicemailGroupProps {
  /** How long it rings, in seconds. */
  seconds: number;
  /** Where the call goes when it gives up. */
  after: AfterRing;
  /** The resolved ring time, carrying its source and lock. */
  ringTime: ResolvedSetting;
  /** The resolved destination, carrying its source and lock. */
  destination: ResolvedSetting;
  /** The office's name, for the source tag. */
  officeName?: string | null;
  /** Timeouts that could end the call before the ring time does. */
  timeouts?: PreemptingTimeout[];
  onSecondsChange?: (seconds: number) => void;
  /** The destination picker, which differs per level and belongs to its screen. */
  destinationControl?: React.ReactNode;
  /**
   * False when the server half of this is not installed yet. The controls go
   * read-only and say so rather than appearing to save.
   */
  enforced?: boolean;
  /** What to say when `enforced` is false. Never removed with the fix. */
  pendingNote?: string;
}

export const RingAndVoicemailGroup: FC<RingAndVoicemailGroupProps> = ({
  seconds,
  after,
  ringTime,
  destination,
  officeName,
  timeouts = [],
  onSecondsChange,
  destinationControl,
  enforced = true,
  pendingNote = `${NOT_YET_LABEL}.`,
}) => {
  const fieldId = useId();
  const secondsId = `${fieldId}-seconds`;
  const ringNoteId = `${fieldId}-ring-note`;
  const warnId = `${fieldId}-warn`;

  const group = ringAndVoicemailGroup({ seconds, after }, ringTime, destination, {
    office: officeName,
  });
  const verdict = checkRingSeconds(seconds);
  const advisory = ringTimeAdvisory(seconds);
  const cut = preemption(seconds, timeouts);

  const ringLocked = ringTime.locked || !enforced;
  const destinationLocked = destination.locked || !enforced;

  return (
    <section
      className="flex flex-col gap-3 rounded-lg border border-gray-200 p-3 sm:p-4"
      aria-labelledby={`${fieldId}-heading`}
    >
      <div className="flex flex-col gap-1">
        <h3 id={`${fieldId}-heading`} className="text-sm font-semibold text-gray-900">
          Ringing and voicemail
        </h3>
        {/* The whole rule in one sentence, above the controls. Somebody who
            reads only this line has still read the whole decision. */}
        <p className="text-sm text-gray-700">{describeRingAndVoicemail({ seconds, after })}</p>
        {group.split ? (
          <p className="text-xs text-gray-600">{group.splitNote}</p>
        ) : null}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:gap-4">
        <div className="flex flex-1 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={secondsId} className="text-sm font-medium text-gray-900">
              Ring for
            </label>
            <SettingSource resolved={ringTime} officeName={officeName} />
          </div>
          <div className="flex items-center gap-2">
            <input
              id={secondsId}
              type="number"
              inputMode="numeric"
              min={RING_SECONDS_MIN}
              max={RING_SECONDS_MAX}
              step={1}
              value={seconds}
              disabled={ringLocked}
              aria-invalid={verdict.ok ? undefined : true}
              aria-describedby={
                [ringLocked ? ringNoteId : '', verdict.ok ? '' : `${fieldId}-error`, cut.by ? warnId : '']
                  .filter(Boolean)
                  .join(' ') || undefined
              }
              onChange={(event) => onSecondsChange?.(Number(event.target.value))}
              className="h-11 w-24 rounded-md border border-gray-300 px-3 text-sm disabled:bg-gray-50 disabled:text-gray-500"
            />
            <span className="text-sm text-gray-700">seconds</span>
          </div>
          {verdict.ok ? null : (
            <p id={`${fieldId}-error`} role="alert" className="text-xs text-red-700">
              {verdict.message}
            </p>
          )}
          {advisory ? <p className="text-xs text-gray-600">{advisory}</p> : null}
          <LockedFieldNote resolved={ringTime} officeName={officeName} id={ringNoteId} />
        </div>

        <div className="flex flex-1 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-gray-900">then</span>
            <SettingSource resolved={destination} officeName={officeName} />
          </div>
          <div aria-disabled={destinationLocked ? true : undefined}>
            {destinationControl ?? (
              <p className="text-sm text-gray-700">
                {describeRingAndVoicemail({ seconds, after }).split('then ')[1]}
              </p>
            )}
          </div>
          <LockedFieldNote
            resolved={destination}
            officeName={officeName}
            id={`${fieldId}-destination-note`}
          />
        </div>
      </div>

      {/* The warning that makes the pair worth combining at all. */}
      {cut.by ? (
        <p
          id={warnId}
          role="alert"
          className="rounded-md bg-amber-50 px-2 py-1.5 text-xs leading-relaxed text-amber-900"
        >
          {cut.message}
        </p>
      ) : null}

      {enforced ? null : (
        <p className="rounded-md bg-amber-50 px-2 py-1.5 text-xs leading-relaxed text-amber-900">
          {pendingNote}
        </p>
      )}
    </section>
  );
};

export default RingAndVoicemailGroup;
