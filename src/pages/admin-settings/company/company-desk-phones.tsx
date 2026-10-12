/* Company › Desk phone settings
 * -----------------------------------------------------------------------------
 * The company-wide side of desk phones: the settings that apply to every
 * handset, kept apart from the list of handsets itself (Company › Desk phones).
 * The reference products keep exactly this split: one company-level page with
 * the handset admin password and the "may people set up their own phone"
 * switch, and a separate list of the phones.
 *
 * Stored like the rest of the company level: in the reserved "Company Default"
 * record, namespaced under `settings.desk_phones`, the rest of the blob merged
 * back untouched on save.
 *
 * WHO READS `settings.desk_phones.*` (checked on the live API, 9 Sep 2026):
 *
 *   admin_password    default-api services/ProvisioningService.js
 *                     (adminPasswordFor) reads it on every provisioning fetch
 *                     and lib/provisioningTemplates.js prints it into the
 *                     Yealink, Poly, Cisco and Grandstream files. Proven by
 *                     running the live templates with a password set.
 *   allow_self_setup  default-api controllers/SipDeviceController.js:
 *                     `mine` reports it and `mineAdd` (POST /api/desk-phones/
 *                     mine/add) refuses with 403 while it is off. My Phone
 *                     offers "Add a desk phone" only when the server says yes.
 *
 * Keep each card's status and note in step with what the server does.
 *
 * Laid out after the owner's Company Rules prototype (12 Oct 2026). Its phone
 * list and device counts were dummy data; here they are counted from the same
 * Desk phones API the Company › Desk phones screen reads, and the full list
 * stays on that screen.
 */

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Copy, ExternalLink, Eye, EyeOff, KeyRound, Phone, RefreshCw, Trash2, User } from 'lucide-react';
import Loader from '@/components/custom/loader';
import { handleAlert } from '@/lib/utils';
import { parseMaybeJson } from '@/lib/company-settings-api';
import {
  COMPANY_DEFAULTS_QUERY_KEY,
  fetchCompanyDefaults,
  saveCompanyDefaults,
} from '@/lib/company-defaults';
import { companySaveGate } from '@/lib/company-settings-save';
import {
  DESK_PHONES_QUERY_KEY,
  listDeskPhones,
  type DeskPhone,
  type DeskPhoneState,
} from '@/pages/admin-settings/people/desk-phones/desk-phones-api';
import {
  CrBanner,
  CrCard,
  CrEmpty,
  CrLive,
  CrPill,
  CrRow,
  CrSection,
  CrSkeleton,
  CrStatus,
  CrToggle,
  useSaveUnit,
  type CrTone,
  type UnitChange,
} from './rules-kit';
import { CrdModal, useRiskConfirm, type Risk } from './crd-parts';

const DESK_PHONES_KEY = 'desk_phones';
const SCHEMA_VERSION = 1;
const PHONE_LIST_PATH = '/admin-settings/desk-phones';

/* How many handsets of each kind are counted for the status tiles. Beyond
   this the tiles say they are a sample and point at the full list. */
const COUNT_LIMIT = 100;

interface DeskPhoneSettings {
  admin_password: string;
  allow_self_setup: boolean;
}

const DEFAULTS: DeskPhoneSettings = { admin_password: '', allow_self_setup: false };

/* Eight digits: every handset keypad can type it, and it is long enough that
   nobody guesses it from the model's factory default. Generated, never typed;
   the reference products do not let it be changed by hand either. */
const newAdminPassword = (): string => {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => String(b % 10)).join('');
};

const toObject = (raw: unknown): Record<string, any> => {
  const value = parseMaybeJson(raw);
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
};

/* The words Company › Desk phones uses for each state, so the two screens
   agree. `unknown` means the switch could not be asked, not that the phone is
   faulty. */
const STATE_TILE: Array<{ state: DeskPhoneState; label: string; tone: CrTone; always?: boolean }> = [
  { state: 'registered', label: 'Registered', tone: 'ok', always: true },
  { state: 'offline', label: 'Offline', tone: 'danger', always: true },
  { state: 'ready', label: 'Never connected', tone: 'info', always: true },
  { state: 'unassigned', label: 'Not set up', tone: 'warn' },
  { state: 'unknown', label: 'Cannot tell', tone: 'neutral' },
];

type PhoneCount =
  | { kind: 'absent' }
  | { kind: 'ok'; phones: DeskPhone[]; total: number };

/* Both kinds of handset, the way the phone list asks for them. */
const countPhones = async (): Promise<PhoneCount> => {
  const [users, rooms] = await Promise.all([
    listDeskPhones({ kind: 'user', page: 1, limit: COUNT_LIMIT }),
    listDeskPhones({ kind: 'room', page: 1, limit: COUNT_LIMIT }),
  ]);
  if (users.kind === 'absent' || rooms.kind === 'absent') return { kind: 'absent' };
  return {
    kind: 'ok',
    phones: [...users.list.result, ...rooms.list.result],
    total: users.list.total + rooms.list.total,
  };
};

const DeviceStatus = () => {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: [...DESK_PHONES_QUERY_KEY, 'company-rules-counts'],
    queryFn: countPhones,
    staleTime: 60 * 1000,
  });

  if (isLoading) return <CrSkeleton lines={2} />;
  if (isError || !data) {
    return (
      <CrBanner
        tone="danger"
        compact
        title="The phone list could not be read"
        actions={
          <button type="button" className="cr-btn sm" onClick={() => refetch()}>
            <RefreshCw size={14} aria-hidden />
            Retry
          </button>
        }
      >
        Nothing is assumed about the handsets until it loads.
      </CrBanner>
    );
  }
  if (data.kind === 'absent') {
    return (
      <CrEmpty
        icon={<Phone size={20} />}
        title="The phone list is not available on this server"
        body="Device status appears here once the Desk phones service is installed."
      />
    );
  }
  if (!data.total) {
    return (
      <CrEmpty
        icon={<Phone size={20} />}
        title="No desk phones yet"
        body="Add handsets on the phone list. Their status shows here once they are added."
      />
    );
  }

  const counts = data.phones.reduce<Record<string, number>>((acc, phone) => {
    acc[phone.state] = (acc[phone.state] || 0) + 1;
    return acc;
  }, {});
  const partial = data.phones.length < data.total;

  return (
    <>
      <div className="crd-devstats">
        {STATE_TILE.filter((t) => t.always || counts[t.state]).map((t) => (
          <div key={t.state} className="crd-dev">
            <b>{counts[t.state] || 0}</b>
            <CrPill tone={t.tone}>{t.label}</CrPill>
          </div>
        ))}
        <div className="crd-dev">
          <b>{data.total}</b>
          <span className="cr-mut">Total handsets</span>
        </div>
      </div>
      {partial ? (
        <div className="cr-fld-h">
          Status counted from the first {data.phones.length} of {data.total} handsets. Open the
          phone list for every one.
        </div>
      ) : null}
    </>
  );
};

const CompanyDeskPhones = () => {
  const queryClient = useQueryClient();
  const { data: companyDefaultTemplate, isLoading, isError } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
  });

  const savedSettings = useMemo(() => toObject(companyDefaultTemplate?.settings), [companyDefaultTemplate]);
  const saved: DeskPhoneSettings = useMemo(() => {
    const raw = toObject(savedSettings[DESK_PHONES_KEY]);
    return {
      admin_password: typeof raw.admin_password === 'string' ? raw.admin_password : '',
      allow_self_setup: Boolean(raw.allow_self_setup),
    };
  }, [savedSettings]);

  const [form, setForm] = useState<DeskPhoneSettings>(DEFAULTS);
  const [shown, setShown] = useState(false);
  const [confirm, setConfirm] = useState<'regenerate' | 'remove' | null>(null);
  const { ask: askRisks, dialog: riskDialog } = useRiskConfirm();
  useEffect(() => {
    setForm(saved);
  }, [saved]);

  const { mutateAsync: save, isPending: isSaving } = useMutation({
    mutationFn: saveCompanyDefaults,
    onSuccess: (response: any) => {
      handleAlert({ text: response?.data?.message || 'Desk phone settings saved', type: 'success' });
      queryClient.invalidateQueries({ queryKey: COMPANY_DEFAULTS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ['userTemplateList'] });
    },
  });

  const dirty = form.admin_password !== saved.admin_password || form.allow_self_setup !== saved.allow_self_setup;

  /* Saving is refused while the record is still loading or - the one that
     loses data - failed to load. With the read failed, `saved` falls back to
     DEFAULTS: a blank handset admin password. Saving that would send every
     phone in the company back to its factory password at its next check-in,
     which is exactly what clearing the field deliberately does. */
  const gate = companySaveGate({
    loading: isLoading,
    loadFailed: isError,
    saving: isSaving,
    dirty,
  });

  /* The prototype's warnings before saving. */
  const risks = (): Risk[] => {
    const out: Risk[] = [];
    if (saved.admin_password && !form.admin_password)
      out.push({
        title: 'Handset password removed',
        message: 'Every phone resets to its factory admin password, which is public knowledge.',
      });
    if (form.admin_password && form.admin_password !== saved.admin_password)
      out.push({
        title: 'Handset password changes on every phone',
        message:
          'Anyone who has the new password can configure every handset in the company. Store it securely.',
      });
    return out;
  };

  const changes = (): UnitChange[] => {
    const out: UnitChange[] = [];
    if (form.admin_password !== saved.admin_password)
      out.push({
        label: 'Handset admin password',
        from: saved.admin_password ? 'Set' : 'None (factory password)',
        to: form.admin_password ? (saved.admin_password ? 'New password' : 'Set') : 'Removed (factory password)',
        anchor: 'desk-password',
      });
    if (form.allow_self_setup !== saved.allow_self_setup)
      out.push({
        label: 'People may set up their own desk phone',
        from: saved.allow_self_setup ? 'On' : 'Off',
        to: form.allow_self_setup ? 'On' : 'Off',
        anchor: 'desk-self',
      });
    return out;
  };

  /* Saved by the header's Save settings (rules-kit/save-registry.tsx). */
  useSaveUnit({
    id: 'company-desk-phones',
    label: 'Desk phones',
    anchor: 'desk-password',
    dirty,
    saving: isSaving,
    blockedReason: isLoading || isError ? gate.reason : null,
    save: async () => {
      if (!gate.canSave) {
        handleAlert({ text: gate.reason as string, type: 'error' });
        return false;
      }
      if (!(await askRisks(risks()))) return false;
      try {
        await save({
          uuid: companyDefaultTemplate?.uuid,
          settings: { ...savedSettings, [DESK_PHONES_KEY]: { ...form, version: SCHEMA_VERSION } },
          greetings: toObject(companyDefaultTemplate?.greetings),
          only: [DESK_PHONES_KEY],
        });
        return true;
      } catch {
        return false;
      }
    },
    discard: () => {
      setForm(saved);
      setShown(false);
    },
    changes,
  });

  const copyPassword = async () => {
    try {
      await navigator.clipboard.writeText(form.admin_password);
      handleAlert({ text: 'Handset admin password copied.', type: 'success' });
    } catch {
      handleAlert({ text: 'Could not copy. Show it and copy by hand.', type: 'error' });
    }
  };

  const generate = () => {
    setForm((f) => ({ ...f, admin_password: newAdminPassword() }));
    setShown(true);
  };

  if (isLoading) {
    return (
      <div className="flex h-full w-full items-center justify-center py-10">
        <Loader />
      </div>
    );
  }

  return (
    <div className="cr-stack">
      {isError ? (
        /* Saving is switched off until the read succeeds, so the sentence
           says what is true. */
        <CrBanner tone="danger" title="We could not load the saved desk phone settings">
          Saving is off until they load. Reload the page.
        </CrBanner>
      ) : null}

      <CrBanner tone="warn" title="Handset settings are powerful">
        A shared admin password is convenient, but anyone who has it can configure every handset.
        Self setup saves admin time, but lets people attach devices themselves.
      </CrBanner>

      <CrSection
        id="desk-password"
        icon={<KeyRound />}
        title="Handset admin password"
        badges={<CrStatus kind="active" />}
        desc="One admin login password for every handset. Removing it resets every phone to its factory admin password."
      >
        <CrCard>
          {form.admin_password ? (
            <div className="crd-pw">
              <div className="crd-pw-row">
                <code className="crd-pw-v" aria-label={shown ? 'Handset admin password' : 'Handset admin password, hidden'}>
                  {shown ? form.admin_password : '•'.repeat(form.admin_password.length)}
                </code>
                <button
                  type="button"
                  className="cr-btn ghost sq sm"
                  aria-label={shown ? 'Hide password' : 'Show password'}
                  onClick={() => setShown((s) => !s)}
                >
                  {shown ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />}
                </button>
                <button
                  type="button"
                  className="cr-btn ghost sq sm"
                  aria-label="Copy password"
                  onClick={copyPassword}
                >
                  <Copy size={15} aria-hidden />
                </button>
              </div>
              <div className="cr-fld-h">
                {form.admin_password.length} digits, so it can be typed on any handset keypad.
                {form.admin_password !== saved.admin_password
                  ? ' Not saved yet: handsets get it at their next check-in after you save settings.'
                  : ''}
              </div>
              <div className="crd-acts">
                <button type="button" className="cr-btn sm" onClick={() => setConfirm('regenerate')}>
                  <RefreshCw size={14} aria-hidden />
                  Generate a new password
                </button>
                {/* Without this, a generated password could never be taken
                    back. Clearing it and saving returns every handset to its
                    factory admin password at its next provisioning fetch. */}
                <button type="button" className="cr-btn ghost sm" onClick={() => setConfirm('remove')}>
                  <Trash2 size={14} aria-hidden />
                  Remove password
                </button>
              </div>
            </div>
          ) : (
            <div className="crd-pw-empty">
              <div>
                <b>{saved.admin_password ? 'Removed, not saved yet' : 'None generated'}</b>
                <small>Handsets use their factory admin password.</small>
              </div>
              <button type="button" className="cr-btn primary" onClick={generate}>
                <KeyRound size={14} aria-hidden />
                Generate a password
              </button>
            </div>
          )}
        </CrCard>
      </CrSection>

      <CrSection id="desk-self" icon={<User />} title="Self setup" badges={<CrStatus kind="active" />}>
        <CrCard>
          <CrRow
            title="People may set up their own desk phone"
            titleId="desk-self-t"
            desc="Lets people add their own desk phone from My Phone. While it is off, the server refuses them."
            control={
              <CrToggle
                labelledby="desk-self-t"
                checked={form.allow_self_setup}
                onChange={(checked) => setForm((f) => ({ ...f, allow_self_setup: checked }))}
              />
            }
          />
        </CrCard>
      </CrSection>

      <CrSection
        id="desk-list"
        icon={<Phone />}
        title="Phone list and device status"
        desc="Handsets across the company, as the phone system reports them."
        actions={
          <Link to={PHONE_LIST_PATH} className="cr-btn sm">
            <ExternalLink size={14} aria-hidden />
            Open the phone list
          </Link>
        }
      >
        <CrCard>
          <DeviceStatus />
        </CrCard>
      </CrSection>

      <CrLive>Handsets pick up these settings at their next provisioning check-in after you save.</CrLive>

      <CrdModal
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm === 'remove' ? 'Remove the handset password?' : 'Generate a new password?'}
        desc={
          confirm === 'remove'
            ? 'Removing it resets every phone to its factory admin password once you save settings.'
            : 'The new password is sent to every handset when you save settings. Anyone with the old one loses access.'
        }
        footer={
          <>
            <button type="button" className="cr-btn" onClick={() => setConfirm(null)}>
              Cancel
            </button>
            <button
              type="button"
              className={`cr-btn ${confirm === 'remove' ? 'danger' : 'primary'}`}
              onClick={() => {
                if (confirm === 'remove') {
                  setShown(false);
                  setForm((f) => ({ ...f, admin_password: '' }));
                } else {
                  generate();
                }
                setConfirm(null);
              }}
            >
              {confirm === 'remove' ? 'Remove password' : 'Generate'}
            </button>
          </>
        }
      >
        <p className="cr-mut" style={{ margin: 0, fontSize: 13 }}>
          Nothing changes on the handsets until you save settings.
        </p>
      </CrdModal>

      {riskDialog}
    </div>
  );
};

export default CompanyDeskPhones;
