import * as yup from "yup";

const twoDecimalAmount = (label: string) =>
  yup
    .mixed()
    .test("non-negative-number", `${label} must be a valid non-negative number`, (value) => value === null || value === undefined || value === "" || (!Number.isNaN(Number(value)) && Number(value) >= 0))
    .test("two-decimal-places", `${label} can have up to 2 decimal places`, (value) => value === null || value === undefined || value === "" || /^\d+(?:\.\d{0,2})?$/.test(String(value)));

const nonNegativeWholeNumber = (label: string) => yup.mixed().test("non-negative-whole-number", `${label} must be a valid non-negative whole number`, (value) => value === null || value === undefined || value === "" || /^\d+$/.test(String(value)));

const nonNegativeNumber = (label: string) =>
  yup
    .mixed()
    .test(
      "non-negative-number",
      `${label} must be a valid non-negative number`,
      (value) => value === null || value === undefined || value === "" || (!Number.isNaN(Number(value)) && Number(value) >= 0),
    );

const sixDigitWholeNumber = (label: string) =>
  nonNegativeWholeNumber(label).test(
    "maximum-six-digits",
    `${label} can have up to 6 digits`,
    (value) => value === null || value === undefined || value === "" || String(value).length <= 6,
  );

export const planValidationSchema = () =>
  // hasSMSAccess: boolean,
  // hasFAXAccess: boolean,
  // hasAiChatAccess: boolean,
  // hasAiVoiceAccess: boolean,
  yup.object().shape({
    plan_name: yup.string().required("Plan name is required").min(3, "Plan Name must be 3 characters"),
    is_trial: yup
      .object({
        label: yup.string().required("Trial plan option is required"),
        value: yup.number().oneOf([0, 1]).required("Trial plan option is required"),
      })
      .required("Trial plan option is required"),
    licenses: yup.string().required("License is required"),
    tollfree_rates: yup.string().required("Tollfree rates is required"),
    did_count: yup.string().required("DID count is required"),
    monthly_cost: yup.object({
      original_price: twoDecimalAmount("Monthly cost").required("Monthly cost is required"),
      discount_price: twoDecimalAmount("Discounted cost").notRequired(),
    }),
    yearly_cost: yup.object({
      discount_price: twoDecimalAmount("Yearly discounted cost").notRequired(),
    }),

    credits: nonNegativeNumber("Free Credit").notRequired(),
    description: yup.string().required("Description is required"),
    trial_period: yup
      .object({
        label: yup.string(),
        value: yup.mixed(),
      })
      .when("is_trial", {
        is: (isTrial) => Number(isTrial?.value) === 1,
        then: (schema) =>
          schema.shape({
            label: yup.string().required("Trial period is required"),
            value: yup.number().typeError("Trial period is required").required("Trial period is required"),
          }),
        otherwise: (schema) => schema.notRequired(),
      }),
    call_countries: yup
      .array()
      .of(
        yup.object({
          label: yup.string().required("Country label is required"),
          value: yup.string().required("Country value is required"),
        }),
      )
      .notRequired(),
    free_storage: yup.string().required("Storage is required"),
    per_gb_price: yup.string().required("Price  is required"),

    country_sms: yup
      .array()
      .of(
        yup.object({
          label: yup.string().required("Country label is required"),
          value: yup.string().required("Country value is required"),
        }),
      )
      .notRequired(),
    // .when("$hasSMSAccess", {
    //       is: true,
    //       then: (schema) =>
    //         schema
    //           .min(1, "At least one country SMS is required")
    //           .required("Country SMS is required"),
    //       otherwise: (schema) => schema.notRequired(),
    //     }),
    fax_countries: yup
      .array()
      .of(
        yup.object({
          label: yup.string().required("Country label is required"),
          value: yup.string().required("Country value is required"),
        }),
      )
      .notRequired(),
    //  .when("$hasFAXAccess", {
    //         is: true,
    //         then: (schema) =>
    //           schema
    //             .min(1, "At least one country FAX is required")
    //             .required("Country FAX is required"),
    //         otherwise: (schema) => schema.notRequired(),
    //       }),
    did_countries: yup
      .array()
      .of(
        yup.object({
          label: yup.string().required("DID country is required"),
          value: yup.string().required("DID country is required"),
        }),
      )
      .min(1, "At least one DID country is required")
      .required("DID country is required"),
    did_number_type: yup
      .array()
      .of(
        yup.object({
          label: yup.string().required("DID number type is required"),
          value: yup.string().oneOf(["Local", "Mobile", "Toll Free"]).required("DID number type is required"),
        }),
      )
      .min(1, "At least one DID number type is required")
      .required("DID number type is required"),

    outbound_rate_card: yup
      .object({
        label: yup.string().required("Outbound Rate Card is required"),
        value: yup.string().required("Outbound Rate Card is required"),
      })
      .required("Outbound rate card is required"),
    sms_rate_card_uuid: yup
      .object({
        label: yup.string().required("SMS Rate Card is required"),
        value: yup.string().required("SMS Rate Card is required"),
      })
      .required("SMS rate card is required"),
    mms_rate_card_uuid: yup
      .object({
        label: yup.string().required("MMS Rate Card is required"),
        value: yup.string().required("MMS Rate Card is required"),
      })
      .required("MMS rate card is required"),
    fax_rate_card_uuid: yup
      .object({
        label: yup.string().required("FAX Rate Card is required"),
        value: yup.string().required("FAX Rate Card is required"),
      })
      .required("FAX rate card is required"),
    // inbound_ratecard_uuid: yup
    //   .object({
    //     label: yup.string().required("Inbound Rate Card is required"),
    //     value: yup.string().required("Inbound Rate Card is required"),
    //   })
    //   .required("Inbound rate card is required"),

    ai_message_rate: twoDecimalAmount("AI message rate").when("$hasAiChatAccess", {
      is: true,
      then: (schema) => schema.required("AI message rate is required"),
      otherwise: (schema) => schema.notRequired(),
    }),
    ai_call_rate: twoDecimalAmount("AI call rate").when("$hasAiVoiceAccess", {
      is: true,
      then: (schema) => schema.required("AI call rate is required"),
      otherwise: (schema) => schema.notRequired(),
    }),
    ai_message_free_reply: sixDigitWholeNumber("AI Chatbot free conversations").when("$hasAiChatAccess", {
      is: true,
      then: (schema) => schema.required("AI Chatbot free conversations are required"),
      otherwise: (schema) => schema.notRequired(),
    }),
    ai_call_free_minutes: sixDigitWholeNumber("AI Receptionist / Voice Bot free minutes").when("$hasAiVoiceAccess", {
      is: true,
      then: (schema) => schema.required("AI Receptionist / Voice Bot free minutes are required"),
      otherwise: (schema) => schema.notRequired(),
    }),
  });
