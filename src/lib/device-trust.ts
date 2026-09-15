/* The secret that lets this browser skip the emailed code at sign-in.
 *
 * This is NOT the old `ucaas-device-id`. That value was invented by the
 * browser, and the server had no record of it, so anyone who copied it out of
 * localStorage could skip the second factor for thirty days without the theft
 * ever showing up. Since 15 Sep 2026 the SERVER issues a random secret when
 * someone completes a code with "remember this device" ticked, stores only its
 * hash, and ROTATES it on every use.
 *
 * What that means for this file:
 *   - The secret arrives in a response and must be written down at once. It is
 *     never shown again, because the server kept only a hash of it.
 *   - Every sign-in that uses it gets a NEW one back. Failing to store the new
 *     one is not a security problem, it just costs the person one more code.
 *   - Whoever presents a stale secret is refused, so a copy dies the next time
 *     the real person signs in.
 *
 * The device id stays where it was and keeps its own job (naming the session in
 * the devices list). This is a separate key on purpose: one is an identifier,
 * the other is a credential, and they should never be confused again.
 *
 * Every access is wrapped: localStorage throws outright in some privacy modes,
 * and a sign-in page that crashes on a storage error is worse than one that
 * asks for a code.
 */

export const DEVICE_SECRET_KEY = 'ucaas-device-secret';

/** What the sign-in form sends. Empty string when there is nothing to send. */
export const readDeviceSecret = (): string => {
  try {
    return localStorage.getItem(DEVICE_SECRET_KEY)?.trim() || '';
  } catch {
    return '';
  }
};

export const writeDeviceSecret = (secret: unknown): void => {
  const value = String(secret ?? '').trim();
  if (!value) return;
  try {
    localStorage.setItem(DEVICE_SECRET_KEY, value);
  } catch {
    /* Nothing to do: the next sign-in asks for a code, which is correct. */
  }
};

export const clearDeviceSecret = (): void => {
  try {
    localStorage.removeItem(DEVICE_SECRET_KEY);
  } catch {
    /* As above. */
  }
};

/* The server returns the secret at the top level and again under `data`,
   because the two sign-in answers that carry it are shaped differently. Read
   both rather than guessing which one this is. */
export const secretFromResponse = (response: unknown): string => {
  const body = (response as any)?.data ?? response;
  const candidate =
    (body as any)?.device_token ??
    (body as any)?.data?.device_token ??
    (body as any)?.result?.device_token;
  return String(candidate ?? '').trim();
};

/* Called on every sign-in answer. A response carrying a secret replaces what
   is stored (this is the rotation); one that carries none leaves it alone,
   because plenty of answers legitimately have nothing to say about trust. */
export const absorbDeviceSecret = (response: unknown): boolean => {
  const secret = secretFromResponse(response);
  if (!secret) return false;
  writeDeviceSecret(secret);
  return true;
};
