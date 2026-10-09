import { useEffect, useMemo, useState } from 'react';
import { Power, Shield } from 'lucide-react';
import { useAgentDuty, useBreakReasons } from '@/hooks/use-agent-duty';
import {
  LEAVE_CHOICES,
  leaveBreakReasons,
  leaveDutyChange,
  leaveOutcomeSentence,
  type LeaveChoice,
} from '@/lib/campaign-leave';
import { Btn, Modal, Notice } from '@/pages/auto-dialer/shared/cx';

/* What happens when an agent presses Leave on a campaign card.
 *
 * Leave used to take the person off the campaign and say nothing about their
 * duty, so somebody who left to go on a break stayed "on duty" on every other
 * queue and in every report. The owner's rule (14 Sep 2026): ask why, and put
 * them on a break, away from the desk, or off duty accordingly.
 *
 * Four answers. The fourth - moving to another campaign - is why this is a
 * question and not an automatic break: an agent switching campaigns is still
 * working. The rules live in src/lib/campaign-leave.ts so they can be read and
 * tested without a browser; this only asks and reports.
 *
 * Drawn as the owner's campaigns-role prototype draws it (leaveModal, round
 * 17): "Leaving <name>", four reason chips, one line saying what will happen,
 * "Stay on the campaign" / "Leave". */

type Props = {
  campaignName: string;
  open: boolean;
  /** Runs the leave itself; the duty change is sent here around it. */
  onConfirm: (change: ReturnType<typeof leaveDutyChange>) => void | Promise<void>;
  onCancel: () => void;
};

/* The prototype's words for the four answers. The choices themselves, and
   what each one writes, are lib/campaign-leave.ts's. */
const CHIP_LABEL: Record<LeaveChoice, string> = {
  break: 'On a break',
  away: 'Away from my desk',
  off_duty: 'Ending my shift',
  stay: 'Moving to another campaign',
};

const clock = (): string => {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
};

const CampaignLeaveDialog = ({ campaignName, open, onConfirm, onCancel }: Props) => {
  const { reasons } = useBreakReasons();
  const { canChangeOwn, ownRefusal } = useAgentDuty();
  const [choice, setChoice] = useState<LeaveChoice>('break');
  const [reasonId, setReasonId] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [openedAt, setOpenedAt] = useState(clock);

  const breakReasons = useMemo(() => leaveBreakReasons(reasons), [reasons]);

  /* Every time the question is asked it starts from the top, so yesterday's
     answer is never sent by a stray second click. A company that locks duty
     has only one honest answer, so it is the one selected. */
  useEffect(() => {
    if (!open) return;
    setChoice(canChangeOwn ? 'break' : 'stay');
    setReasonId(breakReasons[0]?.id || '');
    setSaving(false);
    setOpenedAt(clock());
  }, [open, canChangeOwn, breakReasons]);

  const change = leaveDutyChange({ choice, reasonId, reasons, canChangeOwn });
  const offered = canChangeOwn ? LEAVE_CHOICES : LEAVE_CHOICES.filter((c) => c.choice === 'stay');
  const name = campaignName || 'this campaign';

  const confirm = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onConfirm(change);
    } finally {
      setSaving(false);
    }
  };

  /* What will happen, in the prototype's words, but only ever the thing the
     duty change below actually does. */
  const outcome = !change ? (
    choice === 'stay' && canChangeOwn ? (
      <>
        You stay <b>on duty</b> and can join another campaign straight away.
      </>
    ) : (
      <>{leaveOutcomeSentence(change)}</>
    )
  ) : change.action === 'end' ? (
    <>
      You will go <b>off duty</b> — no more calls today.
    </>
  ) : (
    <>
      You will go on a <b>break</b>
      {change.reason ? ` — ${change.reason}` : ''}. Calls stop until you come back.
    </>
  );

  return (
    <Modal
      open={open}
      onClose={() => (!saving ? onCancel() : undefined)}
      title={`Leaving ${name}`}
      icon={Power}
      width={480}
      label="Leaving this campaign"
      foot={
        <>
          <span className="grow" />
          <Btn disabled={saving} onClick={onCancel}>
            Stay on the campaign
          </Btn>
          <Btn tone="danger" disabled={saving} onClick={confirm}>
            {saving ? 'Leaving…' : 'Leave'}
          </Btn>
        </>
      }
    >
      <p className="cx-leave-q">
        {canChangeOwn
          ? 'What are you doing? Your duty is set to match.'
          : ownRefusal || 'Your supervisor sets your status, so leaving does not change it.'}
        <span className="cx-leave-today">Today {openedAt}</span>
      </p>

      <div className="cx-leave-chips" role="group" aria-label="Why you are leaving">
        {offered.map((item) => (
          <button
            key={item.choice}
            type="button"
            className={`cx-chip big${choice === item.choice ? ' on' : ''}`}
            aria-pressed={choice === item.choice}
            title={item.detail}
            onClick={() => setChoice(item.choice)}
          >
            {CHIP_LABEL[item.choice]}
          </button>
        ))}
      </div>

      {/* The reasons only matter for a break, and only once it is chosen: a
          list of seven codes above an unmade decision is noise. */}
      {choice === 'break' && canChangeOwn && breakReasons.length > 1 ? (
        <>
          <p className="cx-ruleh">Which break</p>
          <div className="cx-leave-chips" role="group" aria-label="Which break">
            {breakReasons.map((r) => (
              <button
                key={r.id}
                type="button"
                className={`cx-chip${reasonId === r.id ? ' on' : ''}`}
                aria-pressed={reasonId === r.id}
                onClick={() => setReasonId(r.id)}
              >
                {r.name}
              </button>
            ))}
          </div>
        </>
      ) : null}

      <Notice icon={Shield} style={{ marginTop: 12, marginBottom: 0 }}>
        You will be taken off {name}. {outcome}
      </Notice>
    </Modal>
  );
};

export default CampaignLeaveDialog;
