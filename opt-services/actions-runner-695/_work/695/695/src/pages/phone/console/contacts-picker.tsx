import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import NumberWithFlag from '@/components/custom/number-with-flag';
import type { ContactSuggestion } from '@/hooks/use-contact-suggestions';
import { Ic } from './icons';
import { initialsOf } from './copilot-adapter';

export type TeamMember = { name: string; extension: string; role: string };

const digitsOf = (value: string) => value.replace(/\D/g, '');

/**
 * The dialler's contact book: a button at the right edge of the number field
 * and a list under it, with saved contacts and the team side by side.
 * Picking a row FILLS the field - only the green phone button dials - same as
 * the typed suggestions. The parent row must be `position: relative`.
 */
const ContactsPicker = ({
  contacts,
  team,
  onPick,
  onCall,
}: {
  contacts: ContactSuggestion[];
  team: TeamMember[];
  onPick: (target: string) => void;
  onCall: (target: string) => void;
}) => {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'contacts' | 'team'>('contacts');
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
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

  const q = query.trim().toLowerCase();
  const qDigits = digitsOf(q);

  const shownContacts = useMemo(
    () =>
      q
        ? contacts.filter(
            (c) =>
              `${c.name} ${c.company}`.toLowerCase().includes(q) ||
              (qDigits.length >= 2 && c.phones.some((p) => digitsOf(p).includes(qDigits))),
          )
        : contacts,
    [contacts, q, qDigits],
  );

  const shownTeam = useMemo(
    () => (q ? team.filter((t) => `${t.name} ${t.extension} ${t.role}`.toLowerCase().includes(q)) : team),
    [team, q],
  );

  const close = () => {
    setOpen(false);
    setQuery('');
  };

  const row = (key: string, name: string, meta: ReactNode, target: string, pickTitle: string) => (
    <div className="dres-row" key={key}>
      <button
        type="button"
        className="dres-pick"
        disabled={!target}
        title={target ? pickTitle : 'No number saved'}
        onClick={() => {
          onPick(target);
          close();
        }}
      >
        <span className="dres-av">{initialsOf(name)}</span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span className="dres-n" style={{ display: 'block' }}>
            {name || target}
          </span>
          <span className="dres-m">{meta}</span>
        </span>
      </button>
      <button
        type="button"
        className="dres-call"
        disabled={!target}
        aria-label={`Call ${name || target}`}
        title={target ? `Call ${name || target}` : 'No number saved'}
        onClick={() => {
          onCall(target);
          close();
        }}
      >
        <Ic n="phone" size={14} />
      </button>
    </div>
  );

  return (
    <div ref={rootRef} className="cbp">
      <button
        type="button"
        className={`ccp-trigger cbp-trigger${open ? ' open' : ''}`}
        aria-label="Contacts"
        title="Contacts"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <Ic n="user" size={16} />
      </button>
      {open ? (
        <div className="ccp-pop cbp-pop" role="dialog" aria-label="Contacts">
          <div className="ccp-head">
            <label className="ccp-search">
              <Ic n="search" size={15} />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search contacts"
                aria-label="Search contacts"
                autoComplete="off"
              />
            </label>
            <button type="button" className="ccp-close" aria-label="Close" onClick={close}>
              <Ic n="x" size={14} />
            </button>
          </div>
          <div className="cbp-seg" role="tablist" aria-label="Contact list">
            <button
              type="button"
              role="tab"
              aria-selected={view === 'contacts'}
              className={view === 'contacts' ? 'on' : ''}
              onClick={() => setView('contacts')}
            >
              Contacts <span className="cbp-count">{shownContacts.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'team'}
              className={view === 'team' ? 'on' : ''}
              onClick={() => setView('team')}
            >
              Team <span className="cbp-count">{shownTeam.length}</span>
            </button>
          </div>
          <div className="ccp-list">
            {view === 'contacts' ? (
              <>
                <div className="ccp-group">Saved contacts</div>
                {shownContacts.length ? (
                  shownContacts.map((c) =>
                    row(
                      c.id || c.phone,
                      c.name,
                      <>
                        {c.company ? `${c.company} · ` : ''}
                        <NumberWithFlag number={c.phone} className="num" />
                      </>,
                      c.phone,
                      `Put ${c.phone} in the dialler`,
                    ),
                  )
                ) : (
                  <div className="ccp-empty">
                    {q ? `No contact matches “${query.trim()}”` : 'No saved contacts yet'}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="ccp-group">Team</div>
                {shownTeam.length ? (
                  shownTeam.map((t) =>
                    row(
                      t.extension,
                      t.name,
                      <>
                        {t.role} · <span className="num">ext {t.extension}</span>
                      </>,
                      t.extension,
                      `Put ext ${t.extension} in the dialler`,
                    ),
                  )
                ) : (
                  <div className="ccp-empty">
                    {q ? `No one in the team matches “${query.trim()}”` : 'No team members with an extension'}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default ContactsPicker;
