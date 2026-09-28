/* Refuse a voicemail PIN shorter than the company's rule.
 *
 * Company > Policies > Voicemail policy stores `min_pin_length` (4..10). It sits
 * in front of `POST /api/user/update/:uuid?`, the one path every voicemail
 * dialog in the product saves through - a person's own settings page and the
 * admin's people screen alike - and it applies to admins too: the rule is the
 * company's, not a lock on one person.
 *
 * Only a PIN that is being CHANGED is checked. A save that sends the stored PIN
 * back unchanged is never refused, so a rule tightened today does not stop
 * everybody with an older PIN from saving anything else until they pick a new
 * one. A failure to read the rule lets the save through, as CompanyPolicyLock
 * does: the settings page must not go down because tenant-api hiccupped.
 */

import { NextFunction, Response } from "express";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import User from "@/models/User";
import CompanyPolicyService from "@/services/CompanyPolicyService";
import { minPinLengthFrom } from "@/lib/companySection";

const parseSettings = (value: any): any => {
    if (typeof value === "string") {
        try {
            return JSON.parse(value);
        } catch (error) {
            return null;
        }
    }
    return value && typeof value === "object" ? value : null;
};

const pinOf = (settings: any): string => {
    const node = settings?.voicemail_pin;
    const raw = node && typeof node === "object" ? node.value : undefined;
    return raw === undefined || raw === null ? "" : String(raw).trim();
};

export const VoicemailPinPolicy = async (req: IRequest, res: Response, next: NextFunction): Promise<any> => {
    try {
        const auth = req.auth as IAuth | undefined;
        if (!auth) return next();

        const incoming = parseSettings(req.body?.settings);
        if (!incoming) return next();
        const pin = pinOf(incoming);
        if (!pin) return next();

        const policy = await CompanyPolicyService.readPolicy(auth);
        const minLength = policy.source === "none" ? null : minPinLengthFrom(policy.settings?.company_policies);
        if (!minLength || pin.length >= minLength) return next();

        const targetUuid = String(req.params?.uuid || auth.uuid || "").trim();
        const stored = await User.findOne({
            where: { uuid: targetUuid, company_uuid: auth.company_uuid },
            attributes: ["uuid", "settings"],
        });
        /* Unchanged PIN: not this middleware's business. */
        if (stored && pinOf(parseSettings(stored.settings) || {}) === pin) return next();

        return res.status(422).json({
            success: false,
            message: `Voicemail PIN must be at least ${minLength} digits. Your company set that rule under Company > Policies.`,
            field: "settings.voicemail_pin.value",
            min_pin_length: minLength,
        });
    } catch (error: any) {
        console.error("voicemailPinPolicy: check failed, allowing the request.", error?.message || error);
        return next();
    }
};

export default VoicemailPinPolicy;
