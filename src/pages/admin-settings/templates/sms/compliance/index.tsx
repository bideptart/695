import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { Icon } from '@/assets/icons/icon';
import { Button } from '@/components/ui/button';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { cn, handleAlert } from '@/lib/utils';
import {
  createDltEntity,
  createSenderId,
  fetchDltEntities,
  fetchSenderIds,
} from '@/mock/broadcasting/sms-api';
import { DLT_OPERATORS, type DltEntity, type SmsSenderId } from '@/mock/broadcasting/sms';

import RegistrationList, { type RegistrationColumn } from './registration-list';

type Tab = 'entities' | 'senders';
/** 'list' is the default; the other two are the wizard for each record type. */
type View = 'list' | 'entity' | 'sender';

type SenderDraft = {
  senderId: string;
  entity: string;
  headerId: string;
  peId: string;
  operator: string;
  selectedEntityId: string;
};

const EMPTY_SENDER: SenderDraft = {
  senderId: '',
  entity: '',
  headerId: '',
  peId: '',
  operator: '',
  selectedEntityId: '',
};

const MAX_FILES = 3;
const MAX_FILE_SIZE = 8 * 1024 * 1024;

const STEPS = [
  {
    n: 1,
    title: 'Register details',
    desc: 'Enter the registration details and upload your approved document.',
  },
  { n: 2, title: 'Verify status', desc: 'Track the approval status returned by the operators.' },
];

const Stepper = ({ active }: { active: number }) => (
  <ol className="flex flex-col">
    {STEPS.map((step, index) => (
      <li key={step.n} className="relative flex gap-3.5 pb-9 last:pb-0">
        {index < STEPS.length - 1 && (
          <span className="absolute bottom-0 left-4 top-9 w-px bg-gray-200 dark:bg-border" />
        )}
        <span
          className={cn(
            'relative z-10 grid size-8 shrink-0 place-items-center rounded-full bg-gray-100 text-[13px] font-semibold ring-1 dark:bg-muted',
            active === step.n
              ? 'text-primary ring-primary'
              : 'text-gray-400 ring-gray-200 dark:ring-border',
          )}
        >
          {step.n}
        </span>
        <div className="pt-0.5">
          <div className={cn('text-sm font-semibold', active === step.n && 'text-primary')}>
            {step.title}
          </div>
          <p className="mt-1 max-w-60 text-[13px] leading-snug text-gray-600 dark:text-muted-foreground">
            {step.desc}
          </p>
        </div>
      </li>
    ))}
  </ol>
);

const labelClass = 'text-[13px] font-medium';
const fieldClass =
  'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none transition-colors focus:border-primary dark:border-border dark:bg-card';

const SmsCompliance = ({ tab }: { tab: Tab }) => {
  const navigate = useNavigate();
  const [view, setView] = useState<View>('list');
  const [step, setStep] = useState(1);

  const [entities, setEntities] = useState<DltEntity[]>([]);
  const [senders, setSenders] = useState<SmsSenderId[]>([]);
  const [loading, setLoading] = useState(true);

  const [entityForm, setEntityForm] = useState({ entityName: '', entityId: '' });
  const [senderForm, setSenderForm] = useState<SenderDraft>(EMPTY_SENDER);
  const [files, setFiles] = useState<File[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const { socketEventsManager } = useSocketEvents();

  useEffect(() => {
    let live = true;
    Promise.all([fetchDltEntities(), fetchSenderIds()])
      .then(([e, s]) => {
        if (!live) return;
        setEntities(e);
        setSenders(s);
        setLoading(false);
      })
      .catch(() => {
        if (!live) return;
        setLoading(false);
        handleAlert({ text: 'Failed to load compliance records.', type: 'error' });
      });
    return () => {
      live = false;
    };
  }, []);

  /* Realtime updates via socket-api (inbox-api EventPublisher → NATS →
     company room). No polling — approvals and peer submissions land here. */
  useEffect(() => {
    const socket = socketEventsManager;
    if (!socket) return undefined;

    const upsertEntity = (row: DltEntity) => {
      setEntities((prev) => {
        const idx = prev.findIndex((e) => e.id === row.id);
        if (idx < 0) return [row, ...prev];
        const next = [...prev];
        next[idx] = { ...next[idx], ...row };
        return next;
      });
    };
    const upsertSender = (row: SmsSenderId) => {
      setSenders((prev) => {
        const idx = prev.findIndex((s) => s.id === row.id);
        if (idx < 0) return [row, ...prev];
        const next = [...prev];
        next[idx] = { ...next[idx], ...row };
        return next;
      });
    };

    socket.on('broadcasting.dlt_entity.updated', upsertEntity);
    socket.on('broadcasting.sender_id.updated', upsertSender);
    return () => {
      socket.off('broadcasting.dlt_entity.updated', upsertEntity);
      socket.off('broadcasting.sender_id.updated', upsertSender);
    };
  }, [socketEventsManager]);

  /* Switching tabs from the rail should never strand you mid-wizard. */
  useEffect(() => {
    setView('list');
    setStep(1);
  }, [tab]);

  const openWizard = useCallback((next: Exclude<View, 'list'>) => {
    setView(next);
    setStep(1);
    setFiles([]);
    setEntityForm({ entityName: '', entityId: '' });
    if (next === 'sender') {
      setSenderForm(EMPTY_SENDER);
    }
  }, []);

  /** Jump to DLT Verify list — pick an existing entity or start "+ Verify new DLT". */
  const openEntityFromSender = useCallback(() => {
    navigate('../dlt-verify');
  }, [navigate]);

  const leaveWizard = useCallback(() => {
    setView('list');
    setStep(1);
  }, []);

  const onPickFiles = (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files || []);
    event.target.value = '';
    if (!picked.length) return;

    if (files.length + picked.length > MAX_FILES) {
      handleAlert({ text: `You can upload up to ${MAX_FILES} documents.`, type: 'error' });
      return;
    }
    if (picked.some((f) => f.type !== 'application/pdf')) {
      handleAlert({ text: 'Please select a valid PDF file.', type: 'error' });
      return;
    }
    if (picked.some((f) => f.size > MAX_FILE_SIZE)) {
      handleAlert({ text: 'File size exceeds the 8 MB limit.', type: 'error' });
      return;
    }
    setFiles((prev) => [...prev, ...picked]);
  };

  const approvedEntities = entities.filter((e) => e.status === 'approved');

  const canSubmit =
    view === 'entity'
      ? Boolean(entityForm.entityName.trim() && entityForm.entityId.trim() && files.length)
      : Boolean(senderForm.senderId.trim() && senderForm.entity.trim() && senderForm.operator);

  const submit = async () => {
    if (!canSubmit) return;
    try {
      if (view === 'entity') {
        const created = await createDltEntity({
          entity_name: entityForm.entityName.trim(),
          entity_id: entityForm.entityId.trim(),
          documents: files,
        });
        setEntities((prev) => [created, ...prev.filter((e) => e.id !== created.id)]);
      } else {
        const created = await createSenderId({
          sender_id: senderForm.senderId.trim(),
          header: senderForm.headerId.trim() || null,
          entity: senderForm.entity.trim(),
          dlt_id: senderForm.peId.trim() || null,
          operator: senderForm.operator || null,
          dlt_entity_id: senderForm.selectedEntityId
            ? Number(senderForm.selectedEntityId)
            : null,
        });
        setSenders((prev) => [created, ...prev.filter((s) => s.id !== created.id)]);
      }
      setStep(2);
    } catch {
      handleAlert({ text: 'Submission failed. Please try again.', type: 'error' });
    }
  };

  const entityColumns: RegistrationColumn<DltEntity>[] = [
    { key: 'entity_name', label: 'Entity name', strong: true },
    { key: 'entity_id', label: 'Entity ID (PE)' },
    { key: 'entity_type', label: 'Type', hideOnMobile: true },
    { key: 'registered_on', label: 'Registered', hideOnMobile: true },
    { key: 'status', label: 'Status' },
  ];

  const senderColumns: RegistrationColumn<SmsSenderId>[] = [
    { key: 'sender_id', label: 'Sender ID', strong: true },
    { key: 'header', label: 'Header ID', render: (row) => row.header || '—' },
    { key: 'entity', label: 'Entity', hideOnMobile: true, render: (row) => row.entity || '—' },
    { key: 'operator', label: 'Operator', hideOnMobile: true, render: (row) => row.operator || '—' },
    { key: 'status', label: 'Status' },
  ];

  const isEntityWizard = view === 'entity';
  const pageTitle =
    view === 'entity' ? 'DLT Verification' : view === 'sender' ? 'Sender IDs' : tab === 'entities' ? 'DLT Verification' : 'Sender IDs';

  return (
    <div className="flex min-h-full flex-col">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-gray-200 bg-white px-6 py-4 dark:border-border dark:bg-card">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold text-gray-900 dark:text-foreground">{pageTitle}</h1>
        </div>
        {view !== 'list' && (
          <Button variant="outline" size="sm" onClick={leaveWizard}>
            <Icon name="ChevronIcon" className="h-4 w-4 rotate-180" />
            Back
          </Button>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-5 px-6 py-6">
      {view === 'list' ? (
        <>
          <p className="max-w-3xl text-sm text-gray-600 dark:text-muted-foreground">
            {tab === 'entities'
              ? 'Verify your DLT entity — required by Indian operators before you can register sender IDs or send DLT SMS.'
              : 'Register your sender IDs (headers) against a verified DLT entity — required by Indian operators before you can send DLT SMS.'}
          </p>

          {tab === 'entities' ? (
            <RegistrationList
              title="DLT Entities"
              icon="AdminIcon"
              rows={entities}
              columns={entityColumns}
              searchKeys={['entity_name', 'entity_id', 'entity_type']}
              searchPlaceholder="Search entities…"
              emptyText="No DLT entities verified yet."
              emptySearchText="No entities match your search."
              actionLabel="Verify new DLT"
              onAction={() => openWizard('entity')}
              loading={loading}
              rejectionReasonOf={(row) => row.rejection_reason}
            />
          ) : (
            <RegistrationList
              title="Sender IDs (Headers)"
              icon="VerifiedCheck"
              rows={senders}
              columns={senderColumns}
              searchKeys={['sender_id', 'header', 'entity', 'operator', 'dlt_id']}
              searchPlaceholder="Search sender IDs…"
              emptyText="No sender IDs registered yet."
              emptySearchText="No sender IDs match your search."
              actionLabel="Register Sender ID"
              onAction={() => openWizard('sender')}
              loading={loading}
              rejectionReasonOf={(row) => row.rejection_reason}
            />
          )}
        </>
      ) : (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[260px_1fr] lg:gap-10">
          <aside className="lg:pt-2">
            <Stepper active={step} />
          </aside>

          <div className="min-w-0 max-w-2xl">
            {step === 1 ? (
              <section className="rounded-xl border border-gray-200 dark:border-border">
                <header className="flex items-start gap-2.5 border-b border-gray-200 px-5 py-4 dark:border-border">
                  <Icon
                    name={isEntityWizard ? 'AdminIcon' : 'VerifiedCheck'}
                    className="h-5 w-5 shrink-0 self-center text-primary"
                  />
                  <div>
                    <h2 className="text-sm font-semibold">
                      {isEntityWizard ? 'Verify DLT Entity' : 'Register Sender ID'}
                    </h2>
                    <p className="text-xs text-gray-600 dark:text-muted-foreground">
                      Enter the details exactly as registered on your DLT portal.
                    </p>
                  </div>
                </header>

                <div className="grid gap-x-5 gap-y-4 p-5 sm:grid-cols-2">
                  {isEntityWizard ? (
                    <>
                      <label className="flex flex-col gap-1.5">
                        <span className={labelClass}>
                          Entity Name <span className="text-red-500">*</span>
                        </span>
                        <input
                          value={entityForm.entityName}
                          onChange={(e) =>
                            setEntityForm((f) => ({ ...f, entityName: e.target.value }))
                          }
                          placeholder="Registered principal entity name"
                          className={fieldClass}
                        />
                      </label>

                      <label className="flex flex-col gap-1.5">
                        <span className={labelClass}>
                          Entity ID (PE ID) <span className="text-red-500">*</span>
                        </span>
                        <input
                          value={entityForm.entityId}
                          inputMode="numeric"
                          /* PE IDs are TRAI-issued and always numeric. Stripping
                             as you type beats rejecting on submit — a letter
                             pasted in from the portal is easy to miss. */
                          onChange={(e) =>
                            setEntityForm((f) => ({
                              ...f,
                              entityId: e.target.value.replace(/\D/g, ''),
                            }))
                          }
                          placeholder="e.g. 1101521340000012345"
                          className={fieldClass}
                        />
                      </label>

                      <label className="flex flex-col gap-1.5 sm:col-span-2">
                        <span className={labelClass}>
                          Approved Document (PDF) <span className="text-red-500">*</span>
                        </span>
                        {files.length < MAX_FILES && (
                          <button
                            type="button"
                            onClick={() => fileInput.current?.click()}
                            className="flex items-center gap-3 rounded-lg border border-dashed border-gray-200 px-4 py-3 text-left transition-colors hover:border-primary dark:border-border"
                          >
                            <Icon name="UploadLineIcon" className="h-5 w-5 shrink-0 text-gray-400" />
                            <span className="truncate text-sm text-gray-500">
                              Click to upload your approved DLT document (PDF)
                            </span>
                          </button>
                        )}
                        <input
                          ref={fileInput}
                          type="file"
                          accept="application/pdf"
                          multiple
                          className="hidden"
                          onChange={onPickFiles}
                        />

                        {files.length > 0 && (
                          <ul className="flex flex-col gap-1.5">
                            {files.map((file, index) => (
                              <li
                                key={`${file.name}-${index}`}
                                className="flex items-center gap-2 rounded-lg bg-gray-100 px-3 py-2 text-sm dark:bg-muted"
                              >
                                <Icon name="FileIcon" className="h-4 w-4 shrink-0 text-gray-400" />
                                <span className="truncate">{file.name}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFiles((prev) => prev.filter((_, i) => i !== index))
                                  }
                                  className="ml-auto text-gray-400 hover:text-red-500"
                                >
                                  <Icon name="XIcon" className="h-4 w-4" />
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}

                        <span className="text-xs text-gray-500">
                          PDF only, up to 8 MB each — max {MAX_FILES} documents
                        </span>
                      </label>
                    </>
                  ) : (
                    <>
                      <label className="flex flex-col gap-1.5">
                        <span className={labelClass}>
                          Sender ID <span className="text-red-500">*</span>
                        </span>
                        <input
                          value={senderForm.senderId}
                          onChange={(e) =>
                            setSenderForm((f) => ({ ...f, senderId: e.target.value }))
                          }
                          placeholder="e.g. SMSLOC"
                          className={fieldClass}
                        />
                      </label>

                      <label className="flex flex-col gap-1.5">
                        <span className={labelClass}>
                          Entity <span className="text-red-500">*</span>
                        </span>
                        <select
                          value={senderForm.selectedEntityId}
                          onChange={(e) => {
                            const value = e.target.value;
                            if (value === '__new__') {
                              openEntityFromSender();
                              return;
                            }
                            const entity = approvedEntities.find((x) => String(x.id) === value);
                            if (!entity) return;
                            setSenderForm((f) => ({
                              ...f,
                              selectedEntityId: value,
                              entity: entity.entity_name,
                              peId: entity.entity_id,
                            }));
                          }}
                          className={fieldClass}
                        >
                          <option value="" disabled>
                            Pick a DLT Entity
                          </option>
                          {approvedEntities.map((entity) => (
                            <option key={entity.id} value={entity.id}>
                              {entity.entity_name} ({entity.entity_id})
                            </option>
                          ))}
                          <option value="__new__">+ Register new entity</option>
                        </select>
                      </label>

                      <label className="flex flex-col gap-1.5">
                        <span className={labelClass}>Header ID</span>
                        <input
                          value={senderForm.headerId}
                          onChange={(e) =>
                            setSenderForm((f) => ({ ...f, headerId: e.target.value }))
                          }
                          placeholder="e.g. 1102158930000012"
                          className={fieldClass}
                        />
                      </label>

                      <label className="flex flex-col gap-1.5">
                        <span className={labelClass}>PE ID</span>
                        <input
                          value={senderForm.peId}
                          onChange={(e) => setSenderForm((f) => ({ ...f, peId: e.target.value }))}
                          placeholder="e.g. 1101521340000012345"
                          className={fieldClass}
                        />
                      </label>

                      <label className="flex flex-col gap-1.5 sm:col-span-2">
                        <span className={labelClass}>
                          Operator <span className="text-red-500">*</span>
                        </span>
                        <select
                          value={senderForm.operator}
                          onChange={(e) =>
                            setSenderForm((f) => ({ ...f, operator: e.target.value }))
                          }
                          className={fieldClass}
                        >
                          <option value="" disabled>
                            Select operator
                          </option>
                          {DLT_OPERATORS.map((operator) => (
                            <option key={operator} value={operator}>
                              {operator}
                            </option>
                          ))}
                        </select>
                      </label>
                    </>
                  )}
                </div>

                <footer className="flex items-center justify-end gap-3 border-t border-gray-200 px-5 py-3.5 dark:border-border">
                  <Button variant="secondary" size="sm" onClick={leaveWizard}>
                    Cancel
                  </Button>
                  <Button variant="primary" size="sm" disabled={!canSubmit} onClick={submit}>
                    Submit for verification
                  </Button>
                </footer>
              </section>
            ) : (
              <section className="flex flex-col items-center justify-center gap-3 rounded-xl border border-gray-200 px-6 py-14 text-center dark:border-border">
                <span className="grid size-14 place-items-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400">
                  <Icon name="ClockSquare" className="h-7 w-7" />
                </span>
                <h2 className="text-base font-semibold">Submitted for verification</h2>
                <p className="max-w-sm text-sm text-gray-600 dark:text-muted-foreground">
                  Your {isEntityWizard ? 'DLT entity' : 'sender ID'} has been submitted. Operators
                  usually approve within 24–48 hours. You can track it in the list — it stays
                  marked <span className="font-medium text-amber-600">Pending</span> until
                  approved.
                </p>
                <Button variant="primary" size="sm" className="mt-2" onClick={leaveWizard}>
                  Done
                </Button>
              </section>
            )}
          </div>
        </div>
      )}
      </div>
    </div>
  );
};

export default SmsCompliance;
