import * as yup from "yup";

const validationSchema = yup.object().shape({
  first_name: yup
    .string()
    .required("First name is required")
    .min(2, "First name must be at least 2 characters")
    .max(50, "First name must not exceed 50 characters")
    .matches(/^[a-zA-Z\s]*$/, "First name can only contain letters and spaces"),

  last_name: yup
    .string()
    .required("Last name is required")
    .min(2, "Last name must be at least 2 characters")
    .max(50, "Last name must not exceed 50 characters")
    .matches(/^[a-zA-Z\s]*$/, "Last name can only contain letters and spaces"),

  phone: yup
    .string()
    .required("Phone number is required")
    .matches(/^[\+]?[1-9][\d]{0,15}$/, "Please enter a valid phone number"),

  email: yup
    .string()
    .required("Email is required")
    .email("Please enter a valid email address")
    .max(100, "Email must not exceed 100 characters"),

  // Plan Information
  plan: yup
    .object()
    .shape({
      label: yup.string(),
      value: yup.string(),
    })
    .test("is-not-empty", "Please select a plan", (value: any) => {
      return value && Object.keys(value).length > 0 && value.value;
    })
    .required("Plan selection is required"),

  plan_duration: yup
    .object()
    .shape({
      label: yup.string(),
      value: yup.string(),
    })
    .test("is-not-empty", "Please select plan duration", (value: any) => {
      return value && Object.keys(value).length > 0 && value.value;
    })
    .required("Plan duration is required"),
  license: yup
    .object()
    .shape({
      label: yup.string(),
      value: yup.string(),
    })
    .test("is-not-empty", "Please select license", (value: any) => {
      return value && Object.keys(value).length > 0 && value.value;
    })
    .required("License is required"),

  // Company Information
  company_name: yup
    .string()
    .required("Company name is required")
    .min(2, "Company name must be at least 2 characters")
    .max(100, "Company name must not exceed 100 characters"),

  company_address: yup
    .string()
    .required("Company address is required")
    .min(5, "Address must be at least 5 characters")
    .max(200, "Address must not exceed 200 characters"),
  company_suite: yup
    .string()
    .required("Company suite is required")
    .min(5, "Suite must be at least 5 characters")
    .max(50, "Suite must not exceed 50 characters"),

  company_country: yup
    .object()
    .shape({
      label: yup.string(),
      value: yup.string(),
    })
    .test("is-not-empty", "Please select a country", (value: any) => {
      return value && value.label && value.value;
    })
    .required("Country is required"),


  company_state: yup
    .object()
    .shape({
      label: yup.string(),
      value: yup.string(),
    })
    .test("is-not-empty", "Please select a state", (value: any) => {
      return value && value.label && value.value;
    })
    .required("State is required"),

  timezone: yup
    .object()
    .shape({
      label: yup.string(),
      value: yup.string(),
    })
    .test("is-not-empty", "Please select a timezone", (value: any) => {
      return value && value.label && value.value;
    })
    .required("Timezone is required"),

  company_city: yup
    .object()
    .shape({
      label: yup.string(),
      value: yup.string(),
    })
    .test("is-not-empty", "Please select a city", (value: any) => {
      return value && value.label && value.value;
    })
    .required("City is required"),


  company_postal_code: yup
    .string()
    .required("Postal code is required")
    .matches(/^[a-zA-Z0-9\s\-]{3,10}$/, "Please enter a valid postal code"),
});

export default validationSchema;
