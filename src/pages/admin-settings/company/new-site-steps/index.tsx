/* Creating an office, as a guided flow.
 *
 * Four panels: office details, billing contact, emergency address, review.
 * The capability is matched to what an established business phone system
 * offers; none of the wording is theirs.
 *
 * WHY THE ORDER IS WHAT IT IS
 * ---------------------------
 * The office row has to exist before the other two can be attached to it,
 * because both are keyed by the office's uuid and a new office has no uuid
 * until the backend gives it one. So the review step saves in two moves:
 *
 *   1. POST /site/upsert       -> the office row, and its uuid
 *   2. the company settings record, section `office_contacts`, keyed by that uuid
 *
 * If move 1 fails, nothing is saved and the admin is told. If move 2 fails,
 * the office EXISTS and the contacts do not — and the admin is told exactly
 * that, in those words, rather than being shown a single red failure that
 * leaves them guessing whether to try the whole thing again.
 *
 * WHERE THE CONTACTS LIVE
 * -----------------------
 * Not on `sites` — that table has no column for either, measured on
 * 104.131.68.96 on 29 Sep 2026. They live on the company settings record under
 * `office_contacts`, keyed by office uuid, exactly as per-office opening hours
 * already do (src/lib/site-hours.ts). That record is in the tenant's OWN
 * database, so one company cannot read another's. The full reasoning, the
 * measurements and the migration that would move this onto the office row
 * properly are in src/lib/office-contacts.ts.
 *
 * A server that has neither store answers the probe with an error. The two
 * middle steps are then not offered at all, and the review step says why —
 * rather than collecting details that would be silently dropped.
 */
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { upsertSiteSchema } from './schema';
import Stepper from '@/components/custom/stepper';
import { upsertSite } from '@/services/api';
import { getObjectLength, handleAlert } from '@/lib/utils';
import { isDefaultOffice } from '@/lib/default-office';
import { useCompanyFeatures } from '@/hooks/rbac';
import {
  COMPANY_DEFAULTS_QUERY_KEY,
  fetchCompanyDefaults,
  saveCompanyDefaults,
} from '@/lib/company-defaults';
import {
  OFFICE_CONTACTS_SECTION,
  EMERGENCY_COPY,
  BILLING_COPY,
  classifySaveFailure,
  decideOfficeContactsSave,
  readOfficeContacts,
  walkableSteps,
} from '@/lib/office-contacts';
import Loader from '@/components/custom/loader';
import { Button } from '@/components/ui/button';
import SiteInfo from './site-info';
import BillingContact from './billing-contact';
import EmergencyAddress from './emergency-address';
import Summary from './summary';

const createSiteFormInitialState = {
  name: '',
  address: '',
  state: '',
  city: '',
  country: null,
  postal_code: '',
  timezone: null,
  /* MAIN, not the column default of CUSTOM: showing the company main number is
     the sensible starting point, and CUSTOM without a name is what left every
     existing location misconfigured. */
  caller_id_type: 'MAIN',
  caller_id_name: '',
  /* C12. Blank means "no prefix", which is every location today. */
  extension_prefix: '',
  is_default: false,

  /* Step 2. Defaulting to the company contact is the honest default: billing
     really is company-level, so "the same as the company" is true until an
     admin says otherwise. */
  billing_use_company: true,
  billing_full_name: '',
  billing_email: '',
  billing_phone: '',
  billing_job_title: '',
  billing_po_ref: '',

  /* Step 3. Not skipped by default — the step should be seen, because what it
     says about NOT routing is the part that matters. Skipping is one click. */
  emergency_skip: false,
  emergency_address_line_1: '',
  emergency_address_line_2: '',
  emergency_city: '',
  emergency_state: null,
  emergency_state_text: '',
  emergency_postal_code: '',
  emergency_country: null,
  emergency_callback_number: '',
  emergency_ack: false,
};

/* Field names, in the order they appear, so a refusal from the tested module
   can be put back on the right box. */
const BILLING_FIELDS: Record<string, string> = {
  full_name: 'billing_full_name',
  email: 'billing_email',
  phone: 'billing_phone',
  job_title: 'billing_job_title',
  purchase_order_ref: 'billing_po_ref',
};

const EMERGENCY_FIELDS: Record<string, string> = {
  address_line_1: 'emergency_address_line_1',
  address_line_2: 'emergency_address_line_2',
  city: 'emergency_city',
  state: 'emergency_state',
  postal_code: 'emergency_postal_code',
  country: 'emergency_country',
  callback_number: 'emergency_callback_number',
};

const NewSiteSteps = ({ data = {}, handleClose, onDirtyChange, onCancel }: any) => {
  const [currentStep, setCurrentStep] = useState(1);
  const queryClient = useQueryClient();
  const isEdit = Boolean(data?.uuid);
  const { user_info } = useCompanyFeatures();

  /* The probe. An error here is not "no settings yet" — fetchCompanyDefaults
     returns null for that. It means the store could not be reached at all, and
     the two middle steps would collect details with nowhere to put them. */
  const {
    data: companyDefaults,
    isLoading: defaultsLoading,
    isError: defaultsUnavailable,
  } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const contactsAvailable = !defaultsUnavailable;
  const steps = useMemo(() => walkableSteps(contactsAvailable), [contactsAvailable]);
  const lastStep = steps.length;
  const stepId = steps[currentStep - 1]?.id;

  const formInstance = useForm<any>({
    defaultValues: createSiteFormInitialState,
    resolver: yupResolver(upsertSiteSchema),
    /* The details fields are validated on their own step AND again on review,
       so an admin who goes back, breaks something and jumps forward cannot
       save a half-valid office. */
    context: { validateDetails: stepId === 'details' || stepId === 'review' },
    mode: 'all',
  });

  const { handleSubmit, reset, setError, clearErrors, getValues, formState } = formInstance;

  useEffect(() => {
    onDirtyChange?.(formState.isDirty);
  }, [formState.isDirty]);

  const stepLookUp: Record<string, any> = {
    details: <SiteInfo formInstance={formInstance} site={data} />,
    billing: (
      <BillingContact
        formInstance={formInstance}
        companyContactHint={user_info?.email || user_info?.name || ''}
      />
    ),
    emergency: <EmergencyAddress formInstance={formInstance} />,
    review: (
      <Summary formInstance={formInstance} contactsAvailable={contactsAvailable} steps={steps} />
    ),
  };

  /* The drafts, in the shape the tested module takes. Kept here so the step
     checks and the final save cannot disagree about what is being saved. */
  const billingDraft = (values: any) => ({
    use_company_billing: values.billing_use_company === true,
    full_name: values.billing_full_name,
    email: values.billing_email,
    phone: values.billing_phone,
    job_title: values.billing_job_title,
    purchase_order_ref: values.billing_po_ref,
  });

  const emergencyDraft = (values: any) => ({
    address_line_1: values.emergency_address_line_1,
    address_line_2: values.emergency_address_line_2,
    city: values.emergency_city,
    /* A country with a subdivision list gives a code; one without gives free
       text. Both end up in the same stored field. */
    state: values.emergency_state?.value || values.emergency_state_text || '',
    postal_code: values.emergency_postal_code,
    country: values.emergency_country?.value || '',
    callback_number: values.emergency_callback_number,
  });

  /* One place that turns a refusal from the module into errors on boxes. */
  const showRefusal = (refusal: any, map: Record<string, string>) => {
    if (!refusal) return;
    if (refusal.errors) {
      for (const [field, message] of Object.entries(refusal.errors)) {
        const target = map[field];
        if (target) setError(target, { type: 'manual', message: String(message) });
      }
      return;
    }
    if (refusal.code === 'NOT_ACKNOWLEDGED') {
      setError('emergency_ack', { type: 'manual', message: refusal.message });
      return;
    }
    handleAlert({ text: refusal.message, type: 'error' });
  };

  /* A dry run of the module against one part only, used to gate a step. The
     office uuid is not known yet for a new office, so a placeholder that the
     module accepts is used — this run is thrown away, and only the refusal is
     read from it. The real, scoped decision is made on submit. */
  const checkPart = (part: 'billing' | 'emergency', values: any) => {
    const office = { uuid: data?.uuid || 'pending', company_uuid: user_info?.company_uuid };
    const decision = decideOfficeContactsSave({
      actor: {
        user_uuid: user_info?.uuid || '',
        company_uuid: user_info?.company_uuid || '',
        name: user_info?.name || '',
        can_view: true,
        can_edit: true,
      },
      office,
      offices: [office],
      blob: {},
      now: new Date().toISOString(),
      ...(part === 'billing'
        ? { billing: billingDraft(values) }
        : { emergency: emergencyDraft(values), acknowledged: values.emergency_ack === true }),
    });
    return decision;
  };

  const { isPending, mutate } = useMutation({
    mutationFn: upsertSite,
    onSuccess: async (response: any) => {
      queryClient.invalidateQueries({ queryKey: ['siteList'] });

      const values = getValues();
      const savedUuid = readSavedUuid(response) || data?.uuid || '';

      if (!contactsAvailable || !savedUuid) {
        if (contactsAvailable && !savedUuid) {
          /* Said, not swallowed. The office is saved; we simply cannot tell
             which row it is, so the contacts cannot be attached to it. */
          handleAlert({
            text: 'The office was saved. Its billing contact and emergency address could not be attached because the server did not return the office id — open the office and save them there.',
            type: 'error',
          });
        } else {
          handleAlert({
            text: response?.data?.data?.message || response?.data?.message || 'Office saved.',
            type: 'success',
          });
        }
        handleClose();
        return;
      }

      const office = { uuid: savedUuid, company_uuid: user_info?.company_uuid };
      const wantsEmergency = values.emergency_skip !== true;
      const decision = decideOfficeContactsSave({
        actor: {
          user_uuid: user_info?.uuid || '',
          company_uuid: user_info?.company_uuid || '',
          name: user_info?.name || '',
          can_view: true,
          can_edit: true,
        },
        office,
        offices: [office],
        blob: (companyDefaults as any)?.settings || {},
        billing: billingDraft(values),
        ...(wantsEmergency
          ? { emergency: emergencyDraft(values), acknowledged: values.emergency_ack === true }
          : {}),
        now: new Date().toISOString(),
      });

      if (!decision.allowed || !decision.only.length) {
        if (decision.refusal) {
          handleAlert({
            text: `The office was saved. Its contact details were not: ${decision.refusal.message}`,
            type: 'error',
          });
        } else {
          handleAlert({ text: 'Office saved.', type: 'success' });
        }
        handleClose();
        return;
      }

      try {
        await saveCompanyDefaults({
          uuid: (companyDefaults as any)?.uuid,
          settings: decision.settings,
          greetings: (companyDefaults as any)?.greetings || {},
          only: [OFFICE_CONTACTS_SECTION],
        });
        queryClient.invalidateQueries({ queryKey: COMPANY_DEFAULTS_QUERY_KEY });
        handleAlert({
          text: wantsEmergency
            ? `Office saved. ${EMERGENCY_COPY.saved}`
            : `Office saved. ${BILLING_COPY.saved}`,
          type: 'success',
        });
      } catch (error) {
        /* The office exists. The contacts do not. Say both. */
        const failure = classifySaveFailure(error);
        handleAlert({
          text: `The office was saved. Its contact details were not: ${failure.message}`,
          type: 'error',
        });
      }
      handleClose();
    },
  });

  const onSubmit = (values: any) => {
    if (stepId === 'billing') {
      clearErrors(Object.values(BILLING_FIELDS));
      const decision = checkPart('billing', values);
      if (!decision.allowed) {
        showRefusal(decision.refusal, BILLING_FIELDS);
        return;
      }
      setCurrentStep((step) => step + 1);
      return;
    }

    if (stepId === 'emergency') {
      clearErrors([...Object.values(EMERGENCY_FIELDS), 'emergency_ack']);
      if (values.emergency_skip !== true) {
        const decision = checkPart('emergency', values);
        if (!decision.allowed) {
          showRefusal(decision.refusal, EMERGENCY_FIELDS);
          return;
        }
      }
      setCurrentStep((step) => step + 1);
      return;
    }

    if (currentStep < lastStep) {
      setCurrentStep((step) => step + 1);
      return;
    }

    /* The review step. Everything below is the office row only; the contacts
       are attached in onSuccess, once the row has a uuid.

       Only the fields the location save accepts are sent. Its validator
       (default-api validators/SiteValidator.js) is a strict Joi object: name,
       address, state, city, country, postal_code, caller_id_type,
       caller_id_name and timezone. Any other key refuses the WHOLE save with
       '"<key>" is not allowed', which is what every new and edited location got
       while is_default and extension_prefix rode along. Neither belongs here:
       the default location moves through /c12/office/:uuid/make-default and the
       prefix through "Save extension range", both on the location's own form
       once it exists. */
    const { country, timezone, ...rest } = values;
    const payload: any = {
      country: country?.value,
      timezone: timezone?.value || '',
      name: rest.name,
      address: rest.address,
      state: rest.state,
      city: rest.city,
      postal_code: rest.postal_code,
      caller_id_type: rest.caller_id_type,
      caller_id_name: rest.caller_id_name,
      ...(data?.uuid && { siteUUID: data?.uuid }),
    };

    /* Previously both were deleted here, so every save fell back to the column
       default (CUSTOM) with no name. They are sent now.

       "Custom name" with no name is not a real setting — it is the state every
       location was left in while the caller ID step was commented out. Rather
       than refuse the save, it is normalised to the company main number, so an
       old record quietly corrects itself the first time anyone edits it. */
    if (payload.caller_id_type === 'CUSTOM' && !`${payload.caller_id_name || ''}`.trim()) {
      payload.caller_id_type = 'MAIN';
    }
    if (payload.caller_id_type !== 'CUSTOM') {
      /* Removed, not blanked. The backend validator is
         `caller_id_name: Joi.string().optional()`, and a Joi string rejects ''
         unless .allow('') is set — so sending an empty string produced
         "caller_id_name is not allowed to be empty" and blocked every save
         where caller ID was not a custom name. Omitting the key leaves the
         stored value untouched, which is the right behaviour anyway: the name
         is meaningless for MAIN and BLANK and is not shown for them. */
      delete payload.caller_id_name;
    }
    mutate(payload);
  };

  /* Yup only guards the details fields. If they fail while the admin is on the
     review step, send them back to the step the errors are actually on rather
     than showing a form that cannot be submitted and does not say why. */
  const onInvalid = () => {
    if (stepId !== 'details') setCurrentStep(1);
  };

  useEffect(() => {
    if (!getObjectLength(data)) return;
    const {
      name,
      address,
      state,
      city,
      country,
      postal_code,
      caller_id_name,
      caller_id_type,
      timezone,
      extension_prefix,
    } = data || {};

    const stored = readOfficeContacts((companyDefaults as any)?.settings, data?.uuid);
    const billing = stored.billing_contact;
    const emergency = stored.emergency_address;

    reset({
      ...createSiteFormInitialState,
      name,
      address,
      state,
      city,
      country: { value: country, label: country },
      postal_code,
      timezone: timezone ? { value: timezone, label: timezone } : null,
      caller_id_name: caller_id_name || '',
      caller_id_type: caller_id_type || 'MAIN',
      /* Left out before, so opening a saved location blanked both, and saved that. */
      extension_prefix: extension_prefix || '',
      is_default: isDefaultOffice(data),

      billing_use_company: billing ? billing.use_company_billing === true : true,
      billing_full_name: billing?.full_name || '',
      billing_email: billing?.email || '',
      billing_phone: billing?.phone || '',
      billing_job_title: billing?.job_title || '',
      billing_po_ref: billing?.purchase_order_ref || '',

      emergency_skip: !emergency,
      emergency_address_line_1: emergency?.address_line_1 || '',
      emergency_address_line_2: emergency?.address_line_2 || '',
      emergency_city: emergency?.city || '',
      emergency_state: emergency?.state ? { value: emergency.state, label: emergency.state } : null,
      emergency_state_text: emergency?.state || '',
      emergency_postal_code: emergency?.postal_code || '',
      emergency_country: emergency?.country
        ? { value: emergency.country, label: emergency.country }
        : null,
      emergency_callback_number: emergency?.callback_number || '',
      /* Never pre-ticked. An admin editing an office has to read the warning
         again before they can re-save the address. */
      emergency_ack: false,
    });
  }, [data, companyDefaults]);

  return (
    <form
      onSubmit={handleSubmit(onSubmit, onInvalid)}
      className="flex h-full min-h-0 flex-col justify-between gap-4 pt-3 sm:pt-4"
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
        <div className="mx-auto flex w-full max-w-[940px] flex-col items-center rounded-xl border border-gray-200 bg-gray-50 p-4 sm:p-5">
          <h3 className="mb-2 text-center text-base font-semibold text-gray-900 sm:text-lg">
            {isEdit ? 'Edit this office' : 'Create an office'}
          </h3>
          <p className="text-center text-sm leading-6 text-gray-500">
            An office is a place your company works from. Adding one lets you group people by
            where they are, give that place its own opening hours and caller ID, and buy numbers
            local to it — all on one account and one bill.
          </p>
          <Stepper
            steps={steps}
            currentStep={currentStep}
            customClass="bg-transparent! p-0! pt-4 sm:pt-5 w-full"
          />
          <p className="pt-1 text-center text-xs text-gray-500">
            {steps[currentStep - 1]?.title}
            {defaultsLoading ? ' · checking what this server can store…' : ''}
          </p>
        </div>
        <div className="mx-auto w-full max-w-[940px]">{stepLookUp[stepId] || null}</div>
      </div>
      <div className="flex flex-col-reverse gap-2 border-t border-gray-200 pt-3 sm:flex-row sm:justify-end sm:pt-4">
        <Button
          onClick={() => {
            if (currentStep === 1) {
              /* Was a ternary used as a statement, which eslint refuses; same two calls. */
              if (onCancel) onCancel();
              else handleClose();
            } else {
              setCurrentStep((prev) => prev - 1);
            }
          }}
          variant={'transparent'}
          type="button"
          className="w-full sm:w-auto"
        >
          {currentStep === 1 ? 'Cancel' : 'Back'}
        </Button>

        <Button variant={'primary'} disabled={isPending} type="submit" className="w-full sm:w-auto">
          {isPending ? (
            <Loader variant="blue" size="sm" />
          ) : currentStep === lastStep ? (
            isEdit ? (
              'Save changes'
            ) : (
              'Create office'
            )
          ) : (
            'Save & Continue'
          )}
        </Button>
      </div>
    </form>
  );
};

/* The create response carries the new row, but not at a fixed depth across the
   two response helpers this API uses. Read the shapes that exist rather than
   assume one; a wrong guess here silently drops the contacts. */
const readSavedUuid = (response: any): string => {
  const candidates = [
    response?.data?.data?.result?.uuid,
    response?.data?.data?.uuid,
    response?.data?.result?.uuid,
    response?.data?.uuid,
    Array.isArray(response?.data?.data?.result) ? response?.data?.data?.result?.[1]?.[0]?.uuid : '',
  ];
  for (const value of candidates) {
    const text = String(value || '').trim();
    if (text) return text;
  }
  return '';
};

export default NewSiteSteps;
