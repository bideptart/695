import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Send, Trash2, Pencil } from 'lucide-react';

import TableManager from '@/components/custom/table-manager';
import SideDrawer from '@/components/custom/side-drawer';
import Loader from '@/components/custom/loader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import CustomSelect from '@/components/custom/custom-select';
import type { ISELECTVALUE } from '@/interfaces/api-interfaces';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { handleAlert } from '@/lib/utils';
import {
  createWhatsappTemplate,
  deleteWhatsappTemplate,
  getWhatsappNumbers,
  getWhatsappTemplateList,
  submitWhatsappTemplate,
  syncWhatsappTemplates,
  updateWhatsappTemplate,
} from '@/services/api';

/* Meta owns the verdict on a WhatsApp template: you write it, submit it, and wait
   for them to approve or reject it. Nothing here can send a message - this screen
   only gets a template into a state where the messenger is allowed to use it. */

const CATEGORIES = [
  { value: 'marketing', label: 'Marketing' },
  { value: 'utility', label: 'Utility' },
  { value: 'authentication', label: 'Authentication' },
];

const LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'en_US', label: 'English (US)' },
  { value: 'en_GB', label: 'English (UK)' },
  { value: 'hi', label: 'Hindi' },
  { value: 'es', label: 'Spanish' },
  { value: 'pt_BR', label: 'Portuguese (Brazil)' },
  { value: 'ar', label: 'Arabic' },
];

/* Meta's own states, plus DRAFT for one we have not sent them yet. */
const STATUS_STYLE: Record<string, string> = {
  DRAFT: 'bg-gray-100 text-gray-700',
  PENDING: 'bg-amber-100 text-amber-800',
  APPROVED: 'bg-green-100 text-green-800',
  REJECTED: 'bg-red-100 text-red-800',
  PAUSED: 'bg-amber-100 text-amber-800',
  DISABLED: 'bg-red-100 text-red-800',
};

const EMPTY_FORM = {
  uuid: '',
  omni_channel_uuid: '',
  name: '',
  language: 'en',
  category: 'marketing',
  body: '',
  header: '',
  footer: '',
};

type FormState = typeof EMPTY_FORM;

/* The API takes Meta's `components` array. A body is required; header and footer
   are optional, and are left out entirely rather than sent empty. */
const toComponents = (form: FormState) => {
  const components: Record<string, unknown>[] = [];
  if (form.header.trim()) {
    components.push({ type: 'HEADER', format: 'TEXT', text: form.header.trim() });
  }
  components.push({ type: 'BODY', text: form.body.trim() });
  if (form.footer.trim()) {
    components.push({ type: 'FOOTER', text: form.footer.trim() });
  }
  return components;
};

const fromComponents = (components: any): Partial<FormState> => {
  const list = Array.isArray(components) ? components : [];
  const find = (type: string) =>
    list.find((c: any) => String(c?.type || '').toUpperCase() === type)?.text || '';
  return { header: find('HEADER'), body: find('BODY'), footer: find('FOOTER') };
};

const WhatsappTemplates = () => {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [confirm, setConfirm] = useState<{ kind: 'submit' | 'delete'; row: any } | null>(null);

  const { data: numbers = [], isLoading: numbersLoading } = useQuery({
    queryKey: ['getWhatsappNumbers'],
    queryFn: () => getWhatsappNumbers(),
    select: (res: any) => res?.data?.data || [],
  });

  const numberOptions: ISELECTVALUE[] = useMemo(
    () =>
      (numbers || []).map((n: any) => ({
        label: n.display_phone_number || n.phone_number || n.uuid,
        value: n.uuid,
      })),
    [numbers],
  );

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['getWhatsappTemplateList'] });

  const onError = (fallback: string) => (error: any) =>
    handleAlert({ text: error?.response?.data?.message || fallback, type: 'error' });

  const { mutate: saveTemplate, isPending: isSaving } = useMutation({
    mutationFn: (payload: any) =>
      payload.uuid ? updateWhatsappTemplate(payload) : createWhatsappTemplate(payload),
    onSuccess: (_res, payload: any) => {
      handleAlert({ text: payload.uuid ? 'Template updated.' : 'Template saved as a draft.', type: 'success' });
      setDrawerOpen(false);
      refresh();
    },
    onError: onError('Could not save the template'),
  });

  const { mutate: submitTemplate, isPending: isSubmitting } = useMutation({
    mutationFn: submitWhatsappTemplate,
    onSuccess: () => {
      handleAlert({ text: 'Sent to Meta. They decide whether to approve it.', type: 'success' });
      setConfirm(null);
      refresh();
    },
    onError: onError('Could not submit the template'),
  });

  const { mutate: removeTemplate, isPending: isDeleting } = useMutation({
    mutationFn: deleteWhatsappTemplate,
    onSuccess: () => {
      handleAlert({ text: 'Template deleted.', type: 'success' });
      setConfirm(null);
      refresh();
    },
    onError: onError('Could not delete the template'),
  });

  const { mutate: syncTemplates, isPending: isSyncing } = useMutation({
    mutationFn: syncWhatsappTemplates,
    onSuccess: () => {
      handleAlert({ text: 'Statuses refreshed from Meta.', type: 'success' });
      refresh();
    },
    onError: onError('Could not reach Meta to refresh statuses'),
  });

  const openNew = () => {
    setForm({ ...EMPTY_FORM, omni_channel_uuid: numbers?.[0]?.uuid || '' });
    setDrawerOpen(true);
  };

  const openEdit = (row: any) => {
    setForm({
      ...EMPTY_FORM,
      uuid: row?.uuid || '',
      omni_channel_uuid: row?.omni_channel_uuid || '',
      name: row?.name || '',
      language: row?.language || 'en',
      category: row?.category || 'marketing',
      ...fromComponents(row?.components),
    });
    setDrawerOpen(true);
  };

  const formError = useMemo(() => {
    if (!form.omni_channel_uuid) return 'Choose the WhatsApp number this template belongs to.';
    if (!/^[a-z0-9_]{1,100}$/.test(form.name))
      return 'The name may use only lowercase letters, numbers and underscores.';
    if (!form.body.trim()) return 'The message body cannot be empty.';
    return '';
  }, [form]);

  const onSave = () => {
    if (formError) {
      handleAlert({ text: formError, type: 'error' });
      return;
    }
    const payload: any = {
      omni_channel_uuid: form.omni_channel_uuid,
      name: form.name.trim(),
      language: form.language,
      category: form.category,
      components: toComponents(form),
    };
    if (form.uuid) payload.uuid = form.uuid;
    saveTemplate(payload);
  };

  const columns = [
    {
      header: 'Name',
      accessorKey: 'name',
      cell: ({ row }: any) => (
        <span className="font-medium text-gray-900">{row?.original?.name || '-'}</span>
      ),
    },
    {
      header: 'Category',
      accessorKey: 'category',
      cell: ({ row }: any) => {
        const value = String(row?.original?.category || '');
        return value ? value.charAt(0).toUpperCase() + value.slice(1) : '-';
      },
    },
    { header: 'Language', accessorKey: 'language' },
    {
      header: 'Status',
      accessorKey: 'status',
      cell: ({ row }: any) => {
        const status = String(row?.original?.status || 'DRAFT').toUpperCase();
        const reason = row?.original?.rejection_reason;
        return (
          <div className="flex flex-col gap-0.5">
            <span
              className={`inline-flex w-fit rounded-full px-2 py-0.5 text-xs font-medium ${
                STATUS_STYLE[status] || STATUS_STYLE.DRAFT
              }`}
            >
              {status}
            </span>
            {status === 'REJECTED' && reason ? (
              <span className="text-xs text-red-700" title={reason}>
                {String(reason).slice(0, 60)}
              </span>
            ) : null}
          </div>
        );
      },
    },
    {
      header: 'Message',
      accessorKey: 'components',
      cell: ({ row }: any) => {
        const body = fromComponents(row?.original?.components).body || '';
        return <span className="text-gray-600">{body.slice(0, 70) || '-'}</span>;
      },
    },
    {
      header: 'Actions',
      accessorKey: 'actions',
      cell: ({ row }: any) => {
        const data = row?.original || {};
        const status = String(data?.status || 'DRAFT').toUpperCase();
        /* Meta will not take an edit to something already with them, so the
           controller refuses it too; the button is hidden rather than failing. */
        const editable = status === 'DRAFT' || status === 'REJECTED';
        return (
          <div className="flex items-center gap-1">
            {editable ? (
              <Button variant="transparent" size="sm" title="Edit" onClick={() => openEdit(data)}>
                <Pencil className="h-4 w-4" />
              </Button>
            ) : null}
            {editable ? (
              <Button
                variant="transparent"
                size="sm"
                title="Submit to Meta"
                onClick={() => setConfirm({ kind: 'submit', row: data })}
              >
                <Send className="h-4 w-4" />
              </Button>
            ) : null}
            <Button
              variant="transparent"
              size="sm"
              title="Delete"
              onClick={() => setConfirm({ kind: 'delete', row: data })}
            >
              <Trash2 className="h-4 w-4 text-red-600" />
            </Button>
          </div>
        );
      },
    },
  ];

  if (numbersLoading) return <Loader />;

  /* Without a connected number there is nothing to attach a template to, and the
     API would refuse every save. Say so plainly instead of showing an empty table. */
  if (!numbers.length) {
    return (
      <div className="p-6">
        <h2 className="text-lg font-semibold text-gray-900">WhatsApp Templates</h2>
        <p className="mt-2 max-w-xl text-sm text-gray-600">
          No WhatsApp number is connected yet. Connect one under Social Media Channels first —
          a template belongs to a specific number, and Meta approves it against that number.
        </p>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col gap-2 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">WhatsApp Templates</h2>
          <p className="text-sm text-gray-600">
            Write a template, send it to Meta, and use it once they approve it.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Input
            placeholder="Search templates…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-56"
          />
          <Button
            type="button"
            variant="outline"
            disabled={isSyncing}
            onClick={() => syncTemplates({ omni_channel_uuid: numbers?.[0]?.uuid })}
          >
            <RefreshCw className={`mr-1 h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
            Refresh from Meta
          </Button>
          <Button type="button" onClick={openNew}>
            New template
          </Button>
        </div>
      </div>

      <TableManager
        {...{
          columns,
          search,
          fetcherKey: 'getWhatsappTemplateList',
          fetcherFn: getWhatsappTemplateList,
          emptyTablePlaceholder: 'No templates yet',
          descriptionEmptyTable:
            'A template is a message Meta has approved in advance. You need one before you can start a WhatsApp conversation with someone who has not messaged you first.',
        }}
      />

      {drawerOpen ? (
        <SideDrawer
          width="min(720px, 92vw)"
          title={form.uuid ? 'Edit template' : 'New template'}
          isOpen={drawerOpen}
          isTab={false}
          handleClose={() => setDrawerOpen(false)}
          content={
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <CustomSelect
                  label="WhatsApp number"
                  options={numberOptions}
                  value={numberOptions.find((o: ISELECTVALUE) => o.value === form.omni_channel_uuid) || null}
                  handleChange={(e: ISELECTVALUE | null) =>
                    setForm({ ...form, omni_channel_uuid: e ? String(e.value) : '' })
                  }
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label>Name</Label>
                <Input
                  value={form.name}
                  disabled={Boolean(form.uuid)}
                  placeholder="order_confirmation"
                  onChange={(e) => setForm({ ...form, name: e.target.value.toLowerCase() })}
                />
                <span className="text-xs text-gray-500">
                  Lowercase letters, numbers and underscores only. Meta will not let you rename it
                  later.
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                <CustomSelect
                  label="Category"
                  options={CATEGORIES}
                  value={CATEGORIES.find((o: ISELECTVALUE) => o.value === form.category) || null}
                  handleChange={(e: ISELECTVALUE | null) =>
                    setForm({ ...form, category: e ? String(e.value) : '' })
                  }
                />
                </div>
                <div className="flex flex-col gap-1.5">
                <CustomSelect
                  label="Language"
                  options={LANGUAGES}
                  value={LANGUAGES.find((o: ISELECTVALUE) => o.value === form.language) || null}
                  handleChange={(e: ISELECTVALUE | null) =>
                    setForm({ ...form, language: e ? String(e.value) : '' })
                  }
                />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label>Header (optional)</Label>
                <Input
                  value={form.header}
                  placeholder="Your order is on its way"
                  onChange={(e) => setForm({ ...form, header: e.target.value })}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label>Message</Label>
                <textarea
                  className="mcm-field"
                  rows={6}
                  value={form.body}
                  placeholder={'Hello {{1}}, your order {{2}} has shipped.'}
                  onChange={(e) => setForm({ ...form, body: e.target.value })}
                />
                <span className="text-xs text-gray-500">
                  Use {'{{1}}'}, {'{{2}}'} for the parts that change per message.
                </span>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label>Footer (optional)</Label>
                <Input
                  value={form.footer}
                  placeholder="Reply STOP to unsubscribe"
                  onChange={(e) => setForm({ ...form, footer: e.target.value })}
                />
              </div>

              {formError ? <p className="text-sm text-red-600">{formError}</p> : null}

              <div className="flex justify-end gap-2">
                <Button type="button" variant="transparent" onClick={() => setDrawerOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={isSaving || Boolean(formError)}
                  className="min-w-32"
                  onClick={onSave}
                >
                  {form.uuid ? 'Save changes' : 'Save as draft'}
                </Button>
              </div>
            </div>
          }
        />
      ) : null}

      <Dialog open={Boolean(confirm)} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {confirm?.kind === 'submit' ? 'Send this to Meta?' : 'Delete this template?'}
            </DialogTitle>
            <DialogDescription>
              {confirm?.kind === 'submit'
                ? 'Meta reviews it and decides whether to approve it. You cannot edit it while they hold it, and the name can never change.'
                : 'This removes it from your account. If Meta already approved it, it stays approved on their side until you delete it there too.'}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="transparent" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={isSubmitting || isDeleting}
              onClick={() => {
                if (!confirm?.row?.uuid) return;
                if (confirm.kind === 'submit') submitTemplate({ uuid: confirm.row.uuid });
                else removeTemplate({ uuid: confirm.row.uuid });
              }}
            >
              {confirm?.kind === 'submit' ? 'Send to Meta' : 'Delete'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default WhatsappTemplates;
