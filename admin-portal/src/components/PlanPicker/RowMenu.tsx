/* A row's actions, as a menu that a table's own scrolling cannot cut off.
 *
 * The lists scroll inside their own container, and a dropdown drawn inside a
 * scrolling container is clipped by it on the last rows. So the menu is drawn
 * on the page itself, placed from where its button is. When something scrolls
 * or the window is resized it follows its button, and closes once the button
 * has left the window - it does not close for a scroll that moved nothing (a
 * list still settling when the button was pressed).
 *
 * It is a real menu to the keyboard: Enter or Space opens it with the first
 * action focused, the arrows move, Home and End jump, Escape closes it and
 * hands focus back to the button, Tab leaves it.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal } from "lucide-react";

export interface RowAction {
  key: string;
  name: string;
  danger?: boolean;
  onSelect: () => void;
}

const MENU_WIDTH = 208;
const ITEM_HEIGHT = 36;

/* `icon`: a small square button with the three dots, its word ("Actions")
   read out and not drawn - for a list that has the room for nothing more.
   The default is the button with the word, as the Add-ons list has it. */
const RowMenu = ({ label, actions, variant = "button" }: { label: string; actions: RowAction[]; variant?: "button" | "icon" }) => {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  const close = (focusButton: boolean) => {
    setOpen(false);
    if (focusButton) button.current?.focus();
  };

  /* Where the menu goes, from where its button is now: below the button, or
     above it when there is no room below. Null when the button is no longer
     in the window. */
  const placeNow = (): { top: number; left: number } | null => {
    if (!button.current) return null;
    const rect = button.current.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight || rect.right < 0 || rect.left > window.innerWidth) return null;
    const height = actions.length * ITEM_HEIGHT + 10;
    const below = rect.bottom + 4 + height <= window.innerHeight;
    return {
      top: below ? rect.bottom + 4 : Math.max(8, rect.top - 4 - height),
      left: Math.min(Math.max(8, rect.right - MENU_WIDTH), Math.max(8, window.innerWidth - MENU_WIDTH - 8)),
    };
  };

  /* It is placed at the moment it is opened, so it is drawn in its place the
     first time. */
  const toggle = () => {
    const at = open ? null : placeNow();
    if (!at) {
      setOpen(false);
      return;
    }
    setPlace(at);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    /* Without scrolling anything: a scroll is what closes the menu. */
    menu.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    const away = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    const moved = (event: Event) => {
      if (event.target instanceof Node && menu.current?.contains(event.target)) return;
      const at = placeNow();
      if (at) setPlace(at);
      else setOpen(false);
    };
    document.addEventListener("mousedown", away);
    window.addEventListener("resize", moved);
    window.addEventListener("scroll", moved, true);
    return () => {
      document.removeEventListener("mousedown", away);
      window.removeEventListener("resize", moved);
      window.removeEventListener("scroll", moved, true);
    };
  }, [open]);

  const onMenuKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const focus = (index: number) => items[(index + items.length) % items.length]?.focus();
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      focus(at + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focus(at - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focus(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focus(items.length - 1);
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        onClick={toggle}
        title={variant === "icon" ? "Actions" : undefined}
        className={
          variant === "icon"
            ? `grid h-8 w-8 place-items-center rounded-lg border text-grey-800 transition-colors hover:border-primary hover:text-primary-500 focus-visible:border-primary focus-visible:outline-none motion-reduce:transition-none ${open ? "border-primary bg-primary-600 text-primary-900" : "border-[#dfe7f0] bg-white"}`
            : "rounded-md border border-grey-400 bg-white px-2 py-1 text-[12px] font-semibold text-grey-900 hover:border-primary hover:text-primary focus-visible:border-primary focus-visible:outline-none"
        }
      >
        {variant === "icon" ? (
          <>
            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only">Actions</span>
          </>
        ) : (
          "Actions"
        )}
      </button>
      {open
        ? createPortal(
            <div
              ref={menu}
              role="menu"
              aria-label={label}
              onKeyDown={onMenuKey}
              style={{ position: "fixed", top: place?.top ?? -9999, left: place?.left ?? -9999, width: MENU_WIDTH }}
              className="z-[60] rounded-lg border border-grey-300 bg-white py-1 shadow-lg"
            >
              {actions.map((action) => (
                <button
                  key={action.key}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    close(true);
                    action.onSelect();
                  }}
                  style={{ minHeight: ITEM_HEIGHT }}
                  className={`block w-full px-3 py-2 text-left text-sm hover:bg-grey-100 focus-visible:bg-grey-100 focus-visible:outline-none ${action.danger ? "text-red" : "text-grey-900"}`}
                >
                  {action.name}
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
    </>
  );
};

export default RowMenu;
