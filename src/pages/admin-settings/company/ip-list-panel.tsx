/* One independent IP list's editing surface - either the allowlist or the
 * blocklist - WITHOUT its own card chrome. Company > Security renders a
 * single "IP allowlist / blocklist" card with a switcher, and mounts only
 * ONE of these at a time inside it: the allow panel while "Only allow these"
 * is selected, the block panel while "Block these" is selected. The two lists
 * are independent data (own switch, own entries, own lockout check), just
 * shown one at a time. The owner's prototype (12 Oct 2026) draws one list
 * with a mode; the server stores two, so two it stays.
 *
 * OWNS ITS OWN "new entry" FORM STATE. The CIDR being typed, the label being
 * typed, and the validation error for THIS list's form live here, not in the
 * parent - two independent lists must not share one half-typed entry between
 * them, which is what would happen if that state lived one level up.
 *
 * DOES NOT OWN THE LIST ITSELF. `entries` and `enabled` are props, changed
 * through `onToggle` / `onAddEntry` / `onRemoveEntry` - the parent is what
 * actually saves the company record, and holding two independent copies of
 * the same array (one here, one in the parent's form) is how they would drift
 * out of sync the first time a save reloaded one but not the other.
 */

import { forwardRef, useId, useImperativeHandle, useRef, useState } from 'react';
import { Check, Crosshair, Globe, MapPin, Plus, Trash2, TriangleAlert } from 'lucide-react';

import {
  type AllowlistEntry,
  type AllowlistKind,
  canonicalizeCidr,
  matches as ipMatchesCidr,
} from '@/lib/ip-allowlist';
import { CrBanner, CrEmpty, CrPill, CrRow, CrToggle } from './rules-kit';

export const IP_LIST_MAX_ENTRIES = 150;

interface IpListPanelProps {
  kind: AllowlistKind;
  enabled: boolean;
  entries: AllowlistEntry[];
  onToggle: (enabled: boolean) => void;
  onAddEntry: (entry: AllowlistEntry) => void;
  onRemoveEntry: (entry: AllowlistEntry) => void;
  myIp: string;
  myIpLoading: boolean;
  actorUuid: string;
  actorName: string;
  /* Lifted to the parent rather than kept as local state: the parent's save
     unit gates the whole page from one place, and it needs to read whether
     THIS box was ticked at the moment of saving. Re-ticking it on every save
     is the point, so nothing here persists it either. */
  lockoutAcknowledged: boolean;
  onLockoutAcknowledgedChange: (checked: boolean) => void;
  /* The parent's validation message for this list, shown inline. */
  saveError?: string;
  /* The same, for the lockout acknowledgement below the list. */
  ackError?: string;
}

export interface IpListPanelHandle {
  /* Focuses the field that needs attention after a refused save. */
  focusNewEntry: () => void;
}

const IpListPanel = forwardRef<IpListPanelHandle, IpListPanelProps>(function IpListPanel(
  {
    kind,
    enabled,
    entries,
    onToggle,
    onAddEntry,
    onRemoveEntry,
    myIp,
    myIpLoading,
    actorUuid,
    actorName,
    lockoutAcknowledged,
    onLockoutAcknowledgedChange,
    saveError,
    ackError,
  },
  forwardedRef,
) {
  const isBlock = kind === 'block';
  const uid = useId();

  const [newCidr, setNewCidr] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [entryError, setEntryError] = useState('');
  const newCidrRef = useRef<HTMLInputElement | null>(null);

  useImperativeHandle(forwardedRef, () => ({
    focusNewEntry: () => {
      newCidrRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      window.setTimeout(() => newCidrRef.current?.focus(), 250);
    },
  }));

  /* A match means something different in each direction: in the allow list a
     match is safety, in the block list a match is the danger. Everything that
     warns about locking the admin out reads THIS, never the raw match, so the
     warning can never point the wrong way for whichever list it is on. */
  const myIpMatches = myIp ? entries.some((entry) => ipMatchesCidr(myIp, entry.cidr)) : null;
  const myIpWouldBeLockedOut = myIpMatches === null ? null : isBlock ? myIpMatches : !myIpMatches;

  const addEntry = () => {
    const raw = newCidr.trim();
    if (!raw) {
      setEntryError('Enter an address or block first.');
      return;
    }
    const canonical = canonicalizeCidr(raw);
    if (!canonical) {
      setEntryError(
        'Not a valid IPv4 or IPv6 address or CIDR block - for example 203.0.113.0/24 or 2001:db8::/32.',
      );
      return;
    }
    if (entries.some((entry) => entry.cidr === canonical)) {
      setEntryError('That block is already on this list.');
      return;
    }
    if (entries.length >= IP_LIST_MAX_ENTRIES) {
      setEntryError(`This list already holds the maximum of ${IP_LIST_MAX_ENTRIES} entries.`);
      return;
    }

    onAddEntry({
      id: `ip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      cidr: canonical,
      label: newLabel.trim(),
      added_at: new Date().toISOString(),
      added_by_uuid: actorUuid || undefined,
      added_by_name: actorName,
    });
    setNewCidr('');
    setNewLabel('');
    setEntryError('');
  };

  const toggle = (checked: boolean) => {
    onToggle(checked);
    if (checked) {
      window.setTimeout(() => newCidrRef.current?.focus(), 250);
    }
  };

  const useMyIp = () => {
    if (!myIp) return;
    setNewCidr(myIp);
    setEntryError('');
  };

  /* Whether THIS save carries lockout risk worth confirming. The allow list
     always does once it has entries - the admin could be the one address left
     out. The block list only does when it has something in it that could
     possibly match the admin's own address. */
  const carriesLockoutRisk = isBlock ? entries.length > 0 : true;
  const switchLabel = isBlock
    ? 'Block sign-in from these networks'
    : 'Only allow sign-in from these networks';
  const onKey = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addEntry();
    }
  };

  return (
    <>
      <CrRow
        title={switchLabel}
        titleId={`${uid}-sw`}
        desc={
          isBlock
            ? 'When this is off, nothing is refused by this list and the list stays saved for next time.'
            : 'When this is off, no network restriction is enforced and the list stays saved for next time.'
        }
        control={<CrToggle labelledby={`${uid}-sw`} checked={enabled} onChange={toggle} />}
      />

      {/* Your own address, looked up once from the browser. */}
      <div className="crd-curip">
        <MapPin size={14} aria-hidden />
        {myIpLoading ? (
          <span>Looking up your current network…</span>
        ) : myIp ? (
          <>
            <span>Your current network:</span>
            <code>{myIp}</code>
            {enabled && myIpWouldBeLockedOut === false ? (
              <CrPill tone="ok" icon={<Check size={12} aria-hidden />}>
                {isBlock ? 'Not blocked' : 'Allowed'}
              </CrPill>
            ) : null}
            {enabled && myIpWouldBeLockedOut === true ? (
              <CrPill tone="danger" icon={<TriangleAlert size={12} aria-hidden />}>
                {isBlock ? 'Blocked by this list' : 'Not on the list'}
              </CrPill>
            ) : null}
          </>
        ) : (
          <span>
            Could not detect your public IP automatically. A browser extension or network policy
            may be blocking it. Look it up yourself before relying on this list.
          </span>
        )}
      </div>

      {enabled && myIpWouldBeLockedOut === true ? (
        <CrBanner
          tone="danger"
          compact
          title={isBlock ? 'Your own network is blocked' : 'You could lock yourself out'}
        >
          {isBlock
            ? 'This list matches your current network. Saving it would lock you out.'
            : 'Your current network is not on the allowlist. Add it, or arm the emergency bypass first.'}
        </CrBanner>
      ) : null}
      {!enabled ? (
        <CrBanner tone="info" compact>
          This list is off. Its entries are kept for when you turn it on.
        </CrBanner>
      ) : null}

      {entries.length ? (
        <ul className="crd-ips" aria-label={isBlock ? 'Blocked networks' : 'Allowed networks'}>
          {entries.map((entry) => {
            const yours = !!myIp && ipMatchesCidr(myIp, entry.cidr);
            return (
              <li key={entry.id}>
                <code>{entry.cidr}</code>
                <span className="crd-ip-note">
                  {entry.label || ''}
                  <small>
                    Added by {entry.added_by_name || 'unknown'}
                    {entry.added_at ? ` · ${new Date(entry.added_at).toLocaleDateString()}` : ''}
                  </small>
                </span>
                {yours ? (
                  <CrPill tone="info" icon={<Check size={12} aria-hidden />}>
                    Includes your network
                  </CrPill>
                ) : null}
                <button
                  type="button"
                  className="cr-btn ghost sq sm"
                  aria-label={`Remove ${entry.cidr}`}
                  onClick={() => onRemoveEntry(entry)}
                >
                  <Trash2 size={14} aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <CrEmpty
          icon={<Globe size={20} />}
          title="No networks listed"
          body="Add the IPv4 or IPv6 addresses or CIDR ranges this list applies to."
          why="The list is empty."
        />
      )}

      <div>
        <div className="crd-ipadd">
          <input
            id={`ip-${kind}-new-cidr`}
            ref={newCidrRef}
            className="cr-inp"
            aria-label="IP address or CIDR range"
            placeholder="203.0.113.0/24 or 2001:db8::/32"
            spellCheck={false}
            value={newCidr}
            aria-invalid={entryError ? true : undefined}
            onChange={(event) => {
              setNewCidr(event.target.value);
              if (entryError) setEntryError('');
            }}
            onKeyDown={onKey}
          />
          <input
            className="cr-inp"
            aria-label="Note"
            placeholder="Note (optional), e.g. Head office"
            value={newLabel}
            onChange={(event) => setNewLabel(event.target.value)}
            onKeyDown={onKey}
          />
          <button type="button" className="cr-btn" onClick={useMyIp} disabled={!myIp}>
            <Crosshair size={14} aria-hidden />
            Use my IP
          </button>
          <button type="button" className="cr-btn" onClick={addEntry}>
            <Plus size={14} aria-hidden />
            Add
          </button>
        </div>
        <div className="cr-fld-h">
          {entries.length} of {IP_LIST_MAX_ENTRIES} used. IPv4 and IPv6, a single address or a CIDR
          block; a single address is stored with its full prefix (/32 or /128).
        </div>
        {entryError || saveError ? (
          <div className="cr-fld-e" role="alert">
            {entryError || saveError}
          </div>
        ) : null}
      </div>

      {enabled && carriesLockoutRisk ? (
        <CrBanner tone="warn" compact title="You can lock yourself out with this list">
          {isBlock
            ? 'A network that matches one of these blocks is refused, including your own if it ever does. Confirm it is not matched before you save, and remember a home connection’s address usually changes over time.'
            : 'An allowlist that does not cover the address you are saving from locks you out of your own account. Confirm it is covered before you save, and remember a home connection’s address usually changes over time.'}
          <label className="crd-check">
            <input
              type="checkbox"
              checked={lockoutAcknowledged}
              onChange={(event) => onLockoutAcknowledgedChange(event.target.checked)}
            />
            <span>
              {isBlock
                ? 'I have checked that my own public IP address is not matched by any of these blocks.'
                : 'I have checked that my own public IP address is inside one of these blocks.'}
            </span>
          </label>
          {ackError ? (
            <div className="cr-fld-e" role="alert">
              {ackError}
            </div>
          ) : null}
        </CrBanner>
      ) : null}
    </>
  );
});

export default IpListPanel;
