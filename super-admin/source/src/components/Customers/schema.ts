import * as yup from "yup";
import { requiredString } from "../Login/schema";
import { requiredAllString, requiredEmail, requiredPostalCode, requiredStateOrCity } from "../../utils/schema";

export const contactValidationSchema = yup.object().shape({
    first_name: requiredString("First Name"),
    last_name: requiredString("Last Name"),
    phone: requiredAllString("Phone Number")
        .min(9, "Invalid Number Format")
        .max(15, "Invalid Number Format"),
    email: requiredEmail(),
    company_name: requiredString("Company Name"),
    company_address: requiredString("Company Address"),
    company_state: requiredStateOrCity("State"),
    company_city: requiredStateOrCity("City"),
    company_postal_code: requiredPostalCode(),
    company_country: yup
        .object({
            label: yup.string().required("Country is required"),
            value: yup.string().required("Country is required"),
        })
        .nullable()
        .required("Country is required"),
    plan_name: yup
        .object({
            label: yup.string().required("Plan name is required"),
            value: yup.string().required("Plan name is required"),
        })
        .nullable()
        .required("Plan name is required"),
});