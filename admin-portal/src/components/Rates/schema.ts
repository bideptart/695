import * as yup from "yup";
import {
  requiredAllString,
  requiredNumberValidate,
} from "../../utils/schema";

export const CallValidationSchema = yup.object().shape({
  name: requiredAllString("Name"),
  type: yup
    .object({
      label: yup.string().required("Type is required"),
      value: yup.string().required("Type is required"),
    })
    .nullable()
    .required("Type is required"),
  greetingFile: yup.mixed().required("File is required"),
});

export const editCallValidationSchema = yup.object().shape({
  name: requiredAllString("Name"),
  type: yup
    .object({
      label: yup.string().required("Type is required"),
      value: yup.string().required("Type is required"),
    })
    .nullable()
    .required("Type is required"),
});

export const DNCValidationSchema = yup.object().shape({

  dnc_country: yup
    .object({
      label: yup.string().required("Country is required"),
      value: yup.string().required("Country is required"),
    })
    .nullable()
    .required("Country is required"),
  dnc_file: yup.mixed().required("File is required"),
  strictCountryCode: yup.boolean(),
});

export const DNCAddValidationSchema = yup.object().shape({

  name: yup
    .string().required("Name is required"),

  phone: yup
    .string().required("Phone is required"),
});

export const DIDValidationSchema = yup.object().shape({
  name: requiredAllString("Name"),
  greetingFile: yup.mixed().required("File is required"),
});

export const editDIDValidationSchema = yup.object().shape({
  name: requiredAllString("Name"),
});

export const addDIDSchema = yup.object().shape({
  billable: yup
    .object({
      label: yup.string().required("Billable is required"),
      value: yup.string().required("Billable is required"),
    })
    .required("Billable is required"),
  type: yup
    .object({
      label: yup.string().required("Type is required"),
      value: yup.string().required("Type is required"),
    })
    .nullable()
    .required("Type is required"),

  rate: yup.string().required("Rate is required"),

  call_rate: yup.string().required("Call rate is required"),

  progressiveblock: yup.string().required("Progressive block is required"),

  billingblock: yup.string().required("Billing block is required"),

  dialprefix: yup.string().required("Dial prefix is required"),
});
export const addCallRateSchema = yup.object().shape({
  rate: requiredNumberValidate("Rate"),
  dialprefix: requiredNumberValidate("Dial prefix"),
  callType: yup
    .object({
      label: yup.string().required("Type is required"),
      value: yup.string().required("Type is required"),
    })
    .nullable()
    .required("Type is required"),
  destination: yup
    .object({
      label: yup.string().required("Destination is required"),
      value: yup.string().required("Destination is required"),
    })
    .nullable()
    .required("Destination is required"),
});


export const updateratesSchema = yup.object().shape({
  rate: requiredNumberValidate("Rate", 1),
  type: yup
    .object({
      label: yup.string().required("Type is required"),
      value: yup.string().required("Type is required"),
    })
    .nullable()
    .required("Type is required"),
  callType: yup
    .object({
      label: yup.string().required("Type is required"),
      value: yup.string().required("Type is required"),
    })
    .nullable()
    .required("Type is required"),
  destination: yup
    .object({
      label: yup.string().required("Destination is required"),
      value: yup.string().required("Destination is required"),
    })
    .nullable()
    .required("Destination is required"),
});