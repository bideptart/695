import { ask } from "../BackOffice/quietClient";
import { ROUTE } from "./route";

/** One page of fax lines. `request` is built by `faxLinesRequest` (faxLines.ts). */
export const getFaxLines = (request: Record<string, string | number>) =>
  ask({ method: ROUTE.LINES.METHOD, url: ROUTE.LINES.URL, data: request });

/** What the carrier says about one line. Only ever called when somebody presses the button. */
export const askCarrierAboutLine = (uuid: string) =>
  ask({ method: ROUTE.CARRIER.METHOD, url: ROUTE.CARRIER.URL, data: { uuid } });

/** The companies, for the filter. */
export const getCompanyChoices = () =>
  ask({ method: ROUTE.COMPANIES.METHOD, url: ROUTE.COMPANIES.URL, data: { page: 1, limit: 1000 } });
