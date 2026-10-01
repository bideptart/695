/**
 * A DEPARTMENT's own voicemail box — the browser half of C10's group mailbox.
 *
 * AUDIT D-12 was that the switch half is correct, well tested, and wired to a
 * record that can never feed it: nothing anywhere WROTE a mailbox onto a
 * department. This is that writer's rule, kept out of the screen so it can be
 * tested without one.
 *
 * WHERE IT LIVES, decided from the live schema on 181 and not assumed:
 *
 *     ring_groups.forward_call_actions.voicemail
 *         = { enabled, extension, greeting: { enabled, value, label } }
 *
 * `ring_groups` has no `settings` column in ANY of the 83 tenant schemas.
 * `forward_call_actions` is the json column the Departments screen already
 * writes whole, `department_record` already SELECTs it, and the switch's
 * `group_mailbox.py` reads exactly this shape. Nothing is migrated.
 *
 * WHAT A DEPARTMENT SAVES TODAY, and why this is not it. The Departments
 * screen's only voicemail-shaped control is the no-answer FAILOVER, stored at
 * `forward_call_actions.call_handling.failover`. On 181 three of the four
 * departments that mention voicemail at all point it at
 * `{"type":"VOICEMAIL","label":"My Voicemail","value":"1000"}` — somebody
 * else's mailbox, usually the account owner's. That is precisely the control
 * the spec names: a department nobody answers must reach ITS mailbox and ITS
 * greeting, "not the account owner's". The failover is left exactly where it
 * is and becomes the SECOND choice, which is what the switch patch does too.
 */

import {
  checkExtension,
  normaliseExtension,
  type ExtensionCheck,
  type ExtensionHolder,
  type ExtensionPool,
  type OfficePrefix,
} from '@/lib/extension-pool';

/** One greeting choice, in the shape every other greeting control stores. */
export interface MailboxGreeting {
  enabled: boolean;
  value: string;
  label: string;
}

export interface DepartmentMailbox {
  enabled: boolean;
  /** "" means "use the department's own extension". */
  extension: string;
  greeting: MailboxGreeting;
}

export const EMPTY_GREETING: MailboxGreeting = { enabled: false, value: '', label: '' };

export const EMPTY_MAILBOX: DepartmentMailbox = {
  enabled: false,
  extension: '',
  greeting: EMPTY_GREETING,
};

const asObject = (value: unknown): Record<string, any> => {
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, any>) : {};
};

const text = (value: unknown): string => (value === null || value === undefined ? '' : String(value).trim());

/** A select control hands back either a bare string or a {label,value} pair. */
const readGreeting = (raw: unknown): MailboxGreeting => {
  const node = asObject(raw);
  const inner = asObject(node.value);
  const value = text(inner.value || node.value);
  return {
    enabled: node.enabled === true && value !== '',
    value,
    label: text(inner.label || node.label),
  };
};

/**
 * The stored mailbox, out of whatever `forward_call_actions` holds.
 *
 * Absent is OFF, deliberately and to match `group_mailbox_enabled()` on the
 * switch: switching voicemail on for every department on the platform because
 * a key is missing would change where live calls land.
 */
export const readDepartmentMailbox = (forwardCallActions: unknown): DepartmentMailbox => {
  const node = asObject(asObject(forwardCallActions).voicemail);
  return {
    enabled: node.enabled === true,
    extension: normaliseExtension(node.extension),
    greeting: readGreeting(node.greeting),
  };
};

/**
 * What the department editor's save puts at `forward_call_actions.voicemail`.
 *
 * `null` means "write no voicemail key at all", which is what a department
 * that has never been given a mailbox must stay as — byte-identical to today.
 */
export const departmentMailboxPayload = (mailbox: DepartmentMailbox | null | undefined): Record<string, any> | null => {
  const value = mailbox || EMPTY_MAILBOX;
  if (!value.enabled && !value.extension && !value.greeting.value) return null;
  return {
    enabled: value.enabled === true,
    extension: normaliseExtension(value.extension),
    greeting: {
      enabled: value.greeting.enabled === true && text(value.greeting.value) !== '',
      value: text(value.greeting.value),
      label: text(value.greeting.label),
    },
  };
};

/**
 * The extension this mailbox files messages under.
 *
 * Same ladder as `group_mailbox_extension()` on the switch: the mailbox's own
 * extension first (a department may be given a mailbox extension without being
 * dialable itself), then the department's own. "" when it has neither, and the
 * switch then REFUSES the mailbox rather than half-building one.
 */
export const departmentMailboxExtension = (
  mailbox: DepartmentMailbox | null | undefined,
  departmentExtension: unknown,
): string =>
  normaliseExtension((mailbox || EMPTY_MAILBOX).extension) || normaliseExtension(departmentExtension);

export interface MailboxExtensionInput {
  mailbox: DepartmentMailbox | null | undefined;
  departmentExtension: unknown;
  department_uuid?: string | null;
  site_uuid?: string | null;
  pool?: ExtensionPool | null;
  offices?: OfficePrefix[];
  holders: ExtensionHolder[];
}

/**
 * May this mailbox have this extension? C12's rules, not a second set.
 *
 * A mailbox that simply uses the department's OWN extension is not asking for
 * anything new, so it is never refused for being in use — the department is
 * the holder. Only a mailbox given an extension of its own is checked against
 * the pool, the office slice and every other holder.
 */
export const checkMailboxExtension = (input: MailboxExtensionInput): ExtensionCheck => {
  const own = normaliseExtension((input.mailbox || EMPTY_MAILBOX).extension);
  if (!own) return { ok: true };
  if (own === normaliseExtension(input.departmentExtension)) return { ok: true };
  return checkExtension({
    extension: own,
    site_uuid: input.site_uuid ?? null,
    pool: input.pool ?? null,
    offices: input.offices || [],
    holders: input.holders,
    ignore_uuid: input.department_uuid ?? null,
  });
};

/**
 * The one sentence a department editor shows about its mailbox, or "" when
 * there is nothing to say. Never a promise: every branch here describes
 * something the switch actually does with these bytes.
 */
export const describeDepartmentMailbox = (
  mailbox: DepartmentMailbox | null | undefined,
  departmentExtension: unknown,
): string => {
  const value = mailbox || EMPTY_MAILBOX;
  if (!value.enabled) {
    return 'Callers who reach nobody here go wherever the no-answer rule below sends them.';
  }
  const extension = departmentMailboxExtension(value, departmentExtension);
  if (!extension) {
    return 'Give this department an extension first. Without one nothing could ever read its messages.';
  }
  const greeting = value.greeting.enabled && value.greeting.value
    ? `its own greeting${value.greeting.label ? ` (${value.greeting.label})` : ''}`
    : "the company's greeting, or the standard one if the company has not set any";
  return `Callers who reach nobody here leave a message on ${extension}, and hear ${greeting}.`;
};
