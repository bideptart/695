/*
 * What the mocked admin API answers about a company's people and address, for
 * the Manage drawer's identity block.
 *
 * WHERE THE SHAPES CAME FROM. POST admin/company/member/list is
 * Admin/CompanyController.memberList of the admin API: a paged list of users
 * - uuid, first_name, last_name, email, phone, extension, role (the role's
 * own name when the user has one), role_uuid, status, profile, company_uuid,
 * created_by - ordered by `sort_col` / `sort_dir`. Sign-up makes the first
 * user an ADMIN with created_by "COMPANY" (AuthController); a company a
 * super-admin creates gets its first user as an ADMIN with created_by
 * "SUPER_ADMIN". The Companies list row and GET admin/company/info carry
 * members_count, and the record carries city, state and country.
 *
 * THE PEOPLE ARE MADE UP, at addresses that cannot exist (.test.invalid).
 */
/* The companies of api-mock.ts (COMPANY), named again here so the two files do not import each other. */
const C = {
  ACME: "company-acme-dental",
  BOLT: "company-bolt-logistics",
  CEDAR: "company-cedar-support",
  DUNE: "company-dune-outbound",
  EMBER: "company-ember-clinic",
} as const;

type Json = Record<string, unknown>;

const person = (id: number, first: string, last: string, email: string, extra: Json = {}): Json => ({
  id,
  uuid: `user-${id}`,
  first_name: first,
  last_name: last,
  email,
  phone: null,
  extension: String(100 + id),
  role: "AGENT",
  role_uuid: null,
  status: "ACTIVE",
  profile: null,
  created_by: "ADMIN",
  ...extra,
});

/** Each company's users, in the order they were made (by id). */
export const MEMBERS: Record<string, Json[]> = {
  [C.ACME]: [
    person(11, "Priya", "Raman", "priya.raman@acme-dental.test.invalid", { role: "ADMIN", created_by: "COMPANY", phone: "+1 415 555 0142" }),
    person(12, "Tom", "Okafor", "tom.okafor@acme-dental.test.invalid"),
  ],
  /* Its first user is not an administrator: called the earliest user, not the owner. */
  [C.BOLT]: [person(21, "Lars", "Berg", "lars.berg@bolt-logistics.test.invalid", { role: "AGENT", created_by: "ADMIN" })],
  /* No users at all. */
  [C.CEDAR]: [],
  /* A very long address. */
  [C.DUNE]: [
    person(41, "Maximiliana", "Featherstonehaugh-Montgomery", "maximiliana.featherstonehaugh-montgomery.accounts-payable@dune-outbound-telemarketing.test.invalid", {
      role: "Admin",
      created_by: "COMPANY",
    }),
  ],
  /* Set up by a super-admin. */
  [C.EMBER]: [person(51, "Elif", "Kaya", "elif.kaya@ember-clinic.test.invalid", { role: "ADMIN", created_by: "SUPER_ADMIN", phone: "+44 20 7946 0958" })],
};

/** What the list row and the record add for each company. */
export const COMPANY_EXTRAS: Record<string, Json> = {
  [C.ACME]: { members_count: 2, city: "Austin", state: "TX", country: "United States" },
  [C.BOLT]: { members_count: 1, city: "Rotterdam", state: null, country: "Netherlands" },
  [C.CEDAR]: { members_count: 0, city: null, state: null, country: null },
  [C.DUNE]: { members_count: 1, city: "Phoenix", state: "AZ", country: "United States" },
  [C.EMBER]: { members_count: 1, city: "London", state: "London", country: "United Kingdom" },
};

/** One page of a company's users, ordered as asked. */
export const memberPage = (rows: Json[], body: Json | null): { rows: Json[]; total: number } => {
  const page = Math.max(1, Number(body?.page) || 1);
  const limit = Math.max(1, Number(body?.limit) || 25);
  const column = String(body?.sort_col || "id");
  const down = String(body?.sort_dir || "DESC").toUpperCase() === "DESC";
  const ordered = rows.slice().sort((a, b) => {
    const x = a[column] as number | string;
    const y = b[column] as number | string;
    return (x < y ? -1 : x > y ? 1 : 0) * (down ? -1 : 1);
  });
  return { rows: ordered.slice((page - 1) * limit, page * limit), total: rows.length };
};
