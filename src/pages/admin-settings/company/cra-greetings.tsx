/* Company › Greetings, after the owner's prototype (12 Oct 2026, Tab 2).
 *
 * Four cards, one per recording a caller hears, each with its switch in the
 * header. Drawn on the form company-rules-form.tsx owns, writing the same
 * `greetings.<slot>` paths the old GreetingNotification screen did.
 *
 * Choosing a recording opens a list of the company's recordings for that slot
 * with a player on each; "Add a recording" opens the app's existing Add a
 * recording drawer (Choose File, Record, Text to Speech — the same uploader
 * the recordings library uses), and a new recording drops straight into the
 * slot it was made for. Each slot lists only its own recordings; see the long
 * note in GreetingNotification for why legacy `greeting` recordings are not
 * offered unless already chosen.
 */

import { useState } from 'react';
import { useFormContext } from 'react-hook-form';
import { CheckCircle2, Lock, LockOpen, Pause, Pencil, Play, Plus, Upload, Users } from 'lucide-react';

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import SideDrawer from '@/components/custom/side-drawer';
import AlertConfirm from '@/components/custom/alert-confirm';
import ReadyAudio from '@/components/custom/ready-audio';
import AddGreeting from '@/pages/greetings/add-greeting';
import { GreetingItem, useGetGreetings } from '@/hooks/common';
import { useIsStarterPlan } from '@/hooks/use-is-starter-plan';
import { useDiscardConfirm } from '@/hooks/use-discard-confirm';
import { useUser } from '@/hooks/use-user';
import { readRuleFlags, writeRuleFlags, type RuleFlags } from '@/lib/company-rule-flags';
import { DEFAULT_RECORDING_UUIDS, HIDDEN_RECORDING_UUIDS, MEDIA_URL, getEnv } from '@/lib/utils';

import { CrBanner, CrCard, CrPill, CrScope, CrStatus, CrToggle, scopeState, type UnitChange } from './rules-kit';

interface Slot {
  name: 'welcome_greeting' | 'on_hold_music' | 'voicemail' | 'ring_tone';
  id: string;
  title: string;
  when: string;
  noun: string;
  loops?: boolean;
}

const SLOTS: Slot[] = [
  {
    name: 'welcome_greeting',
    id: 'greeting-welcome',
    title: 'Welcome message',
    when: 'As soon as the call is answered, before it rings anybody.',
    noun: 'welcome',
  },
  {
    name: 'on_hold_music',
    id: 'greeting-hold',
    title: 'On-hold music',
    when: 'While the caller is on hold.',
    noun: 'on hold music',
    loops: true,
  },
  {
    name: 'voicemail',
    id: 'greeting-voicemail',
    title: 'Voicemail message',
    when: 'Before the caller leaves a message (before the beep).',
    noun: 'voicemail',
  },
  {
    name: 'ring_tone',
    id: 'greeting-ringback',
    title: 'Ringback tone',
    when: 'Instead of the usual ringing while the caller waits.',
    noun: 'ring tone',
  },
];

const hasRecording = (g: any) => !!`${g?.value?.value ?? ''}`.trim();

/** The first greeting switched on with nothing chosen, or null. */
export const greetingsInvalid = (values: any): string | null => {
  const g = values?.greetings || {};
  const slot = SLOTS.find((s) => g?.[s.name]?.enabled && !hasRecording(g[s.name]));
  return slot ? `${slot.title}: choose a recording, or switch this greeting off.` : null;
};

export const greetingsChanges = (before: any, after: any): UnitChange[] => {
  const rows: UnitChange[] = [];
  SLOTS.forEach((s) => {
    const b = before?.greetings?.[s.name] || {};
    const a = after?.greetings?.[s.name] || {};
    const say = (g: any) => (g?.enabled ? (hasRecording(g) ? g.value.label || g.value.value : 'On, no recording') : 'Off');
    if (say(b) !== say(a)) rows.push({ label: s.title, from: say(b), to: say(a), anchor: s.id });
    const fb = readRuleFlags(before?.greetings, `${s.name}.override`);
    const fa = readRuleFlags(after?.greetings, `${s.name}.override`);
    const lb = scopeState(fb.apply, fb.locked).label;
    const la = scopeState(fa.apply, fa.locked).label;
    if (lb !== la) rows.push({ label: `Company control — ${s.title}`, from: lb, to: la, anchor: s.id });
  });
  return rows;
};

interface Choice {
  label: string;
  value: string;
  uuid?: string;
  is_default?: boolean | number;
}

/* Where a recording is fetched from: the platform's own recordings live at
   default/recording/<file>, a company's at <company>/greeting/<file>. The
   same test SelectGreeting uses. */
const useRecordingUrl = () => {
  const { user } = useUser();
  const companyUuid = user?.company_info?.uuid;
  return (choice: Choice | null | undefined, option?: GreetingItem) => {
    if (!choice?.value) return '';
    const flag = choice.is_default ?? option?.is_default;
    const uuid = choice.uuid ?? option?.uuid;
    const isDefault = flag === true || flag === 1 || DEFAULT_RECORDING_UUIDS.includes(uuid ?? '');
    return isDefault
      ? `${getEnv().VITE_API_BASE_URL}/api/media/default/recording/${choice.value}`
      : `${MEDIA_URL}/${companyUuid}/greeting/${choice.value}`;
  };
};

/* A play button that loads the recording only when asked: the library can be
   long, and fetching every file on page load would be wasteful. */
const Player = ({ src, name }: { src: string; name: string }) => {
  const [on, setOn] = useState(false);
  return (
    <div className="cra-pl">
      <button
        type="button"
        className="cra-pl-b"
        aria-label={on ? `Stop ${name}` : `Play ${name}`}
        disabled={!src}
        onClick={() => setOn((v) => !v)}
      >
        {on ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
      </button>
      {on ? (
        <div className="cra-pl-audio">
          <ReadyAudio controls autoPlay authenticated src={src} />
        </div>
      ) : (
        <span className="cr-mut cra-small">Play to preview</span>
      )}
    </div>
  );
};

const CraGreetings = () => {
  const { watch, setValue, formState } = useFormContext();
  const { allGreetings } = useGetGreetings();
  const isStarterPlan = useIsStarterPlan();
  const urlFor = useRecordingUrl();
  const greetings = watch('greetings') || {};
  const errors = (formState.errors as any)?.greetings;

  const [chooser, setChooser] = useState<{ slot: Slot; sel: string } | null>(null);
  const [adder, setAdder] = useState<{ slot: Slot } | null>(null);
  const [adderDirty, setAdderDirty] = useState(false);
  const closeAdder = () => setAdder(null);
  const { attemptClose, discardConfirmProps } = useDiscardConfirm({
    isDirty: adderDirty,
    onClose: closeAdder,
    headerText: 'Discard this recording?',
    message: "What you've recorded, uploaded or typed hasn't been saved.",
  });

  /* Each slot lists only its own recordings, plus the one it has chosen if
     that one was filed under another type, so nobody's saved choice vanishes. */
  const forSlot = (slot: string): GreetingItem[] => {
    const mine = allGreetings.filter(
      (item: GreetingItem) => item.type === slot && !HIDDEN_RECORDING_UUIDS.includes(item.uuid ?? ''),
    );
    const saved = greetings?.[slot]?.value;
    const elsewhere =
      saved?.value && !mine.some((item: GreetingItem) => item.filename === saved.value)
        ? allGreetings.find((item: GreetingItem) => item.filename === saved.value)
        : undefined;
    return elsewhere ? [...mine, elsewhere] : mine;
  };

  /* The old screen cleared the chosen recording whenever the switch moved. */
  const toggle = (slot: Slot, on: boolean) => {
    setValue(`greetings.${slot.name}.enabled`, on, { shouldValidate: true });
    setValue(`greetings.${slot.name}.value`, {});
    if (on) setChooser({ slot, sel: '' });
  };

  const choose = (slot: Slot, choice: Choice) => {
    setValue(`greetings.${slot.name}.value`, choice, { shouldValidate: true });
    if (!greetings?.[slot.name]?.enabled) {
      setValue(`greetings.${slot.name}.enabled`, true, { shouldValidate: true });
    }
  };

  /* Stored as `apply` and `locked` on the greeting's own node, with the old
     `override` kept in step - see src/lib/company-rule-flags.ts. The path
     carries `.override` so the bare name `voicemail` is not read as the
     voicemail_pin settings rule. */
  const writeRule = (slot: Slot, change: Partial<RuleFlags>) => {
    const flags = readRuleFlags(greetings, `${slot.name}.override`);
    const next = writeRuleFlags(greetings, `${slot.name}.override`, {
      apply: flags.apply,
      locked: flags.locked,
      ...change,
    });
    setValue(`greetings.${slot.name}`, next?.[slot.name], { shouldDirty: true });
  };

  const visible = SLOTS.filter((s) => !isStarterPlan || s.name !== 'on_hold_music');

  return (
    <div className="cr-stack">
      {/* Active since 9 Sep 2026: the switch reads these four slots on every
          call that rings a person or a group. Keep this note true if that changes. */}
      <CrBanner tone="ok" compact title="How it works on real calls">
        On calls to a person or a group: the welcome message plays before ringing, the ringback
        tone plays while they ring, the on-hold music plays when they put the caller on hold, and
        the voicemail message plays before the beep. A person’s own choice on their Greetings tab
        wins over the company’s unless the company has locked it. A new choice reaches the switch
        within a minute.
      </CrBanner>
      <CrBanner tone="info" compact title="Queues use their own recordings">
        A queue plays the recordings chosen on the queue itself, not the company greetings. Set
        greetings on queues separately.
      </CrBanner>

      {visible.map((slot) => {
        const g = greetings?.[slot.name] || {};
        const on = !!g.enabled;
        const options = forSlot(slot.name);
        const chosen: Choice | null = hasRecording(g) ? g.value : null;
        const option = chosen ? options.find((o) => o.filename === chosen.value) : undefined;
        const name = option?.name || chosen?.label || chosen?.value || '';
        const flags = readRuleFlags(greetings, `${slot.name}.override`);
        const err =
          on && !chosen
            ? 'Choose a recording, or switch this greeting off.'
            : errors?.[slot.name]?.value?.value?.message;
        const titleId = `cra-${slot.id}-t`;
        return (
          <CrCard
            key={slot.name}
            id={slot.id}
            title={<span id={titleId}>{slot.title}</span>}
            desc={`Heard: ${slot.when}`}
            badges={<CrStatus kind="active" />}
            actions={
              <CrToggle
                checked={on}
                label={`${slot.title} on or off`}
                onChange={(v) => toggle(slot, v)}
              />
            }
          >
            {on ? (
              <>
                <div className="cra-gr-row">
                  <div className="cra-gr-rec">
                    {chosen ? (
                      <>
                        <b>{name}</b>
                        <small>{slot.loops ? 'Plays on loop' : 'Plays once'}</small>
                      </>
                    ) : (
                      <span className="cr-mut">No recording selected</span>
                    )}
                  </div>
                  {chosen ? <Player key={chosen.value} src={urlFor(chosen, option)} name={name} /> : null}
                  <div className="cra-acts">
                    <button
                      type="button"
                      className="cr-btn sm"
                      onClick={() => setChooser({ slot, sel: chosen?.value ?? '' })}
                    >
                      {chosen ? <Pencil size={13} aria-hidden /> : <Plus size={13} aria-hidden />}
                      {chosen ? 'Change' : 'Choose recording'}
                    </button>
                    <button
                      type="button"
                      className="cr-btn sm"
                      title="Add a recording: upload a file, record, or text to speech"
                      onClick={() => setAdder({ slot })}
                    >
                      <Upload size={13} aria-hidden />
                      Upload
                    </button>
                  </div>
                </div>
                {err ? (
                  <div className="cr-fld-e" role="alert">
                    {err}
                  </div>
                ) : null}
                <div className="cra-gr-st">
                  {chosen ? (
                    <CrPill tone="ok" icon={<CheckCircle2 size={12} aria-hidden />}>
                      On
                    </CrPill>
                  ) : (
                    <CrPill tone="warn">Needs a recording</CrPill>
                  )}
                  {flags.apply ? (
                    <CrPill tone="info" icon={<Users size={12} aria-hidden />}>
                      Given to everyone
                    </CrPill>
                  ) : null}
                  {flags.locked ? (
                    <CrPill tone="ok" icon={<Lock size={12} aria-hidden />}>
                      Locked
                    </CrPill>
                  ) : (
                    <CrPill tone="neutral" icon={<LockOpen size={12} aria-hidden />}>
                      People may override
                    </CrPill>
                  )}
                </div>
                {/* HONEST LABEL (20 Sep 2026): the switch reads a greeting's
                    `locked` and nothing copies `apply` onto anybody. See the
                    trace in GreetingNotification before changing this. */}
                <CrScope
                  noun={slot.title.toLowerCase()}
                  give={flags.apply}
                  lock={flags.locked}
                  onGiveChange={(v) => writeRule(slot, { apply: v })}
                  onLockChange={(v) => writeRule(slot, { locked: v })}
                  giveDesc={
                    <>
                      <CrStatus kind="soon" /> Saved, but nothing copies it out yet: it does not put
                      the {slot.noun} recording onto anybody’s own Greetings tab. What the company
                      chooses above already plays for anyone who has not set their own.
                    </>
                  }
                  lockDesc="Live: a person’s own recording no longer wins over the company’s, and their Greetings tab shows it as set by the company."
                />
              </>
            ) : null}
          </CrCard>
        );
      })}

      {/* ---- recording chooser ---- */}
      <Dialog open={!!chooser} onOpenChange={(open) => !open && setChooser(null)}>
        <DialogContent className="mcm-dialog cra-dlg" showCloseButton={false}>
          {chooser ? (
            <>
              <header className="cr-ov-head">
                <div>
                  <DialogTitle className="cr-ov-title">Choose recording — {chooser.slot.title}</DialogTitle>
                  <DialogDescription className="cr-ov-desc">
                    Preview a recording, then select it — or add a new one.
                  </DialogDescription>
                </div>
              </header>
              <div className="cr-ov-body">
                {forSlot(chooser.slot.name).length ? (
                  <div className="cra-rlist" role="radiogroup" aria-label={`Recordings for ${chooser.slot.title}`}>
                    {forSlot(chooser.slot.name).map((item) => {
                      const sel = chooser.sel === item.filename;
                      return (
                        <div key={item.uuid ?? item.filename} className={`cra-rl${sel ? ' sel' : ''}`}>
                          <label className="cra-rl-n">
                            <input
                              type="radio"
                              name={`cra-rec-${chooser.slot.name}`}
                              checked={sel}
                              onChange={() => setChooser({ ...chooser, sel: item.filename })}
                            />
                            <span>
                              {item.name}
                              <small>{item.is_default ? 'Built in' : 'Added by your company'}</small>
                            </span>
                          </label>
                          <Player
                            src={urlFor(
                              { label: item.name, value: item.filename, uuid: item.uuid, is_default: item.is_default },
                              item,
                            )}
                            name={item.name}
                          />
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="cr-mut cra-small">
                    No recordings for this greeting yet. Add one: upload a file, record it, or type
                    it for text to speech.
                  </p>
                )}
                <div className="cra-rl-add">
                  <button
                    type="button"
                    className="cr-btn sm"
                    onClick={() => {
                      /* The drawer sits under dialogs, so the list closes first. */
                      setAdder({ slot: chooser.slot });
                      setChooser(null);
                    }}
                  >
                    <Upload size={13} aria-hidden />
                    Add a recording
                  </button>
                </div>
              </div>
              <footer className="cr-ov-foot">
                <button type="button" className="cr-btn" onClick={() => setChooser(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="cr-btn primary"
                  disabled={!chooser.sel}
                  onClick={() => {
                    const item = forSlot(chooser.slot.name).find((i) => i.filename === chooser.sel);
                    if (item) {
                      choose(chooser.slot, {
                        label: item.name,
                        value: item.filename,
                        uuid: item.uuid,
                        is_default: item.is_default,
                      });
                    }
                    setChooser(null);
                  }}
                >
                  Use this recording
                </button>
              </footer>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* ---- Add a recording: the app's own uploader ---- */}
      {adder ? (
        <SideDrawer
          width="min(560px, calc(100vw - 2rem))"
          isOpen={!!adder}
          title="Add a recording"
          handleClose={attemptClose}
          isHeader
          content={
            <AddGreeting
              drawerState={!!adder}
              setDrawerState={(open) => !open && closeAdder()}
              onCancel={attemptClose}
              onDirtyChange={setAdderDirty}
              greetingType={adder.slot.name}
              /* Straight into the slot it was made for. */
              onCreated={(created) => choose(adder.slot, created)}
            />
          }
        />
      ) : null}
      <AlertConfirm {...discardConfirmProps} />
    </div>
  );
};

export default CraGreetings;
