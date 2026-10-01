/* Step 4 — the review.
 *
 * The last chance to catch a wrong setting, so codes are spelled out in the
 * same words the forms used, and anything that will NOT happen is said here
 * too. A review that only lists what was typed is a review that lets somebody
 * leave believing the emergency address does something. */
import { Icon } from '@/assets/icons/icon';
import { AlertTriangle, LifeBuoy, MapPinIcon, ReceiptText } from 'lucide-react';
import { EMERGENCY_COPY } from '@/lib/office-contacts';

const Row = ({ label, value }: { label: string; value: any }) => (
  <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:gap-2">
    <h6 className="min-w-36 text-sm font-semibold text-gray-800">{label}</h6>
    <span className="break-words text-sm text-gray-800">{value || '---'}</span>
  </div>
);

const Summary = ({ formInstance, contactsAvailable = true, steps = [] }: any) => {
  const { watch } = formInstance;
  const values = watch();

  /* The summary is the last chance to catch a wrong setting, so the codes are
     spelled out here the same way they are on the form. */
  const callerIdSummary: Record<string, string> = {
    MAIN: 'Company main number',
    CUSTOM: values.caller_id_name
      ? `Custom name — ${values.caller_id_name}`
      : 'Custom name — none entered',
    BLANK: 'Withheld — no number shown',
  };

  const billingIsCompany = values.billing_use_company === true;
  const emergencySkipped = values.emergency_skip === true;
  const emergencyState = values.emergency_state?.value || values.emergency_state_text || '';
  const hasContactSteps = steps.some((step: any) => step.id === 'billing');

  return (
    <div className="flex w-full flex-col gap-3">
      <h5 className="text-md font-semibold text-gray-900">Review this office</h5>

      <div className="flex w-full flex-col gap-3 rounded-xl border border-gray-200 p-4 sm:p-5">
        {/* ---------------------------------------------------- office details */}
        <div className="flex flex-col gap-4">
          <h6 className="flex items-center gap-2 text-base font-semibold text-gray-900">
            <Icon name="CompayIcon" className="h-4.5 w-4.5 text-primary" />
            Office details
          </h6>
          <div className="flex flex-col gap-1 rounded-md border border-gray-200 bg-gray-100 p-3 sm:flex-row sm:items-center">
            <h6 className="text-sm font-semibold text-gray-800">Office name:</h6>
            <span className="break-words text-sm text-gray-800">{values.name}</span>
          </div>
        </div>

        <hr className="my-2 w-full text-gray-200" />

        <div className="flex flex-col gap-3">
          <h6 className="flex items-center gap-2 text-base font-semibold text-gray-900">
            <MapPinIcon className="h-4.5 w-4.5 text-primary" />
            Where it is
          </h6>
          <div className="flex flex-col gap-2.5">
            <Row label="Address:" value={values.address} />
            <Row label="City:" value={values.city} />
            <Row label="State:" value={values.state} />
            <Row label="Country:" value={values.country?.value} />
            <Row label="Postal Code:" value={values.postal_code} />
            <Row label="Timezone:" value={values.timezone?.value} />
            <Row label="Caller ID:" value={callerIdSummary[values.caller_id_type]} />
          </div>
        </div>

        {/* --------------------------------------------------- billing contact */}
        {hasContactSteps && (
          <>
            <hr className="my-2 w-full text-gray-200" />
            <div className="flex flex-col gap-3">
              <h6 className="flex items-center gap-2 text-base font-semibold text-gray-900">
                <ReceiptText className="h-4.5 w-4.5 text-primary" />
                Billing contact
              </h6>
              {billingIsCompany ? (
                <p className="text-sm text-gray-800">
                  This office uses the company billing contact.
                </p>
              ) : (
                <div className="flex flex-col gap-2.5">
                  <Row label="Name:" value={values.billing_full_name} />
                  <Row label="Job title:" value={values.billing_job_title} />
                  <Row label="Email:" value={values.billing_email} />
                  <Row label="Phone:" value={values.billing_phone} />
                  <Row label="PO reference:" value={values.billing_po_ref} />
                </div>
              )}
              <p className="text-xs text-gray-600">
                Your plan, payment method and invoices stay with the company as a whole. This
                contact is who we name on paperwork for this office — it does not create a
                separate bill.
              </p>
            </div>
          </>
        )}

        {/* ------------------------------------------------- emergency address */}
        {hasContactSteps && (
          <>
            <hr className="my-2 w-full text-gray-200" />
            <div className="flex flex-col gap-3">
              <h6 className="flex items-center gap-2 text-base font-semibold text-gray-900">
                <LifeBuoy className="h-4.5 w-4.5 text-primary" />
                Emergency address
              </h6>
              {emergencySkipped ? (
                <p className="text-sm text-gray-800">
                  Skipped. No emergency address will be stored for this office.
                </p>
              ) : (
                <div className="flex flex-col gap-2.5">
                  <Row label="Address:" value={values.emergency_address_line_1} />
                  <Row label="Suite / floor:" value={values.emergency_address_line_2} />
                  <Row label="City:" value={values.emergency_city} />
                  <Row label="State:" value={emergencyState} />
                  <Row label="Postal code:" value={values.emergency_postal_code} />
                  <Row label="Country:" value={values.emergency_country?.value} />
                  <Row label="Callback number:" value={values.emergency_callback_number} />
                </div>
              )}

              {/* Repeated on the review on purpose. This is the last screen before
                  the save, and it is the one somebody will screenshot. */}
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <p className="text-xs leading-5 text-gray-800">
                  <span className="font-semibold text-gray-900">
                    {emergencySkipped
                      ? 'Nothing here routes emergency calls either way.'
                      : EMERGENCY_COPY.storedNotRegistered}
                  </span>{' '}
                  {EMERGENCY_COPY.whatItDoes} {EMERGENCY_COPY.whatToDoInstead}
                </p>
              </div>
            </div>
          </>
        )}

        {/* ------------------------------ what this office will and will not do */}
        <hr className="my-2 w-full text-gray-200" />
        <div className="rounded-md border border-gray-200 bg-gray-50 p-3">
          <p className="text-sm font-semibold text-gray-900">What this office will control</p>
          <p className="mt-1 text-xs text-gray-600">
            Anyone you assign here picks up this timezone for their working hours, and this
            address is what the office is registered at for buying local numbers.
          </p>
          <p className="mt-2 text-xs text-gray-600">
            Outbound caller ID is recorded against this office but is not yet applied to calls;
            what someone shows when they dial out still comes from their own record.
          </p>
          {!contactsAvailable && (
            <p className="mt-2 text-xs text-gray-700">
              <span className="font-semibold">
                This server cannot store a billing contact or an emergency address for an office
                yet,
              </span>{' '}
              so those two steps were not offered. The office itself saves normally. Nothing was
              collected and quietly dropped.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export default Summary;
