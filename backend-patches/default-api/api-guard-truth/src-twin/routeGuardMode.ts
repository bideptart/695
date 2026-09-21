// One switch for the per-operation permission guards that hard-coded { mode: "report" }.
// ROUTE_PERMISSION_ENFORCE: unset/"" = every area reports (today's behaviour on 181).
// "all" = every area enforces; "numbers,sites" = only those; "inherit" = follow PERMISSION_ENFORCE.
// A mode passed at the call site still wins, because RequirePermission reads options.mode first.

export type GuardMode = "report" | "enforce";

export const GUARD_AREAS = ["numbers", "contacts", "sites", "queues"] as const;

export type GuardArea = (typeof GUARD_AREAS)[number];

export interface GuardModeOption {
    mode?: GuardMode;
}

const wantedAreas = (env: NodeJS.ProcessEnv): string[] =>
    String(env.ROUTE_PERMISSION_ENFORCE ?? "")
        .trim()
        .toLowerCase()
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean);

// "report" | "enforce" | null, where null means "say nothing and let PERMISSION_ENFORCE decide".
export const routeGuardModeFor = (area: GuardArea, env: NodeJS.ProcessEnv = process.env): GuardMode | null => {
    const wanted = wantedAreas(env);
    if (!wanted.length) return "report";
    if (wanted.includes("inherit")) return null;
    if (wanted.includes("all")) return "enforce";
    return wanted.includes(area) ? "enforce" : "report";
};

// The options object the routers hand to RequirePermission.
export const routeGuardMode = (area: GuardArea, env: NodeJS.ProcessEnv = process.env): GuardModeOption => {
    const mode = routeGuardModeFor(area, env);
    return mode === null ? {} : { mode };
};

export default routeGuardMode;
