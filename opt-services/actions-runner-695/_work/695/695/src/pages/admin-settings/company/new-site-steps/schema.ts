import { requiredAllString, requiredString, selectFieldRequired } from '@/lib/schema';
import * as yup from 'yup';
import { postcodeValidator, postcodeValidatorExistsForCountry } from 'postcode-validator';
import countryList from '@/lib/countries.json';

/* These rules guard the OFFICE DETAILS step only. The billing contact and the
   emergency address are validated by src/lib/office-contacts.ts instead, so the
   rules that decide whether a save is allowed live in one tested place rather
   than being written twice and drifting apart.

   The gate used to be `$currentStep === 1`, which was correct while details was
   step 1 of 2 and the last step was a read-only summary. With billing and the
   emergency address in between, the last step is no longer adjacent to the
   details step, and an admin could go back, break a required field and jump
   forward to a save the schema no longer looked at. `$validateDetails` is set
   true on the details step AND on the review step, so the office row is checked
   again immediately before it is written. */
export const upsertSiteSchema = yup.object().shape({
  name: yup.string().when('$validateDetails', {
    is: true,
    then: () => requiredString('Name', 2, 50),
    otherwise: (schema) => schema,
  }),
  address: yup.string().when('$validateDetails', {
    is: true,
    then: () =>
      yup
        .string()
        .required('Address is required')
        .matches(/^\S[\s\S]*\S$|^\S$/, 'Spaces not allowed')
        .matches(/[A-Za-z]/, 'Address must contain at least one letter')
        .min(2, 'Address must be at least 2 characters')
        /* The column is 100 characters (sites.address, VARCHAR(100)); 50
           refused ordinary street addresses a browser fills in. */
        .max(100, 'Address must not exceed 100 characters'),
    otherwise: (schema) => schema,
  }),
  state: yup.string().when('$validateDetails', {
    is: true,
    then: () => requiredAllString('State'),
    otherwise: (schema) => schema,
  }),
  city: yup.string().when('$validateDetails', {
    is: true,
    then: () => requiredAllString('City'),
    otherwise: (schema) => schema,
  }),
  country: yup.mixed().when('$validateDetails', {
    is: true,
    then: () => selectFieldRequired('Country'),
    otherwise: (schema) => schema,
  }),
  postal_code: yup.string().when('$validateDetails', {
    is: true,
    then: () =>
      yup
        .string()
        .required('Postal Code is required')
        .test(
          'valid-postal-code',
          'Enter a valid postal code for the selected country',
          function (value) {
            const postalCode = String(value || '').trim();
            if (!postalCode) return false;

            const countryName = String(this.parent?.country?.value || '').trim();
            if (!countryName) return true;

            const countryCode = String(
              countryList?.find((country) => country?.name === countryName)?.isoCode || '',
            )
              .trim()
              .toUpperCase();

            if (!countryCode) return postalCode.length >= 3;

            if (!postcodeValidatorExistsForCountry(countryCode)) {
              return postalCode.length >= 3;
            }

            return postcodeValidator(postalCode, countryCode);
          },
        ),
    otherwise: (schema) => schema,
  }),
  /* Deliberately not required. Every existing location was saved as CUSTOM with
     no name — the column default, from the years the caller ID step was
     commented out — so requiring a name here trapped anyone opening an old
     location: the save was refused over a field that does nothing to calls, with
     the error landing beside a Location Name box that often holds the company
     name. A blank custom name is normalised to the company main number on save
     instead, which heals the old records as people touch them. */
  caller_id_name: yup.string().when('$validateDetails', {
    is: true,
    then: () =>
      yup
        .string()
        .max(15, 'Caller ID name must not exceed 15 characters')
        .transform((value) => (value === '' ? undefined : value))
        .optional(),
    otherwise: (schema) => schema,
  }),

  /* C12. Digits only, 1 to 4 of them, and never required: a company that has
     not set up an extension pool has no prefix to give, and refusing to save a
     location over a field that does nothing yet is exactly the trap the caller
     ID name above was fixed for. */
  extension_prefix: yup.string().when('$validateDetails', {
    is: true,
    then: () =>
      yup
        .string()
        .matches(/^[0-9]{1,4}$/, { message: 'A prefix is 1 to 4 digits', excludeEmptyString: true })
        .transform((value) => (value === '' ? undefined : value))
        .optional(),
    otherwise: (schema) => schema,
  }),

  timezone: yup.mixed().when('$validateDetails', {
    is: true,
    then: () =>
      yup
        .object({
          label: yup.string().required(),
          value: yup.string().required(),
        })
        .required('Timezone is required')
        .typeError('Timezone is required'),
    otherwise: (schema) => schema.nullable(),
  }),
});
