/* Add one desk phone.
 *
 * Two kinds, the split the reference products draw: a USER phone belongs to
 * one person and rings with their calls; a ROOM phone stands in a shared
 * space (reception, a meeting room), belongs to nobody, and registers as its
 * own extension. The kind decides which fields show. */

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Input } from '@/components/ui/input';
import { handleAlert } from '@/lib/utils';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { siteList } from '@/services/api';
import {
  addDeskPhone,
  deskPhoneCatalogue,
  describeError,
  DESK_PHONES_QUERY_KEY,
  problemsOf,
  type DeskPhoneKind,
  type Vendor,
} from './desk-phones-api';

const VENDOR_LABEL: Record<Vendor, string> = {
  yealink: 'Yealink',
  poly: 'Poly (VVX, Edge E, Trio, CCX)',
  'poly-obi': 'Poly OBi Edition (VVX 250/350/450 OBi)',
  cisco: 'Cisco (SPA and MPP)',
  grandstream: 'Grandstream',
};

/* Fallback when the catalogue call has not answered yet. */
const DEFAULT_MODELS: Record<Vendor, string[]> = {
  yealink: ['T31P', 'T33G', 'T34W', 'T42U', 'T43U', 'T44W', 'T46U', 'T48U', 'T53W', 'T54W', 'T57W', 'T58W'],
  poly: ['VVX150', 'VVX250', 'VVX350', 'VVX450', 'EDGEE100', 'EDGEE220', 'EDGEE350', 'EDGEE450', 'EDGEE550'],
  'poly-obi': ['VVX250', 'VVX350', 'VVX450', 'OBI2182', 'OBI1062'],
  cisco: ['SPA303', 'SPA504G', 'SPA508G', 'SPA525G2', 'CP6841', 'CP7841', 'CP8841', 'CP8851'],
  grandstream: ['GRP2601', 'GRP2612', 'GRP2613', 'GRP2615', 'GRP2650', 'GRP2670', 'GXP2135', 'GXP2170'],
};

const MODEL_PLACEHOLDER: Record<Vendor, string> = { yealink: 'T46U', poly: 'VVX450', 'poly-obi': 'VVX450', cisco: 'SPA504G or CP7841', grandstream: 'GRP2613' };

export const personLabel = (u: any) =>
  `${[u?.first_name, u?.last_name].filter(Boolean).join(' ').trim() || u?.email || 'Person'}${
    u?.extension ? ` · ext ${u.extension}` : ''
  }`;

/* The company's locations, for the room phone's "where it stands". */
export const useSiteOptions = () => {
  const { data } = useQuery({
    queryKey: ['siteList'],
    queryFn: () => siteList({ page: 1, limit: 1000 }),
    select: (response: any) => (response?.data?.data?.result?.rows || []) as any[],
    staleTime: 5 * 60 * 1000,
  });
  return useMemo(
    () =>
      (data || [])
        .filter((s: any) => s?.uuid)
        .map((s: any) => ({ uuid: String(s.uuid), name: String(s.name || s.site_name || 'Location') }))
        .sort((a: any, b: any) => a.name.localeCompare(b.name)),
    [data],
  );
};

const selectClass = 'min-h-10 rounded-lg border border-gray-200 px-3';

const AddPhoneForm = ({ onDone, initialKind = 'user' }: { onDone: () => void; initialKind?: DeskPhoneKind }) => {
  const queryClient = useQueryClient();
  const { users } = useUsersDirectory();
  const sites = useSiteOptions();
  const { data: catalogue } = useQuery({
    queryKey: ['admin', 'desk-phones', 'catalogue'],
    queryFn: deskPhoneCatalogue,
    staleTime: 60 * 60 * 1000,
    retry: false,
  });

  const [kind, setKind] = useState<DeskPhoneKind>(initialKind);
  const [vendor, setVendor] = useState<Vendor>('yealink');
  const [model, setModel] = useState('');
  const [mac, setMac] = useState('');
  const [serial, setSerial] = useState('');
  const [owner, setOwner] = useState('');
  const [label, setLabel] = useState('');
  const [roomExtension, setRoomExtension] = useState('');
  const [siteUuid, setSiteUuid] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');

  const models = useMemo(() => catalogue?.models?.[vendor] ?? DEFAULT_MODELS[vendor], [catalogue, vendor]);
  useEffect(() => {
    setModel('');
  }, [vendor]);

  const people = useMemo(
    () =>
      [...(users || [])]
        .filter((u: any) => u?.uuid && u?.extension)
        .sort((a: any, b: any) => personLabel(a).localeCompare(personLabel(b))),
    [users],
  );

  const { mutate, isPending } = useMutation({
    mutationFn: addDeskPhone,
    onSuccess: (device) => {
      handleAlert({ text: `${device?.mac_display || 'Phone'} added.`, type: 'success' });
      queryClient.invalidateQueries({ queryKey: DESK_PHONES_QUERY_KEY });
      onDone();
    },
    onError: (error: any) => {
      const problems = problemsOf(error);
      if (problems.length) {
        setFieldErrors(Object.fromEntries(problems.map((p) => [p.field, p.message])));
        setFormError('');
      } else {
        setFieldErrors({});
        setFormError(describeError(error, 'Could not add this phone.'));
      }
    },
  });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setFieldErrors({});
    setFormError('');
    if (kind === 'user' && !owner) {
      setFieldErrors({ owner: 'Choose who this phone belongs to, or make it a room phone.' });
      return;
    }
    const ownerUser = people.find((u: any) => u.uuid === owner);
    mutate({
      mac_address: mac,
      vendor,
      model: model.trim(),
      serial_number: serial.trim() || undefined,
      owner: kind === 'user' && ownerUser?.extension ? String(ownerUser.extension) : undefined,
      label: label.trim() || undefined,
      room_extension: kind === 'room' ? roomExtension.trim() || undefined : undefined,
      site_uuid: kind === 'room' ? siteUuid || undefined : undefined,
    });
  };

  return (
    <form className="flex flex-col gap-4 p-4" onSubmit={submit}>
      <div className="flex flex-col gap-1.5 text-sm">
        <span className="font-medium">What kind of phone</span>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Kind of phone">
          <button
            type="button"
            role="radio"
            aria-checked={kind === 'user'}
            className={`rounded-lg border px-3 py-2 text-left ${kind === 'user' ? 'border-primary bg-primary/5' : 'border-gray-200'}`}
            onClick={() => setKind('user')}
          >
            <div className="font-medium">User phone</div>
            <div className="text-xs text-gray-500">On one person's desk. Rings with their calls.</div>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={kind === 'room'}
            className={`rounded-lg border px-3 py-2 text-left ${kind === 'room' ? 'border-primary bg-primary/5' : 'border-gray-200'}`}
            onClick={() => setKind('room')}
          >
            <div className="font-medium">Room phone</div>
            <div className="text-xs text-gray-500">Reception, a meeting room. Has its own extension.</div>
          </button>
        </div>
      </div>

      <p className="text-sm text-gray-600">
        The MAC address is the 12-character code on the label under the phone. Each phone gets its
        own password, separate from anyone's login.
      </p>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">Vendor</span>
          <select className={selectClass} value={vendor} onChange={(e) => setVendor(e.target.value as Vendor)}>
            {(catalogue?.vendors ?? (['yealink', 'poly', 'poly-obi', 'cisco', 'grandstream'] as Vendor[])).map((v) => (
              <option key={v} value={v}>
                {VENDOR_LABEL[v as Vendor] ?? v}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">Model</span>
          <input
            className={selectClass}
            list="desk-phone-models"
            placeholder={MODEL_PLACEHOLDER[vendor] ?? 'T46U'}
            value={model}
            onChange={(e) => setModel(e.target.value)}
            required
          />
          <datalist id="desk-phone-models">
            {models.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          {fieldErrors.model ? <span className="text-xs text-red-600">{fieldErrors.model}</span> : null}
        </label>
      </div>

      <Input
        label="MAC address"
        placeholder="80:5E:C0:A1:B2:C3"
        value={mac}
        onChange={(e) => setMac(e.target.value)}
        error={fieldErrors.mac_address}
        autoComplete="off"
        spellCheck={false}
        required
      />

      <Input
        label={vendor === 'grandstream' ? 'Serial number' : 'Serial number (optional)'}
        placeholder={vendor === 'grandstream' ? 'Required for Grandstream: on the label next to the MAC' : 'Printed next to the MAC on the label'}
        value={serial}
        onChange={(e) => setSerial(e.target.value)}
        error={fieldErrors.serial_number}
        autoComplete="off"
        required={vendor === 'grandstream'}
      />

      {kind === 'user' ? (
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">Belongs to</span>
          <select className={selectClass} value={owner} onChange={(e) => setOwner(e.target.value)} required>
            <option value="">Choose a person…</option>
            {people.map((u: any) => (
              <option key={u.uuid} value={u.uuid}>
                {personLabel(u)}
              </option>
            ))}
          </select>
          {fieldErrors.owner ? <span className="text-xs text-red-600">{fieldErrors.owner}</span> : null}
          <span className="text-xs text-gray-500">
            The phone registers as that person's extension and rings with their calls.
          </span>
        </label>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Room extension"
            placeholder="2001"
            value={roomExtension}
            onChange={(e) => setRoomExtension(e.target.value.replace(/\D/g, '').slice(0, 6))}
            error={fieldErrors.room_extension}
            inputMode="numeric"
            autoComplete="off"
          />
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium">Location</span>
            <select className={selectClass} value={siteUuid} onChange={(e) => setSiteUuid(e.target.value)}>
              <option value="">Not set</option>
              {sites.map((s: any) => (
                <option key={s.uuid} value={s.uuid}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <span className="text-xs text-gray-500 sm:col-span-2">
            3 to 6 digits, not used by any person. Leave it blank to give the phone an extension
            later.
          </span>
        </div>
      )}

      <Input
        label={kind === 'room' ? 'Name' : 'Label (optional)'}
        placeholder={kind === 'room' ? 'Reception, Meeting room 2' : 'Alice desk'}
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        required={kind === 'room'}
      />

      {formError ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {formError}
        </div>
      ) : null}

      <div className="flex justify-end gap-2 pt-2">
        <button type="button" className="btn" onClick={onDone} disabled={isPending}>
          Cancel
        </button>
        <button type="submit" className="btn primary" disabled={isPending}>
          {isPending ? 'Adding…' : kind === 'room' ? 'Add room phone' : 'Add user phone'}
        </button>
      </div>
    </form>
  );
};

export default AddPhoneForm;
