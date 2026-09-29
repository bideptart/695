/* Step 2 of the guided office flow — the billing contact for this office.
 *
 * What this step is NOT: a way to bill this office separately. Billing on this
 * platform is company-level and stays that way — one plan, one payment method,
 * one invoice. This step records the PERSON we name on paperwork for this
 * office. Saying so on the step itself is the whole point; an admin who has
 * used another phone system will arrive expecting a per-office bill, and
 * finding out later that there isn't one is the sort of thing that makes people
 * stop trusting the rest of the screen.
 *
 * The rules and the refusals live in src/lib/office-contacts.ts and are tested
 * in tests/office-contacts-test.cjs. This file only draws them.
 */
import { Controller } from 'react-hook-form';
import { ReceiptText } from 'lucide-react';

import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { BILLING_COPY } from '@/lib/office-contacts';

const BillingContact = ({ formInstance, companyContactHint }: any) => {
  const {
    control,
    register,
    watch,
    formState: { errors },
  } = formInstance;

  const useCompany = watch('billing_use_company') === true;

  return (
    <div className="flex w-full flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-xl border border-gray-200 p-4 sm:p-5">
        <h6 className="flex items-center gap-2 text-base font-semibold text-gray-900">
          <ReceiptText className="h-4.5 w-4.5 text-primary" />
          {BILLING_COPY.heading}
        </h6>

        <p className="text-xs leading-5 text-gray-600">{BILLING_COPY.whatItDoes}</p>

        <div className="flex items-start gap-2.5 rounded-md border border-gray-200 bg-gray-50 p-3">
          <Controller
            control={control}
            name="billing_use_company"
            render={({ field }) => (
              <Checkbox
                id="billing_use_company"
                checked={field.value === true}
                onCheckedChange={(next: any) => field.onChange(next === true)}
                className="mt-0.5"
              />
            )}
          />
          <div className="flex flex-col gap-1">
            <Label htmlFor="billing_use_company" className="cursor-pointer text-sm text-gray-900">
              {BILLING_COPY.useCompany}
            </Label>
            <p className="text-xs text-gray-600">
              {companyContactHint
                ? `Paperwork for this office will name ${companyContactHint}.`
                : 'Paperwork for this office will name whoever is on the company account.'}
            </p>
          </div>
        </div>

        {!useCompany && (
          <div className="flex flex-col gap-4 pt-1">
            <div className="flex w-full flex-col gap-4 md:flex-row">
              <div className="w-full md:w-1/2">
                <Input
                  label="Contact name"
                  placeholder="e.g. Arun Mehta"
                  maxLength={80}
                  error={errors?.billing_full_name?.message}
                  {...register('billing_full_name')}
                />
              </div>
              <div className="w-full md:w-1/2">
                <Input
                  label="Job title (optional)"
                  placeholder="e.g. Finance Manager"
                  maxLength={80}
                  error={errors?.billing_job_title?.message}
                  {...register('billing_job_title')}
                />
              </div>
            </div>

            <div className="flex w-full flex-col gap-4 md:flex-row">
              <div className="w-full md:w-1/2">
                <Input
                  label="Email"
                  placeholder="e.g. finance@example.com"
                  maxLength={120}
                  error={errors?.billing_email?.message}
                  {...register('billing_email')}
                />
              </div>
              <div className="w-full md:w-1/2">
                <Input
                  label="Phone (optional)"
                  placeholder="e.g. +91 22 4000 1234"
                  maxLength={24}
                  error={errors?.billing_phone?.message}
                  {...register('billing_phone')}
                />
              </div>
            </div>

            <Input
              label="Purchase order reference (optional)"
              placeholder="e.g. PO-2026-0041"
              maxLength={40}
              error={errors?.billing_po_ref?.message}
              {...register('billing_po_ref')}
            />
          </div>
        )}

        <p className="rounded-md border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600">
          Where this is kept: against this office, on your company&apos;s own settings record.
          Your invoices, plan and payment method are unchanged by anything on this step — those
          are under Billing.
        </p>
      </div>
    </div>
  );
};

export default BillingContact;
