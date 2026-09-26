import AlertEvent from "@/models/AlertEventModel";
import AlertRuleOverride from "@/models/AlertRuleOverrideModel";
import { RedisService } from "@/services/RedisService";
import {
  ALERT_RULES,
  AlertActionType,
  AlertGroup,
  AlertMetricUnit,
  AlertMode,
  AlertRuleDefinition,
  AlertScopeType,
  AlertSeverity,
  AlertStatus,
} from "./AlertRules";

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

interface AlertUpsertResult {
  alert: any;
  shouldNotify: boolean;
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

interface GuardValidationResult {
  isValid: boolean;
  message: string;
  payload: Record<string, any>;
}

const RULE_CACHE_TTL_SECONDS = 300;
const ACTIVE_STATUSES: AlertStatus[] = ["open", "acknowledged"];

export class AlertService {
  private static ruleCache: EffectiveAlertRule[] | null = null;

  private static normalizeRelation<T extends Record<string, any>>(
    relation: T | null | undefined,
  ): T | undefined {
    if (!relation || typeof relation !== "object" || Array.isArray(relation)) {
      return undefined;
    }

    const normalizedEntries = Object.entries(relation).filter(
      ([, value]) => value !== undefined,
    );

    if (!normalizedEntries.length) {
      return undefined;
    }

    return Object.fromEntries(normalizedEntries) as T;
  }

  public static invalidateRuleCache() {
    this.ruleCache = null;
    void RedisService.deleteKey(this.getRulesCacheKey()).catch(() => null);
  }

  public static async getRuleCatalog(): Promise<EffectiveAlertRule[]> {
    if (this.ruleCache) {
      return this.ruleCache;
    }

    const cacheKey = this.getRulesCacheKey();
    const cachedRules = await RedisService.getJson<EffectiveAlertRule[]>(cacheKey);
    if (Array.isArray(cachedRules) && cachedRules.length) {
      this.ruleCache = cachedRules;
      return cachedRules;
    }

    const overrides = await AlertRuleOverride.find({}).lean();
    const overrideMap = new Map(
      overrides.map((override: any) => [String(override.rule_key), override]),
    );

    const rules = Object.values(ALERT_RULES).map((defaultRule) => {
      const override = overrideMap.get(defaultRule.key);

      return {
        ...defaultRule,
        alert_threshold_value:
          Number(override?.alert_threshold_value) || defaultRule.alertThreshold.value,
        alert_interval_minutes:
          Number(override?.alert_interval_minutes) ||
          defaultRule.alertThreshold.intervalMinutes,
        action_threshold_value:
          override?.action_threshold_value != null
            ? Number(override.action_threshold_value)
            : defaultRule.actionThreshold?.value ?? null,
        action_interval_minutes:
          override?.action_interval_minutes != null
            ? Number(override.action_interval_minutes)
            : defaultRule.actionThreshold?.intervalMinutes ?? null,
        block_duration_minutes:
          override?.block_duration_minutes != null
            ? Number(override.block_duration_minutes)
            : defaultRule.actionThreshold?.blockDurationMinutes ?? null,
        action_type: defaultRule.actionThreshold?.actionType ?? null,
      };
    });

    this.ruleCache = rules;
    await RedisService.setJson(cacheKey, rules, RULE_CACHE_TTL_SECONDS);
    return rules;
  }

  public static async checkActionBlock(
    ruleKey: string,
    context: AlertContext,
  ): Promise<ActionCheckResult> {
    const rule = await this.getRuleByKey(ruleKey);
    const actionType = rule.action_type;

    if (!actionType || !rule.action_threshold_value || !rule.block_duration_minutes) {
      return {
        isBlocked: false,
        blockedUntil: null,
        retryAfterSeconds: 0,
        actionType: actionType || null,
      };
    }

    const scopeType = this.normalizeScopeType(context.scopeType, rule.scopeType);
    const scopeValue = this.normalizeScopeValue(context.scopeValue);
    const block = await this.getBlock(actionType, scopeType, scopeValue);

    if (!block?.blocked_until) {
      return {
        isBlocked: false,
        blockedUntil: null,
        retryAfterSeconds: 0,
        actionType,
      };
    }

    const retryAfterSeconds = this.getRetryAfterSeconds(block.blocked_until);
    if (retryAfterSeconds <= 0) {
      await this.clearBlock(actionType, scopeType, scopeValue);
      return {
        isBlocked: false,
        blockedUntil: null,
        retryAfterSeconds: 0,
        actionType,
      };
    }

    return {
      isBlocked: true,
      blockedUntil: block.blocked_until,
      retryAfterSeconds,
      actionType,
    };
  }

  public static async evaluateGuard({
    ruleKey,
    mode = "signal",
    service,
    message,
    blockMessage,
    context,
    validation,
    measurements = [],
  }: GuardEvaluationRequest): Promise<any> {
    const activeBlock = await this.checkActionBlock(ruleKey, context);
    const blockedMessage = this.buildBlockedMessage(
      blockMessage || message || "This action is temporarily blocked.",
      activeBlock.retryAfterSeconds,
    );

    if (activeBlock.isBlocked) {
      return {
        allowed: false,
        statusCode: 429,
        reason: "blocked",
        message: blockedMessage,
        activeBlock,
        evaluation: null,
      };
    }

    const validationResult = this.evaluateGuardValidation(validation);
    if (!validationResult.isValid) {
      const guardedContext = {
        ...context,
        payload: {
          ...(context.payload || {}),
          ...(service ? { source_service: service } : {}),
          guard_validation: validationResult.payload,
        },
      };

      const evaluation =
        mode === "metric"
          ? await this.evaluateMetric(ruleKey, measurements, guardedContext)
          : await this.ingestSignal(ruleKey, guardedContext);

      return {
        allowed: false,
        statusCode: evaluation.actionTriggered ? 429 : 422,
        reason: evaluation.actionTriggered
          ? "action_triggered"
          : "validation_failed",
        message: evaluation.actionTriggered
          ? this.buildBlockedMessage(
              blockMessage || message || "This action is temporarily blocked.",
              evaluation.retryAfterSeconds,
            )
          : validationResult.message,
        activeBlock: evaluation.blockedUntil
          ? {
              blocked_until: evaluation.blockedUntil,
              retry_after_seconds: evaluation.retryAfterSeconds || 0,
              action_type: evaluation.actionType || null,
            }
          : null,
        evaluation,
      };
    }

    if (validation) {
      return {
        allowed: true,
        statusCode: 200,
        reason: "allowed",
        message: "Allowed",
        activeBlock: null,
        evaluation: null,
      };
    }

    const guardedContext = {
      ...context,
      payload: {
        ...(context.payload || {}),
        ...(service ? { source_service: service } : {}),
      },
    };
    const evaluation =
      mode === "metric"
        ? await this.evaluateMetric(ruleKey, measurements, guardedContext)
        : await this.ingestSignal(ruleKey, guardedContext);

    return {
      allowed: !evaluation.actionTriggered,
      statusCode: evaluation.actionTriggered ? 429 : 200,
      reason: evaluation.actionTriggered ? "action_triggered" : "allowed",
      message: evaluation.actionTriggered
        ? this.buildBlockedMessage(
            blockMessage || message || "This action is temporarily blocked.",
            evaluation.retryAfterSeconds,
          )
        : "Allowed",
      activeBlock: evaluation.blockedUntil
        ? {
            blocked_until: evaluation.blockedUntil,
            retry_after_seconds: evaluation.retryAfterSeconds || 0,
            action_type: evaluation.actionType || null,
          }
        : null,
      evaluation,
    };
  }

  public static async suppressStaleAlerts(ruleKey?: string): Promise<void> {
    const rules = await this.getRuleCatalog();
    const now = new Date();
    const selectedRules = ruleKey
      ? rules.filter((rule) => rule.key === ruleKey)
      : rules;

    await Promise.all(
      selectedRules.map((rule) => {
        const staleBefore = new Date(
          now.getTime() - Number(rule.alert_interval_minutes) * 60 * 1000,
        );

        return AlertEvent.updateMany(
          {
            alert_key: rule.key,
            status: { $in: ACTIVE_STATUSES },
            last_seen_at: { $lt: staleBefore },
          },
          {
            $set: {
              status: "suppressed",
            },
          },
        );
      }),
    );
  }

  public static async ingestSignal(
    ruleKey: string,
    context: AlertContext,
  ): Promise<AlertEvaluationResult> {
    const rule = await this.getRuleByKey(ruleKey);
    if (rule.mode !== "signal") {
      throw new Error(`Rule ${ruleKey} does not support signal evaluation`);
    }

    const scopeType = this.normalizeScopeType(context.scopeType, rule.scopeType);
    const scopeValue = this.normalizeScopeValue(context.scopeValue);
    const alertIntervalSeconds = rule.alert_interval_minutes * 60;
    const alertCounterKey = this.getCounterKey(
      "alert",
      rule.key,
      scopeType,
      scopeValue,
      alertIntervalSeconds,
    );
    const alertCount = await RedisService.incrementCounter(
      alertCounterKey,
      alertIntervalSeconds,
      1,
    );

    const actionCount = await this.incrementActionCounter(rule, scopeType, scopeValue);
    const alertTriggered = alertCount >= rule.alert_threshold_value;
    const actionTriggered =
      rule.action_threshold_value != null &&
      actionCount >= Number(rule.action_threshold_value);

    const severity = actionTriggered ? "SEV-1" : "SEV-3";

    const block = actionTriggered
      ? await this.setBlock(rule, scopeType, scopeValue, context)
      : null;

    const alertResult = alertTriggered || actionTriggered
      ? await this.upsertAlertEvent({
          rule,
          context,
          severity,
          metricValue: actionTriggered ? actionCount : alertCount,
          thresholdValue: actionTriggered
            ? Number(rule.action_threshold_value)
            : rule.alert_threshold_value,
          windowLabel: this.getWindowLabel(
            actionTriggered
              ? Number(rule.action_interval_minutes || rule.alert_interval_minutes)
              : rule.alert_interval_minutes,
          ),
          summary: context.summary,
          payload: {
            ...(context.payload || {}),
            alert_count: alertCount,
            alert_interval_minutes: rule.alert_interval_minutes,
            action_count: actionCount,
            action_threshold_value: rule.action_threshold_value,
            action_interval_minutes: rule.action_interval_minutes,
            action_type: rule.action_type,
            active_block: block,
          },
        })
      : { alert: null, shouldNotify: false };

    return {
      alert: alertResult.alert,
      shouldNotify: alertResult.shouldNotify,
      rule,
      alertTriggered,
      actionTriggered: Boolean(actionTriggered),
      blockedUntil: block?.blocked_until || null,
      retryAfterSeconds: block?.blocked_until
        ? this.getRetryAfterSeconds(block.blocked_until)
        : null,
      actionType: rule.action_type,
    };
  }

  public static async evaluateMetric(
    ruleKey: string,
    measurements: AlertMeasurement[],
    context: AlertContext,
  ): Promise<AlertEvaluationResult> {
    const rule = await this.getRuleByKey(ruleKey);
    if (rule.mode !== "metric") {
      throw new Error(`Rule ${ruleKey} does not support metric evaluation`);
    }

    const scopeType = this.normalizeScopeType(context.scopeType, rule.scopeType);
    const scopeValue = this.normalizeScopeValue(context.scopeValue);
    const maxMeasurement = measurements.reduce(
      (selected, current) => (current.value > selected.value ? current : selected),
      measurements[0] || { label: "value", value: 0 },
    );
    const metricValue = Number(maxMeasurement?.value || 0);
    const alertTriggered = metricValue >= rule.alert_threshold_value;
    const actionTriggered =
      rule.action_threshold_value != null &&
      metricValue >= Number(rule.action_threshold_value);
    const severity = actionTriggered ? "SEV-1" : "SEV-3";

    const block = actionTriggered
      ? await this.setBlock(rule, scopeType, scopeValue, context)
      : null;

    const alertResult = alertTriggered || actionTriggered
      ? await this.upsertAlertEvent({
          rule,
          context,
          severity,
          metricValue,
          thresholdValue: actionTriggered
            ? Number(rule.action_threshold_value)
            : rule.alert_threshold_value,
          windowLabel: this.getWindowLabel(
            actionTriggered
              ? Number(rule.action_interval_minutes || rule.alert_interval_minutes)
              : rule.alert_interval_minutes,
          ),
          summary: context.summary,
          payload: {
            ...(context.payload || {}),
            measurements,
            dominant_measurement: maxMeasurement,
            action_type: rule.action_type,
            active_block: block,
          },
        })
      : { alert: null, shouldNotify: false };

    return {
      alert: alertResult.alert,
      shouldNotify: alertResult.shouldNotify,
      rule,
      alertTriggered,
      actionTriggered: Boolean(actionTriggered),
      blockedUntil: block?.blocked_until || null,
      retryAfterSeconds: block?.blocked_until
        ? this.getRetryAfterSeconds(block.blocked_until)
        : null,
      actionType: rule.action_type,
    };
  }

  public static async getActiveBlockForAlert(alert: any): Promise<any | null> {
    if (!alert?.alert_key || !alert?.scope_type || !alert?.scope_value) {
      return null;
    }

    const rule = await this.getRuleByKey(String(alert.alert_key)).catch(() => null);
    if (!rule?.action_type) {
      return null;
    }

    return this.getBlock(
      rule.action_type,
      String(alert.scope_type),
      String(alert.scope_value),
    );
  }

  public static async releaseActiveBlockForAlert(alert: any): Promise<any> {
    if (!alert?.alert_key || !alert?.scope_type || !alert?.scope_value) {
      throw new Error("Alert does not have enough scope information to release a block");
    }

    const rule = await this.getRuleByKey(String(alert.alert_key));
    if (!rule?.action_type) {
      throw new Error("This alert rule does not have an automated block configured");
    }

    const activeBlock = await this.getBlock(
      rule.action_type,
      String(alert.scope_type),
      String(alert.scope_value),
    );

    if (!activeBlock) {
      await this.clearRuleCounters(
        rule,
        String(alert.scope_type),
        String(alert.scope_value),
      );

      return {
        released: false,
        active_block: null,
      };
    }

    await this.clearBlock(
      rule.action_type,
      String(alert.scope_type),
      String(alert.scope_value),
    );
    await this.clearRuleCounters(
      rule,
      String(alert.scope_type),
      String(alert.scope_value),
    );

    return {
      released: true,
      released_block: activeBlock,
      active_block: null,
    };
  }

  private static async getRuleByKey(ruleKey: string): Promise<EffectiveAlertRule> {
    const rules = await this.getRuleCatalog();
    const rule = rules.find((item) => item.key === ruleKey);
    if (!rule) {
      throw new Error(`Unknown alert rule: ${ruleKey}`);
    }
    return rule;
  }

  private static normalizeScopeType(
    scopeType: string | undefined,
    fallback: AlertScopeType,
  ): AlertScopeType {
    return (scopeType?.trim() as AlertScopeType) || fallback;
  }

  private static normalizeScopeValue(scopeValue: string): string {
    const normalized = String(scopeValue || "").trim();
    if (!normalized) {
      throw new Error("scopeValue is required");
    }
    return normalized;
  }

  private static getRulesCacheKey() {
    return RedisService.buildKey("rules", "effective");
  }

  private static getCounterKey(
    counterType: "alert" | "action",
    ruleKey: string,
    scopeType: string,
    scopeValue: string,
    intervalSeconds: number,
  ) {
    return RedisService.buildKey(
      "counter",
      counterType,
      ruleKey,
      scopeType,
      scopeValue,
      String(intervalSeconds),
    );
  }

  private static getLegacyCounterKey(
    ruleKey: string,
    scopeType: string,
    scopeValue: string,
    intervalSeconds: number,
  ) {
    return RedisService.buildKey(
      "counter",
      ruleKey,
      scopeType,
      scopeValue,
      String(intervalSeconds),
    );
  }

  private static getBlockKey(
    actionType: AlertActionType,
    scopeType: string,
    scopeValue: string,
  ) {
    return RedisService.buildKey("block", actionType, scopeType, scopeValue);
  }

  private static async clearRuleCounters(
    rule: EffectiveAlertRule,
    scopeType: string,
    scopeValue: string,
  ) {
    const keysToDelete = new Set<string>();

    if (rule.alert_interval_minutes > 0) {
      const alertIntervalSeconds = Number(rule.alert_interval_minutes) * 60;
      keysToDelete.add(
        this.getCounterKey(
          "alert",
          rule.key,
          scopeType,
          scopeValue,
          alertIntervalSeconds,
        ),
      );
      keysToDelete.add(
        this.getLegacyCounterKey(
          rule.key,
          scopeType,
          scopeValue,
          alertIntervalSeconds,
        ),
      );
    }

    if (rule.action_interval_minutes && rule.action_interval_minutes > 0) {
      const actionIntervalSeconds = Number(rule.action_interval_minutes) * 60;
      keysToDelete.add(
        this.getCounterKey(
          "action",
          rule.key,
          scopeType,
          scopeValue,
          actionIntervalSeconds,
        ),
      );
      keysToDelete.add(
        this.getLegacyCounterKey(
          rule.key,
          scopeType,
          scopeValue,
          actionIntervalSeconds,
        ),
      );
    }

    await Promise.all(
      Array.from(keysToDelete).map((key) => RedisService.deleteKey(key)),
    );
  }

  private static async incrementActionCounter(
    rule: EffectiveAlertRule,
    scopeType: string,
    scopeValue: string,
  ): Promise<number> {
    if (!rule.action_threshold_value || !rule.action_interval_minutes) {
      return 0;
    }

    const actionIntervalSeconds = Number(rule.action_interval_minutes) * 60;
    const actionCounterKey = this.getCounterKey(
      "action",
      rule.key,
      scopeType,
      scopeValue,
      actionIntervalSeconds,
    );

    return RedisService.incrementCounter(actionCounterKey, actionIntervalSeconds, 1);
  }

  private static async setBlock(
    rule: EffectiveAlertRule,
    scopeType: string,
    scopeValue: string,
    context: AlertContext,
  ) {
    if (!rule.action_type || !rule.block_duration_minutes) {
      return null;
    }

    const blockedAt = new Date();
    const blockedUntil = new Date(
      blockedAt.getTime() + Number(rule.block_duration_minutes) * 60 * 1000,
    );
    const block = {
      rule_key: rule.key,
      action_type: rule.action_type,
      scope_type: scopeType,
      scope_value: scopeValue,
      user_uuid: context.userUuid || null,
      company_uuid: context.companyUuid || null,
      blocked_at: blockedAt.toISOString(),
      blocked_until: blockedUntil.toISOString(),
    };

    await RedisService.setJson(
      this.getBlockKey(rule.action_type, scopeType, scopeValue),
      block,
      Number(rule.block_duration_minutes) * 60,
    );

    return block;
  }

  private static async clearBlock(
    actionType: AlertActionType,
    scopeType: string,
    scopeValue: string,
  ) {
    return RedisService.deleteKey(this.getBlockKey(actionType, scopeType, scopeValue));
  }

  private static async getBlock(
    actionType: AlertActionType,
    scopeType: string,
    scopeValue: string,
  ) {
    const block = await RedisService.getJson<any>(
      this.getBlockKey(actionType, scopeType, scopeValue),
    );

    if (!block?.blocked_until) {
      return null;
    }

    const retryAfterSeconds = this.getRetryAfterSeconds(block.blocked_until);
    if (retryAfterSeconds <= 0) {
      await this.clearBlock(actionType, scopeType, scopeValue);
      return null;
    }

    return block;
  }

  private static getRetryAfterSeconds(blockedUntil: string | Date) {
    const blockedUntilDate = new Date(blockedUntil);
    return Math.max(
      Math.ceil((blockedUntilDate.getTime() - Date.now()) / 1000),
      0,
    );
  }

  private static buildBlockedMessage(
    message: string,
    retryAfterSeconds?: number | null,
  ) {
    return retryAfterSeconds && retryAfterSeconds > 0
      ? `${message} Please try again after ${retryAfterSeconds} seconds.`
      : `${message} Please try again later.`;
  }

  private static evaluateGuardValidation(
    validation?: GuardValidation | null,
  ): GuardValidationResult {
    if (!validation) {
      return {
        isValid: true,
        message: "Allowed",
        payload: {},
      };
    }

    if (validation.type === "positive_number") {
      const amount = Number(validation.value);
      const normalizedValue = String(validation.value ?? "").trim();
      const decimalPart = normalizedValue.includes(".")
        ? normalizedValue.split(".")[1]
        : "";
      const hasValidPrecision =
        validation.max_decimal_places == null ||
        decimalPart.length <= Number(validation.max_decimal_places);
      const isValid = Number.isFinite(amount) && amount > 0 && hasValidPrecision;

      return {
        isValid,
        message: validation.invalid_message || `${validation.field} is invalid`,
        payload: {
          type: validation.type,
          field: validation.field,
          value: validation.value,
          max_decimal_places: validation.max_decimal_places ?? null,
          reason: isValid ? null : "invalid_positive_number",
        },
      };
    }

    return {
      isValid: false,
      message: `${validation.field} is invalid`,
      payload: {
        type: validation.type,
        field: validation.field,
        value: validation.value,
        reason: "unsupported_validation_type",
      },
    };
  }

  private static getWindowLabel(intervalMinutes: number) {
    return intervalMinutes === 60
      ? "1 hour"
      : intervalMinutes === 1
        ? "1 minute"
        : `${intervalMinutes} minutes`;
  }

  private static async upsertAlertEvent({
    rule,
    context,
    severity,
    metricValue,
    thresholdValue,
    windowLabel,
    summary,
    payload,
  }: {
    rule: EffectiveAlertRule;
    context: AlertContext;
    severity: AlertSeverity;
    metricValue: number;
    thresholdValue: number;
    windowLabel: string;
    summary?: string;
    payload?: Record<string, any>;
  }): Promise<AlertUpsertResult> {
    const now = new Date();
    const dedupeKey = `${rule.key}:${context.scopeValue}`;
    await this.suppressStaleAlerts(rule.key);

    const recentCutoff = new Date(
      now.getTime() - Number(rule.alert_interval_minutes) * 60 * 1000,
    );
    const alert = await AlertEvent.findOne({
      dedupe_key: dedupeKey,
      status: { $in: ACTIVE_STATUSES },
      last_seen_at: { $gte: recentCutoff },
    }).sort({ last_seen_at: -1 });

    const title = context.title?.trim() || rule.title;
    const finalSummary =
      summary?.trim() ||
      context.summary?.trim() ||
      `${rule.description} Current value ${metricValue} against threshold ${thresholdValue} in ${windowLabel}.`;

    if (alert) {
      const previousSeverity = alert.severity;
      const previousBlockedUntil = String(
        alert.payload?.active_block?.blocked_until || "",
      );
      const nextBlockedUntil = String(payload?.active_block?.blocked_until || "");
      const normalizedUser =
        this.normalizeRelation(context.user) ||
        this.normalizeRelation(alert.user as Record<string, any>);
      const normalizedCompany =
        this.normalizeRelation(context.company) ||
        this.normalizeRelation(alert.company as Record<string, any>);

      alert.set({
        severity,
        status: "open",
        title,
        summary: finalSummary,
        metric_value: metricValue,
        metric_unit: rule.metricUnit,
        threshold_value: thresholdValue,
        window_label: windowLabel,
        payload: {
          ...(alert.payload || {}),
          ...(payload || {}),
        },
        last_seen_at: now,
        scope_country: context.scopeCountry || alert.scope_country || null,
        user_uuid: context.userUuid || alert.user_uuid || null,
        company_uuid: context.companyUuid || alert.company_uuid || null,
        ...(normalizedUser ? { user: normalizedUser } : {}),
        ...(normalizedCompany ? { company: normalizedCompany } : {}),
      });

      await alert.save();
      return {
        alert: alert.toJSON(),
        shouldNotify:
          previousSeverity !== severity ||
          alert.status !== "open" ||
          (!previousBlockedUntil && Boolean(nextBlockedUntil)) ||
          (Boolean(nextBlockedUntil) &&
            previousBlockedUntil !== nextBlockedUntil),
      };
    }

    const normalizedUser = this.normalizeRelation(context.user);
    const normalizedCompany = this.normalizeRelation(context.company);

    const created = await AlertEvent.create({
      alert_key: rule.key,
      alert_group: rule.group,
      severity,
      scope_type: this.normalizeScopeType(context.scopeType, rule.scopeType),
      scope_value: this.normalizeScopeValue(context.scopeValue),
      scope_country: context.scopeCountry || null,
      user_uuid: context.userUuid || null,
      company_uuid: context.companyUuid || null,
      ...(normalizedUser ? { user: normalizedUser } : {}),
      ...(normalizedCompany ? { company: normalizedCompany } : {}),
      status: "open",
      title,
      summary: finalSummary,
      metric_value: metricValue,
      metric_unit: rule.metricUnit as AlertMetricUnit,
      threshold_value: thresholdValue,
      window_label: windowLabel,
      dedupe_key: dedupeKey,
      payload: payload || {},
      first_seen_at: now,
      last_seen_at: now,
    });

    return {
      alert: created.toJSON(),
      shouldNotify: true,
    };
  }
}
