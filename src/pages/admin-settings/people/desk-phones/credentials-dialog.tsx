/* What to type into a phone: the registration details for one handset.
   Shown on demand, never in the list, because the password is a secret. */

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { handleAlert } from '@/lib/utils';
import { setupGuideFor, type DialogRow, type ManualField } from '@/lib/desk-phone-setup-guides';
import {
  deskPhoneCredentials,
  describeError,
  DESK_PHONES_QUERY_KEY,
  myDeskPhoneCredentials,
  rotateDeskPhoneSecret,
  type DeskPhone,
} from './desk-phones-api';

const Row = ({ label, value, secret }: { label: string; value: string | null | undefined; secret?: boolean }) => {
  const [shown, setShown] = useState(!secret);
  const text = value ?? '';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      handleAlert({ text: `${label} copied.`, type: 'success' });
    } catch {
      handleAlert({ text: 'Could not copy. Select the text and copy it by hand.', type: 'error' });
    }
  };
  return (
    <div className="grid grid-cols-[9rem_1fr_auto] items-center gap-2 border-t border-gray-100 py-2 text-sm">
      <span className="text-gray-500">{label}</span>
      <code className="truncate font-mono text-xs">{text ? (shown ? text : '•'.repeat(Math.min(text.length, 24))) : '—'}</code>
      <span className="flex gap-1">
        {secret && text ? (
          <button type="button" className="btn ghost" onClick={() => setShown((s) => !s)}>
            {shown ? 'Hide' : 'Show'}
          </button>
        ) : null}
        {text ? (
          <button type="button" className="btn ghost" onClick={copy}>
            Copy
          </button>
        ) : null}
      </span>
    </div>
  );
};

/* `own`: the signed-in person looking at their own phone (My Phone). Uses the
   own-rows endpoint and hides the admin-only "new password" action. */
const CredentialsDialog = ({ device, onClose, own = false }: { device: DeskPhone | null; onClose: () => void; own?: boolean }) => {
  const queryClient = useQueryClient();
  const uuid = device?.uuid ?? '';
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [own ? 'me' : 'admin', 'desk-phones', 'credentials', uuid],
    queryFn: () => (own ? myDeskPhoneCredentials(uuid) : deskPhoneCredentials(uuid)),
    enabled: Boolean(uuid),
    retry: false,
    gcTime: 0,
  });
  const { mutate: rotate, isPending: rotating } = useMutation({
    mutationFn: () => rotateDeskPhoneSecret(uuid),
    onSuccess: () => {
      handleAlert({ text: 'New SIP password issued. Update the phone with the new details.', type: 'success' });
      refetch();
      queryClient.invalidateQueries({ queryKey: DESK_PHONES_QUERY_KEY });
    },
  });

  const reg = data?.registration;
  const prov = data?.provisioning;
  const guide = setupGuideFor(device?.vendor, device?.model);

  /* A family that cannot do the company's transport (the Linksys-era Cisco
     phones speak UDP only) is shown the UDP port instead. */
  const manualTransport = guide.manual.transport === 'udp' ? 'UDP' : String(reg?.transport ?? 'tcp').toUpperCase();
  const manualPort = guide.manual.transport === 'udp' ? reg?.fallback_port ?? 5060 : reg?.port ?? 5060;

  /* The word for a dialog row when a phone field is described. */
  const describe = (from: ManualField['from']): string => {
    if (typeof from === 'object') return from.literal;
    const words: Record<DialogRow, string> = {
      username: 'the Username',
      password: 'the Password',
      server: 'the Server',
      port: 'the Port',
      transport: 'the Transport',
      outbound_proxy: 'the Outbound proxy (before the colon)',
      outbound_port: 'the Outbound proxy port (after the colon)',
      display_name: reg?.display_name ? `the person's name, ${reg.display_name}` : "the person's name",
      prov_url: 'the Provisioning URL',
      prov_url_no_scheme: 'the Provisioning URL without "https://"',
      prov_login: 'the Login',
      prov_secret: 'the Secret',
    };
    return words[from];
  };

  return (
    <Dialog open={Boolean(device)} onOpenChange={(open) => (!open ? onClose() : null)}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {device?.label || device?.model} · {device?.mac_display}
          </DialogTitle>
          <DialogDescription>
            Everything the phone needs to register, and nothing else.
          </DialogDescription>
        </DialogHeader>

        {isLoading ? <p className="text-sm text-gray-500">Loading…</p> : null}
        {error ? (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
            {describeError(error, 'Could not load the details.')}
          </div>
        ) : null}

        {reg ? (
          <div className="flex flex-col">
            {!reg.username ? (
              <div className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                This phone has no extension to register as yet. Give it a person, or a room
                extension, first.
              </div>
            ) : null}

            <div className="mb-2 text-xs text-gray-500">
              Guidance below is for a <b>{guide.family}</b>, the pages and field names as they appear
              on that phone&rsquo;s own web page.
            </div>

            {/* ---- automatic setup ---- */}
            <div className="mb-1 mt-1 text-xs font-semibold uppercase tracking-wide text-gray-500">
              Automatic setup{prov?.url && guide.auto ? ' (recommended)' : ''}
            </div>
            {!prov?.url ? (
              <p className="text-xs text-gray-500">Not switched on for this company yet. Use the manual details below.</p>
            ) : !guide.auto ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                {guide.autoBlocked}
              </div>
            ) : (
              <>
                <Row label="Provisioning URL" value={prov.url} />
                <Row label="Login" value={prov.username} />
                <Row label="Secret" value={prov.password} secret />
                {String(device?.vendor) === 'poly-obi' ? (
                  <Row
                    label="OBi ConfigURL"
                    value={`https://${prov.username}:${prov.password}@${String(prov.url).replace(/^https?:\/\//, '')}obi$MAC.xml`}
                    secret
                  />
                ) : null}
                {String(device?.vendor) === 'cisco' ? (
                  <Row
                    label="Profile Rule"
                    value={`[--uid ${prov.username} --pwd ${prov.password}] ${prov.url}${/^SPA/i.test(String(device?.model)) ? 'spa$MA.cfg' : '$MA.cfg'}`}
                    secret
                  />
                ) : null}
                <div className="mt-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-700">
                  <div className="font-medium text-gray-900">
                    On the phone&rsquo;s web page open {guide.auto.where.join(' › ')}
                  </div>
                  <table className="mt-1 w-full">
                    <tbody>
                      {guide.auto.fields.map((f) => (
                        <tr key={f.phone}>
                          <td className="py-0.5 pr-3 align-top text-gray-600">{f.phone}</td>
                          <td className="py-0.5 align-top font-medium">{describe(f.from)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="mt-1">{guide.auto.apply}</div>
                  {guide.auto.note ? <div className="mt-1 text-gray-500">{guide.auto.note}</div> : null}
                  <div className="mt-1 text-gray-500">
                    The phone fills in its own account and checks back every hour. Do not also type the account in by hand.
                  </div>
                </div>
              </>
            )}

            {/* ---- manual setup ---- */}
            <div className="mb-1 mt-4 text-xs font-semibold uppercase tracking-wide text-gray-500">
              {guide.auto ? "Or type it into the phone's account page" : "Type it into the phone's account page"}
            </div>
            <Row label="Username" value={reg.username} />
            <Row label="Password" value={reg.password} secret />
            <Row label="Server" value={reg.realm} />
            <Row label="Port" value={String(manualPort)} />
            <Row label="Transport" value={manualTransport} />
            <Row label="Outbound proxy" value={`${reg.outbound_proxy}:${manualPort}`} />
            <div className="mt-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-700">
              <div className="font-medium text-gray-900">
                On the phone&rsquo;s web page open {guide.manual.where.join(' › ')}
              </div>
              <table className="mt-1 w-full">
                <tbody>
                  {guide.manual.fields.map((f) => (
                    <tr key={f.phone}>
                      <td className="py-0.5 pr-3 align-top text-gray-600">{f.phone}</td>
                      <td className="py-0.5 align-top font-medium">{describe(f.from)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-1">{guide.manual.apply}</div>
              {guide.manual.note ? <div className="mt-1 text-gray-500">{guide.manual.note}</div> : null}
            </div>
            <p className="mt-1 text-xs text-gray-500">
              The Username is this phone&rsquo;s own login; the part before &ldquo;_p&rdquo; is the extension it rings for.
              The Outbound proxy is required: the Server name is your company&rsquo;s SIP realm and is not in public DNS.
              Only this Password registers; the provisioning Secret and the portal login do not.
            </p>
            {!own ? (
              <div className="mt-3 flex justify-end">
                <button type="button" className="btn" disabled={rotating} onClick={() => rotate()}>
                  {rotating ? 'Issuing…' : 'Issue a new password'}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};

export default CredentialsDialog;
