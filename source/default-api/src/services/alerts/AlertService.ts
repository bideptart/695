import { SecurityAlertApiService } from "@/services/SecurityAlertApiService";
import Company from "@/models/Company";
import User from "@/models/User";

export interface AlertRuleDefinition {
    key?: string;
    group?: string;
    actionPath?: string;
    notifyUser?: boolean;
    [key: string]: any;
}

interface AlertContext {
    scopeType?: string;
    scopeValue: string;
    scopeCountry?: string | null;
    userUuid?: string | null;
    companyUuid?: string | null;
    payload?: Record<string, any>;
    title?: string;
    summary?: string;
    user?: Record<string, any> | null;
    company?: Record<string, any> | null;
}

interface AlertMeasurement {
    label: string;
    value: number;
}

interface AlertEvaluationResult {
    alert: any;
    shouldNotify: boolean;
    rule: AlertRuleDefinition;
    alertTriggered?: boolean;
    actionTriggered?: boolean;
    blockedUntil?: string | null;
    retryAfterSeconds?: number | null;
    actionType?: string | null;
}

interface ActionCheckResult {
    isBlocked: boolean;
    blockedUntil: string | null;
    retryAfterSeconds: number;
    actionType: string | null;
}

const logLoginFailurePayload = (operation: string, ruleKey: string, context: AlertContext) => {
    if (!ruleKey.includes("login_failure_velocity")) {
        return;
    }

    // console.log(`AlertService ~ ${operation} ~ ${ruleKey} payload:`, {
    //     rule_key: ruleKey,
    //     scopeType: context?.scopeType ?? null,
    //     scopeValue: context?.scopeValue ?? null,
    //     scopeCountry: context?.scopeCountry ?? null,
    //     payload: context?.payload ?? null,
    // });
};

export class AlertService {
    private static async addRelations(context: AlertContext): Promise<AlertContext> {
        const userUuid = String(context.userUuid || "").trim();
        const companyUuid = String(context.companyUuid || "").trim();

        if (!userUuid && !companyUuid) return context;

        try {
            const [user, company] = await Promise.all([
                context.user || !userUuid
                    ? null
                    : User.findOne({
                        where: { uuid: userUuid },
                        attributes: ["uuid", "first_name", "last_name", "email", "phone"],
                        raw: true,
                    }),
                context.company || !companyUuid
                    ? null
                    : Company.findOne({
                        where: { uuid: companyUuid },
                        attributes: ["uuid", "name"],
                        raw: true,
                    }),
            ]);

            return {
                ...context,
                user: context.user || (user
                    ? {
                        uuid: user.uuid,
                        name: [user.first_name, user.last_name].filter(Boolean).join(" ") || null,
                        email: user.email || null,
                        phone: user.phone || null,
                    }
                    : undefined),
                company: context.company || (company
                    ? {
                        uuid: company.uuid,
                        name: company.name || null,
                    }
                    : undefined),
            };
        } catch {
            return context;
        }
    }

    public static async getRuleCatalog() {
        return (await SecurityAlertApiService.getAlertRules()) || [];
    }

    public static invalidateRuleCache() {
        return;
    }

    public static async ingestSignal(
        ruleKey: string,
        context: AlertContext,
    ): Promise<AlertEvaluationResult> {
        return SecurityAlertApiService.ingestAlert({
            rule_key: ruleKey,
            mode: "signal",
            context: await this.addRelations(context),
        });
    }

    public static async evaluateMetric(
        ruleKey: string,
        measurements: AlertMeasurement[],
        context: AlertContext,
    ): Promise<AlertEvaluationResult> {
        return SecurityAlertApiService.ingestAlert({
            rule_key: ruleKey,
            mode: "metric",
            measurements,
            context: await this.addRelations(context),
        });
    }

    public static async checkActionBlock(
        ruleKey: string,
        context: AlertContext,
    ): Promise<ActionCheckResult> {
        logLoginFailurePayload("checkActionBlock", ruleKey, context);

        return SecurityAlertApiService.checkActionBlock({
            rule_key: ruleKey,
            context,
        });
    }

    public static async evaluateAction(
        ruleKey: string,
        context: AlertContext,
        service?: string,
    ): Promise<AlertEvaluationResult> {
        logLoginFailurePayload("evaluateAction", ruleKey, context);

        return SecurityAlertApiService.evaluateAction({
            rule_key: ruleKey,
            mode: "signal",
            service,
            context: await this.addRelations(context),
        });
    }

    public static async evaluateGuard(data: any): Promise<any> {
        return SecurityAlertApiService.evaluateGuard({
            ...data,
            context: await this.addRelations(data?.context || {}),
        });
    }
}
