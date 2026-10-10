import type { ComponentType } from 'react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { EllipsisVertical } from 'lucide-react';
import { cn } from '@/lib/utils';

export type MenuEntry =
  | {
      key: string;
      label: string;
      icon: ComponentType<{ size?: number; 'aria-hidden'?: boolean }>;
      onSelect: () => void;
      danger?: boolean;
    }
  | 'separator';

/** The card ⋮ menu (prototype `#meetingActionMenu`). Radix handles Escape, outside click and arrow keys. */
const MeetingMenu = ({ entries, label = 'More options' }: { entries: MenuEntry[]; label?: string }) => {
  // drop leading/trailing/double separators left behind by permission filtering
  const cleaned = entries.filter((e, i, arr) => {
    if (e !== 'separator') return true;
    const prev = arr.slice(0, i).filter((x) => x !== 'separator').length;
    const next = arr.slice(i + 1).filter((x) => x !== 'separator').length;
    return prev > 0 && next > 0 && arr[i - 1] !== 'separator';
  });
  if (!cleaned.length) return null;
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>
        <button type="button" className="vmx-icon-btn" aria-label={label} onClick={(e) => e.stopPropagation()}>
          <EllipsisVertical size={16} aria-hidden="true" />
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="vmx vmx-menu" align="end" sideOffset={6} collisionPadding={12}>
          {cleaned.map((e, i) =>
            e === 'separator' ? (
              <Menu.Separator key={`sep-${i}`} className="vmx-menu-sep" />
            ) : (
              <Menu.Item
                key={e.key}
                className={cn('vmx-menu-item', e.danger && 'is-danger')}
                onSelect={() => e.onSelect()}
              >
                <e.icon size={15} aria-hidden={true} />
                <span>{e.label}</span>
              </Menu.Item>
            ),
          )}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
};

export default MeetingMenu;
