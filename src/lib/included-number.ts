/* Giving a person "a number" from People, and saying truthfully what happened.
 *
 * `POST /api/did/assign-number` orders a new number at the carrier for a
 * person and takes no payment. That is right for exactly one thing: the number
 * a seat INCLUDES (`users.did_entitlement_total`, of which
 * `did_entitlement_used` are taken). The server used not to look; since the
 * third round it does, and a seat with none left is answered
 *
 *     422  "This seat has no included number left. Buy a number for it instead."
 *
 * Most seats on the live system have none left, so most presses of "Assign
 * number" now end in that sentence. Three things followed for the portal:
 *
 *   1. A batch could not say who. The route takes several people and answers
 *      with counts and a list of sentences, not names - "Partial success while
 *      assigning numbers" - which the dialog showed as a green message and
 *      closed. So the dialog now asks for ONE PERSON AT A TIME, and each
 *      answer is that person's.
 *   2. Adding a person and giving them a number are two outcomes. The person
 *      exists whatever the second one says, and the words say which happened.
 *   3. Where the page already knows a seat has no included number - the answer
 *      to adding a person carries the new seat's two counts - the step is not
 *      offered for that seat at all.
 *
 * The server's sentence is shown as it was sent. Nothing here invents one.
 *
 * No React and no I/O (tests/included-number-test.cjs).
 */

/** The server's refusal, to recognise it by. It is never printed from here. */
export const NO_INCLUDED_NUMBER_SENTENCE = 'This seat has no included number left. Buy a number for it instead.';

/** Where a number is bought, and where a number the company owns is given to somebody. */
export const NUMBERS_PATH = '/admin-settings/numbers/all';

export type IncludedNumber = 'left' | 'none' | 'unknown';

const wholeNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isInteger(number) ? number : null;
};

/**
 * Whether a seat still has its included number, from what the page was sent.
 *
 * The server's own rule (helpers/exposure: includedNumberLeft): both counts
 * whole numbers, used not negative, and total above used. A row that carries
 * neither count is `unknown` - the People list does not send them - and an
 * unknown seat is offered the step, because refusing to offer on a guess would
 * hide a number the seat is owed.
 */
export const includedNumberOf = (seat: unknown): IncludedNumber => {
  const row = (seat ?? {}) as Record<string, unknown>;
  const total = wholeNumber(row.did_entitlement_total);
  const used = wholeNumber(row.did_entitlement_used);
  if (total === null && used === null) return 'unknown';
  if (total === null || used === null || used < 0) return 'none';
  return total - used > 0 ? 'left' : 'none';
};

export interface SeatPerson {
  uuid?: string;
  first_name?: string;
  last_name?: string;
  extension?: string | number;
  [key: string]: unknown;
}

export const personName = (person: SeatPerson | null | undefined, fallback = 'This person'): string =>
  [person?.first_name, person?.last_name].map((part) => String(part ?? '').trim()).filter(Boolean).join(' ') || fallback;

/** The people the step may be offered for, and the people it may not. */
export const splitByIncludedNumber = <T extends SeatPerson>(people: T[] | null | undefined): { offer: T[]; none: T[] } => {
  const offer: T[] = [];
  const none: T[] = [];
  for (const person of people || []) (includedNumberOf(person) === 'none' ? none : offer).push(person);
  return { offer, none };
};

const namesOf = (people: SeatPerson[]): string => {
  const names = people.map((person) => personName(person));
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
};

export interface AddedPrompt {
  header: string;
  /** What has happened and what has not. */
  text: string;
  /** Whether "assign a number now" is offered at all. */
  offerAssign: boolean;
  /** The button that opens the number step, when it is offered. */
  assignText: string;
  /** The sentence about the people the step is not offered for; '' when there are none. */
  buyText: string;
}

/**
 * What the wizard says once people have been added.
 *
 * They ARE added: that is said first and without condition. Whether the
 * number step is offered depends on the seats - it is offered for the people
 * whose seat has an included number left (or does not say), and the people
 * whose seat has none are named, with where a number is bought for them.
 */
export const addedPrompt = (people: SeatPerson[] | null | undefined): AddedPrompt => {
  const list = people || [];
  const one = list.length === 1;
  const { offer, none } = splitByIncludedNumber(list);
  const header = one ? 'Person added' : 'People added';
  const signIn = one ? 'They can sign in now, but they have no phone number yet.' : 'They can sign in now, but they have no phone numbers yet.';

  if (!none.length) {
    return {
      header,
      text: one
        ? `${signIn} Calls to them will not connect until one is assigned.`
        : `${signIn} Calls to them will not connect until each has one assigned.`,
      offerAssign: true,
      assignText: one ? 'Assign a number now' : 'Assign numbers now',
      buyText: '',
    };
  }

  const buyText =
    `${namesOf(none)}: ${none.length === 1 ? 'this seat has' : 'these seats have'} no included number left, so a new one cannot be given here. ` +
    `Buy a number in Numbers, or give ${none.length === 1 ? 'them' : 'each of them'} one the company already owns.`;

  if (!offer.length) {
    return {
      header,
      text: `${signIn} Calls to them will not connect until ${one ? 'one is' : 'each has one'} assigned.`,
      offerAssign: false,
      assignText: '',
      buyText,
    };
  }
  return {
    header,
    text: `${signIn} Calls to them will not connect until each has one assigned.`,
    offerAssign: true,
    assignText: offer.length === 1 ? `Assign a number to ${personName(offer[0])} now` : `Assign numbers to ${offer.length} of them now`,
    buyText,
  };
};

/* ---- one person's answer --------------------------------------------------- */

export interface AssignAnswer {
  /** Whether this person now has the number. */
  assigned: boolean;
  /** The server's sentence, as it was sent; a plain one only where it sent none. */
  message: string;
  /** Refused because the seat has no included number left. */
  noIncludedNumber: boolean;
}

const sentence = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const errorsOf = (bag: any): string[] => {
  const list = bag?.errors ?? bag?.result?.errors;
  return Array.isArray(list) ? list.map(sentence).filter(Boolean) : [];
};

/**
 * Read the answer to a request that named ONE person.
 *
 * `outcome` is what the request settled as: `{ ok: true, response }` for a
 * 2xx, `{ ok: false, error }` for anything else. A 2xx is not taken at its
 * word: the route answers 200 "Partial success" when some of a batch failed,
 * and a 200 that carries an error for the one person asked about is a refusal.
 */
export const assignAnswerOf = (
  outcome: { ok: true; response: unknown } | { ok: false; error: unknown },
): AssignAnswer => {
  if (outcome.ok) {
    const body = (outcome.response as any)?.data ?? outcome.response;
    const errors = errorsOf(body?.data);
    const succeeded = wholeNumber(body?.data?.result?.successCount);
    if (errors.length && succeeded !== null && succeeded < 1) {
      return { assigned: false, message: errors[0], noIncludedNumber: errors.includes(NO_INCLUDED_NUMBER_SENTENCE) };
    }
    if (body?.success === false) {
      const message = sentence(body?.message) || errors[0] || 'The number could not be assigned.';
      return { assigned: false, message, noIncludedNumber: message === NO_INCLUDED_NUMBER_SENTENCE || errors.includes(NO_INCLUDED_NUMBER_SENTENCE) };
    }
    return { assigned: true, message: sentence(body?.data?.message) || 'Number assigned.', noIncludedNumber: false };
  }

  const body = (outcome.error as any)?.response?.data;
  const errors = errorsOf(body?.data);
  /* The reason for this person, where the server gave one; its headline
     otherwise. "Unable to assign number(s)." is the headline it uses when the
     reasons differ, and for one person the reason is the better answer. */
  const headline = sentence(body?.message) || sentence(body?.error?.message);
  const message = errors[0] || headline || 'The number could not be assigned. Nothing was changed.';
  return {
    assigned: false,
    message,
    noIncludedNumber: message === NO_INCLUDED_NUMBER_SENTENCE || headline === NO_INCLUDED_NUMBER_SENTENCE || errors.includes(NO_INCLUDED_NUMBER_SENTENCE),
  };
};

/* ---- everybody's answers --------------------------------------------------- */

export interface AssignOutcome extends AssignAnswer {
  uuid: string;
  name: string;
  /** The number asked for, as the picker showed it. */
  number: string;
}

export interface AssignReport {
  allAssigned: boolean;
  noneAssigned: boolean;
  /** One sentence for the whole press. */
  headline: string;
  /** One line a person, in the order they were asked for. */
  lines: { uuid: string; ok: boolean; text: string }[];
  /** Somebody was refused for having no included number: say where one is bought. */
  offerBuy: boolean;
  /** The people who were not given a number, for another try. */
  refused: string[];
}

/**
 * What to say after a press that asked for several people, one at a time.
 *
 * Each person gets their own line: given the number, or not, with the server's
 * sentence. The headline counts both, and never says "assigned" about somebody
 * who was refused. That these people exist is not in question here and the
 * words do not put it there: only the number is "not given".
 */
export const assignReport = (outcomes: AssignOutcome[]): AssignReport => {
  const given = outcomes.filter((outcome) => outcome.assigned);
  const refused = outcomes.filter((outcome) => !outcome.assigned);
  const count = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

  let headline: string;
  if (!refused.length) headline = given.length === 1 ? 'Number assigned.' : `${given.length} numbers assigned.`;
  else if (!given.length) {
    headline = outcomes.length === 1
      ? `${outcomes[0].name} was not given a number.`
      : `Nobody was given a number: ${count(refused.length)} refused.`;
  } else {
    headline = `${count(given.length)} given a number, ${count(refused.length)} not.`;
  }

  return {
    allAssigned: refused.length === 0 && given.length > 0,
    noneAssigned: given.length === 0,
    headline,
    lines: outcomes.map((outcome) => ({
      uuid: outcome.uuid,
      ok: outcome.assigned,
      text: outcome.assigned
        ? `${outcome.name} was given ${outcome.number || 'a number'}.`
        : `${outcome.name} was not given a number. ${outcome.message}`,
    })),
    offerBuy: refused.some((outcome) => outcome.noIncludedNumber),
    refused: refused.map((outcome) => outcome.uuid),
  };
};
