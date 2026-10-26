import { fetchAuthenticatedMedia } from '@/hooks/use-authenticated-media';
import { MEDIA_URL } from '@/lib/utils';

/**
 * The link in a scheduled report e-mail (MCM_REPORT_MAIL_V1, 26 Oct 2026).
 *
 * The e-mail carries no call data: it says the report is ready and links to
 *   <site>/analytics/library/scheduled?file=<id>
 * where the person signs in and downloads it. The file is
 * <company>/reports/<id>.csv in the media store and is read ONLY through
 * default-api's signed-in route GET /api/media/<company>/reports/<id>.csv,
 * which checks the call reports permission, that the company is the caller's
 * own and that the caller sees the whole company's calls (the report was made
 * with the company's full reach). It answers the CSV itself, never a storage
 * URL.
 *
 * Someone who opens the link signed out is sent to sign in; the link is kept
 * for this tab (sessionStorage) and put back once they are in, so the
 * download still happens.
 */

export const REPORT_LINK_PATH = '/analytics/library/scheduled';
/* media-api names a report upload uuidv4() + ".csv" */
export const REPORT_FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RETURN_KEY = 'mcm.reportFileReturn';

export const isReportFileId = (value: unknown): value is string => typeof value === 'string' && REPORT_FILE_ID.test(value);

export const reportFileUrl = (company: string, id: string) =>
  `${MEDIA_URL}/${encodeURIComponent(company)}/reports/${encodeURIComponent(id.toLowerCase())}.csv`;

/** The report link this location is, or ''. Only a valid id on the exact page counts. */
export const reportLinkOf = (where: { pathname?: string; search?: string } | null | undefined): string => {
  if (!where || where.pathname !== REPORT_LINK_PATH) return '';
  const id = new URLSearchParams(where.search || '').get('file');
  return isReportFileId(id) ? `${REPORT_LINK_PATH}?file=${encodeURIComponent(id.toLowerCase())}` : '';
};

/* A remembered link is good for one sign-in within half an hour, then forgotten. */
const RETURN_TTL_MS = 30 * 60 * 1000;

/** On the sign-in page: remember where a report link was going. */
export const rememberReportLink = (from: { pathname?: string; search?: string } | null | undefined) => {
  const link = reportLinkOf(from);
  if (!link) return;
  try {
    sessionStorage.setItem(RETURN_KEY, JSON.stringify({ link, at: Date.now() }));
  } catch {
    /* private mode: the person opens the link again after signing in */
  }
};

/** Once signed in: the remembered report link (taken, so it is used once), or ''. */
export const takeReportLink = (now = Date.now()): string => {
  try {
    const raw = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    const saved = raw ? JSON.parse(raw) : null;
    if (!saved || typeof saved.link !== 'string' || !(now - Number(saved.at) < RETURN_TTL_MS)) return '';
    const [pathname, search] = saved.link.split('?');
    return reportLinkOf({ pathname, search: search ? `?${search}` : '' });
  } catch {
    return '';
  }
};

/** Just before the sign-in page reloads into the app: land on the remembered report link instead of the home page. */
export const returnToReportLink = () => {
  const link = takeReportLink();
  if (link) window.history.replaceState({}, '', link);
};

export type ReportFileOutcome =
  | { ok: true; fileName: string }
  | { ok: false; status: number; message: string };

const serverMessage = async (response: Response): Promise<string> => {
  try {
    const body = await response.json();
    const text = body?.error?.message || body?.message;
    return typeof text === 'string' ? text : '';
  } catch {
    return '';
  }
};

/** What the person reads when the file cannot be had, by the server's answer. */
export const refusalWords = (status: number, said = ''): string => {
  if (status === 401) return 'Your session has ended. Sign in again, then open the link from the e-mail.';
  if (status === 404) return 'This report file is no longer available. The next scheduled send makes a new one.';
  if (status === 403) {
    if (/does not belong to your company/i.test(said)) return 'This report belongs to another company, so it cannot be opened from your account.';
    if (/whole company/i.test(said)) return 'This report covers the whole company. Only people who can see all of the company’s calls can download it. Ask an administrator.';
    return 'Your role cannot open scheduled reports. Ask an administrator for the call reports permission.';
  }
  return 'The report could not be downloaded just now. Try again in a minute.';
};

/** Fetches the CSV through the signed-in route and hands it to the browser as a download. */
export const downloadReportFile = async (company: string, id: string): Promise<ReportFileOutcome> => {
  if (!company || !isReportFileId(id)) return { ok: false, status: 404, message: refusalWords(404) };
  let response: Response;
  try {
    response = await fetchAuthenticatedMedia(reportFileUrl(company, id), { cache: 'no-store' });
  } catch {
    return { ok: false, status: 0, message: refusalWords(0) };
  }
  if (!response.ok) return { ok: false, status: response.status, message: refusalWords(response.status, await serverMessage(response)) };
  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') || '';
  const fileName = /filename="([^"]+)"/.exec(disposition)?.[1] || `scheduled-report-${id.slice(0, 8).toLowerCase()}.csv`;
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
  return { ok: true, fileName };
};
