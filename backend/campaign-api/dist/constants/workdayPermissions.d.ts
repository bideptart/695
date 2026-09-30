export declare const WORKDAY_KEYS: readonly ["duty.own", "duty.others", "breaks.reasons.manage", "breaks.limits.manage", "campaign.timers.manage", "reports.agents.view", "reports.agents.export", "reports.agents.schedule", "duty.lock"];
export type WorkdayKey = (typeof WORKDAY_KEYS)[number];
export declare const WORKDAY_SENTENCES: Record<WorkdayKey, string>;
export type WorkdayColumn = "AGENT" | "SUPERVISOR" | "ADMIN";
export declare const WORKDAY_DEFAULTS: Record<WorkdayKey, Record<WorkdayColumn, boolean>>;
export declare const workdayColumnForRole: (role: unknown) => WorkdayColumn;
export declare const isWorkdayKey: (key: unknown) => key is WorkdayKey;
export declare const WORKDAY_TREE_MODULE = "agent_workday";
export declare const workdayTreePath: (key: WorkdayKey) => string;
export type WorkdayDecision = {
    ok: true;
    reason: "owner" | "default" | "tree";
} | {
    ok: false;
    reason: "default" | "tree" | "locked";
    message: string;
};
export declare const WORKDAY_REFUSALS: {
    readonly default: "Your role does not allow this.";
    readonly tree: "Your role does not allow this.";
    readonly locked: "Your supervisor sets your status.";
};
export interface ResolveWorkdayInput {
    role: unknown;
    key: WorkdayKey;
    tree?: boolean | undefined;
    lockOwnStatus?: boolean;
}
export declare const resolveWorkdayPermission: (input: ResolveWorkdayInput) => WorkdayDecision;
