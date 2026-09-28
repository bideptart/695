import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { ApiErrors } from "@/constants/ApiErrors";
import { MondayRepository } from "@/repositories/MondayRepository";
import { RequestWithUser } from "@/RequestWithUser";
import { Request, Response } from "express";

export class MondayController extends BaseController {
  private parseStructuredPayloadFromString(payloadString: string): any | null {
    const trimmed = String(payloadString || "").trim();
    if (!trimmed) {
      return null;
    }

    try {
      return JSON.parse(trimmed);
    } catch (_error) {
      // ignore JSON parse error and try urlencoded payload
    }

    try {
      const params = new URLSearchParams(trimmed);
      const challenge = params.get("challenge");
      if (challenge && challenge.trim()) {
        return { challenge: challenge.trim() };
      }
      const nestedPayload = params.get("payload");
      if (nestedPayload) {
        return JSON.parse(nestedPayload);
      }
    } catch (_error) {
      // ignore invalid URL-encoded payload
    }

    return null;
  }

  private normalizeMondayPayload(payload: any): any {
    if (typeof payload === "string") {
      return this.parseStructuredPayloadFromString(payload) ?? payload;
    }

    if (!payload || typeof payload !== "object") {
      return payload;
    }

    if (typeof payload.payload === "string") {
      const parsedNestedPayload = this.parseStructuredPayloadFromString(
        payload.payload,
      );
      if (parsedNestedPayload && typeof parsedNestedPayload === "object") {
        return {
          ...payload,
          payload: parsedNestedPayload,
          ...(!payload.challenge && parsedNestedPayload?.challenge
            ? { challenge: parsedNestedPayload.challenge }
            : {}),
        };
      }
    }

    return payload;
  }

  private getChallengeFromPayload(payload: any): string | null {
    if (!payload) {
      return null;
    }

    const normalizedPayload = this.normalizeMondayPayload(payload);

    if (normalizedPayload && typeof normalizedPayload === "object") {
      const challengeCandidates = [
        normalizedPayload?.challenge,
        normalizedPayload?.data?.challenge,
        normalizedPayload?.payload?.challenge,
        normalizedPayload?.payload?.data?.challenge,
      ];
      for (const candidate of challengeCandidates) {
        if (typeof candidate === "string" && candidate.trim()) {
          return candidate;
        }
      }
    }

    if (typeof normalizedPayload === "object") {
      const challenge = normalizedPayload?.challenge;
      if (typeof challenge === "string" && challenge.trim()) {
        return challenge;
      }

      if (typeof normalizedPayload?.payload === "string") {
        try {
          const parsedPayload = JSON.parse(normalizedPayload.payload);
          const nestedChallenge = parsedPayload?.challenge;
          if (typeof nestedChallenge === "string" && nestedChallenge.trim()) {
            return nestedChallenge;
          }
        } catch (_error) {
          // ignore non-JSON payload strings
        }
      }
    }

    if (typeof normalizedPayload === "string") {
      const trimmed = normalizedPayload.trim();
      if (!trimmed) {
        return null;
      }

      try {
        const parsed = JSON.parse(trimmed);
        const challenge = parsed?.challenge;
        if (typeof challenge === "string" && challenge.trim()) {
          return challenge;
        }
      } catch (_error) {
        // ignore invalid JSON and try URL-encoded format
      }

      try {
        const params = new URLSearchParams(trimmed);
        const challenge = params.get("challenge");
        if (challenge && challenge.trim()) {
          return challenge;
        }
        const nestedPayload = params.get("payload");
        if (nestedPayload) {
          const parsedNestedPayload = JSON.parse(nestedPayload);
          const nestedChallenge = parsedNestedPayload?.challenge;
          if (typeof nestedChallenge === "string" && nestedChallenge.trim()) {
            return nestedChallenge;
          }
        }
      } catch (_error) {
        // ignore invalid URL-encoded payload
      }
    }

    return null;
  }

  public mondayWebhook = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const normalizedBody = this.normalizeMondayPayload(request.body);
      const challenge =
        this.getChallengeFromPayload(normalizedBody) ||
        this.getChallengeFromPayload(request.query);
      if (challenge) {
        return response.status(200).send({
          challenge,
        });
      }
      const result = await MondayRepository.mondayWebhook(normalizedBody);
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public Auth = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MondayRepository.Auth(
        {
          ...(request.query || {}),
          ...(request.body || {}),
        },
        req?.user,
      );
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public getToken = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MondayRepository.getToken(request.body, req?.user);
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public callback = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MondayRepository.callback(
        {
          ...(request.query || {}),
          ...(request.body || {}),
        },
        req?.user,
      );
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public createContact = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MondayRepository.createContact(
        request.body,
        req?.user,
      );
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public updateContact = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MondayRepository.updateContact(
        request.body,
        req?.user,
      );
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public getContacts = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MondayRepository.getContacts(
        request.body,
        req?.user,
      );
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public removeContact = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await MondayRepository.removeContact(
        requestData,
        req?.user,
      );
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public syncContacts = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MondayRepository.syncContacts(
        request.body,
        req?.user,
      );
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public isConnected = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MondayRepository.isConnected(req?.user);
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public disconnect = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MondayRepository.disconnect(request.body, req?.user);
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public createCallLog = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MondayRepository.createCallLog(
        request.body,
        req?.user,
      );
      return this.success(response, result);
    } catch (error: any) {
      return this.success(response, {
        success: false,
        message: error?.message || "Failed to create call log.",
      });
    }
  };

  private success(response: Response, result: any): Response {
    return response.status(200).send(
      new ResponseModel({
        success: true,
        data: {
          message: "Success",
          result,
        },
      }),
    );
  }

  private handleControllerError(error: any, response: Response): void {
    if (!super.isNull(error?.status)) {
      super.handleError(error, error, response);
      return;
    }
    super.handleError(ApiErrors.ServerError, error, response);
  }
}
