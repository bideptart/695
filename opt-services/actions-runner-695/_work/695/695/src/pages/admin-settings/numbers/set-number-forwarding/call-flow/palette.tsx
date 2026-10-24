/* What can be dragged onto the canvas: the rules the form has, and the nine
   destinations its radio list offers. Nothing here is new; each item names the
   tab it comes from. */
import { Calendar, type LucideIcon } from 'lucide-react';
import { DESTINATIONS } from '@/lib/call-flow';
import { STEP_ICON } from './step-node';

export const DRAG_MIME = 'application/x-call-flow-step';

interface PaletteItem { key: string; label: string; desc: string; icon: LucideIcon; disabled?: boolean }

interface PaletteProps {
  hasCallerId: boolean;
}

const Palette = ({ hasCallerId }: PaletteProps) => {
  const rules: PaletteItem[] = [
    { key: 'callerid', label: 'Allow Caller ID', desc: hasCallerId ? 'Already on the canvas' : 'Only callers from these codes', icon: STEP_ICON.callerid, disabled: hasCallerId },
    { key: 'geo', label: 'Caller location rule', desc: 'Number starts with…', icon: STEP_ICON.geo },
    { key: 'holiday', label: 'Custom day', desc: 'A branch on Business Hours', icon: Calendar },
  ];
  const dests: PaletteItem[] = DESTINATIONS.map((d) => ({ key: d.type, label: d.label, desc: d.type === 'AI' ? 'Not followed by the switch yet' : '', icon: STEP_ICON[d.type] }));
  const group = (title: string, items: PaletteItem[]) => (
    <div className="flex flex-col gap-1.5">
      <h4 className="text-[11px] font-bold uppercase tracking-wide text-gray-500 mt-1">{title}</h4>
      {items.map((it) => {
        const Icon = it.icon;
        return (
          <button
            key={it.key}
            type="button"
            draggable={!it.disabled}
            disabled={it.disabled}
            data-testid={`flow-palette-${it.key}`}
            onDragStart={(e) => { e.dataTransfer.setData(DRAG_MIME, it.key); e.dataTransfer.effectAllowed = 'move'; }}
            className="call-flow-pal-item"
            title={it.disabled ? it.desc : 'Drag onto the canvas'}
          >
            <span className="call-flow-ico shrink-0"><Icon className="w-4 h-4" /></span>
            <span className="min-w-0 text-left">
              <span className="block text-[12.5px] font-semibold text-gray-900 leading-tight">{it.label}</span>
              {it.desc ? <span className="block text-[11px] text-gray-500 leading-tight">{it.desc}</span> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
  return (
    <aside className="call-flow-palette" aria-label="Steps">
      {group('Rules', rules)}
      {group('Destinations', dests)}
      <p className="text-[11px] text-gray-500 mt-2">Drag a step onto the canvas, then draw a line from a branch to it. Backspace removes the selected step.</p>
    </aside>
  );
};

export default Palette;
