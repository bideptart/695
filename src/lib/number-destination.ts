/* A number with nowhere to send its callers, and what an admin is told.
 *
 * WHY THIS STATE EXISTS AT ALL — it is not a bug
 *
 * C7 changed what happens when a person is removed: a number loses its OWNER
 * and keeps its routing. That is the right behaviour and it is what stopped
 * live data loss. But a number can still end up with no destination — it was
 * never given one, or its forwarding was removed on purpose — and today the
 * list shows that as a "Set Forwarding" link with nothing saying what happens
 * to somebody who rings it in the meantime.
 *
 * The answer depends on the office, and it is not the same answer twice:
 *   the office (or, with none of its own, the company's default office) has
 *   routing set     ->  callers reach that office's main line. Nothing is
 *                       broken; the number just is not pointed anywhere of its
 *                       own.
 *   it has not      ->  callers hear an error. That is a customer hearing a
 *                       dead line, and it deserves a warning, not a link.
 *
 * WHAT THIS MODULE IS NOT
 *
 * It does not decide routing and it does not talk to the switch. It reads what
 * the number and the office already carry and turns it into one sentence. The
 * office fallback it describes is the one C13's call router implements; if that
 * lane's work is not deployed, the first sentence describes an intention rather
 * than a behaviour, which is why `office_routed` is a fact the CALLER supplies
 * rather than something guessed here.
 *
 * No React, no I/O. tests/number-destination-test.cjs proves it.
 */

/** Everything this needs off a number row. */
export interface NumberRow {
  /* `did_numbers.forward_call_actions`, as it arrives: a JSON string, an
     object, null, or the empty string. All four turn up. */
  forward_call_actions?: unknown;
  /* The office the number was bought into. Null is common and is why the
     default office matters. */
  site_uuid?: string | null;
  is_fax_enabled?: boolean | number | null;
}

/** Everything this needs off an office. */
export interface DestinationOffice {
  uuid: string;
  name: string;
  /* Whether this office has a main-line route of its own — a first action and
     somewhere for a caller to land. Supplied by the caller because it is the
     hours-and-routing lane's fact, not this module's. */
  office_routed?: boolean;
  is_default?: boolean | number | string | null;
}

export type DestinationState = 'ROUTED' | 'FALLS_BACK_TO_OFFICE' | 'NOWHERE' | 'FAX';

export interface DestinationVerdict {
  state: DestinationState;
  /** One sentence for the row and for the editor. Empty when nothing is wrong. */
  message: string;
  /** True when the row should draw attention to itself. */
  warn: boolean;
  /** The office callers would reach, when there is one. */
  office?: DestinationOffice;
}

/* The same defensive parse the numbers table already does inline: an unguarded
   JSON.parse here throws during render, and one malformed row would blank the
   whole table rather than that single cell. */
const parseActions = (raw: unknown): Record<string, any> => {
  if (!raw) return {};
  if (typeof raw === 'object') return raw as Record<string, any>;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

const isDefault = (office: DestinationOffice): boolean => {
  const value = office.is_default;
  if (value === true || value === 1) return true;
  const text = String(value ?? '').trim().toLowerCase();
  return text === '1' || text === 'true' || text === 'y' || text === 'yes';
};

/**
 * Has this number been told where to send a caller?
 *
 * A destination is a `type` with something in it. An empty object, an entry
 * with no type, and a type of NONE or HANGUP all read as "no destination" —
 * the last two because they are stored shapes that mean the slot was cleared,
 * not a choice somebody made about this number.
 */
export const hasDestination = (row: NumberRow): boolean => {
  const actions = parseActions(row?.forward_call_actions);
  const slot = actions?.call_handling?.business_hours;
  if (!slot || typeof slot !== 'object') return false;
  const type = String((slot as any).type || '').trim().toUpperCase();
  if (!type || type === 'NONE' || type === 'HANGUP') return false;
  return true;
};

/**
 * Which office a caller would land on: the number's own, or the company's
 * default. Null when neither can be found — and null is never quietly turned
 * into "the first office in the list", because guessing an office is how a
 * caller ends up somewhere nobody expected.
 */
export const fallbackOffice = (
  row: NumberRow,
  offices: DestinationOffice[],
): DestinationOffice | null => {
  const own = row?.site_uuid ? offices.find((office) => office.uuid === row.site_uuid) : undefined;
  if (own) return own;
  return offices.find(isDefault) || null;
};

/**
 * The one sentence the list row and the editor both show.
 *
 * The wording is deliberately about the CALLER, not about the record. "No
 * destination set" tells an admin about a field; "callers hear an error" tells
 * them what a customer is experiencing right now, which is the thing that gets
 * fixed today rather than next week.
 */
export const describeDestination = (
  row: NumberRow,
  offices: DestinationOffice[],
): DestinationVerdict => {
  if (row?.is_fax_enabled) {
    return { state: 'FAX', message: '', warn: false };
  }

  if (hasDestination(row)) {
    return { state: 'ROUTED', message: '', warn: false };
  }

  const office = fallbackOffice(row, offices) || undefined;

  if (office && office.office_routed) {
    return {
      state: 'FALLS_BACK_TO_OFFICE',
      message: `This number has no destination. Callers reach ${office.name}'s main line.`,
      warn: false,
      office,
    };
  }

  return {
    state: 'NOWHERE',
    message: 'This number has no destination. Callers hear an error until you choose one.',
    warn: true,
    office,
  };
};

/** Whether to offer the "Choose a destination" button beside the message. */
export const needsDestination = (verdict: DestinationVerdict): boolean =>
  verdict.state === 'FALLS_BACK_TO_OFFICE' || verdict.state === 'NOWHERE';

/** How many numbers in a list are in each state, for a banner above the table. */
export const countByState = (
  rows: NumberRow[],
  offices: DestinationOffice[],
): Record<DestinationState, number> => {
  const out: Record<DestinationState, number> = {
    ROUTED: 0, FALLS_BACK_TO_OFFICE: 0, NOWHERE: 0, FAX: 0,
  };
  rows.forEach((row) => {
    out[describeDestination(row, offices).state] += 1;
  });
  return out;
};
