import * as yup from 'yup';
import { sanitizePlainTextInput } from '@/lib/utils';
import {
  ROLE_DESCRIPTION_PATTERN,
  ROLE_DESCRIPTION_RULE,
  ROLE_NAME_PATTERN,
  ROLE_NAME_RULE,
  roleNameRefusal,
} from './name-rules';

export const ROLE_NAME_MAX_LENGTH = 100;
export const ROLE_DESCRIPTION_MAX_LENGTH = 300;

export const UPSERT_ROLE_SCHEMA = yup.object().shape({
  name: yup
    .string()
    .transform((_, originalValue) => sanitizePlainTextInput(originalValue, ROLE_NAME_MAX_LENGTH))
    .required('Name is required')
    .max(ROLE_NAME_MAX_LENGTH, `Name must be ${ROLE_NAME_MAX_LENGTH} characters or less`)
    .matches(ROLE_NAME_PATTERN, ROLE_NAME_RULE)
    /* C14's list, imported rather than restated, and the homograph check with
       it: the server refuses both from the same algorithm and this only says so
       sooner. Separators are ignored, so "Super_Admin" and "SUPER ADMIN" are
       the same name, and the refusal names the word so somebody knows what to
       change. */
    .test('reserved-role-name', '', function reserved(value) {
      const refusal = roleNameRefusal(value);
      if (!refusal) return true;
      return this.createError({ message: refusal });
    }),
  description: yup
    .string()
    .transform((_, originalValue) =>
      sanitizePlainTextInput(originalValue, ROLE_DESCRIPTION_MAX_LENGTH),
    )
    .required('Description is required')
    .max(
      ROLE_DESCRIPTION_MAX_LENGTH,
      `Description must be ${ROLE_DESCRIPTION_MAX_LENGTH} characters or less`,
    )
    .matches(ROLE_DESCRIPTION_PATTERN, ROLE_DESCRIPTION_RULE),
});
