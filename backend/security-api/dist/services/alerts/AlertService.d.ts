import { AlertActionType, AlertMode, AlertRuleDefinition } from "./AlertRules";
interface AlertContext {
    scopeType?: string;
    scopeValue: string;
    scopeCountry?: string | null;
    userUuid?: string | null;
    companyUuid?: string | null;
    title?: string;
    summary?: string;
    payload?: Record<string, any>;
    user?: any;
    company?: any;
}
interface AlertMeasurement {
    label: string;
    value: number;
}
interface EffectiveAlertRule extends AlertRuleDefinition {
    alert_threshold_value: number;
    alert_interval_minutes: number;
    action_threshold_value: number | null;
    action_interval_minutes: number | null;
    block_duration_minutes: number | null;
    action_type: AlertActionType | null;
}
interface AlertEvaluationResult {
    alert: any;
    shouldNotify: boolean;
    rule: EffectiveAlertRule;
    alertTriggered: boolean;
    actionTriggered: boolean;
    blockedUntil?: string | null;
    retryAfterSeconds?: number | null;
    actionType?: AlertActionType | null;
}
interface ActionCheckResult {
    isBlocked: boolean;
    blockedUntil: string | null;
    retryAfterSeconds: number;
    actionType: AlertActionType | null;
}
interface GuardValidation {
    type: "positive_number";
    field: string;
    value: any;
    max_decimal_places?: number;
    invalid_message?: string | null;
}
interface GuardEvaluationRequest {
    ruleKey: string;
    mode?: AlertMode;
    service?: string | null;
    message?: string | null;
    blockMessage?: string | null;
    context: AlertContext;
    validation?: GuardValidation | null;
    measurements?: AlertMeasurement[];
}
export declare class AlertService {
    private static ruleCache;
    private static normalizeRelation;
    static invalidateRuleCache(): void;
    static getRuleCatalog(): Promise<EffectiveAlertRule[]>;
    static checkActionBlock(ruleKey: string, context: AlertContext): Promise<ActionCheckResult>;
    static evaluateGuard({ ruleKey, mode, service, message, blockMessage, context, validation, measurements, }: GuardEvaluationRequest): Promise<any>;
    static suppressStaleAlerts(ruleKey?: string): Promise<void>;
    static ingestSignal(ruleKey: string, context: AlertContext): Promise<AlertEvaluationResult>;
    static evaluateMetric(ruleKey: string, measurements: AlertMeasurement[], context: AlertContext): Promise<AlertEvaluationResult>;
    static getActiveBlockForAlert(alert: any): Promise<any | null>;
    static releaseActiveBlockForAlert(alert: any): Promise<any>;
    private static getRuleByKey;
    private static normalizeScopeType;
    private static normalizeScopeValue;
    private static getRulesCacheKey;
    private static getCounterKey;
    private static getLegacyCounterKey;
    private static getBlockKey;
    private static clearRuleCounters;
    private static incrementActionCounter;
    private static setBlock;
    private static clearBlock;
    private static getBlock;
    private static getRetryAfterSeconds;
    private static buildBlockedMessage;
    private static evaluateGuardValidation;
    private static getWindowLabel;
    private static upsertAlertEvent;
}
export {};
