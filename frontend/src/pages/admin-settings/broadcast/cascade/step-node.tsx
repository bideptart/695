import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Clock, GripVertical, Trash2 } from 'lucide-react';
import CustomSelect from '@/components/custom/custom-select';
import type { CascadeChannel, CascadeStack } from '@/services/api/cascade-broadcast-api';
import {
  CASCADE_CATEGORIES,
  CHANNELS,
  CHANNEL_META,
  FALLBACK_LABELS,
  VISIBLE_FALLBACK_STATUSES,
  getCategoryForTimeout,
  isStackConfigured,
  useApprovedSmsSenders,
  useRcsBrands,
  useRcsTemplates,
  useSmsTemplates,
  useWhatsappChannels,
  useWhatsappTemplates,
  visibleFallbackStatuses,
  withAutoError,
} from './use-cascade-resources';

const CHANNEL_OPTIONS = CHANNELS.map((c) => ({ label: CHANNEL_META[c].label, value: c }));

interface IProps {
  stack: CascadeStack;
  index: number;
  total: number;
  onChange: (next: CascadeStack) => void;
  onRemove: () => void;
}

const StepNode = ({ stack, index, total, onChange, onRemove }: IProps) => {
  const isLast = index === total - 1;
  const configured = isStackConfigured(stack, { isLast });
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: stack.position });
  const style = { transform: CSS.Transform.toString(transform), transition };

  const setConfig = (patch: Partial<CascadeStack['config']>) => onChange({ ...stack, config: { ...stack.config, ...patch } });

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`relative rounded-xl border bg-white dark:bg-card p-4 pl-9 flex flex-col gap-3 ${
        configured ? 'border-gray-200 dark:border-border' : 'border-amber-300 dark:border-amber-700'
      }`}
    >
      {total > 1 && (
        <button
          type="button"
          {...attributes}
          {...listeners}
          className="absolute left-1.5 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center text-gray-400 hover:text-gray-600 cursor-grab active:cursor-grabbing"
        >
          <GripVertical className="w-4 h-4" />
        </button>
      )}

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded-full bg-primary/10 text-primary text-xs font-semibold flex items-center justify-center">{index + 1}</span>
          <p className="text-sm font-semibold text-gray-900 dark:text-foreground">Step {index + 1}</p>
          {!configured && (
            <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400">
              Incomplete
            </span>
          )}
        </div>
        <button
          type="button"
          disabled={total <= 1}
          className="disabled:opacity-30 w-7 h-7 rounded-full flex items-center justify-center hover:bg-red-50 dark:hover:bg-red-950/30 text-red-500"
          onClick={onRemove}
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="w-40">
          <CustomSelect
            options={CHANNEL_OPTIONS}
            value={CHANNEL_OPTIONS.find((o) => o.value === stack.channel) || null}
            handleChange={(option: any) => onChange({ ...stack, channel: option.value as CascadeChannel, config: {} })}
          />
        </div>
        {stack.channel === 'rcs' && <RcsFields stack={stack} setConfig={setConfig} />}
        {stack.channel === 'whatsapp' && <WhatsappFields stack={stack} setConfig={setConfig} />}
        {stack.channel === 'sms' && <SmsFields stack={stack} setConfig={setConfig} />}
      </div>

      {stackPreviewText(stack) && (
        <div className="rounded-lg border border-gray-100 dark:border-border bg-gray-50 dark:bg-muted/30 px-3 py-2">
          <p className="text-[11px] font-medium uppercase tracking-wide text-gray-400 mb-1">Template preview</p>
          <p className="text-sm text-gray-700 dark:text-foreground whitespace-pre-wrap">{stackPreviewText(stack)}</p>
        </div>
      )}

      {!isLast && (
        <div className="flex flex-col gap-2.5 pt-2 border-t border-gray-100 dark:border-border">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-medium text-gray-500 dark:text-muted-foreground shrink-0">Try the next step if</p>
            {VISIBLE_FALLBACK_STATUSES.map((status) => {
              const selected = visibleFallbackStatuses(stack).includes(status);
              return (
                <button
                  key={status}
                  type="button"
                  onClick={() => {
                    const current = visibleFallbackStatuses(stack);
                    const next = selected ? current.filter((s) => s !== status) : [...current, status];
                    onChange({ ...stack, fallback_on_statuses: withAutoError(next) });
                  }}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium border-2 transition-colors ${
                    selected
                      ? 'bg-primary/10 text-primary border-primary/40'
                      : 'bg-gray-50 dark:bg-muted text-gray-600 dark:text-muted-foreground border-gray-300 dark:border-border hover:border-gray-400'
                  }`}
                >
                  {FALLBACK_LABELS[status]}
                </button>
              );
            })}
          </div>
          {visibleFallbackStatuses(stack).length === 0 && <p className="text-xs text-amber-600 dark:text-amber-400">Choose when to move on</p>}

          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-dashed border-gray-100 dark:border-border">
            <div className="flex items-center gap-1.5 shrink-0">
              <Clock className="w-3.5 h-3.5 text-gray-400" />
              <p className="text-xs font-medium text-gray-500 dark:text-muted-foreground">Category timeout</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {CASCADE_CATEGORIES.map((cat) => {
                const currentCategory = getCategoryForTimeout(stack.timeout_minutes);
                const active = currentCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    title={cat.description}
                    onClick={() => onChange({ ...stack, timeout_minutes: cat.timeout_minutes })}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors flex items-center gap-1.5 ${
                      active
                        ? 'bg-primary/10 text-primary border-primary/40 font-semibold'
                        : 'bg-gray-50 dark:bg-muted text-gray-600 dark:text-muted-foreground border-gray-200 dark:border-border hover:border-gray-300'
                    }`}
                  >
                    <span>{cat.label}</span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${active ? 'bg-primary/20 text-primary font-bold' : 'bg-gray-200/70 dark:bg-muted text-gray-500'}`}>
                      {cat.timeout_minutes}m
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const stackPreviewText = (stack: CascadeStack): string => {
  if (stack.channel === 'sms') return stack.config.body || '';
  if (stack.channel === 'rcs' || stack.channel === 'whatsapp') return stack.config.body_text || '';
  return '';
};

const selectClass = 'min-w-[180px]';

const RcsFields = ({ stack, setConfig }: { stack: CascadeStack; setConfig: (patch: Partial<CascadeStack['config']>) => void }) => {
  const brands = useRcsBrands();
  const brandOptions = brands.map((b) => ({ label: b.name, value: String(b.inbox_id) }));
  const selectedBrand = brands.find((b) => b.inbox_id === stack.config.inbox_id);
  const templates = useRcsTemplates(selectedBrand?.channel_rcs_infobip_id);
  const templateOptions = templates.map((t) => ({ label: t.name, value: String(t.id) }));

  return (
    <>
      <div className={selectClass}>
        <CustomSelect
          options={brandOptions}
          value={brandOptions.find((o) => o.value === String(stack.config.inbox_id)) || null}
          placeholder={brandOptions.length ? 'Pick an RCS brand' : 'No RCS brands registered'}
          handleChange={(option: any) => setConfig({ inbox_id: Number(option?.value) || undefined, template_id: undefined, body_text: undefined })}
        />
      </div>
      {stack.config.inbox_id && (
        <div className={selectClass}>
          <CustomSelect
            options={templateOptions}
            value={templateOptions.find((o) => o.value === String(stack.config.template_id)) || null}
            placeholder={templateOptions.length ? 'Pick a template' : 'No approved templates'}
            handleChange={(option: any) => {
              const template = templates.find((t) => String(t.id) === option?.value);
              setConfig({ template_id: Number(option?.value) || undefined, body_text: template?.content?.message || '' });
            }}
          />
        </div>
      )}
    </>
  );
};

const WhatsappFields = ({ stack, setConfig }: { stack: CascadeStack; setConfig: (patch: Partial<CascadeStack['config']>) => void }) => {
  const channels = useWhatsappChannels();
  const channelOptions = channels.map((c: any) => ({
    label: `${c.display_phone_number || c.phone_number} (${c.provider})`,
    value: `${c.provider}:${c.channel_whatsapp_id || c.channel_twilio_sms_id}`,
  }));
  const selectedValue = stack.config.channel_whatsapp_id || stack.config.channel_twilio_sms_id ? `${stack.config.provider}:${stack.config.channel_whatsapp_id || stack.config.channel_twilio_sms_id}` : '';
  const templates = useWhatsappTemplates(stack.config.provider, stack.config.channel_whatsapp_id, stack.config.channel_twilio_sms_id);
  const templateOptions = templates.map((t) => ({ label: `${t.name} (${t.language})`, value: String(t.id) }));

  return (
    <>
      <div className={selectClass}>
        <CustomSelect
          options={channelOptions}
          value={channelOptions.find((o) => o.value === selectedValue) || null}
          placeholder={channelOptions.length ? 'Pick a connected number' : 'No WhatsApp numbers connected'}
          handleChange={(option: any) => {
            const [provider, id] = String(option?.value || '').split(':');
            setConfig({
              provider: (provider as 'meta' | 'twilio') || undefined,
              channel_whatsapp_id: provider === 'meta' ? Number(id) : undefined,
              channel_twilio_sms_id: provider === 'twilio' ? Number(id) : undefined,
              kind: 'template',
              template_id: undefined,
            });
          }}
        />
      </div>
      {(stack.config.channel_whatsapp_id || stack.config.channel_twilio_sms_id) && (
        <div className={selectClass}>
          <CustomSelect
            options={templateOptions}
            value={templateOptions.find((o) => o.value === String(stack.config.template_id)) || null}
            placeholder={templateOptions.length ? 'Pick a template' : 'No approved templates'}
            handleChange={(option: any) => {
              const template = templates.find((t) => String(t.id) === option?.value);
              const bodyComponent = Array.isArray(template?.components) ? template?.components.find((c: any) => c?.type === 'BODY') : null;
              setConfig({ template_id: Number(option?.value) || undefined, body_text: bodyComponent?.text || '' });
            }}
          />
        </div>
      )}
    </>
  );
};

const SmsFields = ({ stack, setConfig }: { stack: CascadeStack; setConfig: (patch: Partial<CascadeStack['config']>) => void }) => {
  const senders = useApprovedSmsSenders();
  const senderOptions = senders.map((s) => ({ label: `${s.sender_id}${s.header ? ` (${s.header})` : ''}`, value: String(s.id) }));
  const templates = useSmsTemplates(stack.config.sms_sender_id_id);
  const templateOptions = templates.map((t) => ({ label: t.name, value: String(t.id) }));

  return (
    <>
      {/* Cosmetic — DLT is the only SMS mode this builder supports, matching
          the reference's own single-option SMS_MODES select. */}
      <span className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-gray-100 dark:bg-muted text-gray-600 dark:text-muted-foreground">DLT SMS</span>
      <div className={selectClass}>
        <CustomSelect
          options={senderOptions}
          value={senderOptions.find((o) => o.value === String(stack.config.sms_sender_id_id)) || null}
          placeholder={senderOptions.length ? 'Pick a sender ID' : 'No approved sender IDs'}
          handleChange={(option: any) => setConfig({ sms_sender_id_id: Number(option?.value) || undefined, sms_template_id: undefined, body: undefined })}
        />
      </div>
      {stack.config.sms_sender_id_id && (
        <div className={selectClass}>
          <CustomSelect
            options={templateOptions}
            value={templateOptions.find((o) => o.value === String(stack.config.sms_template_id)) || null}
            placeholder={templateOptions.length ? 'Pick a template' : 'No approved templates'}
            handleChange={(option: any) => {
              const template = templates.find((t) => String(t.id) === option?.value);
              setConfig({ sms_template_id: Number(option?.value) || undefined, body: template?.message || '' });
            }}
          />
        </div>
      )}
    </>
  );
};

export default StepNode;
