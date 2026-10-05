/* "What is typed here is not saved" - for a drawer of tabs, each with its own
 * Save: the company Manage drawer and the Manage selected drawer.
 *
 * Each tab keeps what was typed into it until its own button saves it, and a
 * save empties the tab again. So a tab is unsaved exactly while it holds
 * something a save would send: an action chosen, a plan chosen that is not
 * the company's own, seats that are not the company's, a date, an amount, a
 * reason. Nothing chosen and nothing typed asks nothing; a tab emptied by a
 * successful save asks nothing.
 */

/** Whether a box has anything in it. Spaces are nothing. */
export const typed = (value: unknown): boolean => String(value ?? "").trim() !== "";

export interface TabState {
  name: string;
  /* Whether the tab holds something its Save has not sent. */
  changed: boolean;
}

const listed = (names: string[]): string => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]);

/** The question to ask before the drawer is left, or null when no tab holds
    anything unsaved. `who` is the company, or "the selected companies". */
export const unsavedTabsQuestion = (tabs: TabState[], who: string): string | null => {
  const names = tabs.filter((tab) => tab.changed).map((tab) => tab.name);
  if (names.length === 0) return null;
  const subject = String(who ?? "").trim();
  return `What is entered on the ${listed(names)} tab${names.length === 1 ? "" : "s"}${subject ? ` for ${subject}` : ""} is not saved. Leave without saving it?`;
};

/* ---- the company Manage drawer ------------------------------------------------ */

export interface ManageInputs {
  statusTarget: unknown;
  statusReason: unknown;
  /* The plan chosen in the picker (null until one is), and the company's own. */
  planChoice: unknown;
  currentPlan: unknown;
  /* The seats box, and what it held when the tab was opened or last saved. */
  seats: unknown;
  seatsOpened: unknown;
  planReason: unknown;
  days: unknown;
  date: unknown;
  validityReason: unknown;
  amount: unknown;
  reference: unknown;
  fundsReason: unknown;
}

export const manageTabs = (input: ManageInputs): TabState[] => [
  { name: "Status", changed: (input.statusTarget !== null && input.statusTarget !== undefined) || typed(input.statusReason) },
  {
    name: "Plan",
    changed:
      (input.planChoice !== null && input.planChoice !== undefined && input.planChoice !== input.currentPlan) ||
      String(input.seats ?? "") !== String(input.seatsOpened ?? "") ||
      typed(input.planReason),
  },
  { name: "Validity", changed: (input.days !== null && input.days !== undefined) || typed(input.date) || typed(input.validityReason) },
  { name: "Funds", changed: typed(input.amount) || typed(input.reference) || typed(input.fundsReason) },
];

/* ---- Manage selected ------------------------------------------------------------
 *
 * Here a run does not empty its tab: the action, the plan or the dates stay
 * chosen, beside the list of what was done to each company, and only the
 * reason is cleared. So a tab is unsaved while a reason is typed, or while it
 * holds a choice that is neither empty nor the one the last run applied. */

/** What a tab holds, as one string to compare. */
export const signature = (values: unknown[]): string => JSON.stringify(values.map((value) => (value === undefined ? null : value)));

export interface BulkTabInput {
  name: string;
  /* What the tab holds now, and what it holds when nothing is chosen. */
  now: unknown[];
  empty: unknown[];
  /* The signature the last completed run on this tab applied, if any. */
  applied?: string;
  reason: unknown;
}

export const bulkTabs = (tabs: BulkTabInput[]): TabState[] =>
  tabs.map((tab) => {
    const now = signature(tab.now);
    return { name: tab.name, changed: typed(tab.reason) || (now !== signature(tab.empty) && now !== tab.applied) };
  });

/** While a run is going through the companies, leaving stops it part-way. */
export const runningQuestion = (running: { done: number; total: number } | null | undefined): string | null =>
  running ? `Changes are still being made: ${running.done} of ${running.total} companies done. Leave now and the rest are not changed?` : null;
