import * as Yup from "yup";

export const AddMemberSchema = Yup.object().shape({
  first_name: Yup.string().required("First name is required"),
  password: Yup.string()
    .required("Passowrd is required")
    .min(8, "Password must be at least 8 characters long")
    .matches(
      /^(?=.*[a-z])/,
      "Password must contain at least one lowercase letter",
    )
    .matches(
      /^(?=.*[A-Z])/,
      "Password must contain at least one uppercase letter",
    )
    .matches(/^(?=.*\d)/, "Password must contain at least one number")
    .matches(
      /^(?=.*[@$!%*?&])/,
      "Password must contain at least one special character",
    )
    .matches(/^\S*$/, "Password must not contain spaces"),
  confirmPassword: Yup.string()
    .required("Confirm password is required")
    .oneOf(
      [Yup.ref("password")],
      "Confirm password must match with password",
    ),

  email: Yup.string().required("Email is required"),
  extension: Yup.string()
    .required("Extension is required")
    .min(4, "Extension must be at least 4 characters long")
    .max(4, "Extension must be at most 4 characters long"),
  last_name: Yup.string().required("Last name is required"),
  // country: Yup.object({
  //   label: Yup.string().required("Country label is required"),
  //   value: Yup.string().required("Country value is required"),
  // }).required("Country is required"),
  role: Yup.object({
    label: Yup.string().required("Role label is required"),
    value: Yup.string().required("Role value is required"),
  }).required("Role is required"),
  site: Yup.object({
    label: Yup.string().required("Site label is required"),
    value: Yup.string().required("Site value is required"),
  }).required("Site is required"),
  phone: Yup.string().required("Phone number is required"),
  // did: Yup.object({
  //   label: Yup.string().required("DID label is required"),
  //   value: Yup.string().required("DID value is required"),
  // }).required("DID is required"),
});

function generate4DigitRandom() {
  return Math.floor(1000 + Math.random() * 9000);
}

export const ADD_MEMBER_INITIAL_VALUES = {
  first_name: "",
  last_name: "",
  email: "",
  extension: "",
  // country: {
  //   label: "",
  //   value: "",
  // },
  role: {
    label: "",
    value: "",
  },
  site: {
    label: "",
    value: "",
  },
  phone: "",
  password: "",
  confirmPassowrd: "",
  // did: {
  //   label: "",
  //   value: "",
  // },
};
