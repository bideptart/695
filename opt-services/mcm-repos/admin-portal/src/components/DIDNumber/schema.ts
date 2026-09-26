import * as yup from "yup";

export const costSchema = yup.object().shape({
  original_price: yup
    .number()
    .required("Original price is required")
    .min(1, "Original price must be greater than zero"),
  discount_price: yup.number().when("discount_enabled", {
    is: true,
    then: (schema) =>
      schema
        .required("Discount price is required when discount is enabled")
        .min(1, "Discount price must be greater than zero")
        .test(
          "discount-less-than-original",
          "Discount price must be less than original price",
          function (value) {
            const { original_price } = this.parent;
            return value < original_price;
          }
        ),
    otherwise: (schema) =>
      schema.min(0, "Discount price must be greater than zero"),
  }),
  discount: yup.number().min(0, "Discount must Greater than zero"),
  // .max(100, "Discount cannot exceed 100%"),
  type: yup
    .string()
    .required("Cost type is required")
    .oneOf(
      ["MONTHLY", "QUARTERLY", "SIX_MONTH", "YEARLY"],
      "Invalid cost type"
    ),
  discount_enabled: yup.boolean().required("Discount enabled flag is required"),
});

export const validationSchema = yup.object().shape({
  // gst: yup
  //   .string()
  //   .required("GST fee is required")
  //   .matches(/^\d+(\.\d{1,2})?$/, "Enter a valid GST fee"),

  // card_proccessing_fees: yup
  //   .string()
  //   .required("Call processing fee is required")
  //   .matches(/^\d+(\.\d{1,2})?$/, "Enter a valid call processing fee"),

  packages_type: yup.object().shape({
    label: yup.string().required("DID type is required"),
    value: yup.string().required("DID type value is required"),
  }),

  did_country: yup.object().shape({
    label: yup.string().required("DID country is required"),
    value: yup.string().required("DID country value is required"),
  }),
  // monthly_cost: costSchema,
  // quarterly_cost: costSchema,
  // six_month_cost: costSchema,
  // yearly_cost: costSchema,
});

export const CountryvalidationSchema = yup.object().shape({
  did_country: yup
    .array()
    .of(yup.object())          // allow any object structure
    .min(1, "At least one country is required")
    .required("Country is required"),
});

export const addDIDNumberSchema = yup.object().shape({
  company: yup
    .object({ label: yup.string().required(), value: yup.string().required() })
    .typeError("Company is required")
    .required("Company is required"),
  phone_number: yup
    .string()
    .required("Phone number is required")
    .matches(/^\+?[1-9]\d{6,14}$/, "Enter a valid phone number (e.g. +14155552671)"),
  monthly_cost: yup
    .number()
    .transform((value, originalValue) => (originalValue === "" ? undefined : value))
    .min(0, "Monthly cost must be 0 or greater")
    .optional(),
  did_type: yup
    .object({ label: yup.string().required(), value: yup.string().required() })
    .typeError("DID type is required")
    .required("DID type is required"),
  did_country: yup
    .object({ label: yup.string().required(), value: yup.string().required() })
    .typeError("DID country is required")
    .required("DID country is required"),
  state: yup
    .object({ label: yup.string().required(), value: yup.string().required() })
    .typeError("State is required")
    .required("State is required"),
  city: yup
    .object({ label: yup.string().required(), value: yup.string().required() })
    .typeError("City is required")
    .required("City is required"),
});