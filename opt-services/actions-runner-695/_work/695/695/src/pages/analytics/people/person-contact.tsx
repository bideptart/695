import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Ic, type McmIconName } from '@/components/mcm/icons';
import { useConsoleDialer } from '@/pages/phone/console/dial-number';
import { handleAlert } from '@/lib/utils';

/*
 * "Contact" on a person's page: the ways the app really has to reach a
 * colleague, each one said in words, instead of a bare "Message" that did
 * not say which message it was.
 *
 *   Chat in Messenger   the internal one-to-one team chat
 *                       (/messenger?chatId=<user uuid>&chatType=chat, the same
 *                       address People › Directory opens), when the plan and
 *                       role have Messenger (chat.IS_SHOW + chat.action.view);
 *   Call                their extension, through the console dialer the
 *                       Directory's Call uses (useConsoleDialer: refuses while
 *                       the phone is not registered, never starts a second
 *                       call to the same number);
 *   Email               a mailto: to the address on their user record;
 *   Copy e-mail address the same address to the clipboard, for a computer
 *                       whose browser has no mail program for mailto: (it
 *                       then opens nothing, or a blank window).
 *
 * Not offered, on purpose: Captain chat (that is for customers), and SMS: the
 * app has no compose screen that takes a recipient (Messenger's New SMS is a
 * dialog with its own number box), so a "Send SMS" here could not prefill
 * anything. A person never sees contact actions on their own page.
 */

export interface ContactOptions {
  uuid: string;
  name: string;
  ext: string;
  email: string;
  canChat: boolean;
}

export const emailOf = (user: any) => {
  const raw = String(user?.email ?? user?.user_info?.email ?? '').trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw) ? raw : '';
};

const Item = ({
  icon,
  label,
  sub,
  onPick,
  href,
  disabled,
  testId,
}: {
  icon: McmIconName;
  label: string;
  sub: ReactNode;
  onPick: (e?: any) => void;
  href?: string;
  disabled?: string;
  testId: string;
}) => {
  const body = (
    <>
      <span className="pp-menu-ic" aria-hidden="true">
        <Ic n={icon} size={14} />
      </span>
      <span className="pp-menu-t">
        <b>{label}</b>
        <small>{disabled || sub}</small>
      </span>
    </>
  );
  if (href && !disabled)
    return (
      <a role="menuitem" className="pp-menu-i" data-testid={testId} href={href} onClick={onPick}>
        {body}
      </a>
    );
  return (
    <button
      type="button"
      role="menuitem"
      className="pp-menu-i"
      data-testid={testId}
      aria-disabled={disabled ? true : undefined}
      onClick={() => {
        if (!disabled) onPick();
      }}
    >
      {body}
    </button>
  );
};

export const ContactMenu = ({ uuid, name, ext, email, canChat }: ContactOptions) => {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const { dial } = useConsoleDialer();
  const first = name.split(' ')[0] || name;

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const close = () => setOpen(false);
  const chatHref = `/messenger?chatId=${encodeURIComponent(uuid)}&chatType=chat`;
  return (
    <div className="pp-menu-wrap" ref={wrap}>
      <button type="button" className="ab-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} data-testid="person-contact">
        <Ic n="send" size={13} />
        Contact
        <Ic n="chev" size={11} className="pp-menu-chev" />
      </button>
      {open ? (
        <div className="pp-menu" role="menu" aria-label={`Contact ${name}`}>
          {canChat ? (
            <Item
              icon="chat"
              label="Chat in Messenger"
              sub={`A one-to-one team chat with ${first}`}
              testId="contact-chat"
              href={chatHref}
              onPick={(e?: any) => {
                e?.preventDefault?.();
                close();
                navigate(chatHref);
              }}
            />
          ) : null}
          <Item
            icon="phone"
            label="Call"
            sub={`Rings extension ${ext} from your phone`}
            disabled={ext ? undefined : `${first} has no extension to call`}
            testId="contact-call"
            onPick={() => {
              close();
              dial(ext, { forceRefreshContactInfo: true });
            }}
          />
          <Item
            icon="send"
            label="Email"
            sub={email || ''}
            disabled={email ? undefined : `No e-mail address on ${first}’s record`}
            testId="contact-email"
            href={email ? `mailto:${email}` : undefined}
            onPick={close}
          />
          {email ? (
            <Item
              icon="copy"
              label="Copy e-mail address"
              sub="If no mail program opens, paste it into your mail"
              testId="contact-copy-email"
              onPick={() => {
                close();
                const done = () => handleAlert({ text: `Copied ${email}`, type: 'success' });
                const failed = () => handleAlert({ text: `Could not copy. The address is ${email}`, type: 'error' });
                try {
                  navigator.clipboard.writeText(email).then(done, failed);
                } catch {
                  failed();
                }
              }}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
