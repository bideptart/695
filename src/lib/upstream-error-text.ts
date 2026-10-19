/* What a person is told when the server passes on another service's raw error.
 *
 * Several default-api routes (identities, proofs, supporting documents,
 * number search) answer a failure from the number supplier with
 *   message: 'Axios Error: {"status":401,"data":[{"msg":"The provided API-KEY is invalid."}],"ip_address":"104.131.68.96"}'
 * and the error toast printed that whole: JSON, the platform's access-key
 * state and the server's own IP address, none of which the person can act on
 * and the last of which is not theirs to see. Any message in that shape is
 * replaced with a sentence; every other message is left exactly as it was. */

const RAW_UPSTREAM = /^\s*axios error\b/i;

export const SUPPLIER_KEY_REFUSED_TEXT =
  'Our number supplier did not accept our request, so this could not be loaded or saved. ' +
  'This is a problem on our side, not with your account. Please contact support.';

export const SUPPLIER_UNAVAILABLE_TEXT =
  'Our number supplier did not answer properly just now, so this could not be loaded or saved. ' +
  'Please try again in a moment.';

export const isRawUpstreamError = (message: unknown): boolean =>
  typeof message === 'string' && RAW_UPSTREAM.test(message);

export const humaniseServerMessage = (message: unknown): unknown => {
  if (!isRawUpstreamError(message)) return message;
  const text = String(message);
  if (/api[-_ ]?key|"status"\s*:\s*40[13]|unauthori[sz]ed|forbidden/i.test(text)) {
    return SUPPLIER_KEY_REFUSED_TEXT;
  }
  return SUPPLIER_UNAVAILABLE_TEXT;
};
