import { AlertTriangle, Check, CheckCircle2, Clock, Play, type LucideIcon } from 'lucide-react';
import { campaignPreflight, type PreflightState } from '@/lib/campaign-preflight';
import { Btn, Modal } from '../shared/cx';
import { DIAL_METHOD_LABEL } from './campaign-ui';
import './campaigns-cx.css';

/**
 * What pressing Start is about to do, said before it is done.
 *
 * The campaign list is where somebody starts a campaign and it is also where
 * they stand watching it afterwards, so this panel deliberately does NOT take
 * them anywhere: it says its piece, they confirm, and the row goes green under
 * their cursor.
 *
 * A blocked check never disables the button. An administrator is allowed to
 * start a campaign that cannot dial yet - queueing one up before the agents
 * arrive is ordinary - so the panel informs and the button reads "Start
 * anyway". What it must never do again is stay silent.
 *
 * Drawn with the Campaign area's shared dialog (shared/cx), as in the owner's
 * prototype. Props unchanged.
 */

const TONE: Record<PreflightState, { cls: string; icon: LucideIcon; label: string }> = {
  ok: { cls: 'ok', icon: Check, label: 'Ready' },
  warn: { cls: 'warn', icon: AlertTriangle, label: 'Worth knowing' },
  blocked: { cls: 'bad', icon: AlertTriangle, label: 'Will stop calls' },
  unknown: { cls: '', icon: Clock, label: 'Not known yet' },
};

type Props = {
  campaign: any;
  board: any;
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  loading?: boolean;
};

const StartPreflight = ({ campaign, board, open, onCancel, onConfirm, loading }: Props) => {
  if (!campaign) return null;
  const preflight = campaignPreflight({ campaign, board });
  const modeLabel =
    DIAL_METHOD_LABEL?.[preflight.mode as keyof typeof DIAL_METHOD_LABEL] || preflight.mode;
  const verdict = preflight.tone === 'crit' ? 'bad' : preflight.tone === 'warn' ? 'warn' : 'ok';
  const VerdictIcon = preflight.tone === 'good' ? CheckCircle2 : AlertTriangle;

  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={`Start ${campaign?.name || 'campaign'}?`}
      icon={Play}
      sub={modeLabel ? `${modeLabel} campaign` : undefined}
      width={540}
      foot={
        <>
          <Btn onClick={onCancel}>Cancel</Btn>
          <Btn tone="primary" icon={Play} disabled={loading} onClick={onConfirm}>
            {loading ? 'Starting…' : preflight.confirmLabel}
          </Btn>
        </>
      }
    >
      {/* The verdict first, in one sentence, in the colour of its severity. */}
      <div className={`cx-health-card ${verdict}`} style={{ marginBottom: 12 }}>
        <VerdictIcon className="cx-i" aria-hidden="true" />
        <div>
          <b>{preflight.headline}</b>
        </div>
      </div>
      <div className="cx-pf-checks">
        {preflight.checks.map((check) => {
          const tone = TONE[check.state];
          const IconC = tone.icon;
          return (
            <div key={check.key} className={`cx-pf-check ${tone.cls}`}>
              <span className="cx-pf-ic" title={tone.label}>
                <IconC aria-hidden="true" />
              </span>
              <div>
                <b>{check.label}</b>
                <span>{check.text}</span>
              </div>
            </div>
          );
        })}
      </div>
    </Modal>
  );
};

export default StartPreflight;
