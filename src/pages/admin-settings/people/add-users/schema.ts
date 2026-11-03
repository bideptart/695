import { requiredString } from '@/schema/common';
import {
  isReservedExtension,
  reservedExtensionMessage,
} from '@/constants/reserved-extensions';
import * as yup from 'yup';

/* The add-member validator's limits (default-api UserValidator.createUserValidator).
   A longer value passed here and then failed the whole batch on the server. */
export const NAME_MAX = 20;
export const EMAIL_MAX = 60;
export const EXTENSION_PATTERN = /^[1-9]\d{3}$/;

const inviteEmail = () =>
  yup
    .string()
    .required('Email is required')
    .test('no-spaces', 'Email should not contain spaces', (value) => !/\s/.test(value || ''))
    .matches(/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/, 'Invalid email format')
    .max(EMAIL_MAX, `Email must not exceed ${EMAIL_MAX} characters`);

/* The server takes a number from 1000 to 9999, so no leading zero. */
const inviteExtension = () =>
  yup
    .string()
    .required('Extension is required')
    .matches(EXTENSION_PATTERN, 'Extension must be 4 digits from 1000 to 9999')
    .test(
      'not-reserved',
      ({ value }) => reservedExtensionMessage(value),
      (value) => !isReservedExtension(value),
    );

export const schemaValidationForAddUser = yup.object().shape({
  users: yup
    .array()
    .of(
      yup.object().shape({
        /* One letter is a name. "Li", "Ng", "Xu", "Bo" and "Oz" are people, and
           a three-character minimum turned them away at the door. */
        first_name: requiredString('First name', 1, NAME_MAX),
        last_name: requiredString('Last name', 1, NAME_MAX),
        email: inviteEmail(),
        role: yup
          .object({
            label: requiredString('Role'),
            value: requiredString('Role'),
          })
          .required('Role is required'),
        extension: inviteExtension(),
        /* Required (3 Nov 2026): the person's own phone is how they are reached.
           The box starts on the country code alone ("91"), which is not a number. */
        phone: yup
          .string()
          .transform((value) => String(value ?? '').trim())
          .test('phone-required', 'Phone is required', (value) => String(value || '').replace(/\D/g, '').length > 3)
          .test(
            'phone-length',
            'Invalid Number Format',
            (value) => !value || (value.length >= 9 && value.length <= 15),
          ),
      }),
    )
    .min(1, 'Add at least one person'),
  /* Checked by its id: a location called "7" or "A" is still a location. */
  site: yup
    .object({
      label: yup.string().nullable(),
      value: yup.string().trim().required('Location is required'),
    })
    .required('Location is required'),
});

/* Shown under the password fields; must say what the schemas below check. */
export const PASSWORD_RULE_TEXT = '12 to 30 characters, with no space at the start or end.';

export const passwordValidationSchema = yup.object().shape({
  password: yup
    .string()
    .required('Password is required')
    .min(12, 'Password must be at least 12 characters long')
    /* The server's create validator refuses anything over 30
       (default-api UserValidator: `password: Joi.string().min(6).max(30)`).
       Without this the form accepted a 31-character password and the whole
       invite then failed on the server. */
    .max(30, 'Password can be at most 30 characters')
    .test(
      'no-edge-spaces',
      'Password cannot start or end with a space',
      (value) => !value || value === value.trim(),
    ),
  confirm_password: yup
    .string()
    .required('Confirm password is required')
    .oneOf([yup.ref('password')], 'Passwords must match'),
});

export const schemaValidationForAddIndividualPassword = yup.object().shape({
  users: yup
    .array()
    .of(
      yup.object().shape({
        password: yup
          .string()
          .required('Password is required')
          .min(12, 'Password must be at least 12 characters long')
          /* Same 30-character server ceiling as the shared password above. */
          .max(30, 'Password can be at most 30 characters')
          .test(
            'no-edge-spaces',
            'Password cannot start or end with a space',
            (value) => !value || value === value.trim(),
          )
          .test(
            'not-email',
            'Password cannot be the person\'s e-mail address',
            function (value) {
              const email = String(this.parent?.email || '').trim().toLowerCase();
              return !value || !email || value.toLowerCase() !== email;
            },
          ),
        confirm_password: yup
          .string()
          .required('Confirm password is required')
          .oneOf([yup.ref('password')], 'Passwords must match'),
      }),
    )
    .min(1, 'Add at least one person'),
});
