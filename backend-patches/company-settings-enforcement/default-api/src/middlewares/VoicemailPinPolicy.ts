/* Validate every voicemail PIN change at the API boundary. This middleware is
 * used by both the admin user update and the signed-in user's self-service
 * settings route, whose request bodies have different shapes. */

import { NextFunction, Response } from "express";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import User from "@/models/User";
import CompanyPolicyService from "@/services/CompanyPolicyService";
import { minPinLengthFrom } from "@/lib/companySection";

const parseSettings = (value: any): any => {
    if (typeof value === "string") {
        try {
            return JSON.parse(value);
        } catch {
            return null;
        }
    }
    return value && typeof value === "object" ? value : null;
};

const settingsFromRequest = (req: IRequest): any =>
    parseSettings(
        req.body?.settings ??
        (req.body?.key === "settings" ? req.body?.value : null),
    );

const pinOf = (settings: any): string => {
    const node = settings?.voicemail_pin;
    const raw = node && typeof node === "object" ? node.value : undefined;
    return raw === undefined || raw === null ? "" : String(raw).trim();
};

export const VoicemailPinPolicy = async (
    req: IRequest,
    res: Response,
    next: NextFunction,
): Promise<any> => {
    try {
        const auth = req.auth as IAuth | undefined;
        if (!auth) return next();

        const incoming = settingsFromRequest(req);
        if (!incoming) return next();
        const pin = pinOf(incoming);
        if (!pin) return next();

        const policy = await CompanyPolicyService.readPolicy(auth);
        const minLength =
            policy.source === "none"
                ? 4
                : minPinLengthFrom(policy.settings?.company_policies) || 4;
        if (/^\d+$/.test(pin) && pin.length >= minLength && pin.length <= 10) return next();

        const targetUuid = String(req.params?.uuid || auth.uuid || "").trim();
        const stored = await User.findOne({
            where: { uuid: targetUuid, company_uuid: auth.company_uuid },
            attributes: ["uuid", "settings"],
        });
        /* Existing legacy values may be shorter. An unrelated settings save is
         * allowed to carry the unchanged value; only a new PIN is rejected. */
        if (stored && pinOf(parseSettings(stored.settings) || {}) === pin) return next();

        return res.status(422).json({
            success: false,
            message: `Voicemail PIN must contain only ${minLength} to 10 digits.`,
            field: "settings.voicemail_pin.value",
            min_pin_length: minLength,
        });
    } catch (error: any) {
        console.error("voicemailPinPolicy: check failed, allowing the request.", error?.message || error);
        return next();
    }
};

export default VoicemailPinPolicy;
