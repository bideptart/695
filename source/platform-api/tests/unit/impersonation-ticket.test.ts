import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { describe, it } from 'node:test';

process.env['ADMIN_JWT_SECRET'] = 'ticket-test-admin-secret-'.padEnd(64, 'A');
process.env['JWT_SECRET'] = 'ticket-test-customer-secret-'.padEnd(64, 'B');
process.env['MFA_ENC_KEY'] = 'b'.repeat(64);
process.env['DB_USER'] = 'unused';
process.env['CAPTCHA_PROVIDER'] = 'test';

import { config } from '../../src/config/env';
import {
  TICKET_AUDIENCE,
  TICKET_ISSUER,
  TICKET_MAX_LIFETIME_SECONDS,
  TicketError,
  hashTicket,
  mintTicket,
  verifyTicket,
} from '../../src/modules/impersonation/ticket';
import { PLATFORM_AUDIENCE, mintPlatformToken } from '../../src/services/tokens';
import { pa2VerifyTicket } from '../fixtures/pa2-verify-ticket';

const input = {
  sessionUuid: randomUUID(),
  adminUuid: randomUUID(),
  adminSessionUuid: randomUUID(),
  companyUuid: randomUUID(),
  targetUserUuid: randomUUID(),
};

describe('the impersonation ticket, as agreed with lane PA-2', () => {
  it('carries the agreed claim names', () => {
    const { ticket } = mintTicket(input);
    const decoded = jwt.decode(ticket) as Record<string, unknown>;
    assert.equal(decoded['sid'], input.sessionUuid);
    assert.equal(decoded['admin_uuid'], input.adminUuid);
    assert.equal(decoded['admin_session_uuid'], input.adminSessionUuid);
    assert.equal(decoded['company_uuid'], input.companyUuid);
    assert.equal(decoded['user_uuid'], input.targetUserUuid);
    assert.equal(typeof decoded['jti'], 'string');
    assert.equal(decoded['aud'], TICKET_AUDIENCE);
    assert.equal(decoded['iss'], TICKET_ISSUER);
  });

  it('is HS256 over ADMIN_JWT_SECRET', () => {
    const { ticket } = mintTicket(input);
    const header = JSON.parse(Buffer.from(ticket.split('.')[0] as string, 'base64url').toString()) as {
      alg: string;
    };
    assert.equal(header.alg, 'HS256');
    assert.doesNotThrow(() => jwt.verify(ticket, config().adminJwtSecret));
    assert.throws(() => jwt.verify(ticket, config().customerJwtSecret as string));
  });

  it('never lives longer than sixty seconds, even if asked to', () => {
    const { lifetimeSeconds } = mintTicket({ ...input, lifetimeSeconds: 3600 });
    assert.equal(lifetimeSeconds, TICKET_MAX_LIFETIME_SECONDS);
  });

  // The point of this file: our issuer and their verifier agree.
  it('passes lane PA-2\'s verifier unchanged', () => {
    const { ticket } = mintTicket(input);
    const verdict = pa2VerifyTicket(ticket, config().adminJwtSecret);
    assert.equal(verdict.ok, true, `PA-2 refused our ticket: ${JSON.stringify(verdict)}`);
    assert.ok(verdict.ok);
    assert.equal(verdict.claims.sid, input.sessionUuid);
    assert.equal(verdict.claims.adminUuid, input.adminUuid);
    assert.equal(verdict.claims.adminSessionUuid, input.adminSessionUuid);
    assert.equal(verdict.claims.companyUuid, input.companyUuid);
    assert.equal(verdict.claims.targetUserUuid, input.targetUserUuid);
  });

  // Control: their verifier is actually capable of refusing something.
  it('is refused by PA-2\'s verifier when signed with the wrong key', () => {
    const { ticket } = mintTicket(input);
    const verdict = pa2VerifyTicket(ticket, 'a-different-secret-'.padEnd(64, 'Z'));
    assert.equal(verdict.ok, false);
  });

  it('is refused by PA-2\'s verifier once it has expired', () => {
    const { ticket } = mintTicket(input);
    const verdict = pa2VerifyTicket(ticket, config().adminJwtSecret, Date.now() + 120_000);
    assert.equal(verdict.ok, false);
  });

  it('refuses a platform session token presented as a ticket', () => {
    const { token } = mintPlatformToken({
      adminUuid: input.adminUuid,
      sessionUuid: input.adminSessionUuid,
      email: 'a@example.test',
      mfaPassed: true,
    });
    assert.notEqual(PLATFORM_AUDIENCE, TICKET_AUDIENCE);
    assert.throws(() => verifyTicket(token), TicketError);
    assert.equal(pa2VerifyTicket(token, config().adminJwtSecret).ok, false);
  });
});

describe('our own verifier', () => {
  it('accepts what we mint', () => {
    const { ticket } = mintTicket(input);
    const claims = verifyTicket(ticket);
    assert.equal(claims.sid, input.sessionUuid);
  });

  it('refuses a tampered ticket', () => {
    const { ticket } = mintTicket(input);
    const parts = ticket.split('.');
    assert.throws(() => verifyTicket(`${parts[0]}.${parts[1]}.${'x'.repeat(43)}`), TicketError);
  });

  it('refuses an expired ticket', () => {
    const { ticket } = mintTicket(input);
    assert.throws(() => verifyTicket(ticket, Date.now() + 120_000), TicketError);
  });

  it('refuses a ticket minted for longer than the maximum', () => {
    const overlong = jwt.sign(
      {
        jti: randomUUID(),
        sid: input.sessionUuid,
        admin_uuid: input.adminUuid,
        admin_session_uuid: input.adminSessionUuid,
        company_uuid: input.companyUuid,
        user_uuid: input.targetUserUuid,
      },
      config().adminJwtSecret,
      { algorithm: 'HS256', audience: TICKET_AUDIENCE, issuer: TICKET_ISSUER, expiresIn: 3600 },
    );
    assert.throws(
      () => verifyTicket(overlong),
      (err: unknown) => {
        assert.equal((err as TicketError).code, 'TICKET_LIFETIME_TOO_LONG');
        return true;
      },
    );
    assert.equal(pa2VerifyTicket(overlong, config().adminJwtSecret).ok, false);
  });

  it('refuses a ticket missing a required claim', () => {
    const thin = jwt.sign({ jti: randomUUID(), sid: input.sessionUuid }, config().adminJwtSecret, {
      algorithm: 'HS256',
      audience: TICKET_AUDIENCE,
      issuer: TICKET_ISSUER,
      expiresIn: 60,
    });
    assert.throws(() => verifyTicket(thin), TicketError);
    assert.equal(pa2VerifyTicket(thin, config().adminJwtSecret).ok, false);
  });

  it('hashes the whole ticket string, so a stored hash identifies one ticket', () => {
    const a = mintTicket(input).ticket;
    const b = mintTicket(input).ticket;
    assert.notEqual(hashTicket(a), hashTicket(b));
    assert.equal(hashTicket(a), hashTicket(a));
    assert.equal(hashTicket(a).length, 64);
  });
});
