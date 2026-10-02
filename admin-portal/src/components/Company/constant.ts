export const STATUS = {
  ACTIVE: "ACTIVE",
  // INACTIVE: "INACTIVE",
  EXPIRED: "EXPIRED",
  // PENDING: "PENDING",
};

export const STATUS_OPTIONS = Object.entries(STATUS).map(([key, value]) => ({
  label: key.charAt(0) + key.slice(1).toLowerCase(),
  value,
}));

export const DURATION_OPTIONS = [
  { label: "Monthly", value: "1" },
  /* "Annual", as the tenant portal says it (lib/planState.cycleWords). */
  { label: "Annual", value: "12" },
];

export const DURATION_COST_FIELD_MAP = {
  1: "monthly_cost",
  12: "yearly_cost",
};

export const LICENSE_OPTIONS = Array.from({ length: 15 }, (_, i) => ({
  label: String(i + 1),
  value: i + 1,
}));
