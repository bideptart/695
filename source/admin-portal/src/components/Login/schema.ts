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

export const loginFormSchema = yup.object({
  email: yup
    .string()
    .required("Email is required")
    .test(
      "no-spaces",
      "Email should not contain spaces",
      (value: string) => !/\s/.test(value)
    )
    .matches(
      /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/,
      "Invalid email format"
    )
    .max(50, "Email must not exceed 50 characters"),
  password: requiredString("Password"),
});

