import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pencil, Trash2 } from 'lucide-react';

import TableManager from '@/components/custom/table-manager';
import SideDrawer from '@/components/custom/side-drawer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { handleAlert } from '@/lib/utils';
import {
  createSmsTemplate,
  deleteSmsTemplate,
  getSmsTemplateList,
  updateSmsTemplate,
} from '@/services/api';

/* A stored sentence an agent can drop into a text. Nobody approves these - no
   carrier reviews SMS wording in advance - so a template is usable the moment it
   is saved. That is the whole difference from a WhatsApp template. */

const MAX_BODY = 1600; // ten segments; past this the carrier splits it anyway
const EMPTY_FORM = { id: '', name: '', body: '' };
type FormState = typeof EMPTY_FORM;

/* A plain GSM text is 160 characters, then 153 per part once it splits. Anything
   outside the GSM alphabet drops that to 70 and 67. Agents care because each
   part is billed. */
const GSM = /^[A-Za-z0-9 \r\n@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà^{}[\]~|€\\]*$/;
const segmentsFor = (body: string) => {
  const len = body.length;
  if (!len) return { parts: 0, unicode: false, limit: 160 };
  const unicode = !GSM.test(body);
  const single = unicode ? 70 : 160;
  const multi = unicode ? 67 : 153;
  const parts = len <= single ? 1 : Math.ceil(len / multi);
  return { parts, unicode, limit: single };
};

const variablesIn = (body: string): string[] => {
  const found = String(body || '').match(/\{\{\s*[A-Za-z0-9_]+\s*\}\}/g) || [];
  return Array.from(new Set(found.map((v) => v.replace(/[{}\s]/g, ''))));
};

const SmsTemplates = () => {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [confirmDelete, setConfirmDelete] = useState<any>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['getSmsTemplateList'] });
  const onError = (fallback: string) => (error: any) =>
    handleAlert({
      text: error?.response?.data?.error?.message || error?.response?.data?.message || fallback,
      type: 'error',
    });

  const { mutate: saveTemplate, isPending: isSaving } = useMutation({
    mutationFn: (payload: any) =>
      payload.id ? updateSmsTemplate(payload) : createSmsTemplate(payload),
    onSuccess: (_res, payload: any) => {
      handleAlert({ text: payload.id ? 'Template updated.' : 'Template saved.', type: 'success' });
      setDrawerOpen(false);
      refresh();
    },
    onError: onError('Could not save the template'),
  });

  const { mutate: removeTemplate, isPending: isDeleting } = useMutation({
    mutationFn: deleteSmsTemplate,
    onSuccess: () => {
      handleAlert({ text: 'Template deleted.', type: 'success' });
      setConfirmDelete(null);
      refresh();
    },
    onError: onError('Could not delete the template'),
  });

  const openNew = () => {
    setForm(EMPTY_FORM);
    setDrawerOpen(true);
  };

  const openEdit = (row: any) => {
    setForm({ id: row?._id || '', name: row?.name || '', body: row?.body || '' });
    setDrawerOpen(true);
  };

  const formError = useMemo(() => {
    if (!/^[A-Za-z0-9 _-]{1,64}$/.test(form.name.trim()))
      return 'The name may use letters, numbers, spaces, hyphens and underscores, up to 64 characters.';
    if (!form.body.trim()) return 'The message cannot be empty.';
    if (form.body.length > MAX_BODY) return `The message cannot be longer than ${MAX_BODY} characters.`;
    return '';
  }, [form]);

  const counter = segmentsFor(form.body);
  const formVariables = variablesIn(form.body);

  const columns = [
    {
      header: 'Name',
      accessorKey: 'name',
      cell: ({ row }: any) => (
        <span className="font-medium text-gray-900">{row?.original?.name || '-'}</span>
      ),
    },
    {
      header: 'Message',
      accessorKey: 'body',
      cell: ({ row }: any) => {
        const body = String(row?.original?.body || '');
        return <span className="text-gray-600">{body.slice(0, 80) || '-'}</span>;
      },
    },
    {
      header: 'Fill in',
      accessorKey: 'variables',
      cell: ({ row }: any) => {
        const vars: string[] = row?.original?.variables || [];
        if (!vars.length) return <span className="text-gray-400">nothing</span>;
        return (
          <div className="flex flex-wrap gap-1">
            {vars.map((v) => (
              <span key={v} className="rounded bg-gray-100 px-1.5 py-0.5 text-xs text-gray-700">
                {v}
              </span>
            ))}
          </div>
        );
      },
    },
    {
      header: 'Parts',
      accessorKey: 'parts',
      cell: ({ row }: any) => {
        const { parts, unicode } = segmentsFor(String(row?.original?.body || ''));
        return (
          <span className="text-gray-600" title={unicode ? 'Contains characters that shorten each part' : ''}>
            {parts}
            {unicode ? ' ●' : ''}
          </span>
        );
      },
    },
    {
      header: 'Actions',
      accessorKey: 'actions',
      cell: ({ row }: any) => (
        <div className="flex items-center gap-1">
          <Button variant="transparent" size="sm" title="Edit" onClick={() => openEdit(row?.original)}>
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            variant="transparent"
            size="sm"
            title="Delete"
            onClick={() => setConfirmDelete(row?.original)}
          >
            <Trash2 className="h-4 w-4 text-red-600" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="flex w-full flex-col gap-2 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">SMS Templates</h2>
          <p className="text-sm text-gray-600">
            Sentences your team sends often, written once so nobody retypes them differently.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Input
            placeholder="Search templates…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-56"
          />
          <Button type="button" onClick={openNew}>
            New template
          </Button>
        </div>
      </div>

      <TableManager
        {...{
          columns,
          search,
          fetcherKey: 'getSmsTemplateList',
          fetcherFn: getSmsTemplateList,
          emptyTablePlaceholder: 'No templates yet',
          descriptionEmptyTable:
            'Save the messages you send again and again — an appointment reminder, a delivery update — and anyone on the team can send the same wording without retyping it.',
        }}
      />

      {drawerOpen ? (
        <SideDrawer
          width="min(640px, 92vw)"
          title={form.id ? 'Edit template' : 'New template'}
          isOpen={drawerOpen}
          isTab={false}
          handleClose={() => setDrawerOpen(false)}
          content={
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label>Name</Label>
                <Input
                  value={form.name}
                  placeholder="Delivery update"
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
                <span className="text-xs text-gray-500">
                  Only your team sees this. It has to be different from your other templates.
                </span>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label>Message</Label>
                <textarea
                  className="mcm-field"
                  rows={6}
                  value={form.body}
                  placeholder={'Hi {{first_name}}, your order {{order_id}} is out for delivery.'}
                  onChange={(e) => setForm({ ...form, body: e.target.value })}
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-gray-500">
                    Use {'{{name}}'} for anything that changes per message.
                  </span>
                  {/* Each part is billed separately, so the count is the number
                      that actually costs money, not the character count. */}
                  <span className={counter.parts > 1 ? 'text-amber-700' : 'text-gray-500'}>
                    {form.body.length} characters · {counter.parts} part
                    {counter.parts === 1 ? '' : 's'}
                    {counter.unicode ? ' · special characters shorten each part' : ''}
                  </span>
                </div>
              </div>

              {formVariables.length ? (
                <div className="flex flex-col gap-1.5">
                  <Label>Whoever sends this will be asked for</Label>
                  <div className="flex flex-wrap gap-1">
                    {formVariables.map((v) => (
                      <span key={v} className="rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-700">
                        {v}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              {formError ? <p className="text-sm text-red-600">{formError}</p> : null}

              <div className="flex justify-end gap-2">
                <Button type="button" variant="transparent" onClick={() => setDrawerOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={isSaving || Boolean(formError)}
                  className="min-w-32"
                  onClick={() =>
                    saveTemplate(
                      form.id
                        ? { id: form.id, name: form.name.trim(), body: form.body.trim() }
                        : { name: form.name.trim(), body: form.body.trim() },
                    )
                  }
                >
                  {form.id ? 'Save changes' : 'Save template'}
                </Button>
              </div>
            </div>
          }
        />
      ) : null}

      <Dialog open={Boolean(confirmDelete)} onOpenChange={(open) => !open && setConfirmDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this template?</DialogTitle>
            <DialogDescription>
              "{confirmDelete?.name}" will be gone for everyone on the team. Messages already sent
              with it are not affected.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="transparent" onClick={() => setConfirmDelete(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={isDeleting}
              onClick={() => confirmDelete?._id && removeTemplate({ id: confirmDelete._id })}
            >
              Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default SmsTemplates;
