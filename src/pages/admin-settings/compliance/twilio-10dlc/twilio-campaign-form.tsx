import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { handleAlert } from '@/lib/utils';
import {
  createSms10dlcCampaign,
  getSms10dlcBrands,
  updateSms10dlcCampaign,
  type Sms10dlcCampaign,
} from '@/services/api/inbox-api';
import { STATUS_LABEL, USE_CASES, apiErrorMessage } from './constants';
import { Section, SelectField, TextAreaField, TextField } from './form-fields';

/**
 * Create / edit a Twilio 10DLC campaign (Api::Sms10dlc::CampaignsController).
 * Fields match inbox-api's Sms10dlc::Campaign validations: description,
 * message flow, 1-5 sample messages, privacy + terms URLs (http/https).
 */
const TwilioCampaignForm = ({ campaign, onDone }: { campaign?: Sms10dlcCampaign | null; onDone: () => void }) => {
  const queryClient = useQueryClient();
  const isEdit = Boolean(campaign);
  const [brandId, setBrandId] = useState(campaign ? String(campaign.sms_10dlc_brand_id) : '');
  const [useCase, setUseCase] = useState<string>(campaign?.use_case || 'customer_care');
  const [description, setDescription] = useState(campaign?.description || '');
  const [messageFlow, setMessageFlow] = useState(campaign?.message_flow || '');
  const [samples, setSamples] = useState((campaign?.sample_messages || []).join('\n'));
  const [privacyUrl, setPrivacyUrl] = useState(campaign?.privacy_policy_url || '');
  const [termsUrl, setTermsUrl] = useState(campaign?.terms_and_conditions_url || '');
  const [optIn, setOptIn] = useState(String(campaign?.opt_in_keywords ?? 'START,YES'));
  const [optOut, setOptOut] = useState(String(campaign?.opt_out_keywords ?? 'STOP,UNSUBSCRIBE,CANCEL,END,QUIT'));
  const [help, setHelp] = useState(String(campaign?.help_keywords ?? 'HELP,INFO'));

  const brands = useQuery({
    queryKey: ['inbox-api', 'sms-10dlc', 'brands'],
    queryFn: () => getSms10dlcBrands().then((r) => r.data.data),
    enabled: !isEdit,
  });

  const sampleList = samples.split('\n').map((s) => s.trim()).filter(Boolean);
  const urlOk = (u: string) => /^https?:\/\/\S+\.\S+/.test(u.trim());
  const problems = [
    !isEdit && !brandId && 'choose a brand',
    !description.trim() && 'describe the campaign',
    !messageFlow.trim() && 'explain how people opt in',
    (sampleList.length < 1 || sampleList.length > 5) && 'add 1 to 5 sample messages',
    !urlOk(privacyUrl) && 'add a privacy policy URL',
    !urlOk(termsUrl) && 'add a terms URL',
  ].filter(Boolean) as string[];

  const save = useMutation({
    mutationFn: () => {
      const payload = {
        use_case: useCase,
        description: description.trim(),
        message_flow: messageFlow.trim(),
        sample_messages: sampleList,
        privacy_policy_url: privacyUrl.trim(),
        terms_and_conditions_url: termsUrl.trim(),
        opt_in_keywords: optIn.trim(),
        opt_out_keywords: optOut.trim(),
        help_keywords: help.trim(),
      };
      return isEdit
        ? updateSms10dlcCampaign(campaign!.id, payload)
        : createSms10dlcCampaign({ ...payload, brand_id: Number(brandId) });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['inbox-api', 'sms-10dlc'] });
      handleAlert({ type: 'success', text: isEdit ? 'Campaign saved.' : 'Campaign created. Submit it once its brand is approved.' });
      onDone();
    },
    onError: (error) => handleAlert({ type: 'error', text: apiErrorMessage(error, 'Could not save the campaign.') }),
  });

  return (
    <div className="flex flex-col gap-4 p-4">
      <p className="text-xs text-gray-500">
        Carriers read this to decide whether your texts are legitimate. Be specific: say who you
        text, why, and how they agreed to it.
      </p>

      {!isEdit && (
        <Section title="Brand">
          <SelectField
            label="Twilio brand"
            required
            value={brandId}
            onChange={setBrandId}
            placeholder={brands.isLoading ? 'Loading…' : 'Choose a brand'}
            options={(brands.data || []).map((b) => ({
              value: String(b.id),
              label: `${b.business_name} · ${STATUS_LABEL[b.status]}${b.inbox?.twilio_account_sid ? ` · ${b.inbox.twilio_account_sid}` : ''}`,
            }))}
            hint="You can create a campaign now; it can only be submitted once the brand is approved."
          />
        </Section>
      )}

      <Section title="Campaign">
        <SelectField
          label="Use case"
          required
          value={useCase}
          onChange={setUseCase}
          options={USE_CASES.map((u) => ({ value: u.value, label: `${u.label} — ${u.hint}` }))}
        />
        <div />
        <TextAreaField label="Description" required value={description} onChange={setDescription} placeholder="e.g. Acme's support team answers customer questions about orders and accounts." />
        <TextAreaField label="How people opt in" required value={messageFlow} onChange={setMessageFlow} placeholder="e.g. Customers text our support number first, or tick an SMS consent box at checkout on acme.com." />
        <TextAreaField label="Sample messages" required rows={5} value={samples} onChange={setSamples} hint="One per line, 1 to 5. Use real examples." />
        <div className="flex flex-col gap-3">
          <TextField label="Privacy policy URL" required value={privacyUrl} onChange={setPrivacyUrl} placeholder="https://" />
          <TextField label="Terms URL" required value={termsUrl} onChange={setTermsUrl} placeholder="https://" />
        </div>
      </Section>

      <Section title="Keywords" description="Comma-separated. Carriers expect at least STOP and HELP.">
        <TextField label="Opt-in" value={optIn} onChange={setOptIn} />
        <TextField label="Opt-out" value={optOut} onChange={setOptOut} />
        <TextField label="Help" value={help} onChange={setHelp} />
      </Section>

      <div className="flex items-center gap-3">
        <Button type="button" variant="primary" disabled={problems.length > 0 || save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? 'Saving…' : isEdit ? 'Save campaign' : 'Create campaign'}
        </Button>
        {problems.length > 0 && <span className="text-xs text-gray-400">Still needed: {problems.join(', ')}</span>}
      </div>
    </div>
  );
};

export default TwilioCampaignForm;
