import { useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Icon } from '@/assets/icons/icon';
import useDebounce from '@/hooks/use-debounce';
import { cn, handleAlert } from '@/lib/utils';
import { getContactList, getGroupList } from '@/services/api';
import Loader from '@/components/custom/loader';
import { CONTACT_TABS_CONST } from '@/pages/leads/const';

/**
 * Shared Add-recipients modal for SMS / RCS / Email (and later WhatsApp).
 * Tabs: Contacts | Groups | Import. Groups always from contact-api
 * `getGroupList` (same lists SMS showed). Channel `mode` switches the
 * required address field, CSV parsing, and copy.
 */

export type BroadcastRecipientMode = 'phone' | 'email';

export type BroadcastRecipientProfile = {
  phone?: string;
  email?: string;
  first_name?: string;
  last_name?: string;
  company_name?: string;
};

type Tab = 'contacts' | 'groups' | 'import';

type ContactRow = {
  _id?: string;
  name?: { first?: string; last?: string };
  contact?: { email?: string; phone?: string };
  profile?: { company?: string };
  companyName?: string;
  company_name?: string;
};

type GroupRow = {
  _id: string;
  groupName?: string;
  name?: string;
  contactCount?: number;
  count?: number;
};

type CsvRow = BroadcastRecipientProfile & { id: string };

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_HEADERS = ['email', 'e-mail', 'mail', 'email_address'];
const NAME_HEADERS = ['name', 'full_name', 'fullname', 'contact_name'];
const FIRST_NAME_HEADERS = ['first_name', 'firstname', 'first'];
const LAST_NAME_HEADERS = ['last_name', 'lastname', 'last'];
const PHONE_HEADERS = ['phone', 'phone_number', 'phonenumber', 'mobile', 'cell', 'number'];
const COMPANY_HEADERS = ['company', 'company_name', 'companyname', 'organisation', 'organization'];
const MAX_CSV_BYTES = 8 * 1024 * 1024;
const GROUP_PAGE_LIMIT = 200;
/** Parallel page fetches when expanding a large contact-api group. */
const GROUP_PAGE_CONCURRENCY = 5;

const contactName = (row: ContactRow) =>
  `${row?.name?.first || ''} ${row?.name?.last || ''}`.trim() || 'Unnamed';

const contactEmail = (row: ContactRow) =>
  String(row?.contact?.email || '')
    .trim()
    .toLowerCase();

/** Strip formatting; keep a leading + when the source had one (E.164-ish). */
const normalizePhone = (value: string | undefined | null) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  return raw.startsWith('+') ? `+${digits}` : digits;
};

/** Digit-only key so +91-978… and 91978… dedupe as the same recipient. */
const phoneDedupeKey = (value: string | undefined | null) =>
  String(value || '').replace(/\D/g, '');

const contactPhone = (row: ContactRow) => normalizePhone(row?.contact?.phone);

const contactCompany = (row: ContactRow) =>
  String(row?.profile?.company || row?.companyName || row?.company_name || '').trim();

const profileKey = (mode: BroadcastRecipientMode, profile: BroadcastRecipientProfile) =>
  mode === 'email' ? (profile.email || '').toLowerCase() : phoneDedupeKey(profile.phone);

const profileFromContact = (
  mode: BroadcastRecipientMode,
  row: ContactRow,
): BroadcastRecipientProfile | null => {
  const email = contactEmail(row);
  const phone = contactPhone(row);
  const base = {
    first_name: (row?.name?.first || '').trim(),
    last_name: (row?.name?.last || '').trim(),
    company_name: contactCompany(row),
    email: email || undefined,
    phone: phone || undefined,
  };

  if (mode === 'email') {
    if (!email || !EMAIL_REGEX.test(email)) return null;
    return { ...base, email };
  }
  if (!phone) return null;
  return { ...base, phone };
};

const absorbRows = (
  mode: BroadcastRecipientMode,
  rows: ContactRow[],
  byKey: Map<string, BroadcastRecipientProfile>,
) => {
  for (const row of rows) {
    const profile = profileFromContact(mode, row);
    if (!profile) continue;
    const key = profileKey(mode, profile);
    if (key && !byKey.has(key)) byKey.set(key, profile);
  }
};

/** Page through contact-api list for one CONTACT or LEAD slice of a group. */
const fetchGroupListSlice = async (
  mode: BroadcastRecipientMode,
  groupId: string,
  isLeadList: boolean,
  byKey: Map<string, BroadcastRecipientProfile>,
) => {
  const first = await getContactList({
    page: 1,
    limit: GROUP_PAGE_LIMIT,
    groupId,
    ...(isLeadList ? { isLeadList: true } : {}),
  });
  const firstRows: ContactRow[] = first?.data?.data?.result?.rows || [];
  absorbRows(mode, firstRows, byKey);

  const totalPages = Math.max(1, Number(first?.data?.data?.result?.totalPages) || 1);
  if (totalPages <= 1 || !firstRows.length) return;

  const remaining = Array.from({ length: totalPages - 1 }, (_, i) => i + 2);
  for (let i = 0; i < remaining.length; i += GROUP_PAGE_CONCURRENCY) {
    const chunk = remaining.slice(i, i + GROUP_PAGE_CONCURRENCY);
    const pages = await Promise.all(
      chunk.map((page) =>
        getContactList({
          page,
          limit: GROUP_PAGE_LIMIT,
          groupId,
          ...(isLeadList ? { isLeadList: true } : {}),
        }),
      ),
    );
    for (const res of pages) {
      absorbRows(mode, res?.data?.data?.result?.rows || [], byKey);
    }
  }
};

/** Expand a contact-api group: CONTACT + LEAD members, paged in parallel. */
const fetchGroupProfiles = async (
  mode: BroadcastRecipientMode,
  groupId: string,
): Promise<BroadcastRecipientProfile[]> => {
  const byKey = new Map<string, BroadcastRecipientProfile>();
  await Promise.all([
    fetchGroupListSlice(mode, groupId, false, byKey),
    fetchGroupListSlice(mode, groupId, true, byKey),
  ]);
  return Array.from(byKey.values());
};

const findColumnIndex = (header: string[], candidates: string[]) =>
  header.findIndex((h) => candidates.includes(h));

const parseCsvProfiles = (mode: BroadcastRecipientMode, text: string): BroadcastRecipientProfile[] => {
  const rows = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.split(',').map((cell) => cell.trim().replace(/^"|"$/g, '')));

  if (!rows.length) return [];

  const header = rows[0].map((cell) => cell.toLowerCase());
  const emailIndex = findColumnIndex(header, EMAIL_HEADERS);
  const nameIndex = findColumnIndex(header, NAME_HEADERS);
  const firstIndex = findColumnIndex(header, FIRST_NAME_HEADERS);
  const lastIndex = findColumnIndex(header, LAST_NAME_HEADERS);
  const phoneIndex = findColumnIndex(header, PHONE_HEADERS);
  const companyIndex = findColumnIndex(header, COMPANY_HEADERS);
  const hasHeader =
    emailIndex >= 0 ||
    nameIndex >= 0 ||
    firstIndex >= 0 ||
    phoneIndex >= 0 ||
    companyIndex >= 0;
  const dataRows = hasHeader ? rows.slice(1) : rows;
  const primaryCol =
    mode === 'email'
      ? emailIndex >= 0
        ? emailIndex
        : 0
      : phoneIndex >= 0
        ? phoneIndex
        : 0;

  return dataRows
    .map((row) => {
      let first_name = firstIndex >= 0 ? (row[firstIndex] || '').trim() : '';
      let last_name = lastIndex >= 0 ? (row[lastIndex] || '').trim() : '';
      if (!first_name && nameIndex >= 0) {
        const parts = (row[nameIndex] || '').trim().split(/\s+/).filter(Boolean);
        first_name = parts[0] || '';
        last_name = parts.slice(1).join(' ');
      }
      const email =
        mode === 'email'
          ? (row[primaryCol] || '').trim().toLowerCase()
          : emailIndex >= 0
            ? (row[emailIndex] || '').trim().toLowerCase()
            : '';
      const phone =
        mode === 'phone'
          ? normalizePhone(row[primaryCol])
          : phoneIndex >= 0
            ? normalizePhone(row[phoneIndex])
            : '';
      return {
        email: email || undefined,
        phone: phone || undefined,
        first_name,
        last_name,
        company_name: companyIndex >= 0 ? (row[companyIndex] || '').trim() : '',
      };
    })
    .filter((row) => (mode === 'email' ? Boolean(row.email) : Boolean(row.phone)));
};

export type BroadcastRecipientPickerProps = {
  open: boolean;
  onClose: () => void;
  mode: BroadcastRecipientMode;
  onAdd: (profiles: BroadcastRecipientProfile[]) => void;
};

const BroadcastRecipientPicker = ({ open, onClose, mode, onAdd }: BroadcastRecipientPickerProps) => {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [tab, setTab] = useState<Tab>('contacts');
  const [search, setSearch] = useState('');
  const [selectedContactIds, setSelectedContactIds] = useState<
    Record<string, BroadcastRecipientProfile>
  >({});
  const [selectedGroupIds, setSelectedGroupIds] = useState<Record<string, true>>({});
  const [csvRows, setCsvRows] = useState<CsvRow[]>([]);
  const [csvFileName, setCsvFileName] = useState('');
  const [selectedCsvIds, setSelectedCsvIds] = useState<Record<string, BroadcastRecipientProfile>>(
    {},
  );
  const [importing, setImporting] = useState(false);
  const [adding, setAdding] = useState(false);
  const debouncedSearch = useDebounce(search, 400);

  const addressNoun = mode === 'email' ? 'email' : 'phone number';
  const addressNounPlural = mode === 'email' ? 'emails' : 'phone numbers';
  const csvNoun = mode === 'email' ? 'email addresses' : 'phone numbers';

  const { data: contactsData, isLoading: contactsLoading } = useQuery({
    queryKey: ['broadcastRecipientPickerContacts', mode, debouncedSearch],
    queryFn: () =>
      getContactList({
        page: 1,
        limit: 100,
        search: debouncedSearch || undefined,
      }),
    enabled: open && tab === 'contacts',
  });
  const contacts: ContactRow[] = contactsData?.data?.data?.result?.rows || [];

  const { data: groupsData, isLoading: groupsLoading } = useQuery({
    queryKey: ['broadcastRecipientPickerGroups'],
    queryFn: () => getGroupList({ page: 1, limit: 1000 }),
    enabled: open && tab === 'groups',
  });
  const groups: GroupRow[] = groupsData?.data?.data?.result?.rows || [];

  const filteredGroups = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) => (g.groupName || g.name || '').toLowerCase().includes(q));
  }, [groups, debouncedSearch]);

  const filteredCsv = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return csvRows;
    return csvRows.filter((r) => {
      const name = `${r.first_name || ''} ${r.last_name || ''}`.toLowerCase();
      const company = (r.company_name || '').toLowerCase();
      const email = (r.email || '').toLowerCase();
      const phone = (r.phone || '').toLowerCase();
      return name.includes(q) || company.includes(q) || email.includes(q) || phone.includes(q);
    });
  }, [csvRows, search]);

  const selectedContactCount = Object.keys(selectedContactIds).length;
  const selectedGroupCount = Object.keys(selectedGroupIds).length;
  const selectedCsvCount = Object.keys(selectedCsvIds).length;
  const selectedCount = selectedContactCount + selectedGroupCount + selectedCsvCount;

  const toggleContact = (row: ContactRow) => {
    const id = row._id;
    const profile = profileFromContact(mode, row);
    if (!id || !profile) return;
    setSelectedContactIds((prev) => {
      const next = { ...prev };
      if (next[id]) delete next[id];
      else next[id] = profile;
      return next;
    });
  };

  const toggleGroup = (groupId: string) => {
    setSelectedGroupIds((prev) => {
      const next = { ...prev };
      if (next[groupId]) delete next[groupId];
      else next[groupId] = true;
      return next;
    });
  };

  const toggleCsv = (row: CsvRow) => {
    setSelectedCsvIds((prev) => {
      const next = { ...prev };
      if (next[row.id]) delete next[row.id];
      else {
        const { id: _id, ...profile } = row;
        next[row.id] = profile;
      }
      return next;
    });
  };

  const resetSelection = () => {
    setSelectedContactIds({});
    setSelectedGroupIds({});
    setSelectedCsvIds({});
    setCsvRows([]);
    setCsvFileName('');
    setSearch('');
    setTab('contacts');
  };

  const handleClose = () => {
    resetSelection();
    onClose();
  };

  const goToContactGroups = () => {
    handleClose();
    navigate('/contact', { state: { defaultTab: CONTACT_TABS_CONST.CONTACT_GROUP_LIST } });
  };

  const onCsvFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      handleAlert({ text: 'Only CSV files are supported for recipient import.', type: 'error' });
      return;
    }
    if (file.size > MAX_CSV_BYTES) {
      handleAlert({ text: 'CSV file is too large (max 8 MB).', type: 'error' });
      return;
    }

    setImporting(true);
    try {
      const text = await file.text();
      const rows = parseCsvProfiles(mode, text);
      if (!rows.length) {
        handleAlert({ text: `No ${csvNoun} were found in the CSV file.`, type: 'error' });
        return;
      }

      const valid =
        mode === 'email' ? rows.filter((r) => r.email && EMAIL_REGEX.test(r.email)) : rows.filter((r) => r.phone);
      const invalidCount = rows.length - valid.length;
      if (!valid.length) {
        handleAlert({ text: `No valid ${csvNoun} were found in the CSV file.`, type: 'error' });
        return;
      }

      const imported: CsvRow[] = valid.map((r, i) => ({
        id: `csv_${i}_${profileKey(mode, r) || i}`,
        ...r,
      }));
      const byKey = new Map<string, CsvRow>();
      imported.forEach((r) => {
        const key = profileKey(mode, r);
        if (key && !byKey.has(key)) byKey.set(key, r);
      });
      const unique = Array.from(byKey.values());

      setCsvRows(unique);
      setCsvFileName(file.name);
      setSelectedCsvIds(
        Object.fromEntries(
          unique.map((r) => {
            const { id: _id, ...profile } = r;
            return [r.id, profile];
          }),
        ),
      );
      setTab('import');
      handleAlert({
        text: invalidCount
          ? `Loaded ${unique.length} ${unique.length === 1 ? addressNoun : addressNounPlural} from ${file.name}. Skipped ${invalidCount} invalid.`
          : `Loaded ${unique.length} ${unique.length === 1 ? addressNoun : addressNounPlural} from ${file.name}.`,
        type: 'success',
      });
    } finally {
      setImporting(false);
    }
  };

  const handleAdd = async () => {
    if (!selectedCount || adding) return;
    setAdding(true);
    try {
      const byKey = new Map<string, BroadcastRecipientProfile>();

      const absorb = (p: BroadcastRecipientProfile) => {
        const key = profileKey(mode, p);
        if (key && !byKey.has(key)) byKey.set(key, p);
      };

      Object.values(selectedContactIds).forEach(absorb);
      Object.values(selectedCsvIds).forEach(absorb);

      const groupIds = Object.keys(selectedGroupIds);
      if (groupIds.length) {
        const fromGroups = await Promise.all(groupIds.map((groupId) => fetchGroupProfiles(mode, groupId)));
        fromGroups.flat().forEach(absorb);
      }

      const list = Array.from(byKey.values());
      if (!list.length) {
        handleAlert({
          text: `No ${csvNoun} found on the selected contacts, lists, or import.`,
          type: 'error',
        });
        return;
      }

      onAdd(list);
      handleClose();
    } catch (error: any) {
      handleAlert({
        text: error?.response?.data?.error?.message || error?.message || 'Failed to add recipients',
        type: 'error',
      });
    } finally {
      setAdding(false);
    }
  };

  const loading =
    tab === 'contacts' ? contactsLoading : tab === 'groups' ? groupsLoading : importing;

  const csvDisplayName = (row: CsvRow) =>
    `${row.first_name || ''} ${row.last_name || ''}`.trim() ||
    row.company_name ||
    (mode === 'email' ? row.email : row.phone) ||
    '';

  const contactSubtitle = (row: ContactRow) => {
    if (mode === 'email') {
      const email = contactEmail(row);
      return email || 'No email address';
    }
    const phone = contactPhone(row);
    return phone || 'No phone number';
  };

  const contactSelectable = (row: ContactRow) => Boolean(profileFromContact(mode, row));

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) handleClose();
      }}
    >
      <DialogContent className="sm:max-w-lg flex flex-col gap-0 p-0 max-h-[85vh]">
        <DialogHeader className="px-5 py-4 border-b border-gray-200 dark:border-border">
          <div className="flex items-start justify-between gap-3 pr-6">
            <div>
              <DialogTitle>Add recipients</DialogTitle>
              <DialogDescription className="mt-1">
                Pick people or lists, or import a CSV of {csvNoun}.
              </DialogDescription>
            </div>
            {tab !== 'import' && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0"
                onClick={() => {
                  if (tab === 'groups') {
                    goToContactGroups();
                    return;
                  }
                  handleClose();
                  navigate('/contact');
                }}
              >
                {tab === 'groups' ? 'Add group' : 'New contact'}
              </Button>
            )}
          </div>
        </DialogHeader>

        <div className="flex border-b border-gray-200 dark:border-border px-2">
          {(
            [
              { key: 'contacts' as const, label: 'Contacts', icon: 'PersonSupport' as const },
              { key: 'groups' as const, label: 'Groups', icon: 'UsersGroup' as const },
              { key: 'import' as const, label: 'Import', icon: 'UploadIcon' as const },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setTab(t.key);
                setSearch('');
              }}
              className={cn(
                'flex items-center gap-1.5 px-3 py-2.5 text-sm border-b-2 -mb-px transition-colors',
                tab === t.key
                  ? 'border-primary text-primary font-medium'
                  : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-foreground',
              )}
            >
              <Icon name={t.icon} className="w-4 h-4" />
              {t.label}
            </button>
          ))}
        </div>

        {tab !== 'import' || csvRows.length > 0 ? (
          <div className="px-4 py-3 border-b border-gray-100 dark:border-border">
            <Input
              type="search"
              placeholder={
                tab === 'contacts'
                  ? 'Search contacts'
                  : tab === 'groups'
                    ? 'Search lists'
                    : 'Search imported…'
              }
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        ) : null}

        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            void onCsvFile(file);
          }}
        />

        <div className="flex-1 min-h-0 overflow-y-auto max-h-72 divide-y divide-gray-100 dark:divide-border">
          {loading ? (
            <div className="flex flex-col items-center gap-2 p-6 text-center text-sm text-muted-foreground">
              <Loader variant="blue" size="md" />
              <span>{importing ? 'Importing CSV…' : 'Loading…'}</span>
            </div>
          ) : tab === 'contacts' ? (
            !contacts.length ? (
              <p className="text-sm text-muted-foreground p-6 text-center">No contacts found.</p>
            ) : (
              contacts.map((row) => {
                const id = row._id || '';
                const selectable = contactSelectable(row);
                const checked = Boolean(id && selectedContactIds[id]);
                return (
                  <label
                    key={id || contactSubtitle(row)}
                    className={cn(
                      'flex items-center gap-3 px-4 py-2.5',
                      selectable
                        ? 'cursor-pointer hover:bg-gray-50 dark:hover:bg-muted/50'
                        : 'opacity-45',
                    )}
                  >
                    <input
                      type="checkbox"
                      disabled={!selectable}
                      checked={checked}
                      onChange={() => toggleContact(row)}
                      className="accent-[var(--primary)]"
                    />
                    <div className="min-w-0 flex flex-col">
                      <span className="text-sm font-medium truncate">{contactName(row)}</span>
                      <span className="text-xs text-muted-foreground truncate font-mono">
                        {contactSubtitle(row)}
                      </span>
                    </div>
                  </label>
                );
              })
            )
          ) : tab === 'groups' ? (
            !filteredGroups.length ? (
              <div className="p-6 text-center flex flex-col gap-2 items-center">
                <p className="text-sm text-muted-foreground">No contact lists yet.</p>
                <Button type="button" variant="outline" size="sm" onClick={goToContactGroups}>
                  Add group
                </Button>
              </div>
            ) : (
              filteredGroups.map((group) => {
                const id = group._id;
                const count = group.contactCount ?? group.count ?? 0;
                const checked = Boolean(selectedGroupIds[id]);
                return (
                  <label
                    key={id}
                    className="flex items-center gap-3 px-4 py-2.5 cursor-pointer hover:bg-gray-50 dark:hover:bg-muted/50"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleGroup(id)}
                      className="accent-[var(--primary)]"
                    />
                    <Icon name="UsersGroup" className="w-4 h-4 shrink-0 text-gray-400" />
                    <div className="min-w-0 flex-1 flex flex-col">
                      <span className="text-sm font-medium truncate">
                        {group.groupName || group.name || 'Untitled list'}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {count.toLocaleString()} contact{count === 1 ? '' : 's'}
                      </span>
                    </div>
                  </label>
                );
              })
            )
          ) : !csvRows.length ? (
            <div className="p-8 text-center flex flex-col gap-3 items-center">
              <Icon name="UploadIcon" className="w-8 h-8 text-gray-300" />
              <p className="text-sm text-muted-foreground max-w-xs">
                {mode === 'email'
                  ? 'Upload a CSV with email (optional name, phone, company columns). Recipients are added to this send only.'
                  : 'Upload a CSV with phone (optional name, email, company columns). Recipients are added to this send only.'}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={importing}
                onClick={() => fileInputRef.current?.click()}
              >
                Upload CSV
              </Button>
            </div>
          ) : (
            <>
              <div className="px-4 py-2 flex items-center justify-between gap-2 bg-gray-50/80 dark:bg-muted/30 sticky top-0">
                <span className="text-xs text-muted-foreground truncate">{csvFileName}</span>
                <button
                  type="button"
                  className="text-xs text-primary hover:underline shrink-0"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Replace
                </button>
              </div>
              {filteredCsv.map((row) => {
                const checked = Boolean(selectedCsvIds[row.id]);
                return (
                  <label
                    key={row.id}
                    className="flex items-center gap-3 px-4 py-2.5 cursor-pointer hover:bg-gray-50 dark:hover:bg-muted/50"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCsv(row)}
                      className="accent-[var(--primary)]"
                    />
                    <div className="min-w-0 flex flex-col">
                      <span className="text-sm font-medium truncate">{csvDisplayName(row)}</span>
                      <span className="text-xs text-muted-foreground truncate font-mono">
                        {mode === 'email' ? row.email : row.phone}
                      </span>
                    </div>
                  </label>
                );
              })}
            </>
          )}
        </div>

        <DialogFooter className="flex-row justify-between items-center px-5 py-4 border-t border-gray-200 dark:border-border">
          <span className="text-xs text-muted-foreground">
            {selectedCount} selected
            {selectedGroupCount > 0
              ? ` · lists expand to ${mode === 'email' ? 'emails' : 'phone numbers'} on add`
              : ''}
          </span>
          <div className="flex gap-2">
            <Button type="button" variant="transparent" onClick={handleClose} disabled={adding}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={!selectedCount || adding}
              onClick={handleAdd}
            >
              {adding ? 'Adding…' : 'Add'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default BroadcastRecipientPicker;
