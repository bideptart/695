/* The four greeting slots on your own Greetings page.
 *
 * This page used to borrow the People editor's "Media" step, whose heading
 * says "The audio callers hear on this extension. Anything left unset falls
 * back to the account default." Since the switch patch of 9 Sep 2026 that is
 * true for a person on a call dialled straight to them: all four slots are
 * read from the person's record (`greetings.welcome_greeting`, `on_hold_music`,
 * `ring_tone` and `voicemail`) by the router's greeting_file_for(), the
 * person's own recording wins unless the company has locked the slot, and the
 * company's recording (Company > Greetings) plays where the person has none.
 * The voicemail greeting has been read since 3 Sep; the fs-xml-api journal
 * shows "greeting applied" for the other three since (company-sourced so far,
 * because nobody has set a personal one). Queue and menu audio is still
 * played from the queue's or menu's own record.
 *
 * The shared row component takes no per-row badge, so the heading wears one
 * pill for all four rows and the sentence says when they play. The stored key
 * names are untouched; the switch-side work owns that spelling.
 *
 * The option lists and slot names are the same ones the admin step uses, so
 * a greeting picked here is the same record an admin would see.
 */

import CommonGreetingNotification from '@/components/common-greetings';
import { useGetGreetings } from '@/hooks/common';
import { type GreetingSlot } from '@/lib/company-policy';
import { describeLock, sourceTag, type ResolvedSetting } from '@/lib/settings-resolver';
import { greetingOptionsForSlots } from '@/lib/greeting-slots';
import { LiveFlag } from '../not-applied-note';

const PersonalGreetings = ({
  customClass,
  /* Each slot resolved across the levels: the value in force, which level
     supplied it, whether it is locked and by whom. The page reads the rule
     once and passes the answer down. */
  slotPolicy,
  officeName = null,
}: {
  customClass?: string;
  slotPolicy?: (slot: GreetingSlot) => ResolvedSetting;
  officeName?: string | null;
}) => {
  const { allGreetings } = useGetGreetings();

  const optionsData = greetingOptionsForSlots(allGreetings, [
    'welcome_greeting',
    'on_hold_music',
    'ring_tone',
    'voicemail',
  ]);

  const mediaOptionsGreetingNotifications = [
    {
      name: 'welcome_greeting',
      placeholder: 'Welcome',
      label: 'welcome',
      icon: 'MessageStrokIcon',
      iconClass: 'h-5 w-5 text-primary',
    },
    {
      name: 'on_hold_music',
      placeholder: 'On Hold Music',
      label: 'on hold music',
      icon: 'HoldMusicIcon',
      iconClass: 'h-5 w-5 text-orange-500',
    },
    {
      name: 'voicemail',
      placeholder: 'Voicemail',
      label: 'voicemail',
      icon: 'VoicemailborderIcon',
      iconClass: 'h-5 w-5 text-green-500',
    },
    {
      name: 'ring_tone',
      placeholder: 'Ring Tone',
      label: 'ring tone',
      icon: 'RingtoneIcon',
      iconClass: 'h-4 w-4 text-purple-500',
    },
  ].map((option) => {
    const resolved = slotPolicy?.(option.name as GreetingSlot);
    if (!resolved) return option;
    return {
      ...option,
      /* The full sentence, not a bare "Locked": who locked it, when, and —
         when the lock is freezing their own recording rather than replacing
         it — that theirs is still what plays. */
      lockNote: resolved.locked ? describeLock(resolved, officeName) : undefined,
      lockLabel: resolved.lockedAt === 'office' ? 'Set by your office' : 'Set by your company',
      /* Shown whether or not it is locked: "which level decided this?" is
         worth answering for a slot the person simply never set. */
      sourceNote: sourceTag(resolved, officeName),
    };
  });

  return (
    <section className="mcm-fsec">
      <div className="mcm-fsec-h">
        <div className="mcm-fsec-t flex flex-wrap items-center gap-2">
          Your recordings
          <LiveFlag>Active on direct calls</LiveFlag>
        </div>
        <div className="mcm-fsec-d">
          Pick the welcome message, hold music, voicemail greeting and ring tone you want. All four
          play on calls straight to you; a slot you leave unset plays your company's recording.
          Queue and menu calls use their own audio.
        </div>
      </div>
      <CommonGreetingNotification
        {...{ mediaOptionsGreetingNotifications, optionsData }}
        customClass={customClass}
      />
    </section>
  );
};

export default PersonalGreetings;
