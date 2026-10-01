import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { UserPlus, X } from 'lucide-react';
import { getUserList } from '@/services/api';
import { useUser } from '@/hooks/use-user';
import { cn } from '@/lib/utils';
import { initialsOf } from './meeting-utils';

/* Shapes the save/send-invite APIs expect. */
export interface InviteMember {
  email: string;
  name: string;
  type: 'USER';
  user_uuid: string;
  hash?: string;
  extension?: string | number;
  profile?: string;
}
export interface InviteGuest {
  email: string;
  name: string;
  type: 'GUEST';
  user_uuid: string;
}

const norm = (v?: unknown) =>
  String(v ?? '')
    .trim()
    .toLowerCase();
export const isValidEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(norm(v));

/** A getUserList row (or a meeting member) as an invite member. */
export const toInviteMember = (u: any): InviteMember => {
  const info = u?.user_info || u?.user || u?.user_detail || {};
  const first = u?.first_name || info?.first_name || '';
  const last = u?.last_name || info?.last_name || '';
  const email = u?.email || info?.email || '';
  const extension = u?.extension || info?.extension || '';
  return {
    email,
    name:
      u?.name || info?.name || `${first} ${last}`.trim() || email || String(extension || '') || 'User',
    type: 'USER',
    user_uuid: String(u?.uuid || u?.user_uuid || u?.userId || info?.uuid || ''),
    hash: u?.hash || info?.hash,
    extension,
    profile: u?.profile || info?.profile,
  };
};

export const memberKey = (m: { user_uuid?: string; email?: string }) =>
  m?.user_uuid ? `u:${m.user_uuid}` : `e:${norm(m?.email)}`;

export const useSelfIdentity = () => {
  const { user } = useUser() || ({} as any);
  return useMemo(() => {
    const uuids = [user?.uuid, user?.user_info?.uuid].filter(Boolean).map(String);
    const email = norm(user?.email || user?.user_info?.email);
    return {
      isSelf: (m: { user_uuid?: string; email?: string }) =>
        (!!m?.user_uuid && uuids.includes(String(m.user_uuid))) ||
        (!!email && norm(m?.email) === email),
    };
  }, [user]);
};

const useDebounced = (value: string, ms = 250) => {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return v;
};

/**
 * Prototype `.participant-picker`: type a name or email, pick from the
 * directory dropdown, or press Enter / the add button. With `allowGuests`,
 * an email that matches no directory user is added as an external guest.
 */
const ParticipantPicker = ({
  members,
  guests = [],
  onAddMember,
  onAddGuest,
  onRemove,
  allowGuests = true,
  placeholder = 'Enter name or email address',
  label,
  existingKeys,
  showChips = true,
}: {
  members: InviteMember[];
  guests?: InviteGuest[];
  onAddMember: (m: InviteMember) => void;
  onAddGuest?: (g: InviteGuest) => void;
  onRemove: (m: InviteMember | InviteGuest) => void;
  allowGuests?: boolean;
  placeholder?: string;
  label?: string;
  /** keys of people already on the meeting (invite modal) */
  existingKeys?: Set<string>;
  showChips?: boolean;
}) => {
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [error, setError] = useState('');
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();
  const errId = useId();
  const { isSelf } = useSelfIdentity();
  const search = useDebounced(term.trim());

  const { data: rows = [], isFetching } = useQuery({
    queryKey: ['vmxPickerUsers', search],
    queryFn: () => getUserList({ page: 1, limit: 8, search: search || undefined, displayType: 'dropdown' }),
    select: (res: any) => (Array.isArray(res?.data?.data?.result?.rows) ? res.data.data.result.rows : []),
    enabled: open,
    staleTime: 30_000,
  });

  const taken = useMemo(() => {
    const s = new Set<string>(existingKeys || []);
    members.forEach((m) => s.add(memberKey(m)));
    return s;
  }, [members, existingKeys]);

  const options = useMemo(
    () =>
      rows
        .map(toInviteMember)
        .filter((m: InviteMember) => (m.user_uuid || m.email) && !isSelf(m) && !taken.has(memberKey(m))),
    [rows, isSelf, taken],
  );

  useEffect(() => setActive(0), [search]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const pick = (m: InviteMember) => {
    if (isSelf(m)) return setError('This person is already the host.');
    if (taken.has(memberKey(m))) return setError('Already added.');
    onAddMember(m);
    setTerm('');
    setError('');
    setOpen(false);
  };

  const commit = () => {
    const value = term.trim();
    if (open && options[active]) return pick(options[active]);
    if (!value) return setError('Enter a valid name or email address.');
    const byEmail = rows.map(toInviteMember).find((m: InviteMember) => norm(m.email) === norm(value));
    if (byEmail) return pick(byEmail);
    if (isValidEmail(value)) {
      if (isSelf({ email: value })) return setError('This person is already the host.');
      if (!allowGuests) return setError('Enter a valid name or email address.');
      if (guests.some((g) => norm(g.email) === norm(value)) || existingKeys?.has(`e:${norm(value)}`))
        return setError('Guest already added.');
      onAddGuest?.({ email: value.trim(), name: '', type: 'GUEST', user_uuid: '' });
      setTerm('');
      setError('');
      setOpen(false);
      return;
    }
    setError('Enter a valid name or email address.');
  };

  return (
    <div className="vmx-picker-wrap" ref={wrapRef}>
      <div className={cn('vmx-picker', error && 'has-error')}>
        <input
          type="text"
          value={term}
          placeholder={placeholder}
          aria-label={label || placeholder}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-describedby={error ? errId : undefined}
          aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setTerm(e.target.value);
            setError('');
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setOpen(true);
              setActive((a) => Math.min(a + 1, Math.max(options.length - 1, 0)));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            } else if (e.key === 'Escape' && open) {
              setOpen(false);
            } else if (e.key === 'Tab') {
              setOpen(false);
            }
          }}
        />
        <button type="button" className="vmx-picker-add" aria-label="Add participant" onClick={commit}>
          <UserPlus size={15} aria-hidden="true" />
        </button>
        {open && (
          <div className="vmx-picker-dropdown" id={listId} role="listbox">
            {options.length ? (
              options.map((m: InviteMember, i: number) => (
                <button
                  type="button"
                  key={memberKey(m)}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  className={cn('vmx-picker-option', i === active && 'is-active')}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(m)}
                >
                  <span className="vmx-picker-avatar" aria-hidden="true">
                    {initialsOf(m.name)}
                  </span>
                  <span className="vmx-picker-text">
                    <span>{m.name}</span>
                    {m.email && <small>{m.email}</small>}
                  </span>
                </button>
              ))
            ) : (
              <div className="vmx-picker-empty">
                {isFetching
                  ? 'Searching…'
                  : allowGuests && isValidEmail(term)
                    ? 'Press Enter to invite this email as a guest.'
                    : 'No matching people.'}
              </div>
            )}
          </div>
        )}
      </div>
      {error && (
        <span className="vmx-field-error" id={errId} role="alert">
          {error}
        </span>
      )}
      {showChips && (members.length > 0 || guests.length > 0) && (
        <div className="vmx-chip-list">
          {members.map((m) => (
            <span key={memberKey(m)} className="vmx-person-chip">
              {m.name || m.email}
              <button type="button" aria-label={`Remove ${m.name || m.email}`} onClick={() => onRemove(m)}>
                <X size={12} aria-hidden="true" />
              </button>
            </span>
          ))}
          {guests.map((g) => (
            <span key={`g:${g.email}`} className="vmx-person-chip is-guest">
              {g.email}
              <span className="vmx-guest-tag">Guest</span>
              <button type="button" aria-label={`Remove ${g.email}`} onClick={() => onRemove(g)}>
                <X size={12} aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

export default ParticipantPicker;
