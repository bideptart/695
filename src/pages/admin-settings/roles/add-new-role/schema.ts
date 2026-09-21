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
    /* The server refuses these too, from the same algorithm; this only says so
       sooner. Reserved names and homographs both come back as one message. */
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
