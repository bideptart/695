// One switch for the per-operation permission guards that hard-coded { mode: "report" }.
// Accepted values for ROUTE_PERMISSION_ENFORCE, and nothing else:
//   (unset) | ""        every area reports. Today's behaviour on 181.
//   report              every area reports, said out loud.
//   enforce | all       every area enforces.
//   enforce:numbers,sites   only the named areas enforce; the rest report.
//   numbers,sites       the same, without the prefix.
//   inherit             say nothing and let PERMISSION_ENFORCE decide.
// Anything else reports AND logs a loud warning, because a variable called
// ..._ENFORCE that silently does nothing is indistinguishable from a broken deploy.
// A mode passed at the call site still wins: RequirePermission reads options.mode first.

export type GuardMode = "report" | "enforce";

export const GUARD_AREAS = ["numbers", "contacts", "sites", "queues"] as const;

export type GuardArea = (typeof GUARD_AREAS)[number];

export interface GuardModeOption {
    mode?: GuardMode;
}

export interface GuardSwitch {
    /** "report" everywhere, "enforce" everywhere, "inherit", or the named areas. */
    kind: "report" | "enforce-all" | "inherit" | "areas";
    areas: GuardArea[];
    /** Present when the value was not understood; the caller logs it loudly. */
    problem?: string;
}

const RESERVED = new Set(["report", "enforce", "all", "inherit"]);

export const parseGuardSwitch = (raw: unknown): GuardSwitch => {
    const text = String(raw ?? "").trim().toLowerCase();
    if (!text) return { kind: "report", areas: [] };

    // "enforce:numbers,sites" - the prefixed form
    const prefixed = text.startsWith("enforce:") ? text.slice("enforce:".length) : null;
    const body = prefixed === null ? text : prefixed;

    const tokens = body.split(",").map((t) => t.trim()).filter(Boolean);
    if (!tokens.length) return { kind: "report", areas: [] };

    if (prefixed === null && tokens.length === 1) {
        const only = tokens[0];
        if (only === "report") return { kind: "report", areas: [] };
        if (only === "enforce" || only === "all") return { kind: "enforce-all", areas: [] };
        if (only === "inherit") return { kind: "inherit", areas: [] };
    }

    const areas: GuardArea[] = [];
    const unknown: string[] = [];
    for (const token of tokens) {
        if (RESERVED.has(token) && prefixed === null) {
            unknown.push(token);
            continue;
        }
        if ((GUARD_AREAS as readonly string[]).includes(token)) areas.push(token as GuardArea);
        else unknown.push(token);
    }

    if (unknown.length) {
        return {
            kind: "areas",
            areas,
            problem: `ROUTE_PERMISSION_ENFORCE: not understood: ${unknown.join(", ")}. `
                + `Accepted: report, enforce, all, inherit, enforce:<areas>, or a comma list of `
                + `${GUARD_AREAS.join(", ")}. Those parts are being treated as report.`,
        };
    }
    return { kind: "areas", areas };
};

// "report" | "enforce" | null, where null means "say nothing and let PERMISSION_ENFORCE decide".
export const routeGuardModeFor = (area: GuardArea, env: NodeJS.ProcessEnv = process.env): GuardMode | null => {
    const parsed = parseGuardSwitch(env.ROUTE_PERMISSION_ENFORCE);
    if (parsed.kind === "report") return "report";
    if (parsed.kind === "enforce-all") return "enforce";
    if (parsed.kind === "inherit") return null;
    return parsed.areas.includes(area) ? "enforce" : "report";
};

// The options object the routers hand to RequirePermission.
export const routeGuardMode = (area: GuardArea, env: NodeJS.ProcessEnv = process.env): GuardModeOption => {
    const mode = routeGuardModeFor(area, env);
    return mode === null ? {} : { mode };
};

let announced = false;

// Says once, at start-up, what the switch resolved to - and shouts if it was not understood.
export const announceGuardSwitch = (
    env: NodeJS.ProcessEnv = process.env,
    log: (message: string) => void = console.warn,
): string => {
    const parsed = parseGuardSwitch(env.ROUTE_PERMISSION_ENFORCE);
    const resolved = GUARD_AREAS.map((a) => `${a}=${routeGuardModeFor(a, env) ?? "inherit"}`).join(" ");
    const line = `routeGuardMode: ROUTE_PERMISSION_ENFORCE=${JSON.stringify(env.ROUTE_PERMISSION_ENFORCE ?? null)} -> ${resolved}`;
    if (!announced) {
        announced = true;
        if (parsed.problem) log(`routeGuardMode: WARNING ${parsed.problem}`);
        log(line);
    }
    return line;
};

// Test seam only.
export const resetGuardSwitchAnnounce = (): void => {
    announced = false;
};

export default routeGuardMode;
