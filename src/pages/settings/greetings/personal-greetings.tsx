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
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

const SOURCE_TONE: Record<string, string> = {
  person: 'accent',
  default: 'warn',
};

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

  /* `title`, `blurb` and `tone` are for the My Account slot list (3 Oct 2026
     redesign): the slot's plain name, one sentence on when it plays, and the
     colour of its icon tile. `name` and `label` are unchanged - the name is the
     form field, and the label is what a validation message says. */
  const mediaOptionsGreetingNotifications = [
    {
      name: 'welcome_greeting',
      placeholder: 'Welcome',
      label: 'welcome',
      icon: 'MessageStrokIcon',
      iconClass: 'h-5 w-5 text-primary',
      title: 'Welcome message',
      blurb: 'Plays when you answer.',
      tone: 'blue',
    },
    {
      name: 'on_hold_music',
      placeholder: 'On Hold Music',
      label: 'on hold music',
      icon: 'HoldMusicIcon',
      iconClass: 'h-5 w-5 text-orange-500',
      title: 'On hold music',
      blurb: 'Plays while callers wait for you.',
      tone: 'amber',
    },
    {
      name: 'voicemail',
      placeholder: 'Voicemail',
      label: 'voicemail',
      icon: 'VoicemailborderIcon',
      iconClass: 'h-5 w-5 text-green-500',
      title: 'Voicemail message',
      blurb: 'Plays before a caller leaves you a voicemail.',
      tone: 'teal',
    },
    {
      name: 'ring_tone',
      placeholder: 'Ring Tone',
      label: 'ring tone',
      icon: 'RingtoneIcon',
      iconClass: 'h-4 w-4 text-purple-500',
      title: 'Ring tone',
      blurb: 'Plays at your desk when a call comes in. Callers never hear it.',
      tone: 'purple',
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
      /* The chip's colour for the same answer: your own recording in the
         accent colour, an inherited one in grey, nothing at all in amber. */
      sourceTone: SOURCE_TONE[resolved.source] ?? '',
    };
  });

  return (
    <section className="acct-card" aria-labelledby="greetings-recordings-title">
      <div className="acct-card-h">
        <div className="min-w-0">
          <h3 className="acct-card-title" id="greetings-recordings-title">
            Your recordings
            <span className="acct-chip on">Active on direct calls</span>
            {/* Was behind the mark beside the page title. Since the switch
                patch of 9 Sep 2026 all four slots are read for a call that
                rings the person directly; queue and menu calls keep their own
                audio. Worth having, not worth the top of the page. */}
            <Tooltip>
              <TooltipTrigger
                type="button"
                aria-label="About your recordings"
                className="acct-slot-info"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 16v-4M12 8h.01" strokeLinecap="round" />
                </svg>
              </TooltipTrigger>
              <TooltipContent side="bottom" align="start" className="mcm-infotip">
                On calls straight to you, callers hear your own welcome message, ring tone, hold
                music and voicemail greeting. A slot you leave unset plays your company&apos;s
                recording, and one your company has locked always plays the company&apos;s. Queue
                and menu calls use the queue&apos;s or menu&apos;s own audio.
              </TooltipContent>
            </Tooltip>
          </h3>
          <p className="acct-card-sub">
            Pick the welcome message, hold music, voicemail greeting and ring tone you want. All
            four play on calls straight to you; a slot you leave unset plays your company&apos;s
            recording. Queue and menu calls use their own audio.
          </p>
        </div>
      </div>
      <CommonGreetingNotification
        {...{ mediaOptionsGreetingNotifications, optionsData }}
        customClass={customClass}
        variant="account"
      />
    </section>
  );
};

export default PersonalGreetings;
