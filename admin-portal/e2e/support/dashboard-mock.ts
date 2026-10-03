/*
 * What the mocked admin API answers for the dashboard.
 *
 * WHERE THE SHAPES CAME FROM. POST admin/dashboard is DashboardController.
 * dashboard of the admin API (dist/controllers/Admin/DashboardController.js):
 * six series, each `{ title: "Yearly … Summary for <year>", data: [twelve
 * months] }` - except `meetingGraph`, which is the video service's answer or
 * `{}` when it fails, and `callGraph`, which is the tenant service's answer or,
 * when that fails, getDefaultCallGraph's twelve months of noughts. The months
 * still to come are sent as 0, as the server does.
 *
 * The company counts are the `logs` of POST admin/company/list as
 * SummaryLogsService.companySummaryLogs sends them: `{ key, count }`, with a
 * `date` on `upcoming_renew_plan` only.
 *
 * THE FIGURES ARE MADE UP and odd on purpose ($1,717.35, 41 companies): a
 * figure on the dashboard can only have come from here.
 */

type Json = Record<string, unknown>;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type DashboardScenario =
  /* Every series with figures; calls the server's stand-in of noughts. */
  | "full"
  /* Calls read for real, as well. */
  | "calls"
  /* What the old mock sent: empty lists. */
  | "nothing";

/** A month's figures, by its index; the months still to come are noughts, as the server sends them. */
const year = (now: Date, make: (month: number) => Json, zero: Json): Json[] =>
  MONTHS.map((label, month) => ({ label, ...(month <= now.getMonth() ? make(month) : zero) }));

/* The figures, by month (0 = January). */
export const FIGURES = {
  companies: (m: number) => ({ total: [3, 4, 2, 5, 6, 4, 7, 5, 6, 3, 0, 0][m], active: [2, 3, 2, 4, 5, 3, 6, 4, 6, 3, 0, 0][m], expired: [1, 1, 0, 1, 1, 1, 1, 1, 0, 0, 0, 0][m] }),
  users: (m: number) => ({ total: [11, 14, 9, 17, 21, 16, 23, 19, 24, 13, 0, 0][m], active: [9, 12, 8, 15, 18, 14, 20, 17, 22, 12, 0, 0][m], inactive: 1, new: 1, expired: 0 }),
  billing: (m: number) => {
    const plan = [410.25, 520.5, 480, 610.75, 702.4, 655.1, 811.35, 760.2, 905.6, 642.9, 0, 0][m];
    const did = [55.5, 61.25, 48, 72.5, 80.25, 77, 91.5, 84.75, 99.25, 66.5, 0, 0][m];
    const topup = [100, 125, 90, 150, 175, 160, 210, 185, 230, 140, 0, 0][m];
    const failed = m === new Date().getMonth() ? 48.75 : [0, 12.5, 0, 25, 0, 0, 37.25, 0, 0, 0, 0, 0][m];
    return {
      total: Math.round((plan + did + topup + 12.4) * 100) / 100,
      plan_purchase: Math.round(plan * 0.6 * 100) / 100,
      plan_renew: Math.round(plan * 0.4 * 100) / 100,
      monthly_charges: 0,
      license: 0,
      did: Math.round(did * 0.7 * 100) / 100,
      did_renew: Math.round(did * 0.3 * 100) / 100,
      topup,
      account_refill: 0,
      storage_purchase: 12.4,
      failed_payment: failed,
    };
  },
  numbers: (m: number) => ({ total: [6, 8, 5, 9, 12, 10, 14, 11, 13, 7, 0, 0][m], purchase: [4, 6, 4, 7, 9, 8, 11, 9, 10, 5, 0, 0][m], buy_count: 0, release: [1, 1, 0, 2, 1, 1, 2, 1, 1, 0, 0, 0][m], deactivate: 0 }),
  meetings: (m: number) => ({ total: [18, 22, 25, 19, 31, 28, 35, 30, 38, 21, 0, 0][m], scheduled: [10, 12, 15, 11, 18, 16, 21, 17, 22, 12, 0, 0][m], instants: [8, 10, 10, 8, 13, 12, 14, 13, 16, 9, 0, 0][m] }),
  calls: (m: number) => ({ total: [140, 162, 155, 188, 201, 176, 230, 214, 245, 133, 0, 0][m], inbound: [80, 90, 88, 101, 115, 96, 128, 120, 139, 74, 0, 0][m], outbound: [60, 72, 67, 87, 86, 80, 102, 94, 106, 59, 0, 0][m] }),
};

export const dashboardAnswer = (scenario: DashboardScenario = "full", now = new Date()): Json => {
  if (scenario === "nothing") {
    return { success: true, data: { message: "Success", result: { userGraph: [], billingGraph: [], meetingGraph: [], callGraph: [] } } };
  }
  const y = now.getFullYear();
  const graph = (title: string, make: (m: number) => Json, zero: Json) => ({ title: `Yearly ${title} Summary for ${y}`, data: year(now, make, zero) });
  const callStandIn = { title: `Yearly Call Summary for ${y}`, data: MONTHS.map((label) => ({ label, total: 0, inbound: 0, outbound: 0 })) };
  return {
    success: true,
    data: {
      message: "Success",
      result: {
        userGraph: graph("Users", FIGURES.users, { total: 0, new: 0, inactive: 0, active: 0, expired: 0 }),
        companyGraph: graph("Company", FIGURES.companies, { total: 0, active: 0, expired: 0 }),
        billingGraph: graph("Billings", FIGURES.billing, { total: 0, plan_purchase: 0, plan_renew: 0, failed_payment: 0 }),
        didNumberGraph: graph("DID Number", FIGURES.numbers, { total: 0, purchase: 0, buy_count: 0, release: 0, deactivate: 0 }),
        /* The video service's own answer. */
        meetingGraph: { title: `Yearly Meeting Summary for ${y}`, data: year(now, FIGURES.meetings, { total: 0, scheduled: 0, instants: 0 }) },
        callGraph: scenario === "calls" ? { title: `Yearly Call Summary for ${y}`, data: year(now, FIGURES.calls, { total: 0, inbound: 0, outbound: 0 }) } : callStandIn,
      },
    },
  };
};

/** The company counts, as companySummaryLogs keys them. */
export const COMPANY_LOGS = {
  total: 41,
  active_plan: 30,
  inactive_plan: 2,
  expired_plan: 5,
  trial_plan: 4,
  monthly_plan: 22,
  yearly_plan: 15,
  registration_pending: 3,
  today_new_companies: 1,
  today_expired_companies: 0,
  expired_companies: 5,
  today_trial_plan: 2,
  upcoming_renew_plan: 2,
};

export const companyLogs = (now = new Date()): Json[] => {
  const after = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return Object.entries(COMPANY_LOGS).map(([key, count]) => (key === "upcoming_renew_plan" ? { key, count, date: after } : { key, count }));
};
