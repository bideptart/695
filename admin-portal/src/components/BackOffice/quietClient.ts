/* The admin API, asked without a toast.
 *
 * The house client (services/axios/apiInstance) raises a red toast for every
 * answer that is not a success and signs the administrator out on a 401. That
 * is wrong for a screen that must say "this needs the server update" plainly
 * when a route is not there yet, and "you do not have access" when it is
 * refused: each of those is a state of the screen, drawn where the list would
 * be, and neither is an error to pop up over it.
 *
 * So this client carries the same sign-in and organisation headers, hands back
 * the body the same way (`response.data`), and on a failure does nothing but
 * reject - the screen reads the failure (failure.ts) and says what it is. It
 * never clears the session: a route this server does not have must not be
 * able to sign anybody out.
 */
import axios, { type AxiosRequestConfig } from "axios";
import conf from "@/conf";
import { store } from "@/services/redux/store";

const client = axios.create({
  baseURL: `${conf.VITE_API_BASE_URL}/api/`,
  headers: {
    Accept: "application/json",
    "Content-Type": "application/json; charset=utf-8",
  },
});

const tokenOf = (user: unknown): string | null => {
  if (!user || typeof user !== "object") return null;
  const session = user as { token?: unknown; result?: { token?: unknown } };
  const token = session.token ?? session.result?.token;
  return typeof token === "string" && token ? token : null;
};

client.interceptors.request.use((config) => {
  const token = tokenOf(store.getState().user?.user);
  if (token) config.headers.set("Authorization", `Bearer ${token}`);
  const organisation = window.localStorage.getItem("organisation_uuid");
  if (organisation) config.headers.set("X-ORG-ID", organisation);
  return config;
});

/** The answer's body, or a rejection carrying the axios error for `readFailure`. */
export const ask = async (config: AxiosRequestConfig): Promise<unknown> => {
  const response = await client.request(config);
  return response.data as unknown;
};
