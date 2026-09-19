// A dispatcher heartbeat is evidence of an active dispatch loop, not proof that
// a remote service is online or that a call consumed the latest policy.
export const DISPATCHER_FRESH_SECONDS = 300;
export const DEFERRED_PROPAGATION_SYSTEMS = [] as const;

export const safeDashboardLimit = (value: unknown): number => {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? Math.min(Math.floor(number) || 1, 250) : 100;
};

export const registrationState = (ageSeconds: unknown): "fresh" | "stale" | "unknown" => {
    if (ageSeconds === null || ageSeconds === undefined) return "unknown";
    const age = Number(ageSeconds);
    if (!Number.isFinite(age) || age < -30) return "unknown";
    return age <= DISPATCHER_FRESH_SECONDS ? "fresh" : "stale";
};
