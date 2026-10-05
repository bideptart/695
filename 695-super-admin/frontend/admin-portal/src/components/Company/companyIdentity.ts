/* Who a company is, for the top of the Manage drawer: the person who holds
 * the account, how to reach them, and the facts that tell one company from
 * another.
 *
 * WHERE IT COMES FROM. Three answers, none of them made for this:
 *
 *   the Companies list row      name, status, plan, cycle, trial, dates,
 *                               wallet, seats, verified flags, counts
 *   POST admin/company/member/list   asked for the company's EARLIEST user
 *                               (sort_col id, ASC, limit 1)
 *   GET  admin/company/info/:uuid    the company record: city, state, country
 *
 * THE OWNER. The schema has no owner flag. Sign-up makes the founding user an
 * ADMIN with created_by "COMPANY" (AuthController); a company a super-admin
 * creates gets its first user as an ADMIN with created_by "SUPER_ADMIN"
 * (Admin/CompanyController.create). So the earliest user is called the
 * account owner only when it is an administrator made one of those two ways.
 * Anyone else is called what it is - the earliest user - with the reason.
 *
 * A figure or a word the server did not send is null here, and the drawer
 * says "Not available" - never a made-up value.
 *
 * No React and no I/O (tests/company-identity-test.cjs).
 */
import { answerList, answerWith, dayWords, knownCount, knownFlag, knownId, knownText } from "../BackOffice/words";

export interface Person {
  id: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  role: string | null;
  status: string | null;
}

export type OwnerKind = "owner" | "earliest";

export interface Owner {
  person: Person;
  kind: OwnerKind;
  /** "Account owner" / "Earliest user". */
  label: string;
  /** Why it is called that, in a sentence. */
  why: string;
}

/** What the member list says about who holds the account. `null`: no list in the answer. */
export type OwnerAnswer = { state: "found"; owner: Owner } | { state: "none" } | null;

export const OWNER_LABEL = "Account owner";
export const EARLIEST_LABEL = "Earliest user";

const FOUNDING = new Set(["COMPANY", "SUPER_ADMIN"]);

const personOf = (row: Record<string, unknown>): Person => {
  const name = [knownText(row.first_name), knownText(row.last_name)].filter(Boolean).join(" ").trim();
  return {
    id: knownId(row.uuid),
    name: name || null,
    email: knownText(row.email),
    phone: knownText(row.phone),
    role: knownText(row.role),
    status: knownText(row.status),
  };
};

export const readOwner = (body: unknown): OwnerAnswer => {
  const list = answerList(body);
  if (!list) return null;
  const first = list.find((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object");
  if (!first) return { state: "none" };
  const person = personOf(first);
  const admin = /admin/i.test(person.role ?? "");
  const madeBy = (knownText(first.created_by) ?? "").toUpperCase();
  const founding = madeBy === "" || FOUNDING.has(madeBy);
  if (admin && founding) {
    return {
      state: "found",
      owner: {
        person,
        kind: "owner",
        label: OWNER_LABEL,
        why:
          madeBy === "SUPER_ADMIN"
            ? "The company's first user, an administrator, set up with the company by a super-admin."
            : "The person who signed the company up: its first user, an administrator.",
      },
    };
  }
  return {
    state: "found",
    owner: {
      person,
      kind: "earliest",
      label: EARLIEST_LABEL,
      why: !admin
        ? "The company's first user is not an administrator, so is not called the owner."
        : "The company's first user was added by another user, so is not called the owner.",
    },
  };
};

/* ---- the company -------------------------------------------------------------- */

export interface Place {
  /** "Austin, TX, United States"; null when the record has none of the three. */
  text: string | null;
}

/** The company record's city, state and country. `null`: no record in the answer. */
export const readPlace = (body: unknown): Place | null => {
  const record = answerWith(body, ["city", "state", "country", "address", "postal_code", "uuid", "name"]);
  if (!record) return null;
  const parts = [knownText(record.city), knownText(record.state), knownText(record.country)].filter((part): part is string => part !== null);
  /* The same word twice ("Delhi, Delhi") is said once. */
  const seen = new Set<string>();
  const unique = parts.filter((part) => {
    const key = part.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { text: unique.length ? unique.join(", ") : null };
};

/** The record's own counts, for when the list row did not carry them. */
export const readRecordCounts = (body: unknown): { people: number | null; numbers: number | null } | null => {
  const record = answerWith(body, ["members_count", "did_count", "uuid", "name"]);
  if (!record) return null;
  return { people: knownCount(record.members_count), numbers: knownCount(record.did_count) };
};

export interface CompanyFacts {
  id: string | null;
  /** The id cut short to be read: the whole id is what is copied. */
  shortId: string | null;
  since: string | null;
  trial: boolean | null;
  emailVerified: boolean | null;
  paymentVerified: boolean | null;
  people: number | null;
  numbers: number | null;
}

/** What the Companies list row says. Its counts leave out deleted users and numbers. */
export const companyFacts = (row: unknown): CompanyFacts => {
  const company = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
  const id = knownId(company.uuid);
  return {
    id,
    shortId: id === null ? null : id.length > 13 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id,
    since: dayWords(company.created_at),
    trial: knownFlag(company.is_trial),
    emailVerified: knownFlag(company.email_verified),
    paymentVerified: knownFlag(company.payment_verified),
    people: knownCount(company.members_count),
    numbers: knownCount(company.did_count),
  };
};

/** "JS" from "Jane Smith", "A" from "Acme"; null for no name. */
export const initialsOf = (name: string | null): string | null => {
  const words = (name ?? "").trim().split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
  if (!words.length) return null;
  const letters = words.length === 1 ? [words[0]] : [words[0], words[words.length - 1]];
  return letters.map((word) => Array.from(word.replace(/^[^\p{L}\p{N}]+/u, ""))[0] ?? "").join("").toUpperCase() || null;
};

/** The member list question for the earliest user. */
export const earliestUserAsk = (companyUuid: string) => ({ company_uuid: companyUuid, page: 1, limit: 1, sort_col: "id", sort_dir: "ASC" as const });

/* ---- how much of it is shown --------------------------------------------------- */

/* The owner and the plan line are always shown. The rest - the id, customer
 * since, the address, users and numbers, the verified marks, the links into
 * the company's screens and why the owner is called that - is "the details":
 * shown at first on a window tall and wide enough for them and the tab's
 * action together, folded away on a short one or a phone. Whoever opens or
 * folds them is remembered for the rest of the browser session (sessionStorage),
 * whatever the window. Storage that is blocked or full is not an error: the
 * choice then lasts as long as the drawer. */

export const DETAILS_KEY = "backoffice:manage-company:details";

/** Room for the details as well as a tab's inputs and its docked action. */
export const DETAILS_MIN_HEIGHT = 760;
export const DETAILS_MIN_WIDTH = 640;

export const detailsOpenAtFirst = (width: number, height: number): boolean => height >= DETAILS_MIN_HEIGHT && width >= DETAILS_MIN_WIDTH;

type ChoiceStore = { getItem(key: string): string | null; setItem(key: string, value: string): void } | null | undefined;

/** The choice made earlier in this session: true open, false folded, null none (or storage unreadable). */
export const readDetailsChoice = (storage: ChoiceStore): boolean | null => {
  try {
    const said = storage?.getItem(DETAILS_KEY);
    return said === "open" ? true : said === "closed" ? false : null;
  } catch {
    return null;
  }
};

export const writeDetailsChoice = (storage: ChoiceStore, open: boolean): void => {
  try {
    storage?.setItem(DETAILS_KEY, open ? "open" : "closed");
  } catch {
    /* Blocked or full: the choice lasts as long as the drawer. */
  }
};
