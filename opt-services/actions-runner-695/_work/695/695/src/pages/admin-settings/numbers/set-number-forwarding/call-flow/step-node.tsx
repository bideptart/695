/* One step on the canvas: a coloured kind label, the title, what it is set
   to, and a handle per branch on the right. An open branch (no line out of
   it) is marked so it is obvious what still needs a destination. */
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Bot, Clock, Globe, LayoutGrid, ListOrdered, Megaphone, Phone, PhoneForwarded, PhoneOff, ShieldCheck, User, Users, Voicemail, type LucideIcon } from 'lucide-react';
import type { FlowStep } from '@/lib/call-flow';

export const STEP_ICON: Record<string, LucideIcon> = {
  number: Phone,
  callerid: ShieldCheck,
  geo: Globe,
  hours: Clock,
  VOICEMAIL: Voicemail,
  GREETING: Megaphone,
  MESSAGE: Megaphone,
  EXTENSION: User,
  PHONE: PhoneForwarded,
  IVR: LayoutGrid,
  QUEUE: ListOrdered,
  DEPARTMENT: Users,
  AI: Bot,
  HANGUP: PhoneOff,
};

export const KIND_LABEL: Record<string, string> = {
  number: 'Number',
  callerid: 'Allow Caller ID',
  geo: 'Route by caller location',
  hours: 'Business Hours',
};

export interface StepNodeData extends Record<string, unknown> {
  step: FlowStep;
  /* Dropped from the palette and not yet on a branch. */
  floating?: boolean;
}

const StepNode = ({ data, selected }: NodeProps) => {
  const { step, floating } = data as StepNodeData;
  const Icon = STEP_ICON[step.type] || Phone;
  const kind = step.kind === 'dest' ? step.title : KIND_LABEL[step.type] || step.type;
  const title = step.kind === 'dest' ? step.sub : step.title;
  const sub = step.kind === 'dest' ? '' : step.sub;
  return (
    <div className={`call-flow-step k-${step.kind}${selected ? ' is-selected' : ''}${floating ? ' is-floating' : ''}`} data-testid={`flow-step-${step.id}`}>
      {step.kind !== 'start' && <Handle type="target" position={Position.Left} className="call-flow-handle-in" />}
      <div className="flex items-center gap-2 px-3 pt-2.5 pb-2">
        <span className="call-flow-ico"><Icon className="w-4 h-4" /></span>
        <div className="min-w-0">
          <div className="call-flow-kind">{kind}</div>
          <div className="text-[13px] font-semibold leading-tight text-gray-900 break-words">{title}</div>
        </div>
      </div>
      {sub ? <div className="px-3 pb-2 text-xs text-gray-500 font-mono">{sub}</div> : null}
      {step.warn ? <div className="px-3 pb-2 text-[11px] font-semibold text-amber-700">Not followed by the switch yet</div> : null}
      {floating ? <div className="px-3 pb-2 text-[11px] font-semibold text-amber-700">Draw a line from a branch to here</div> : null}
      {step.outs.length ? (
        <div className="border-t border-gray-200 py-1">
          {step.outs.map((o) => {
            const open = !o.to;
            return (
              <div key={o.id} className={`call-flow-out${open ? ' is-open' : ''}`}>
                {open && o.slot ? <span className="text-[10px] font-semibold text-amber-600">● connect</span> : null}
                <span>{o.label}</span>
                <Handle type="source" position={Position.Right} id={o.id} className={`call-flow-handle-out${open && o.slot ? ' is-open' : ''}`} isConnectable={!!o.slot} />
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
};

export default StepNode;
