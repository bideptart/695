/* Per-office billing contact and per-office emergency address.
 *
 * WHERE THIS LIVES, AND WHY
 * -------------------------
 * Measured on the backend host 104.131.68.96 (hostname `Unified-Backend`),
 * 29 September 2026:
 *
 *   information_schema, all 85 schemas
 *     column_name LIKE '%emergency%' OR LIKE '%e911%'   ->  0
 *     table_name  LIKE '%emergenc%'  OR LIKE '%e911%'   ->  0
 *     CONTROL column_name LIKE '%address%'              -> 22 columns
 *     CONTROL table_name  LIKE '%address%'              ->  2 tables
 *     CONTROL table_name  LIKE '%site%'                 ->  6 tables
 *
 *   mycountrymobile_db.sites, 20 columns, none of them a billing contact and
 *   none of them an emergency address. 99 live rows, 84 companies, 0 with a
 *   NULL company_uuid.
 *
 * So an office record has nowhere to put either of these things. Two homes were
 * considered:
 *
 *   A. `mycountrymobile_db.site_policy_sections` — exactly the right shape
 *      (company_uuid, site_uuid, section, settings JSON, version, updated_by,
 *      updated_by_name). It EXISTS and holds 0 rows. But `site_policy_sections`
 *      appears in ZERO deployed .js files under /var/www/prod/default-api/dist
 *      on 104.131.68.96 (control: the string "sites" appears in 3), so nothing
 *      on the running backend can read or write it. Using it needs a backend
 *      build and a deploy, and this lane may not deploy.
 *
 *   B. the per-tenant `user_template` row named "Company Default", whose
 *      `settings` column is a free-form JSON blob. That row is already the
 *      agreed home for company-wide settings (see src/lib/company-defaults.ts),
 *      the upsert/list endpoints are live, and — this is the part that matters —
 *      `user_template` lives in EACH TENANT'S OWN DATABASE (`mcm_*`), while
 *      `sites` lives in the one shared `mycountrymobile_db`. Storing per-office
 *      contacts in B therefore makes a cross-tenant read structurally
 *      impossible, which is more than the sites table itself manages today.
 *
 * B is what ships. A is written as a migration and NOT RUN — see
 * backend-patches/default-api/migrations-lane-v/.
 *
 * The blob key is `office_contacts`, a map from site uuid to that office's two
 * records. On the newer per-section store each top-level key becomes its own
 * row with its own version, so `office_contacts` is one versioned section and a
 * second tab holding an older copy is refused rather than allowed to overwrite.
 *
 * WHAT THE EMERGENCY ADDRESS DOES AND DOES NOT DO
 * -----------------------------------------------
 * It is captured, validated and stored. It is NOT registered with a carrier,
 * and nothing in the call path reads it. Dialling an emergency number from this
 * platform does not send responders to this address. `routed` is therefore
 * hard-wired to false and is never computed from anything: the day something
 * really does route on it, that is a deliberate code change here, not a value
 * that drifted true.
 *
 * This is not a routine caveat. Module 1 found the sign-up screen already
 * telling customers their address is where emergency calls are sent while
 * nothing registers it. Every string in EMERGENCY_COPY exists so that never
 * happens twice.
 */

/* ------------------------------------------------------------------ shapes */

export const OFFICE_CONTACTS_SECTION = 'office_contacts';
export const OFFICE_CONTACTS_SCHEMA_VERSION = 1;

/** Who is asking. `can_edit` is the resolved permission, not a role name. */
export interface OfficeContactsActor {
  user_uuid: string;
  company_uuid: string;
  name?: string;
  can_view: boolean;
  can_edit: boolean;
}

/** An office as the site list returns it. `company_uuid` is what scopes it. */
export interface OfficeRef {
  uuid: string;
  company_uuid?: string | null;
  name?: string | null;
}

export interface OfficeBillingContact {
  schema_version: number;
  /** true means "this office is billed through the company contact". */
  use_company_billing: boolean;
  full_name: string;
  email: string;
  phone: string;
  job_title: string;
  purchase_order_ref: string;
  updated_at: string;
  updated_by: string;
  updated_by_name: string;
}

export interface OfficeEmergencyAddress {
  schema_version: number;
  address_line_1: string;
  address_line_2: string;
  city: string;
  state: string;
  postal_code: string;
  country: string;
  callback_number: string;
  /** ALWAYS false. Never computed. See the header. */
  routed: false;
  /** The admin was shown, and confirmed, that this does not route. */
  acknowledged_not_routed: true;
  updated_at: string;
  updated_by: string;
  updated_by_name: string;
}

export interface OfficeContactsRecord {
  billing_contact: OfficeBillingContact | null;
  emergency_address: OfficeEmergencyAddress | null;
}

/** One line per save, so an auditor can see who changed what and when. */
export interface OfficeContactsAudit {
  action: 'office_contacts.save';
  section: typeof OFFICE_CONTACTS_SECTION;
  site_uuid: string;
  site_name: string;
  company_uuid: string;
  actor_uuid: string;
  actor_name: string;
  at: string;
  parts: Array<'billing_contact' | 'emergency_address'>;
  /** Field names only. Never the values — this record may be read widely. */
  fields_changed: string[];
  /** The section version this save was written against, when one is known. */
  based_on_version: number | null;
}

export type OfficeContactsRefusalCode =
  | 'NO_PERMISSION'
  | 'WRONG_COMPANY'
  | 'UNKNOWN_OFFICE'
  | 'NO_OFFICE_SELECTED'
  | 'STALE_SAVE'
  | 'NOT_ACKNOWLEDGED'
  | 'INVALID';

export interface OfficeContactsRefusal {
  code: OfficeContactsRefusalCode;
  message: string;
  /** Field-level messages, when the refusal is INVALID. */
  errors?: Record<string, string>;
}

/* -------------------------------------------------------------- the wording */

export const EMERGENCY_COPY = {
  /** Shown above the form, before anything is typed. */
  heading: 'Emergency address for this office',
  /** The one sentence that must never soften. */
  whatItDoes:
    'We store this address against this office so your administrators can see where the office is. We do NOT register it with an emergency service, and calling an emergency number from this platform will NOT send responders here.',
  /** What the admin has to arrange instead. */
  whatToDoInstead:
    'Everyone at this office should keep another way to call the emergency services — a mobile phone or a normal landline.',
  /** The tick box label. Saving is refused until this is ticked. */
  acknowledgement:
    'I understand this address is stored for reference only and does not route emergency calls.',
  /** The status line beside a stored address. */
  storedNotRegistered: 'Stored for reference. Not registered for emergency calls.',
  /** The status line when nothing is stored. */
  nothingStored: 'No emergency address stored for this office.',
  /** The save toast. */
  saved: 'Emergency address saved for this office. It is stored, not registered.',
} as const;

export const BILLING_COPY = {
  heading: 'Billing contact for this office',
  whatItDoes:
    'This is the person we name on paperwork for this office. Your invoices, your payment method and your plan stay with the company as a whole — adding a contact here does not split the bill or create a separate account.',
  useCompany: 'Use the company billing contact for this office',
  saved: 'Billing contact saved for this office.',
} as const;

/** Every stored emergency address reports this, whatever else it holds. */
export const emergencyStatusLine = (value: OfficeEmergencyAddress | null): string =>
  value ? EMERGENCY_COPY.storedNotRegistered : EMERGENCY_COPY.nothingStored;

/* ----------------------------------------------------------------- helpers */

const text = (value: unknown): string => String(value ?? '').trim();

const isPlainObject = (value: unknown): value is Record<string, any> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** The blob arrives as an object on one store and as a JSON string on the other. */
export const parseBlob = (value: unknown): Record<string, any> => {
  if (isPlainObject(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return isPlainObject(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
};

/* Responders cannot be sent to a mailbox, so address validators refuse these.
   Same pattern as the company-level panel, kept in step deliberately. */
const PO_BOX_PATTERN =
  /(\bp\.?\s*o\.?\s*box\b)|(\bpost\s*office\s*box\b)|(\bpostal\s*box\b)|(\bpo\s*bx\b)|(\bp\.?\s*m\.?\s*b\.?\s*#?\s*\d)/i;

export const looksLikePoBox = (line: unknown): boolean => PO_BOX_PATTERN.test(text(line));

/* Deliberately permissive. A wrong-looking address that a human typed on
   purpose is better than a refusal an admin cannot get past, because the
   consequence of refusing is an office with no address at all. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Digits, with an optional leading +. Separators are stripped, not refused. */
export const normalisePhone = (value: unknown): string =>
  text(value).replace(/[\s()\-.]/g, '');

const PHONE_PATTERN = /^\+?[0-9]{6,20}$/;

/* --------------------------------------------------------- reading the blob */

export const emptyOfficeContacts = (): OfficeContactsRecord => ({
  billing_contact: null,
  emergency_address: null,
});

/** Everything stored for every office. Never throws; a broken blob reads empty. */
export const readAllOfficeContacts = (blob: unknown): Record<string, OfficeContactsRecord> => {
  const map = parseBlob(parseBlob(blob)[OFFICE_CONTACTS_SECTION]);
  const out: Record<string, OfficeContactsRecord> = {};
  for (const [siteUuid, row] of Object.entries(map)) {
    const record = parseBlob(row);
    out[siteUuid] = {
      billing_contact: isPlainObject(record.billing_contact)
        ? (record.billing_contact as OfficeBillingContact)
        : null,
      emergency_address: isPlainObject(record.emergency_address)
        ? ({ ...record.emergency_address, routed: false } as OfficeEmergencyAddress)
        : null,
    };
  }
  return out;
};

/** One office. An office with nothing stored reads as empty, never as missing. */
export const readOfficeContacts = (blob: unknown, siteUuid: string): OfficeContactsRecord => {
  const key = text(siteUuid);
  if (!key) return emptyOfficeContacts();
  return readAllOfficeContacts(blob)[key] || emptyOfficeContacts();
};

/* ------------------------------------------------------------- validation */

export interface Validated<T> {
  ok: boolean;
  errors: Record<string, string>;
  value: T | null;
}

export interface BillingContactDraft {
  use_company_billing?: boolean;
  full_name?: string;
  email?: string;
  phone?: string;
  job_title?: string;
  purchase_order_ref?: string;
}

export const normaliseBillingContact = (
  draft: BillingContactDraft,
  stamp: { at: string; by: string; by_name?: string },
): Validated<OfficeBillingContact> => {
  const errors: Record<string, string> = {};
  const useCompany = draft?.use_company_billing === true;

  const fullName = text(draft?.full_name);
  const email = text(draft?.email).toLowerCase();
  const phone = normalisePhone(draft?.phone);
  const jobTitle = text(draft?.job_title);
  const poRef = text(draft?.purchase_order_ref);

  /* "Use the company contact" is a complete answer. Nothing else is required,
     and anything typed before the box was ticked is dropped rather than stored
     where a later reader would take it for the office's own contact. */
  if (!useCompany) {
    if (!fullName) errors.full_name = 'Give a name for the billing contact';
    else if (fullName.length > 80) errors.full_name = 'Name must be 80 characters or fewer';

    if (!email) errors.email = 'Give an email address for the billing contact';
    else if (!EMAIL_PATTERN.test(email)) errors.email = 'Enter a valid email address';
    else if (email.length > 120) errors.email = 'Email must be 120 characters or fewer';

    if (phone && !PHONE_PATTERN.test(phone))
      errors.phone = 'Enter a phone number as digits, with an optional leading +';

    if (jobTitle.length > 80) errors.job_title = 'Job title must be 80 characters or fewer';
    if (poRef.length > 40) errors.purchase_order_ref = 'Reference must be 40 characters or fewer';
  }

  if (Object.keys(errors).length) return { ok: false, errors, value: null };

  return {
    ok: true,
    errors: {},
    value: {
      schema_version: OFFICE_CONTACTS_SCHEMA_VERSION,
      use_company_billing: useCompany,
      full_name: useCompany ? '' : fullName,
      email: useCompany ? '' : email,
      phone: useCompany ? '' : phone,
      job_title: useCompany ? '' : jobTitle,
      purchase_order_ref: useCompany ? '' : poRef,
      updated_at: stamp.at,
      updated_by: text(stamp.by),
      updated_by_name: text(stamp.by_name),
    },
  };
};

export interface EmergencyAddressDraft {
  address_line_1?: string;
  address_line_2?: string;
  city?: string;
  state?: string;
  postal_code?: string;
  country?: string;
  callback_number?: string;
}

export const normaliseEmergencyAddress = (
  draft: EmergencyAddressDraft,
  stamp: { at: string; by: string; by_name?: string },
): Validated<OfficeEmergencyAddress> => {
  const errors: Record<string, string> = {};

  const line1 = text(draft?.address_line_1);
  const line2 = text(draft?.address_line_2);
  const city = text(draft?.city);
  const state = text(draft?.state);
  const postal = text(draft?.postal_code);
  const country = text(draft?.country).toUpperCase();
  const callback = normalisePhone(draft?.callback_number);

  if (!line1) errors.address_line_1 = 'Give the street address of this office';
  else if (looksLikePoBox(line1))
    errors.address_line_1 =
      'A PO box cannot be an emergency address — give the street the office is on';
  else if (line1.length > 100) errors.address_line_1 = 'Address must be 100 characters or fewer';

  if (line2 && looksLikePoBox(line2))
    errors.address_line_2 = 'A PO box cannot be an emergency address';
  else if (line2.length > 100) errors.address_line_2 = 'Address must be 100 characters or fewer';

  if (!city) errors.city = 'Give the city or town';
  else if (city.length > 50) errors.city = 'City must be 50 characters or fewer';

  if (state.length > 50) errors.state = 'State must be 50 characters or fewer';

  if (!postal) errors.postal_code = 'Give the postal or ZIP code';
  else if (postal.length > 12) errors.postal_code = 'Postal code must be 12 characters or fewer';

  if (!country) errors.country = 'Choose the country';
  else if (!/^[A-Z]{2}$/.test(country))
    errors.country = 'Country must be a two-letter country code';

  /* Required, and said plainly why: if anybody ever does register this address,
     the callback number is what an operator rings back. Collecting it now costs
     nothing and means the registration step is not blocked on a second pass. */
  if (!callback) errors.callback_number = 'Give a number somebody at this office can be rung on';
  else if (!PHONE_PATTERN.test(callback))
    errors.callback_number = 'Enter the number as digits, with an optional leading +';

  if (Object.keys(errors).length) return { ok: false, errors, value: null };

  return {
    ok: true,
    errors: {},
    value: {
      schema_version: OFFICE_CONTACTS_SCHEMA_VERSION,
      address_line_1: line1,
      address_line_2: line2,
      city,
      state,
      postal_code: postal,
      country,
      callback_number: callback,
      /* Literal. Not derived, not copied from the draft, not configurable. */
      routed: false,
      acknowledged_not_routed: true,
      updated_at: stamp.at,
      updated_by: text(stamp.by),
      updated_by_name: text(stamp.by_name),
    },
  };
};

/* ------------------------------------------------------- merging into the blob */

export interface OfficeContactsPatch {
  billing_contact?: OfficeBillingContact;
  emergency_address?: OfficeEmergencyAddress;
}

/** Returns a NEW blob. Every other office, and every other key, is preserved. */
export const mergeOfficeContacts = (
  blob: unknown,
  siteUuid: string,
  patch: OfficeContactsPatch,
): Record<string, any> => {
  const base = { ...parseBlob(blob) };
  const map = { ...parseBlob(base[OFFICE_CONTACTS_SECTION]) };
  const key = text(siteUuid);
  const existing = parseBlob(map[key]);
  map[key] = {
    ...existing,
    ...(patch.billing_contact ? { billing_contact: patch.billing_contact } : {}),
    ...(patch.emergency_address ? { emergency_address: patch.emergency_address } : {}),
  };
  base[OFFICE_CONTACTS_SECTION] = map;
  return base;
};

/** Forget one office's contacts — used when an office is deleted. */
export const forgetOfficeContacts = (blob: unknown, siteUuid: string): Record<string, any> => {
  const base = { ...parseBlob(blob) };
  const map = { ...parseBlob(base[OFFICE_CONTACTS_SECTION]) };
  delete map[text(siteUuid)];
  base[OFFICE_CONTACTS_SECTION] = map;
  return base;
};

/* -------------------------------------------------------------- the decision */

export interface OfficeContactsSaveInput {
  actor: OfficeContactsActor;
  /** The office being saved against. */
  office: OfficeRef | null;
  /** Every office this actor's company owns, as the site list returned them. */
  offices: OfficeRef[];
  blob: unknown;
  billing?: BillingContactDraft;
  emergency?: EmergencyAddressDraft;
  /** The emergency tick box. Ignored when `emergency` is absent. */
  acknowledged?: boolean;
  /** Version of the `office_contacts` section this screen loaded. */
  loadedVersion?: number | null;
  /** Version the server holds now, when the caller has just re-read it. */
  serverVersion?: number | null;
  now: string;
}

export interface OfficeContactsSaveDecision {
  allowed: boolean;
  refusal: OfficeContactsRefusal | null;
  /** The whole `settings` blob to send. Null when refused. */
  settings: Record<string, any> | null;
  /** What to pass as `only`, so no other section is touched. */
  only: string[];
  audit: OfficeContactsAudit | null;
}

const refuse = (
  code: OfficeContactsRefusalCode,
  message: string,
  errors?: Record<string, string>,
): OfficeContactsSaveDecision => ({
  allowed: false,
  refusal: errors ? { code, message, errors } : { code, message },
  settings: null,
  only: [],
  audit: null,
});

/* Which named fields actually changed. Names only, never values: this list is
   written to an audit record and an audit record gets read by people who are
   not entitled to the contact's phone number. */
const changedFields = (
  before: Record<string, any> | null,
  after: Record<string, any> | null,
  prefix: string,
): string[] => {
  if (!after) return [];
  const skip = new Set(['updated_at', 'updated_by', 'updated_by_name', 'schema_version']);
  const names: string[] = [];
  for (const key of Object.keys(after)) {
    if (skip.has(key)) continue;
    const a = before ? before[key] : undefined;
    if (JSON.stringify(a) !== JSON.stringify(after[key])) names.push(`${prefix}.${key}`);
  }
  return names;
};

export const decideOfficeContactsSave = (
  input: OfficeContactsSaveInput,
): OfficeContactsSaveDecision => {
  const { actor, office, offices, blob, now } = input;

  /* 1. Permission. Checked before anything is read, so a refusal never
        confirms whether the office exists. */
  if (!actor?.can_edit) {
    return refuse(
      'NO_PERMISSION',
      'You do not have permission to change this office’s contacts.',
    );
  }

  if (!office || !text(office.uuid)) {
    return refuse('NO_OFFICE_SELECTED', 'Choose an office first.');
  }

  /* 2. Tenant scope. `sites.uuid` is a primary key that is global across all 84
        companies on this backend, so an office uuid on its own proves nothing
        about who owns it. The office must be in this actor's own list AND
        carry this actor's company_uuid when it carries one at all.

        Both halves matter. The list guards against an office that was never
        this company's; the company_uuid guards against a list that was built
        from a request somebody tampered with. */
  const known = offices.find((row) => text(row?.uuid) === text(office.uuid));
  if (!known) {
    return refuse('UNKNOWN_OFFICE', 'That office was not found in your company.');
  }
  const ownerOfKnown = text(known.company_uuid);
  const ownerOfOffice = text(office.company_uuid);
  const mine = text(actor.company_uuid);
  if ((ownerOfKnown && ownerOfKnown !== mine) || (ownerOfOffice && ownerOfOffice !== mine)) {
    /* Deliberately the same words as UNKNOWN_OFFICE. A caller who does not own
       an office must not learn from the wording that it exists. */
    return refuse('WRONG_COMPANY', 'That office was not found in your company.');
  }

  /* 3. Somebody else saved while this screen was open. Refused, never merged:
        these two records are typed as a set and half of one person's address
        mixed with half of another's is worse than asking for a reload. */
  const loaded = input.loadedVersion ?? null;
  const server = input.serverVersion ?? null;
  if (loaded !== null && server !== null && server !== loaded) {
    return refuse(
      'STALE_SAVE',
      'Someone else changed this office a moment ago. Reload and try again.',
    );
  }

  const stamp = { at: now, by: actor.user_uuid, by_name: actor.name || '' };
  const patch: OfficeContactsPatch = {};
  const parts: Array<'billing_contact' | 'emergency_address'> = [];
  const errors: Record<string, string> = {};
  const existing = readOfficeContacts(blob, office.uuid);

  if (input.billing) {
    const result = normaliseBillingContact(input.billing, stamp);
    if (!result.ok) Object.assign(errors, result.errors);
    else {
      patch.billing_contact = result.value as OfficeBillingContact;
      parts.push('billing_contact');
    }
  }

  if (input.emergency) {
    /* 4. The acknowledgement. Checked BEFORE the field validation is reported,
          because an admin who has not been told this address does not route
          should not be led through fixing a postcode first. */
    if (input.acknowledged !== true) {
      return refuse('NOT_ACKNOWLEDGED', EMERGENCY_COPY.acknowledgement);
    }
    const result = normaliseEmergencyAddress(input.emergency, stamp);
    if (!result.ok) Object.assign(errors, result.errors);
    else {
      patch.emergency_address = result.value as OfficeEmergencyAddress;
      parts.push('emergency_address');
    }
  }

  if (Object.keys(errors).length) {
    return refuse('INVALID', 'Some details still need fixing.', errors);
  }

  if (!parts.length) {
    /* Nothing asked for is not an error and is not a save. An empty office is
       a legitimate resting state: an admin may finish the flow having chosen
       the company billing contact and skipped the emergency address. */
    return {
      allowed: true,
      refusal: null,
      settings: parseBlob(blob),
      only: [],
      audit: null,
    };
  }

  const settings = mergeOfficeContacts(blob, office.uuid, patch);

  const fields = [
    ...changedFields(
      existing.billing_contact,
      patch.billing_contact || null,
      'billing_contact',
    ),
    ...changedFields(
      existing.emergency_address,
      patch.emergency_address || null,
      'emergency_address',
    ),
  ];

  return {
    allowed: true,
    refusal: null,
    settings,
    only: [OFFICE_CONTACTS_SECTION],
    audit: {
      action: 'office_contacts.save',
      section: OFFICE_CONTACTS_SECTION,
      site_uuid: text(office.uuid),
      site_name: text(known.name || office.name),
      company_uuid: mine,
      actor_uuid: text(actor.user_uuid),
      actor_name: text(actor.name),
      at: now,
      parts,
      fields_changed: fields,
      based_on_version: loaded,
    },
  };
};

/* ------------------------------------------------- failure, and recovering */

export type SaveFailureKind = 'stale' | 'denied' | 'absent' | 'network' | 'server';

export interface SaveFailure {
  kind: SaveFailureKind;
  message: string;
  /** Whether pressing Save again, unchanged, could succeed. */
  retryable: boolean;
  /** Whether the screen must re-read before it may save again. */
  mustReload: boolean;
}

/** Turns whatever the request layer threw into something an admin can act on. */
export const classifySaveFailure = (error: any): SaveFailure => {
  const status = Number(error?.response?.status);
  const serverMessage =
    error?.response?.data?.message || error?.response?.data?.data?.message || '';

  if (status === 409) {
    return {
      kind: 'stale',
      message: 'Someone else changed this office a moment ago. Reload and try again.',
      retryable: false,
      mustReload: true,
    };
  }
  if (status === 401 || status === 403) {
    return {
      kind: 'denied',
      message: 'You do not have permission to change this office’s contacts.',
      retryable: false,
      mustReload: false,
    };
  }
  if (status === 404 || status === 405 || status === 501) {
    return {
      kind: 'absent',
      message:
        'This server cannot store office contacts yet. The office itself was saved; the contact details were not.',
      retryable: false,
      mustReload: false,
    };
  }
  if (!status) {
    return {
      kind: 'network',
      message: 'We could not reach the server. Check your connection and try again.',
      retryable: true,
      mustReload: false,
    };
  }
  return {
    kind: 'server',
    message: serverMessage || 'The server could not save these details. Try again.',
    retryable: true,
    mustReload: false,
  };
};

/* ----------------------------------------------------------- the step model */

export type OfficeStepId = 'details' | 'billing' | 'emergency' | 'review';

export interface OfficeStep {
  id: OfficeStepId;
  number: number;
  label: string;
  title: string;
  /** Said on the step itself, so nobody has to guess what it will do. */
  blurb: string;
  /** False when the step cannot do anything on this server. */
  available: boolean;
}

/** The guided flow. `contactsAvailable` is false when the store is missing. */
export const officeSteps = (contactsAvailable: boolean): OfficeStep[] => {
  const steps: OfficeStep[] = [
    {
      id: 'details',
      number: 1,
      label: 'Step 1',
      title: 'Office details',
      blurb: 'Where this office is, what it is called, and the time it keeps.',
      available: true,
    },
    {
      id: 'billing',
      number: 2,
      label: 'Step 2',
      title: 'Billing contact',
      blurb: BILLING_COPY.whatItDoes,
      available: contactsAvailable,
    },
    {
      id: 'emergency',
      number: 3,
      label: 'Step 3',
      title: 'Emergency address',
      blurb: EMERGENCY_COPY.whatItDoes,
      available: contactsAvailable,
    },
    {
      id: 'review',
      number: 4,
      label: 'Step 4',
      title: 'Review',
      blurb: 'Check everything before it is saved.',
      available: true,
    },
  ];
  return steps;
};

/** Steps that can actually be walked, renumbered so the stepper reads 1..n. */
export const walkableSteps = (contactsAvailable: boolean): OfficeStep[] =>
  officeSteps(contactsAvailable)
    .filter((step) => step.available)
    .map((step, index) => ({ ...step, number: index + 1, label: `Step ${index + 1}` }));
