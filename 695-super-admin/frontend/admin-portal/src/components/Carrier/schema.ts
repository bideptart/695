import * as yup from "yup";
import { requiredString } from "../Login/schema";
import { requiredAllString } from "../../utils/schema";

export const carrierSchema = yup.object().shape({
  provider_name: requiredString("Provider Name"),
  add_prefix: yup.string().required("Add Prefix is required"),
  remove_prefix: yup.string().required("Remove Prefix is required"),
  inbound_ip_host: requiredAllString("Inbound IP Host"),
  outbound_ip_host: requiredAllString("Outbound IP Host"),
  allow_codecs: yup.string().required("Allow codecs is required"),
  rate_card: yup
    .object({
      label: yup.string().required("Rate card is required"),
      value: yup.string().required("Rate card is required"),
    })
    .required("Rate card is required"),
});
