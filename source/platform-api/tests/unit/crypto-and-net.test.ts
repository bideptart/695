import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, it } from 'node:test';
import { BootRefusal, assertTokenSeparation } from '../../src/config/env';
import { GENESIS_HASH, canonicalPayload, rowHash } from '../../src/services/audit';
import { decideAllowlist, ipInCidr, type AllowlistEntry } from '../../src/services/ip-allowlist';
import { openSecret, sealSecret } from '../../src/services/secret-box';
import { base32Decode, base32Encode, totpCode, verifyTotp } from '../../src/services/totp';

const KEY = randomBytes(32);

describe('contract 3.1: token separation is checked at boot', () => {
  it('refuses a short admin secret', () => {
    assert.throws(() => assertTokenSeparation('too-short', null), BootRefusal);
  });

  it('refuses an admin secret equal to the customer secret', () => {
    const shared = 'x'.repeat(48);
    assert.throws(
      () => assertTokenSeparation(shared, shared),
      (err: unknown) => {
        assert.ok(err instanceof BootRefusal);
        assert.match(err.message, /refuses to start/);
        return true;
      },
    );
  });

  it('accepts a long admin secret that differs from the customer secret', () => {
    assert.doesNotThrow(() => assertTokenSeparation('a'.repeat(48), 'b'.repeat(48)));
  });

  it('accepts a long admin secret when no customer secret is present on this host', () => {
    assert.doesNotThrow(() => assertTokenSeparation('a'.repeat(48), null));
  });
});

describe('the passcode secret is encrypted at rest', () => {
  it('comes back the same', () => {
    const sealed = sealSecret('JBSWY3DPEHPK3PXP', KEY);
    assert.notEqual(sealed.toString('utf8'), 'JBSWY3DPEHPK3PXP');
    assert.equal(openSecret(sealed, KEY), 'JBSWY3DPEHPK3PXP');
  });

  it('will not open with a different key', () => {
    const sealed = sealSecret('JBSWY3DPEHPK3PXP', KEY);
    assert.throws(() => openSecret(sealed, randomBytes(32)));
  });

  it('notices a tampered ciphertext', () => {
    const sealed = sealSecret('JBSWY3DPEHPK3PXP', KEY);
    sealed[sealed.length - 1] = (sealed[sealed.length - 1] as number) ^ 0xff;
    assert.throws(() => openSecret(sealed, KEY));
  });

  it('uses a fresh nonce every time', () => {
    assert.notEqual(
      sealSecret('same', KEY).toString('hex'),
      sealSecret('same', KEY).toString('hex'),
    );
  });
});

describe('one-time passcodes', () => {
  it('round-trips base32', () => {
    const buf = randomBytes(20);
    assert.equal(base32Decode(base32Encode(buf)).toString('hex'), buf.toString('hex'));
  });

  it('matches the RFC 6238 test vector for SHA-1', () => {
    // secret "12345678901234567890" in base32, at 59 seconds
    assert.equal(totpCode('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59_000), '287082');
  });

  it('accepts the current code', () => {
    const secret = base32Encode(randomBytes(20));
    assert.equal(verifyTotp(secret, totpCode(secret)), true);
  });

  it('accepts one step of drift either side, and refuses two', () => {
    const secret = base32Encode(randomBytes(20));
    const now = 1_758_000_000_000;
    assert.equal(verifyTotp(secret, totpCode(secret, now - 30_000), now), true);
    assert.equal(verifyTotp(secret, totpCode(secret, now + 30_000), now), true);
    assert.equal(verifyTotp(secret, totpCode(secret, now + 120_000), now), false);
  });

  it('refuses rubbish', () => {
    const secret = base32Encode(randomBytes(20));
    assert.equal(verifyTotp(secret, 'abcdef'), false);
    assert.equal(verifyTotp(secret, '12345'), false);
    assert.equal(verifyTotp(secret, ''), false);
  });
});

describe('the staff IP allow list', () => {
  const entry = (cidr: string, active = 1): AllowlistEntry =>
    ({ uuid: 'u', cidr, label: null, active }) as AllowlistEntry;

  it('matches inside an IPv4 range and not outside it', () => {
    assert.equal(ipInCidr('203.0.113.7', '203.0.113.0/24'), true);
    assert.equal(ipInCidr('203.0.114.7', '203.0.113.0/24'), false);
    assert.equal(ipInCidr('203.0.113.7', '203.0.113.7/32'), true);
    assert.equal(ipInCidr('1.2.3.4', '0.0.0.0/0'), true);
  });

  it('handles an IPv4 address arriving mapped into IPv6', () => {
    assert.equal(ipInCidr('::ffff:203.0.113.7', '203.0.113.0/24'), true);
  });

  it('handles IPv6', () => {
    assert.equal(ipInCidr('2001:db8::1', '2001:db8::/32'), true);
    assert.equal(ipInCidr('2001:db9::1', '2001:db8::/32'), false);
  });

  it('refuses nonsense rather than matching it', () => {
    assert.equal(ipInCidr('not-an-ip', '203.0.113.0/24'), false);
    assert.equal(ipInCidr('203.0.113.7', 'nonsense'), false);
    assert.equal(ipInCidr('203.0.113.7', '203.0.113.0/99'), false);
  });

  it('allows everything when the list is empty', () => {
    const d = decideAllowlist('203.0.113.7', []);
    assert.equal(d.allowed, true);
    assert.equal(d.reason, 'ALLOWLIST_EMPTY');
  });

  it('allows everything when every entry is switched off', () => {
    assert.equal(decideAllowlist('203.0.113.7', [entry('10.0.0.0/8', 0)]).reason, 'ALLOWLIST_EMPTY');
  });

  it('refuses an address outside a non-empty list', () => {
    const d = decideAllowlist('203.0.113.7', [entry('10.0.0.0/8')]);
    assert.equal(d.allowed, false);
    assert.equal(d.reason, 'IP_NOT_ALLOWED');
  });

  it('allows an address inside a non-empty list and names the range', () => {
    const d = decideAllowlist('10.1.2.3', [entry('192.168.0.0/16'), entry('10.0.0.0/8')]);
    assert.equal(d.allowed, true);
    assert.equal(d.matched, '10.0.0.0/8');
  });
});

describe('the audit hash chain', () => {
  const base = {
    occurredAt: new Date('2026-09-21T10:00:00.000Z'),
    actorUuid: 'a1',
    actorEmail: 'a@example.com',
    ip: '203.0.113.7',
    userAgent: 'test',
    permissionKey: 'invoice.void',
    method: 'POST',
    route: '/invoice/void',
    targetType: 'invoice',
    targetId: 'i1',
    companyUuid: 'c1',
    organisationUuid: null,
    changes: { a: 1 },
    outcome: 'refused',
    reason: 'NO_GRANT_FOR_PERMISSION',
    statusCode: 403,
    requestId: 'r1',
    impersonationUuid: null,
    isRead: false,
  };

  it('is deterministic', () => {
    assert.equal(canonicalPayload(base), canonicalPayload({ ...base }));
    assert.equal(rowHash(GENESIS_HASH, canonicalPayload(base)), rowHash(GENESIS_HASH, canonicalPayload(base)));
  });

  it('changes when any recorded field changes', () => {
    const baseline = rowHash(GENESIS_HASH, canonicalPayload(base));
    for (const patch of [
      { outcome: 'allowed' },
      { statusCode: 200 },
      { actorUuid: 'a2' },
      { ip: '198.51.100.1' },
      { permissionKey: 'invoice.issue' },
      { reason: 'ALLOWED' },
      { isRead: true },
      { changes: { a: 2 } },
    ]) {
      assert.notEqual(
        rowHash(GENESIS_HASH, canonicalPayload({ ...base, ...patch })),
        baseline,
        `changing ${JSON.stringify(patch)} did not move the hash`,
      );
    }
  });

  it('changes when the row before it changes', () => {
    const payload = canonicalPayload(base);
    assert.notEqual(rowHash(GENESIS_HASH, payload), rowHash('f'.repeat(64), payload));
  });

  it('reads a date column and a date string the same way', () => {
    assert.equal(
      canonicalPayload(base),
      canonicalPayload({ ...base, occurredAt: '2026-09-21T10:00:00.000Z' }),
    );
  });
});
