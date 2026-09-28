import axios from "axios";
import { log } from "console";

interface SendPreAssignedUrlParams {
  action: string;
  sub_action?: string | null;
}

export const executeTenant = (
  params: SendPreAssignedUrlParams,
  post_params: object,
  db_name: string
): Promise<any> => {
  return new Promise((resolve, reject) => {
    const { action } = params;
    let _url = `http://localhost:${process.env.TENANT_PORT}/api/tenant/${action}`;

    const headers = {
      "X-DB-Name": db_name, // custom header for db_name
    };
    axios
      .post(_url, post_params, { headers })
      .then((response) => {
        resolve(response.data as any);
      })
      .catch((error) => {
        reject(error);
      });
  });
};
