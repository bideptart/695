import { Request, Response } from "express";
import { AlertRepository } from "@/repositories/AlertRepository";
import { AlertService } from "@/services/alerts/AlertService";
import { OperatorAlertNotificationService } from "@/services/OperatorAlertNotificationService";

const normalizeOptionalString = (value: any): string | undefined => {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return normalized || undefined;
};

const jsonSuccess = (response: Response, message: string, result: any) =>
  response.status(200).send({
    success: true,
    data: {
      message,
      result,
    },
  });

const jsonError = (response: Response, message: string, status = 422) =>
  response.status(status).send({
    success: false,
    data: {
      message,
    },
  });

export class AlertController {
  public health = async (_request: Request, response: Response) => {
    return jsonSuccess(response, "OK", {
      service: "security-api-dev",
      port: 3022,
    });
  };

  public ingest = async (request: Request, response: Response) => {
    try {
      const requestData = request.body || {};
      const context = requestData?.context || {};

      const normalizedContext = {
        scopeType: normalizeOptionalString(context?.scopeType),
        scopeValue: normalizeOptionalString(context?.scopeValue) || "unknown-scope",
        scopeCountry: normalizeOptionalString(context?.scopeCountry) || null,
        userUuid: normalizeOptionalString(context?.userUuid) || null,
        companyUuid: normalizeOptionalString(context?.companyUuid) || null,
        title: normalizeOptionalString(context?.title),
        summary: normalizeOptionalString(context?.summary),
        payload: {
          ...(context?.payload || {}),
          ...(requestData?.service
            ? { source_service: String(requestData.service).trim() }
            : {}),
        },
        user: context?.user || null,
        company: context?.company || null,
      };

      const alertResult =
        requestData?.mode === "metric"
          ? await AlertService.evaluateMetric(
              requestData?.rule_key,
              requestData?.measurements || [],
              normalizedContext,
            )
          : await AlertService.ingestSignal(requestData?.rule_key, normalizedContext);

      await OperatorAlertNotificationService.notify({
        alert: alertResult.alert,
        shouldNotify: alertResult.shouldNotify,
        actionTriggered: alertResult.actionTriggered,
        blockedUntil: alertResult.blockedUntil || null,
      }).catch((notificationError) => {
        console.error(
          "[AlertController.ingest] operator alert notification failed",
          notificationError,
        );
      });

      return jsonSuccess(response, "Alert ingested successfully", {
        alert: alertResult.alert,
        shouldNotify: alertResult.shouldNotify,
        rule: {
          key: alertResult.rule.key,
          group: alertResult.rule.group,
          actionPath: alertResult.rule.actionPath,
          notifyUser: alertResult.rule.notifyUser || false,
        },
      });
    } catch (error: any) {
      return jsonError(response, error?.message || "Server error", 422);
    }
  };

  public actionCheck = async (request: Request, response: Response) => {
    try {
      const requestData = request.body || {};
      const context = requestData?.context || {};
      const result = await AlertService.checkActionBlock(requestData?.rule_key, {
        scopeType: normalizeOptionalString(context?.scopeType),
        scopeValue: normalizeOptionalString(context?.scopeValue) || "unknown-scope",
        scopeCountry: normalizeOptionalString(context?.scopeCountry) || null,
        userUuid: normalizeOptionalString(context?.userUuid) || null,
        companyUuid: normalizeOptionalString(context?.companyUuid) || null,
      });

      return jsonSuccess(response, "Success", result);
    } catch (error: any) {
      return jsonError(response, error?.message || "Server error", 422);
    }
  };

  public actionEvaluate = async (request: Request, response: Response) => {
    try {
      const requestData = request.body || {};
      const context = requestData?.context || {};
      const normalizedContext = {
        scopeType: normalizeOptionalString(context?.scopeType),
        scopeValue: normalizeOptionalString(context?.scopeValue) || "unknown-scope",
        scopeCountry: normalizeOptionalString(context?.scopeCountry) || null,
        userUuid: normalizeOptionalString(context?.userUuid) || null,
        companyUuid: normalizeOptionalString(context?.companyUuid) || null,
        title: normalizeOptionalString(context?.title),
        summary: normalizeOptionalString(context?.summary),
        payload: {
          ...(context?.payload || {}),
          ...(requestData?.service
            ? { source_service: String(requestData.service).trim() }
            : {}),
        },
        user: context?.user || null,
        company: context?.company || null,
      };

      const evaluationResult =
        requestData?.mode === "metric"
          ? await AlertService.evaluateMetric(
              requestData?.rule_key,
              requestData?.measurements || [],
              normalizedContext,
            )
          : await AlertService.ingestSignal(requestData?.rule_key, normalizedContext);

      await OperatorAlertNotificationService.notify({
        alert: evaluationResult.alert,
        shouldNotify: evaluationResult.shouldNotify,
        actionTriggered: evaluationResult.actionTriggered,
        blockedUntil: evaluationResult.blockedUntil || null,
      }).catch((notificationError) => {
        console.error(
          "[AlertController.actionEvaluate] operator alert notification failed",
          notificationError,
        );
      });

      return jsonSuccess(response, "Success", {
        allowed: !evaluationResult.actionTriggered,
        alertTriggered: evaluationResult.alertTriggered,
        actionTriggered: evaluationResult.actionTriggered,
        shouldNotify: evaluationResult.shouldNotify,
        blockedUntil: evaluationResult.blockedUntil || null,
        retryAfterSeconds: evaluationResult.retryAfterSeconds || 0,
        actionType: evaluationResult.actionType || null,
        alert: evaluationResult.alert,
        rule: {
          key: evaluationResult.rule.key,
          group: evaluationResult.rule.group,
          actionPath: evaluationResult.rule.actionPath,
          notifyUser: evaluationResult.rule.notifyUser || false,
        },
      });
    } catch (error: any) {
      return jsonError(response, error?.message || "Server error", 422);
    }
  };

  public guardEvaluate = async (request: Request, response: Response) => {
    try {
      const requestData = request.body || {};
      const context = requestData?.context || {};
      const normalizedContext = {
        scopeType: normalizeOptionalString(context?.scopeType),
        scopeValue: normalizeOptionalString(context?.scopeValue) || "unknown-scope",
        scopeCountry: normalizeOptionalString(context?.scopeCountry) || null,
        userUuid: normalizeOptionalString(context?.userUuid) || null,
        companyUuid: normalizeOptionalString(context?.companyUuid) || null,
        title: normalizeOptionalString(context?.title),
        summary: normalizeOptionalString(context?.summary),
        payload: context?.payload || {},
        user: context?.user || null,
        company: context?.company || null,
      };

      const result = await AlertService.evaluateGuard({
        ruleKey: requestData?.rule_key,
        mode: requestData?.mode || "signal",
        service: normalizeOptionalString(requestData?.service),
        message: normalizeOptionalString(requestData?.message),
        blockMessage: normalizeOptionalString(requestData?.block_message),
        context: normalizedContext,
        validation: requestData?.validation || null,
        measurements: requestData?.measurements || [],
      });

      await OperatorAlertNotificationService.notify({
        alert: result?.evaluation?.alert || null,
        shouldNotify: Boolean(result?.evaluation?.shouldNotify),
        actionTriggered: Boolean(result?.evaluation?.actionTriggered),
        blockedUntil: result?.evaluation?.blockedUntil || null,
      }).catch((notificationError) => {
        console.error(
          "[AlertController.guardEvaluate] operator alert notification failed",
          notificationError,
        );
      });

      return jsonSuccess(response, "Success", result);
    } catch (error: any) {
      return jsonError(response, error?.message || "Server error", 422);
    }
  };

  public list = async (request: Request, response: Response) => {
    try {
      const result = await AlertRepository.list(request.body);
      return jsonSuccess(response, "Success", result);
    } catch (error: any) {
      return jsonError(response, error?.message || "Server error", 422);
    }
  };

  public detail = async (request: Request, response: Response) => {
    try {
      const result = await AlertRepository.detail(request.params.uuid);
      return jsonSuccess(response, "Success", result);
    } catch (error: any) {
      return jsonError(response, error?.message || "Server error", 404);
    }
  };

  public rules = async (_request: Request, response: Response) => {
    try {
      const result = await AlertRepository.rules();
      return jsonSuccess(response, "Success", result);
    } catch (error: any) {
      return jsonError(response, error?.message || "Server error", 422);
    }
  };

  public recipients = async (_request: Request, response: Response) => {
    try {
      const result = await AlertRepository.recipients();
      return jsonSuccess(response, "Success", result);
    } catch (error: any) {
      return jsonError(response, error?.message || "Server error", 422);
    }
  };

  public saveRules = async (request: Request, response: Response) => {
    try {
      const result = await AlertRepository.saveRules(
        request.body,
        String(request.body?.actor_uuid || "system"),
      );
      return jsonSuccess(response, "Alert rules updated successfully", result);
    } catch (error: any) {
      return jsonError(response, error?.message || "Server error", 422);
    }
  };

  public saveRecipients = async (request: Request, response: Response) => {
    try {
      const result = await AlertRepository.saveRecipients(
        request.body,
        String(request.body?.actor_uuid || "system"),
      );
      return jsonSuccess(response, "Alert recipients updated successfully", result);
    } catch (error: any) {
      return jsonError(response, error?.message || "Server error", 422);
    }
  };

  public acknowledge = async (request: Request, response: Response) => {
    try {
      const result = await AlertRepository.acknowledge(
        request.params.uuid,
        String(request.body?.actor_uuid || "system"),
      );
      return jsonSuccess(response, "Alert acknowledged", result);
    } catch (error: any) {
      return jsonError(response, error?.message || "Server error", 404);
    }
  };

  public resolve = async (request: Request, response: Response) => {
    try {
      const result = await AlertRepository.resolve(
        request.params.uuid,
        String(request.body?.actor_uuid || "system"),
      );
      return jsonSuccess(response, "Alert resolved", result);
    } catch (error: any) {
      return jsonError(response, error?.message || "Server error", 404);
    }
  };

  public releaseBlock = async (request: Request, response: Response) => {
    try {
      const result = await AlertRepository.releaseBlock(
        request.params.uuid,
        String(request.body?.actor_uuid || "system"),
      );
      return jsonSuccess(response, "Alert block released", result);
    } catch (error: any) {
      return jsonError(response, error?.message || "Server error", 404);
    }
  };
}
