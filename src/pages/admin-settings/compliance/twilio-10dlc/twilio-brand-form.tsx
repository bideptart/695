import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { handleAlert } from '@/lib/utils';
import {
  createSms10dlcBrand,
  getSms10dlcTwilioAccounts,
  updateSms10dlcBrand,
  type Sms10dlcBrand,
} from '@/services/api/inbox-api';
import {
  BUSINESS_IDENTITIES,
  BUSINESS_REGIONS,
  BUSINESS_TYPES,
  INDUSTRIES,
  JOB_POSITIONS,
  REGISTRATION_ID_TYPES,
  apiErrorMessage,
  humanize,
} from './constants';
import { Section, SelectField, TextField, options } from './form-fields';

/**
 * Create / edit a Twilio 10DLC brand (Api::Sms10dlc::BrandsController). The
 * brand lives in the Twilio account of the chosen SMS inbox; every field maps
 * 1:1 onto inbox-api's Sms10dlc::Brand columns (ported from Floatchat), which
 * CustomerProfileSubmissionService sends to Twilio Trust Hub.
 */
const FIELDS = [
  'business_name', 'ein', 'business_type', 'industry', 'website', 'business_identity',
  'business_regions_of_operation', 'business_registration_id_type',
  'contact_first_name', 'contact_last_name', 'contact_email', 'contact_phone',
  'street', 'city', 'state', 'postal_code', 'country',
  'rep1_first_name', 'rep1_last_name', 'rep1_email', 'rep1_phone', 'rep1_job_position', 'rep1_business_title',
  'rep2_first_name', 'rep2_last_name', 'rep2_email', 'rep2_phone', 'rep2_job_position', 'rep2_business_title',
] as const;
type FieldKey = (typeof FIELDS)[number];

const DEFAULTS: Partial<Record<FieldKey, string>> = {
  business_type: 'private_company',
  business_identity: 'direct_customer',
  business_regions_of_operation: 'USA_AND_CANADA',
  business_registration_id_type: 'EIN',
  country: 'US',
  rep1_job_position: 'CEO',
};

const REQUIRED: FieldKey[] = [
  'business_name', 'ein', 'industry', 'street', 'city', 'state', 'postal_code',
  'rep1_first_name', 'rep1_last_name', 'rep1_email', 'rep1_phone',
];

const TwilioBrandForm = ({ brand, onDone }: { brand?: Sms10dlcBrand | null; onDone: () => void }) => {
  const queryClient = useQueryClient();
  const isEdit = Boolean(brand);
  const [values, setValues] = useState<Record<FieldKey, string>>(() => {
    const initial = {} as Record<FieldKey, string>;
    FIELDS.forEach((key) => {
      const current = brand?.[key];
      initial[key] = current == null || current === '' ? DEFAULTS[key] || '' : String(current);
    });
    return initial;
  });
  const [inboxId, setInboxId] = useState<string>(brand ? String(brand.inbox_id) : '');

  const accounts = useQuery({
    queryKey: ['inbox-api', 'sms-10dlc', 'twilio-accounts'],
    queryFn: () => getSms10dlcTwilioAccounts().then((r) => r.data.data),
    enabled: !isEdit,
  });

  const inboxOptions = useMemo(
    () =>
      (accounts.data || []).flatMap((account) =>
        account.inboxes.map((inbox) => ({
          value: String(inbox.id),
          label: `${inbox.name}${inbox.phone_number ? ` (${inbox.phone_number})` : ''} · ${account.twilio_account_sid}`,
        })),
      ),
    [accounts.data],
  );

  const set = (key: FieldKey) => (value: string) => setValues((prev) => ({ ...prev, [key]: value }));
  const missing = REQUIRED.filter((key) => !values[key].trim());
  const canSave = missing.length === 0 && (isEdit || Boolean(inboxId));

  const save = useMutation({
    mutationFn: () => {
      const payload: Record<string, unknown> = {};
      FIELDS.forEach((key) => {
        payload[key] = values[key].trim() || null;
      });
      return isEdit
        ? updateSms10dlcBrand(brand!.id, payload)
        : createSms10dlcBrand({ ...payload, inbox_id: Number(inboxId) });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['inbox-api', 'sms-10dlc'] });
      handleAlert({ type: 'success', text: isEdit ? 'Brand saved.' : 'Brand created. Submit the business profile next.' });
      onDone();
    },
    onError: (error) => handleAlert({ type: 'error', text: apiErrorMessage(error, 'Could not save the brand.') }),
  });

  const text = (key: FieldKey, label: string, extra: { hint?: string; placeholder?: string; type?: string } = {}) => (
    <TextField label={label} value={values[key]} onChange={set(key)} required={REQUIRED.includes(key)} {...extra} />
  );

  return (
    <div className="flex flex-col gap-4 p-4">
      <p className="text-xs text-gray-500">
        Twilio registers the brand in two steps: a business profile (Trust Hub) and then the brand
        itself. Fill this in once; you can submit each step from the brands list.
      </p>

      {!isEdit && (
        <Section title="Twilio account" description="The brand is registered in the Twilio account of this SMS inbox.">
          <SelectField
            label="Twilio SMS inbox"
            required
            value={inboxId}
            onChange={setInboxId}
            placeholder={accounts.isLoading ? 'Loading…' : 'Choose an inbox'}
            options={inboxOptions}
            hint={
              !accounts.isLoading && inboxOptions.length === 0
                ? 'No Twilio SMS inbox yet. Create one under Channels › New Inbox › SMS › Twilio first.'
                : undefined
            }
          />
        </Section>
      )}

      <Section title="Business">
        {text('business_name', 'Legal business name')}
        {text('ein', 'Registration number (EIN)', { placeholder: '12-3456789' })}
        <SelectField label="Registration ID type" value={values.business_registration_id_type} onChange={set('business_registration_id_type')} options={options(REGISTRATION_ID_TYPES)} />
        <SelectField label="Business type" value={values.business_type} onChange={set('business_type')} options={BUSINESS_TYPES} />
        <SelectField label="Industry" required value={values.industry} onChange={set('industry')} placeholder="Choose an industry" options={options(INDUSTRIES, humanize)} />
        <SelectField label="Your relationship" value={values.business_identity} onChange={set('business_identity')} options={BUSINESS_IDENTITIES} />
        <SelectField label="Regions of operation" value={values.business_regions_of_operation} onChange={set('business_regions_of_operation')} options={options(BUSINESS_REGIONS, humanize)} />
        {text('website', 'Website', { placeholder: 'https://example.com' })}
      </Section>

      <Section title="Business address" description="Must match the registration records exactly.">
        {text('street', 'Street')}
        {text('city', 'City')}
        {text('state', 'State', { placeholder: 'TX' })}
        {text('postal_code', 'Postal code')}
        {text('country', 'Country', { hint: 'Two-letter code, e.g. US' })}
      </Section>

      <Section title="Contact">
        {text('contact_first_name', 'First name')}
        {text('contact_last_name', 'Last name')}
        {text('contact_email', 'Email', { type: 'email' })}
        {text('contact_phone', 'Phone', { placeholder: '+15125550100' })}
      </Section>

      <Section title="Authorized representative" description="Someone who can sign for the business. Twilio may contact them.">
        {text('rep1_first_name', 'First name')}
        {text('rep1_last_name', 'Last name')}
        {text('rep1_email', 'Email', { type: 'email' })}
        {text('rep1_phone', 'Phone', { placeholder: '+15125550100' })}
        <SelectField label="Job position" value={values.rep1_job_position} onChange={set('rep1_job_position')} options={options(JOB_POSITIONS)} />
        {text('rep1_business_title', 'Business title', { placeholder: 'e.g. Chief Executive Officer' })}
      </Section>

      <Section title="Second representative (optional)">
        {text('rep2_first_name', 'First name')}
        {text('rep2_last_name', 'Last name')}
        {text('rep2_email', 'Email', { type: 'email' })}
        {text('rep2_phone', 'Phone')}
        <SelectField label="Job position" value={values.rep2_job_position} onChange={set('rep2_job_position')} placeholder="—" options={options(JOB_POSITIONS)} />
        {text('rep2_business_title', 'Business title')}
      </Section>

      <div className="flex items-center gap-3">
        <Button type="button" variant="primary" disabled={!canSave || save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? 'Saving…' : isEdit ? 'Save brand' : 'Create brand'}
        </Button>
        {missing.length > 0 && <span className="text-xs text-gray-400">{missing.length} required field(s) left</span>}
      </div>
    </div>
  );
};

export default TwilioBrandForm;
