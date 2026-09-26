import * as yup from "yup";

/* Mirrors default-api's AddonValidator.ts one for one, so a mistake is
   caught here before the round trip rather than only server-side. */

const isBlank = (value: unknown) => value === null || value === undefined || value === "";

export const addonSchema = yup.object().shape({
  addon_key: yup
    .string()
    .transform((value) => String(value || "").trim().toLowerCase())
    .required("Key is required")
    .matches(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, "Lowercase letters, numbers and hyphens only, 3-40 characters, cannot start or end with a hyphen."),
  name: yup.string().trim().required("Name is required").min(3, "Name needs at least 3 characters").max(120, "Name can be at most 120 characters"),
  price: yup
    .mixed()
    .test("required", "Price is required", (value) => !isBlank(value))
    .test("non-negative", "Price cannot be negative", (value) => isBlank(value) || Number(value) >= 0),
  setup_fee: yup.mixed().test("non-negative", "Set-up fee cannot be negative", (value) => isBlank(value) || Number(value) >= 0),
  per: yup
    .object({
      label: yup.string().required("Unit is required"),
      value: yup.string().required("Unit is required"),
    })
    .required("Unit is required"),
  max_qty: yup.mixed().test("non-negative-whole", "Maximum quantity must be 0 or more", (value) => isBlank(value) || (/^\d+$/.test(String(value)) && Number(value) >= 0)),
  purchasable: yup.object({ label: yup.string(), value: yup.boolean() }).required(),
  reason: yup.string().when("purchasable", {
    is: (purchasable: { value?: unknown }) => purchasable?.value === false,
    then: (schema) => schema.trim().required("Say why this add-on cannot be bought here - it is shown to the admin instead of a purchase button."),
    otherwise: (schema) => schema.notRequired(),
  }),
  entitlement_key: yup.string().notRequired(),
  grants: yup.string().notRequired(),
  sort_order: yup.mixed().notRequired(),
});
