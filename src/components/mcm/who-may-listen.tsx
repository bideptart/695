/* Who may LISTEN to this mailbox — a different question from who may set it up.
 *
 * §6.1 rule 2: "The person who sets a department's greeting should not
 * automatically hear that department's messages." The specification calls this
 * "the single most common over-grant in this whole area".
 *
 * WHY THIS IS A SECOND LIST AND NOT THE ONE ALREADY THERE
 *
 * The shared voicemail dialog already has a "Shared Voicemail" picker writing
 * `settings.voicemail_pin.users`, described on screen as people who "will
 * receive voicemail notification and will be able to check your voicemail
 * messages". That is exactly the two rights run together, and it is also LIVE
 * storage that other things read — so it is left alone rather than quietly
 * re-pointed under a customer's feet.
 *
 * This writes `settings.voicemail_pin.listeners`, which is the key the switch
 * module reads (`mailbox_listeners` in
 * `backend-patches/c10-voicemail-levels/src/group_mailbox.py`) and the key the
 * route guard's decision takes.
 *
 * HONESTY
 *
 * The server half is not installed anywhere. Until a deployment reports the
 * `voicemail_listen_grant` capability, this list is RECORDED and not ENFORCED,
 * and the note says exactly that. It is not removed in the same change as the
 * fix — a label that comes off before the thing it describes is how this
 * project has misled itself before.
 *
 * 375px first: one column, 44px touch targets, no horizontal scroll.
 */

import { type FC, useId } from 'react';
import CustomSelect from '@/components/custom/custom-select';
import { ISELECTVALUE } from '@/interfaces/api-interfaces';
import { VOICEMAIL_SENTENCES, VOICEMAIL_LISTEN_KEY } from '@/lib/voicemail-grants';
import { LISTEN_PENDING_LABEL, listenControls } from '@/lib/voicemail-listen-capability';

export interface WhoMayListenProps {
  /** The people already named, as the select's own value shape. */
  value: ISELECTVALUE[] | null;
  options: { label: string; value: string }[];
  onChange: (next: ISELECTVALUE[] | null) => void;
  /** What this mailbox belongs to, for the sentence. */
  ownerNoun?: string;
  /** False until a deployment reports the `voicemail_listen_grant` capability. */
  enforced?: boolean;
  /** Nobody may edit the list without the configure grant. */
  disabled?: boolean;
  FormatOptionLabel?: any;
}

export const WhoMayListen: FC<WhoMayListenProps> = ({
  value,
  options,
  onChange,
  ownerNoun = 'this mailbox',
  enforced = false,
  disabled = false,
  FormatOptionLabel,
}) => {
  const id = useId();
  const noteId = `${id}-note`;
  const named = Array.isArray(value) ? value.length : 0;

  /* The rule that keeps exactly one control actionable. While the server does
     not read `listeners`, the Shared Voicemail picker above is still the one
     that decides who can hear this mailbox, so this list is a read-only
     preview rather than a second editable box that does nothing. */
  const controls = listenControls(enforced);
  const readOnly = disabled || controls.listenerListReadOnly;

  return (
    <section className="flex flex-col gap-2" aria-labelledby={`${id}-heading`}>
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h4 id={`${id}-heading`} className="text-sm font-semibold text-gray-900">
            Who may listen
          </h4>
          {/* The short form of the same truth, beside the heading, so somebody
              scanning the dialog sees it without reading the note. */}
          {controls.listenerListReadOnly ? (
            <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium leading-none text-amber-900">
              {LISTEN_PENDING_LABEL}
            </span>
          ) : null}
        </div>
        <p className="text-sm text-gray-700">
          {`Setting up ${ownerNoun} and listening to its messages are two different permissions. Only the people named here may play them back.`}
        </p>
      </div>

      <div aria-describedby={noteId}>
        <CustomSelect
          options={options}
          handleChange={(next: ISELECTVALUE | null) =>
            onChange(next as unknown as ISELECTVALUE[] | null)
          }
          isMulti
          value={value}
          isDisabled={readOnly}
          inputClass="team_chat"
          FormatOptionLabel={FormatOptionLabel}
        />
      </div>

      {/* An empty list is a real state and a common one, so it is said rather
          than left as a blank box an admin reads as "everybody". */}
      {named === 0 && !controls.listenerListReadOnly ? (
        <p role="alert" className="text-xs text-gray-700">
          Nobody may listen to this mailbox yet. Messages will still be left here.
        </p>
      ) : null}

      <p id={noteId} className="text-xs leading-relaxed text-gray-600">
        {VOICEMAIL_SENTENCES[VOICEMAIL_LISTEN_KEY]}
      </p>

      <p
        role="note"
        className={
          controls.listenerListReadOnly
            ? 'rounded-md bg-amber-50 px-2 py-1.5 text-xs leading-relaxed text-amber-900'
            : 'text-xs leading-relaxed text-gray-600'
        }
      >
        {controls.note}
      </p>
    </section>
  );
};

export default WhoMayListen;
