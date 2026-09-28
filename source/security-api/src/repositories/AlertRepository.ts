import AlertEvent from "@/models/AlertEventModel";
import AlertRuleOverride from "@/models/AlertRuleOverrideModel";
import { AlertRecipientService } from "@/services/AlertRecipientService";
import { AlertService } from "@/services/alerts/AlertService";
import { ALERT_RULES } from "@/services/alerts/AlertRules";

export class AlertRepository {
  public static async list(requestData: any): Promise<object> {
    await AlertService.suppressStaleAlerts();

    const page = Number(requestData?.page) || 1;
    const limit = Number(requestData?.limit) || 20;
    const skip = (page - 1) * limit;

    const query: any = {};

    if (requestData?.severity) query.severity = requestData.severity;
    if (requestData?.alert_group) query.alert_group = requestData.alert_group;
    if (requestData?.company_uuid) query.company_uuid = requestData.company_uuid;
    if (requestData?.user_uuid) query.user_uuid = requestData.user_uuid;

    const statusFilter = String(requestData?.status || "").trim();
    if (statusFilter && statusFilter !== "all") {
      query.status =
        statusFilter === "active"
          ? { $in: ["open", "acknowledged"] }
          : statusFilter;
    }

    if (requestData?.date_from || requestData?.date_to) {
      query.last_seen_at = {};
      if (requestData?.date_from) {
        query.last_seen_at.$gte = new Date(requestData.date_from);
      }
      if (requestData?.date_to) {
        query.last_seen_at.$lte = new Date(requestData.date_to);
      }
    }

    if (requestData?.search) {
      const regex = new RegExp(String(requestData.search).trim(), "i");
      query.$or = [
        { title: regex },
        { summary: regex },
        { scope_value: regex },
        { alert_key: regex },
      ];
    }

    const [rows, totalItems, severitySummary, groupSummary] = await Promise.all([
      AlertEvent.find(query).sort({ last_seen_at: -1 }).skip(skip).limit(limit).lean(),
      AlertEvent.countDocuments(query),
      AlertEvent.aggregate([
        { $match: query },
        { $group: { _id: "$severity", count: { $sum: 1 } } },
        { $project: { _id: 0, severity: "$_id", count: 1 } },
      ]),
      AlertEvent.aggregate([
        { $match: query },
        { $group: { _id: "$alert_group", count: { $sum: 1 } } },
        { $project: { _id: 0, alert_group: "$_id", count: 1 } },
      ]),
    ]);

    return {
      rows,
      currentPage: page,
      limit,
      totalItems,
      totalPages: Math.ceil(totalItems / limit) || 1,
      severitySummary,
      groupSummary,
    };
  }

  public static async detail(uuid: string): Promise<object> {
    await AlertService.suppressStaleAlerts();

    const alert = await AlertEvent.findOne({ uuid }).lean();
    if (!alert) {
      throw new Error("Alert not found");
    }

    return {
      ...alert,
      active_block: await AlertService.getActiveBlockForAlert(alert),
    };
  }

  public static async rules(): Promise<object> {
    const rules = await AlertService.getRuleCatalog();
    const overrides = await AlertRuleOverride.find(
      {},
      {
        uuid: 1,
        rule_key: 1,
        alert_threshold_value: 1,
        alert_interval_minutes: 1,
        action_threshold_value: 1,
        action_interval_minutes: 1,
        block_duration_minutes: 1,
        updated_at: 1,
      },
    ).lean();

    const overrideMap = new Map(
      overrides.map((override: any) => [String(override.rule_key), override]),
    );

    return rules.map((rule: any) => ({
      ...rule,
      default_alert_threshold_value: ALERT_RULES[rule?.key]?.alertThreshold?.value,
      default_alert_interval_minutes:
        ALERT_RULES[rule?.key]?.alertThreshold?.intervalMinutes,
      default_action_threshold_value:
        ALERT_RULES[rule?.key]?.actionThreshold?.value ?? null,
      default_action_interval_minutes:
        ALERT_RULES[rule?.key]?.actionThreshold?.intervalMinutes ?? null,
      default_block_duration_minutes:
        ALERT_RULES[rule?.key]?.actionThreshold?.blockDurationMinutes ?? null,
      isOverridden: Boolean(overrideMap.get(rule?.key)),
      overrideUuid: overrideMap.get(rule?.key)?.uuid || null,
      updatedAt: overrideMap.get(rule?.key)?.updated_at || null,
    }));
  }

  public static async saveRules(requestData: any, actorUuid: string): Promise<object> {
    const rules = Array.isArray(requestData?.rules) ? requestData.rules : [];
    
    for (const rule of rules) {
      const normalizedAlertThreshold = Number(rule?.alert_threshold_value);
      const normalizedAlertInterval = Number(rule?.alert_interval_minutes);
      const normalizedActionThreshold =
        rule?.action_threshold_value == null || rule?.action_threshold_value === ""
          ? null
          : Number(rule?.action_threshold_value);
      const normalizedActionInterval =
        rule?.action_interval_minutes == null || rule?.action_interval_minutes === ""
          ? null
          : Number(rule?.action_interval_minutes);
      const normalizedBlockDuration =
        rule?.block_duration_minutes == null || rule?.block_duration_minutes === ""
          ? null
          : Number(rule?.block_duration_minutes);

      if (Number.isNaN(normalizedAlertThreshold) || normalizedAlertThreshold <= 0) {
        throw new Error(`Invalid alert threshold for ${rule?.key}`);
      }

      if (Number.isNaN(normalizedAlertInterval) || normalizedAlertInterval <= 0) {
        throw new Error(`Invalid alert interval for ${rule?.key}`);
      }

      const defaultRule = ALERT_RULES[rule?.key];
      if (!defaultRule) {
        throw new Error(`Unknown rule ${rule?.key}`);
      }

      const defaultAlertThreshold = Number(rule?.default_alert_threshold_value);
      const defaultAlertInterval = Number(rule?.default_alert_interval_minutes);
      const defaultActionThreshold =
        rule?.default_action_threshold_value == null ||
        rule?.default_action_threshold_value === ""
          ? null
          : Number(rule?.default_action_threshold_value);
      const defaultActionInterval =
        rule?.default_action_interval_minutes == null ||
        rule?.default_action_interval_minutes === ""
          ? null
          : Number(rule?.default_action_interval_minutes);
      const defaultBlockDuration =
        rule?.default_block_duration_minutes == null ||
        rule?.default_block_duration_minutes === ""
          ? null
          : Number(rule?.default_block_duration_minutes);

      const shouldRemoveOverride =
        normalizedAlertThreshold === defaultAlertThreshold &&
        normalizedAlertInterval === defaultAlertInterval &&
        normalizedActionThreshold === defaultActionThreshold &&
        normalizedActionInterval === defaultActionInterval &&
        normalizedBlockDuration === defaultBlockDuration;
      
      if (shouldRemoveOverride) {
        const ddd = await AlertRuleOverride.deleteOne({ rule_key: rule?.key });
        continue;
      }

      const result = await AlertRuleOverride.updateOne(
        { rule_key: rule?.key },
        {
          $set: {
            alert_threshold_value: normalizedAlertThreshold,
            alert_interval_minutes: normalizedAlertInterval,
            action_threshold_value: normalizedActionThreshold,
            action_interval_minutes: normalizedActionInterval,
            block_duration_minutes: normalizedBlockDuration,
            updated_by: actorUuid || null,
          },
        },
        { upsert: true },
      );
      console.log("AlertRepository ~ saveRules ~ result:", result)
    }

    AlertService.invalidateRuleCache();
    return this.rules();
  }

  public static async recipients(): Promise<object> {
    return AlertRecipientService.list();
  }

  public static async saveRecipients(
    requestData: any,
    actorUuid: string,
  ): Promise<object> {
    const recipients = Array.isArray(requestData?.recipients)
      ? requestData.recipients
      : [];

    return AlertRecipientService.save(recipients, actorUuid);
  }

  public static async acknowledge(uuid: string, actorUuid: string): Promise<object> {
    return this.updateStatus(uuid, "acknowledged", actorUuid);
  }

  public static async resolve(uuid: string, actorUuid: string): Promise<object> {
    return this.updateStatus(uuid, "resolved", actorUuid);
  }

  public static async releaseBlock(uuid: string, actorUuid: string): Promise<object> {
    const alert = await AlertEvent.findOne({ uuid }).lean();
    if (!alert) {
      throw new Error("Alert not found");
    }

    const releaseResult = await AlertService.releaseActiveBlockForAlert(alert);
    const releasedAt = new Date().toISOString();
    const updatedAlert = await AlertEvent.findOneAndUpdate(
      { uuid },
      {
        $set: {
          payload: {
            ...(alert.payload || {}),
            block_released_at: releasedAt,
            block_released_by: actorUuid || null,
            released_block: releaseResult.released_block || null,
          },
        },
      },
      { new: true },
    ).lean();

    return {
      ...updatedAlert,
      active_block: await AlertService.getActiveBlockForAlert(updatedAlert),
      block_release: releaseResult,
    };
  }

  private static async updateStatus(
    uuid: string,
    status: "acknowledged" | "resolved",
    actorUuid: string,
  ): Promise<object> {
    const alert = await AlertEvent.findOne({ uuid });
    if (!alert) {
      throw new Error("Alert not found");
    }

    const shouldReleaseBlock = status === "acknowledged";
    const blockRelease = shouldReleaseBlock
      ? await AlertService.releaseActiveBlockForAlert(alert.toJSON())
      : null;
    const now = new Date();
    alert.set({
      status,
      ...(blockRelease?.released_block
        ? {
            payload: {
              ...(alert.payload || {}),
              block_released_at: now.toISOString(),
              block_released_by: actorUuid || null,
              released_block: blockRelease.released_block,
            },
          }
        : {}),
      ...(status === "acknowledged"
        ? { acknowledged_at: now, acknowledged_by: actorUuid || null }
        : { resolved_at: now, resolved_by: actorUuid || null }),
    });

    await alert.save();
    return {
      ...alert.toJSON(),
      active_block: await AlertService.getActiveBlockForAlert(alert.toJSON()),
      ...(blockRelease ? { block_release: blockRelease } : {}),
    };
  }
}
