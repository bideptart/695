import * as yup from "yup";

export const requiredString = (fieldName: string, min = 2, max = 50) => {
  return yup
    .string()
    .required(`${fieldName} is required`)
    .matches(/^\S.*\S$|^\S$/, "Spaces not allowed")
    .matches(
      /^(?!^[^A-Za-z]*$).*$/,
      `${fieldName} must contain at least one letter`
    )
    .min(min, `${fieldName} must be at least ${min} characters`)
    .max(max, `${fieldName} must not exceed ${max} characters`);
};

export const requiredNumberValidate=(fieldName: string, min = 2, max = 50) => {
  return yup
    .string()
    .required(`${fieldName} is required`)
    .min(min, `${fieldName} must be at least ${min} characters`)
    .max(max, `${fieldName} must not exceed ${max} characters`);
}
export const requiredAllString = (fieldName: string) => {
  return yup
    .string()
    .required(`${fieldName} is required`)
    .matches(/^\S.*\S$|^\S$/, "Spaces not allowed");
};

export const requiredStateOrCity = (fieldName: string) => {
  return yup
    .string()
    .required(`${fieldName} is required`)
    .matches(/^[A-Za-z\s]+$/, `${fieldName} should only contain letters`)
    .matches(/^\S.*\S$|^\S$/, "Spaces not allowed");
};

export const requiredExtension = () => {
  return yup
    .string()
    .required("Extension is required")
    .matches(/^\d{4}$/, "Extension must upto 4 digits");
};

export const requiredEmail = () => {
  return yup
    .string()
    .required("Email is required")
    .test(
      "no-spaces",
      "Email should not contain spaces",
      (value) => !/\s/.test(value)
    )
    .matches(
      /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/,
      "Invalid email format"
    )
    .max(50, "Email must not exceed 50 characters");
};

export const requiredNumber = (fieldName: string) => {
  return yup
    .number()
    .required(`${fieldName} is required`)
    .typeError(`${fieldName} must be a number`);
};

export const requiredPostalCode = () => {
  return yup
    .string()
    .required("Postal Code is required")
    .matches(/^\S.*\S$|^\S$/, "Spaces not allowed")
    .min(5, "Postal Code must be atleast 5 digits")
    .max(9, "Postal Code must not exceed 9 digits");
};
