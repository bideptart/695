import * as yup from "yup";
import { requiredAllString, requiredNumber } from "../../utils/schema";

// A function, not a static object, because `password` is only required
// on create -- edit leaves it blank to mean "keep the current one"
// (write-only field, see UpsertSmppGateway.tsx's payload builder and
// SmppGateway#as_admin_json's `password_set` boolean on the inbox-api
// side, which is the only thing an edit form ever learns about it).
// `requiredAllString` (not `requiredString`) for host/system_id
// deliberately -- `requiredString` demands at least one letter, which a
// bare IP host (`192.168.1.1`) or an all-numeric system_id would fail.
export const smppGatewaySchema = (isEdit: boolean) =>
  yup.object().shape({
    name: requiredAllString("Name"),
    host: requiredAllString("Host"),
    port: requiredNumber("Port")
      .integer("Port must be a whole number")
      .min(1, "Port must be between 1 and 65535")
      .max(65535, "Port must be between 1 and 65535"),
    system_id: requiredAllString("System ID"),
    password: isEdit
      ? yup.string()
      : yup.string().required("Password is required"),
    system_type: yup.string(),
    bind_type: yup
      .object({
        label: yup.string().required("Bind type is required"),
        value: yup.string().required("Bind type is required"),
      })
      .required("Bind type is required"),
    enabled: yup.boolean(),
    weight: yup
      .number()
      .typeError("Weight must be a number")
      .integer("Weight must be a whole number")
      .min(0, "Weight can't be negative")
      .nullable(),
    traffic_percentage: yup
      .number()
      .typeError("Traffic % must be a number")
      .min(0, "Traffic % must be between 0 and 100")
      .max(100, "Traffic % must be between 0 and 100")
      .nullable(),
    window_size: yup
      .number()
      .typeError("Window size must be a number")
      .integer("Window size must be a whole number")
      .min(0, "Window size can't be negative")
      .nullable(),
  });
