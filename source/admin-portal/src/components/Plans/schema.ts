import * as yup from "yup";

/* The rules a plan has to satisfy before it can be saved.
 *
 * This file is pure and is proven by tests/plan-schema-test.cjs. Keep it that
 * way: nothing in here touches React, the DOM or the API, so every rule can be
 * checked in a few milliseconds and the drawer never has to be opened to know
 * the validation is right.
 *
 * Two conventions, both learned the hard way on this screen:
 *
 * 1. "Not set" is a state, and it is not zero. `licenses` is `int NULL` in the
 *    database, and treating null as 0 is how the list page showed "0" for a
 *    plan nobody had configured and "Unlimited" for one that really had zero.
 *    A required field rejects null/""/undefined explicitly; a numeric rule only
 *    runs on a value that is actually there.
 *
 * 2. Money is compared, not just typed. A discounted price that is higher than
 *    the full price is not a typo the customer will forgive - it is the
 *    Ultimate plan's yearly row in production right now (original 24,
 *    discount 378). So a discount must be lower than what it discounts.
 */

const isBlank = (value: unknown) => value === null || value === undefined || value === "";

const asNumber = (value: unknown) => (isBlank(value) ? NaN : Number(value));

const twoDecimalAmount = (label: string) =>
  yup
    .mixed()
    .test("non-negative-number", `${label} must be a valid non-negative number`, (value) => isBlank(value) || (!Number.isNaN(asNumber(value)) && asNumber(value) >= 0))
    .test("two-decimal-places", `${label} can have up to 2 decimal places`, (value) => isBlank(value) || /^\d+(?:\.\d{0,2})?$/.test(String(value)));

const nonNegativeWholeNumber = (label: string) =>
  yup.mixed().test("non-negative-whole-number", `${label} must be a whole number, 0 or more`, (value) => isBlank(value) || /^\d+$/.test(String(value)));

const nonNegativeNumber = (label: string) =>
  yup.mixed().test("non-negative-number", `${label} must be a valid non-negative number`, (value) => isBlank(value) || (!Number.isNaN(asNumber(value)) && asNumber(value) >= 0));

const sixDigitWholeNumber = (label: string) =>
  nonNegativeWholeNumber(label).test("maximum-six-digits", `${label} can have up to 6 digits`, (value) => isBlank(value) || String(value).length <= 6);

/* A required field, stated once so every "X is required" reads the same. */
const requiredValue = (label: string) => yup.mixed().test("required", `${label} is required`, (value) => !isBlank(value));

/* The `{label, value}` shape every select in this drawer holds. `billing_model`
   and `product_line` are read straight off it, so a half-set select (a label
   with no value) counts as not set. */
const optionValue = (option: unknown) => (option && typeof option === "object" ? String((option as { value?: unknown }).value || "") : String(option || ""));

/* A plan with no pricing model set is charged per user: that is the column
   default in the database, and it is what every plan sold before product
   lines existed is. Reading a blank as PER_SEAT keeps those plans under
   exactly the rules they have always had. */
const billingModelOf = (option: unknown) => optionValue(option) || "PER_SEAT";

const isPerSeat = (option: unknown) => billingModelOf(option) === "PER_SEAT";
const isPool = (option: unknown) => billingModelOf(option) === "POOL";
const isQuote = (option: unknown) => billingModelOf(option) === "QUOTE";

/* What a plan costs is only asked for when a price is going to be published.
   A quote-only plan has no price at all - asking for one and then hiding it is
   how a stale number reaches the pricing page. */
const monthlyCostSchema = yup.object({
  original_price: twoDecimalAmount("Monthly cost").test("required", "Monthly cost is required", (value) => !isBlank(value)),
  discount_price: twoDecimalAmount("Discounted monthly cost")
    .notRequired()
    .when("discount_enabled", {
      is: true,
      then: (schema) =>
        schema
          .test("discount-required", "Enter the discounted monthly cost, or switch the discount off", (value) => !isBlank(value) && asNumber(value) > 0)
          .test("discount-below-price", "The discounted monthly cost must be lower than the monthly cost", function (value) {
            const full = asNumber(this.parent?.original_price);
            return isBlank(value) || Number.isNaN(full) || asNumber(value) < full;
          }),
    }),
  discount_enabled: yup.boolean().notRequired(),
});

const yearlyCostSchema = yup.object({
  discount_price: twoDecimalAmount("Discounted yearly cost")
    .notRequired()
    .when("discount_enabled", {
      is: true,
      then: (schema) =>
        schema
          .test("discount-required", "Enter the discounted yearly cost, or switch the discount off", (value) => !isBlank(value) && asNumber(value) > 0)
          .test("discount-below-price", "The discounted yearly cost must be lower than 12 × the monthly cost", function (value) {
            /* `original_price` on the yearly row is 12 × monthly, kept in
               step by the drawer whenever the monthly price changes. A
               free plan (12 × 0) cannot be discounted at all: the API
               refuses any discounted price above the list price. */
            const full = asNumber(this.parent?.original_price);
            return isBlank(value) || Number.isNaN(full) || asNumber(value) < full;
          }),
    }),
  discount_enabled: yup.boolean().notRequired(),
});

/* A cost block nobody is being asked about: it is still sent, zeroed, by the
   drawer. */
const costNotAsked = yup.mixed().notRequired();

const licenceRules = nonNegativeWholeNumber("Licences")
  .test("required", "Licences are required, or tick Unlimited", (value) => !isBlank(value))
  .test("at-least-one", "Licences must be at least 1, or tick Unlimited", (value) => isBlank(value) || asNumber(value) >= 1)
  /* A licence cap below the minimum seats is a plan nobody can buy: the cheapest
     allowed order is already over the limit. The two fields are set in different
     sections of the drawer, which is exactly why the contradiction was easy to
     save and impossible to see. Only checked when both are real numbers - a
     blank is caught by its own required rule, not by this one. */
  .test("at-least-minimum-seats", "Licences cannot be fewer than the minimum seats - nobody could buy the plan", function (value) {
    const licences = asNumber(value);
    const minimumSeats = asNumber(this.parent?.min_seats);
    /* One rule per problem: a blank or a sub-1 licence count is already the
       business of the two rules above, and reporting both at once would make
       which message the drawer shows depend on rule order. */
    if (isBlank(value) || Number.isNaN(licences) || licences < 1) return true;
    if (Number.isNaN(minimumSeats) || minimumSeats < 1) return true;
    return licences >= minimumSeats;
  });

const optionObject = (label: string) =>
  yup.object({
    label: yup.string().required(`${label} is required`),
    value: yup.string().required(`${label} is required`),
  });

const countryList = (label: string) =>
  yup.array().of(
    yup.object({
      label: yup.string().required(`${label} is required`),
      value: yup.string().required(`${label} is required`),
    }),
  );

/* How many characters a pricing-card bullet may carry before it wraps into a
   second line on the public page and stops reading as a bullet. */
export const PRICING_BULLET_MAX_LENGTH = 80;
export const PRICING_BULLET_MAX_COUNT = 8;

export const planValidationSchema = () =>
  yup.object().shape({
    /* ---- Product and tier ---------------------------------------------- */
    product_line: yup
      .object({
        label: yup.string().required("Product is required"),
        value: yup.string().oneOf(["BUSINESS", "SUPPORT", "SELL", "AI"], "Product is required").required("Product is required"),
      })
      .required("Product is required"),
    tier: yup
      .string()
      .transform((value) => (typeof value === "string" ? value.trim() : value))
      .required("Tier name is required")
      .max(40, "Tier name can be at most 40 characters"),
    tier_rank: nonNegativeWholeNumber("Position in the ladder")
      .test("required", "Position in the ladder is required", (value) => !isBlank(value))
      .test("at-most-99", "Position in the ladder can be 0 to 99", (value) => isBlank(value) || asNumber(value) <= 99),
    billing_model: yup
      .object({
        label: yup.string().required("Pricing model is required"),
        value: yup.string().oneOf(["PER_SEAT", "POOL", "QUOTE"], "Pricing model is required").required("Pricing model is required"),
      })
      .required("Pricing model is required"),
    /* Seats are only bought on a per-user plan; conversations only on a pool
       one. Each is asked for exactly where it is charged. */
    min_seats: yup.mixed().when("billing_model", ([model]) =>
      isPerSeat(model)
        ? nonNegativeWholeNumber("Minimum seats")
            .test("required", "Minimum seats is required", (value) => !isBlank(value))
            .test("at-least-one", "Minimum seats must be at least 1", (value) => isBlank(value) || asNumber(value) >= 1)
            .test("at-most", "Minimum seats can be at most 9999", (value) => isBlank(value) || asNumber(value) <= 9999)
        : yup.mixed().notRequired(),
    ),
    pool_size: yup.mixed().when("billing_model", ([model]) =>
      isPool(model)
        ? nonNegativeWholeNumber("Conversations included")
            .test("required", "Conversations included each month is required", (value) => !isBlank(value))
            .test("at-least-one", "Conversations included each month must be at least 1", (value) => isBlank(value) || asNumber(value) >= 1)
        : yup.mixed().notRequired(),
    ),

    /* ---- Basics -------------------------------------------------------- */
    plan_name: yup
      .string()
      .transform((value) => (typeof value === "string" ? value.trim() : value))
      .required("Plan name is required")
      .min(3, "Plan name needs at least 3 characters")
      .max(50, "Plan name can be at most 50 characters"),
    description: yup
      .string()
      .transform((value) => (typeof value === "string" ? value.trim() : value))
      .required("Description is required")
      .max(250, "Description can be at most 250 characters"),
    is_trial: yup
      .object({
        label: yup.string().required("Choose whether this is a trial plan"),
        value: yup.number().oneOf([0, 1]).required("Choose whether this is a trial plan"),
      })
      .required("Choose whether this is a trial plan"),
    trial_period: yup
      .object({
        label: yup.string(),
        value: yup.mixed(),
      })
      .when("is_trial", {
        is: (isTrial: { value?: unknown }) => Number(isTrial?.value) === 1,
        then: (schema) =>
          schema.shape({
            label: yup.string().required("Trial period is required for a trial plan"),
            value: yup.number().typeError("Trial period is required for a trial plan").required("Trial period is required for a trial plan"),
          }),
        otherwise: (schema) => schema.notRequired(),
      }),

    /* ---- Pricing page -------------------------------------------------- */
    sort_order: nonNegativeWholeNumber("Position").notRequired(),
    pricing_bullets: yup
      .string()
      .notRequired()
      .test("bullet-count", `Up to ${PRICING_BULLET_MAX_COUNT} bullets`, (value) => {
        const lines = String(value || "")
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean);
        return lines.length <= PRICING_BULLET_MAX_COUNT;
      })
      .test("bullet-length", `Each bullet can be at most ${PRICING_BULLET_MAX_LENGTH} characters`, (value) =>
        String(value || "")
          .split("\n")
          .every((line) => line.trim().length <= PRICING_BULLET_MAX_LENGTH),
      ),

    /* ---- Plan cost ----------------------------------------------------- */
    /* A quote-only plan publishes no price, so none is asked for; a pool plan
       is priced once a month for the whole pool, so the yearly row - which is
       12 × a per-user price - is not asked for either. */
    monthly_cost: yup.mixed().when("billing_model", ([model]) => (isQuote(model) ? costNotAsked : monthlyCostSchema)),
    yearly_cost: yup.mixed().when("billing_model", ([model]) => (isQuote(model) || isPool(model) ? costNotAsked : yearlyCostSchema)),

    /* ---- Seats and numbers --------------------------------------------- */
    unlimited_licenses: yup.boolean().notRequired(),
    /* Seats only exist on a per-user plan: a pool is not sold by the seat and
       a quote-only plan has not agreed one yet. */
    licenses: yup.mixed().when(["billing_model", "unlimited_licenses"], ([model, unlimited]) => (isPerSeat(model) && !unlimited ? licenceRules : yup.mixed().notRequired())),
    did_count: nonNegativeWholeNumber("Numbers included").test("required", "Numbers included is required (0 is allowed)", (value) => !isBlank(value)),
    did_countries: countryList("Number country").min(1, "Choose at least one country numbers can be bought in").required("Choose at least one country numbers can be bought in"),
    did_number_type: yup
      .array()
      .of(
        yup.object({
          label: yup.string().required("Number type is required"),
          value: yup.string().oneOf(["Local", "Mobile", "Toll Free"]).required("Number type is required"),
        }),
      )
      .min(1, "Choose at least one number type")
      .required("Choose at least one number type"),

    /* ---- Storage ------------------------------------------------------- */
    free_storage: nonNegativeNumber("Storage included").test("required", "Storage included is required", (value) => !isBlank(value)),
    per_gb_price: twoDecimalAmount("Cost per extra GB").test("required", "Cost per extra GB is required", (value) => !isBlank(value)),

    /* ---- Rate cards ---------------------------------------------------- */
    outbound_rate_card: optionObject("Outbound rate card").required("Outbound rate card is required"),
    sms_rate_card_uuid: optionObject("SMS rate card").required("SMS rate card is required"),
    mms_rate_card_uuid: optionObject("MMS rate card").required("MMS rate card is required"),
    fax_rate_card_uuid: optionObject("Fax rate card").required("Fax rate card is required"),
    tollfree_rates: nonNegativeNumber("Toll-free rate").test("required", "Toll-free rate is required", (value) => !isBlank(value)),
    ai_message_rate: twoDecimalAmount("AI message rate").when("$hasAiChatAccess", {
      is: true,
      then: (schema) => schema.test("required", "AI message rate is required when AI chat is on", (value) => !isBlank(value)),
      otherwise: (schema) => schema.notRequired(),
    }),
    ai_call_rate: twoDecimalAmount("AI call rate").when("$hasAiVoiceAccess", {
      is: true,
      then: (schema) => schema.test("required", "AI call rate is required when AI voice is on", (value) => !isBlank(value)),
      otherwise: (schema) => schema.notRequired(),
    }),

    /* ---- Plan includes ------------------------------------------------- */
    credits: nonNegativeNumber("Free credit").notRequired(),
    ai_message_free_reply: sixDigitWholeNumber("AI chatbot free conversations").when("$hasAiChatAccess", {
      is: true,
      then: (schema) => schema.test("required", "AI chatbot free conversations are required when AI chat is on", (value) => !isBlank(value)),
      otherwise: (schema) => schema.notRequired(),
    }),
    ai_call_free_minutes: sixDigitWholeNumber("AI receptionist free minutes").when("$hasAiVoiceAccess", {
      is: true,
      then: (schema) => schema.test("required", "AI receptionist free minutes are required when AI voice is on", (value) => !isBlank(value)),
      otherwise: (schema) => schema.notRequired(),
    }),

    /* ---- Countries per service ----------------------------------------- */
    call_countries: countryList("Calling country").notRequired(),
    country_sms: countryList("SMS country").notRequired(),
    fax_countries: countryList("Fax country").notRequired(),
  });

/* The sections of the drawer, and which fields belong to each. The drawer uses
   this to say "Plan cost has 2 fields that need attention" and to scroll to the
   first of them, instead of failing silently on a field that is off-screen. */
export const PLAN_SECTIONS: { id: string; title: string; fields: string[] }[] = [
  { id: "product", title: "Product and tier", fields: ["product_line", "tier", "tier_rank", "billing_model", "min_seats", "pool_size"] },
  { id: "basics", title: "Basics", fields: ["plan_name", "description", "is_active", "is_trial", "trial_period", "trial_requires_card"] },
  { id: "pricing-page", title: "Pricing page", fields: ["show_on_pricing", "is_popular", "sort_order", "pricing_bullets"] },
  { id: "plan-cost", title: "Plan cost", fields: ["monthly_cost", "yearly_cost"] },
  { id: "seats", title: "Seats and numbers", fields: ["licenses", "unlimited_licenses", "did_count", "did_countries", "did_number_type"] },
  { id: "storage", title: "Storage", fields: ["free_storage", "per_gb_price"] },
  { id: "rates", title: "Rate cards", fields: ["outbound_rate_card", "sms_rate_card_uuid", "mms_rate_card_uuid", "fax_rate_card_uuid", "tollfree_rates", "ai_message_rate", "ai_call_rate"] },
  { id: "includes", title: "Plan includes", fields: ["credits", "ai_message_free_reply", "ai_call_free_minutes"] },
  { id: "countries", title: "Countries", fields: ["call_countries", "country_sms", "fax_countries"] },
];

/* Given react-hook-form's `errors`, the sections that have at least one error,
   in drawer order, each with how many fields are wrong. */
export const sectionsWithErrors = (errors: Record<string, unknown> | undefined) => {
  const erroredFields = Object.keys(errors || {});
  return PLAN_SECTIONS.map((section) => ({
    ...section,
    count: section.fields.filter((field) => erroredFields.includes(field)).length,
  })).filter((section) => section.count > 0);
};
