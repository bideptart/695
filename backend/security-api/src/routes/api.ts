import { Router } from "express";
import { Routes } from "./interfaces/IRoutesInterface";
import { AlertController } from "@/controllers/AlertController";
import { OtpCountryController } from "@/controllers/OtpCountryController";
import { OtpDestinationController } from "@/controllers/OtpDestinationController";
import Validator from "@/middleware/Validator";
import { SecureCode } from "@/middleware/SecureCode";
import {
  actionCheckSchema,
  actionEvaluateSchema,
  guardEvaluateSchema,
  alertActor,
  alertList,
  alertRecipientsUpdate,
  alertRulesUpdate,
  ingestAlertEvent,
} from "@/schemas/Alert";
import {
  otpCountryBootstrap,
  otpCountryCheck,
  otpCountryUpdate,
} from "@/schemas/OtpCountry";
import { otpDestinationValidate } from "@/schemas/OtpDestination";

export class ApiRoute implements Routes {
  public path = "/api/v1";
  public router = Router();
  public alert = new AlertController();
  public otpCountry = new OtpCountryController();
  public otpDestination = new OtpDestinationController();

  constructor() {
    this.initializeRoutes();
  }

  private initializeRoutes() {
    this.router.get("/health", this.alert.health);

    this.router.post(
      `${this.path}/internal/actions/check`,
      SecureCode,
      Validator(actionCheckSchema, "body"),
      this.alert.actionCheck,
    );
    this.router.post(
      `${this.path}/internal/actions/evaluate`,
      SecureCode,
      Validator(actionEvaluateSchema, "body"),
      this.alert.actionEvaluate,
    );
    this.router.post(
      `${this.path}/internal/guards/evaluate`,
      SecureCode,
      Validator(guardEvaluateSchema, "body"),
      this.alert.guardEvaluate,
    );
    this.router.post(
      `${this.path}/internal/otp/countries/bootstrap`,
      SecureCode,
      Validator(otpCountryBootstrap, "body"),
      this.otpCountry.bootstrap,
    );
    this.router.post(
      `${this.path}/internal/otp/countries/check`,
      SecureCode,
      Validator(otpCountryCheck, "body"),
      this.otpCountry.check,
    );
    this.router.post(
      `${this.path}/internal/otp/destination/validate`,
      SecureCode,
      Validator(otpDestinationValidate, "body"),
      this.otpDestination.validate,
    );
    this.router.get(
      `${this.path}/admin/otp/countries`,
      SecureCode,
      this.otpCountry.list,
    );
    this.router.put(
      `${this.path}/admin/otp/countries`,
      SecureCode,
      Validator(otpCountryUpdate, "body"),
      this.otpCountry.save,
    );
    this.router.post(
      `${this.path}/internal/alerts/ingest`,
      SecureCode,
      Validator(ingestAlertEvent, "body"),
      this.alert.ingest,
    );
    this.router.post(
      `${this.path}/internal/alerts/list`,
      SecureCode,
      Validator(alertList, "body"),
      this.alert.list,
    );
    this.router.get(
      `${this.path}/internal/alerts/recipients`,
      SecureCode,
      this.alert.recipients,
    );
    this.router.put(
      `${this.path}/internal/alerts/recipients`,
      SecureCode,
      Validator(alertRecipientsUpdate, "body"),
      this.alert.saveRecipients,
    );
    this.router.get(
      `${this.path}/internal/alerts/rules`,
      SecureCode,
      this.alert.rules,
    );
    this.router.put(
      `${this.path}/internal/alerts/rules`,
      SecureCode,
      Validator(alertRulesUpdate, "body"),
      this.alert.saveRules,
    );
    this.router.get(
      `${this.path}/internal/alerts/:uuid`,
      SecureCode,
      this.alert.detail,
    );
    this.router.post(
      `${this.path}/internal/alerts/:uuid/acknowledge`,
      SecureCode,
      Validator(alertActor, "body"),
      this.alert.acknowledge,
    );
    this.router.post(
      `${this.path}/internal/alerts/:uuid/resolve`,
      SecureCode,
      Validator(alertActor, "body"),
      this.alert.resolve,
    );
    this.router.post(
      `${this.path}/internal/alerts/:uuid/release-block`,
      SecureCode,
      Validator(alertActor, "body"),
      this.alert.releaseBlock,
    );

    this.router.post(
      `${this.path}/admin/alerts/ingest`,
      SecureCode,
      Validator(ingestAlertEvent, "body"),
      this.alert.ingest,
    );
    this.router.post(
      `${this.path}/admin/alerts/list`,
      SecureCode,
      Validator(alertList, "body"),
      this.alert.list,
    );
    this.router.get(
      `${this.path}/admin/alerts/recipients`,
      SecureCode,
      this.alert.recipients,
    );
    this.router.put(
      `${this.path}/admin/alerts/recipients`,
      SecureCode,
      Validator(alertRecipientsUpdate, "body"),
      this.alert.saveRecipients,
    );
    this.router.get(
      `${this.path}/admin/alerts/rules`,
      SecureCode,
      this.alert.rules,
    );
    this.router.put(
      `${this.path}/admin/alerts/rules`,
      SecureCode,
      Validator(alertRulesUpdate, "body"),
      this.alert.saveRules,
    );
    this.router.get(
      `${this.path}/admin/alerts/:uuid`,
      SecureCode,
      this.alert.detail,
    );
    this.router.post(
      `${this.path}/admin/alerts/:uuid/acknowledge`,
      SecureCode,
      Validator(alertActor, "body"),
      this.alert.acknowledge,
    );
    this.router.post(
      `${this.path}/admin/alerts/:uuid/resolve`,
      SecureCode,
      Validator(alertActor, "body"),
      this.alert.resolve,
    );
    this.router.post(
      `${this.path}/admin/alerts/:uuid/release-block`,
      SecureCode,
      Validator(alertActor, "body"),
      this.alert.releaseBlock,
    );
  }
}
