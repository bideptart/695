import { Fragment, useState } from 'react';
import { Ban, MoreHorizontal, type LucideIcon } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import BlockNumberButton, { isBlockableNumber } from '@/components/custom/block-number-button';

export type RowAction = {
  key: string;
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  /* Shown greyed out with `hint` underneath, rather than hidden, so the
     menu says why (no recording, not answered, already on a call). */
  disabled?: boolean;
  hint?: string;
  destructive?: boolean;
  /* Items are grouped under small headings, in the order first seen. */
  group?: string;
  /* Start a new group with a line but no heading (e.g. Delete at the end). */
  separated?: boolean;
};

type Props = {
  actions: RowAction[];
  /* The outside party of the row. When it can be blocked, the menu ends
     with "Block number", which opens the usual block sheet. */
  blockNumber?: string | null;
  blockSource?: string;
};

/**
 * A row's actions behind one ⋯ button, the same button and menu the
 * Contacts list uses (pages/new-contact/all-contacts-list): grey round
 * trigger, a menu that opens to the left edge, small grey group headings,
 * an icon per item, capped in height so it never runs off the screen.
 */
const RowActionsMenu = ({ actions, blockNumber, blockSource = 'call-history' }: Props) => {
  const [blockOpen, setBlockOpen] = useState(false);
  const canBlock = isBlockableNumber(blockNumber);

  if (!actions.length && !canBlock) {
    return <span className="text-gray-400">--</span>;
  }

  const groups: { id: string; name: string; items: RowAction[] }[] = [];
  actions.forEach((action) => {
    const id = action.group || (action.separated ? `separated:${action.key}` : '');
    const found = groups.find((g) => g.id === id);
    if (found) found.items.push(action);
    else groups.push({ id, name: action.group || '', items: [action] });
  });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <span
            role="button"
            tabIndex={0}
            aria-label="Actions"
            onClick={(e) => e.stopPropagation()}
            className="cursor-pointer flex items-center justify-center rounded-full w-8 h-8 bg-gray-100 text-gray-900/80 hover:bg-gray-200"
          >
            <MoreHorizontal className="w-5 h-5" />
          </span>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className="max-h-[min(22rem,var(--radix-dropdown-menu-content-available-height))] w-52 overflow-y-auto"
          onClick={(e) => e.stopPropagation()}
        >
          {groups.map((group, groupIndex) => (
            <Fragment key={group.id || groupIndex}>
              {groupIndex > 0 && <DropdownMenuSeparator />}
              {group.name && (
                <DropdownMenuLabel className="px-2.5 pt-1 pb-1 text-[11px] font-semibold tracking-wide text-gray-400 uppercase">
                  {group.name}
                </DropdownMenuLabel>
              )}
              {group.items.map((action) => {
                const Glyph = action.icon;
                return (
                  <DropdownMenuItem
                    key={action.key}
                    variant={action.destructive ? 'destructive' : 'default'}
                    disabled={action.disabled}
                    onClick={() => {
                      if (action.disabled) return;
                      action.onSelect();
                    }}
                  >
                    <Glyph className={action.destructive ? 'h-4 w-4' : 'h-4 w-4 text-gray-400'} />
                    {action.disabled && action.hint ? (
                      <span className="flex min-w-0 flex-col">
                        <span>{action.label}</span>
                        <span className="text-[11px] leading-tight text-gray-400">
                          {action.hint}
                        </span>
                      </span>
                    ) : (
                      action.label
                    )}
                  </DropdownMenuItem>
                );
              })}
            </Fragment>
          ))}
          {canBlock && (
            <>
              {groups.length > 0 && <DropdownMenuSeparator />}
              <DropdownMenuItem onClick={() => setBlockOpen(true)}>
                <Ban className="h-4 w-4 text-gray-400" />
                Block number
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {canBlock && (
        <BlockNumberButton
          number={blockNumber}
          source={blockSource}
          open={blockOpen}
          onOpenChange={setBlockOpen}
          hideTrigger
        />
      )}
    </>
  );
};

export default RowActionsMenu;
