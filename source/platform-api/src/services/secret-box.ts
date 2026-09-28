import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { config } from '../config/env';

const VERSION = 1;

/** AES-256-GCM. Layout: version(1) | iv(12) | tag(16) | ciphertext. */
export function sealSecret(plaintext: string, key: Buffer = config().mfaEncryptionKey): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), body]);
}

export function openSecret(sealed: Buffer, key: Buffer = config().mfaEncryptionKey): string {
  if (sealed.length < 29 || sealed[0] !== VERSION) {
    throw new Error('sealed secret is not in the expected format');
  }
  const iv = sealed.subarray(1, 13);
  const tag = sealed.subarray(13, 29);
  const body = sealed.subarray(29);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
}
