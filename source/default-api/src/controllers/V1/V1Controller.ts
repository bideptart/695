import { Response } from "express";
import BaseController from "../BaseController";
import { IRequest, IAuth } from "@/interfaces/IRequest";
import API_RESPONSE from "@/responses/globalResponse";
import { chatList, inboundSms, sendSMS, smsList } from "@/helpers/emailHelper";
import DIDNumber from "@/models/DIDNumber";
import User from "@/models/User";
import Company from "@/models/Company";
import { tenantDb } from "@/config/database";
import { Sequelize } from "sequelize";
import { TenantApiService } from "@/services/TenantApiService";
import { ContactApiService } from "@/services/ContactApiService";
import CommonHelper from "@/helpers/CommonHelper";

interface UpsertRequest {
    uuid: string;
    did_name: string;
}

export default class V1Controller extends BaseController {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor") continue;
            const fn = (this as any)[name];
            if (typeof fn === "function") (this as any)[name] = fn.bind(this);
        }
    }


    public async sendMessage(req: IRequest, res: Response) {
        const { uuid: from_user_uuid, db_name } = req.auth as IAuth;
        const { from, to, text, to_user: to_user_uuid = null, service_type = "telnyx" } = req.body;
        let contact_info: { contactName: string; contactProfilePic: string } = {
            contactName: "",
            contactProfilePic: ""
        };
        try {
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                `contact/info/${to.replace("+", "")}`, // Tenant API endpoint
                "GET",
                {}, // Data if it's a POST request
                req?.auth,
            );
            contact_info = {
                contactName: tenantApiResponse?.data?.data?.result?.name,
                contactProfilePic: tenantApiResponse?.data?.data?.result?.profile
            }
        } catch (error) {

        }

        let response = await sendSMS({ from: from.startsWith("+") ? from : "+" + from, to: to.startsWith("+") ? to : "+" + from, text, to_user_uuid, from_user_uuid, service_type, ...contact_info });
        if (response.success) {
            return super.sendSuccess(res, API_RESPONSE.SUCCESS)
        }
        return super.sendError(res, response?.data?.message ?? API_RESPONSE.FAILURE)
    }

    public async smsList(req: IRequest, res: Response) {
        const { uuid: user_uuid } = req.auth as IAuth;
        const { did_number = null } = req.body;
        let params = { user_uuid, did_number: null };
        if (did_number) {
            params.did_number = did_number.startsWith("+") ? did_number : '+' + did_number;
        }
        let response = await smsList(params);
        if (response.success) {
            let _data = response?.data;
            let numbers = _data.map((_value: { to: string }) => _value.to.replace("+", ""));
            return super.sendSuccess(res, API_RESPONSE.SUCCESS, response?.data)
        }
        return super.sendError(res, response?.data?.message ?? "Unable to retrieved sms list")
    }

    public async chatList(req: IRequest, res: Response) {
        const { chat_id } = req.body;
        let response = await chatList({ chat_id });
        if (response.success) {
            return super.sendSuccess(res, API_RESPONSE.SUCCESS, response?.data)
        }
        return super.sendError(res, response?.data?.message ?? "Unable to retrieved chat list")
    }

    public async incomingSms(req: Request, res: Response) {
        const { data } = req.body as unknown as any;
        if (data?.event_type === "message.received" && data?.payload?.to) {
            let to_user = CommonHelper.sanitizePhoneNumber(data?.payload?.to, false);
            const source = CommonHelper.sanitizePhoneNumber(data?.payload?.from?.phone_number, false);
            const findDid = await DIDNumber.findOne({
                where: { did_number: to_user }
            });

            if (findDid) {
                const findCompany = await Company.findOne({ where: { uuid: findDid?.company_uuid ?? "" } });
                const findUser = await User.findOne({ where: { uuid: findDid?.user_uuid ?? findDid?.created_by } });
                let from_contact_uuid = "";
                let from_contact_name = "";
                let contactProfilePic = "";
                // if (findUser) {
                //     const ContactApiResponse: any = await ContactApiService.fetchContactByPhone(
                //         `find/${source}`,
                //         {
                //             company_uuid: findUser.company_uuid,
                //             uuid: findUser.uuid
                //         }
                //     );
                //     if (ContactApiResponse?.data?.phone) {
                //         from_contact_uuid = ContactApiResponse?.data?.uuid ?? "";
                //         from_contact_name = `${ContactApiResponse?.data?.first_name ?? ""} ${ContactApiResponse?.data?.last_name ?? ""}`;
                //         contactProfilePic = ContactApiResponse?.data?.profile ?? "";
                //     }
                // }
                let to_company_uuid = findDid.company_uuid;
                let to_user_uuid = findDid.user_uuid ?? findDid.created_by;
                let to_user_name = findUser?.first_name ? findUser?.first_name + " " + findUser?.last_name : "";
                let to_user_profile = findUser?.profile;
                let to_user_extension = findUser?.extension ?? "";
                let to_did_uuid = findDid.uuid;
                let to_did_name = findDid.did_name;
                let to_domain = findCompany?.db_name.replace("mcm_", "").concat(process.env.DOMAIN_SUFFIX ?? "").replace("@", ".");

                let response = await inboundSms({ ...req.body, from_user_uuid: null, to_user_uuid, to_user_name, to_user_profile, to_did_name, to_did_uuid, to_domain, from_contact_uuid, from_contact_name, to_user_extension, to_company_uuid, contactName: from_contact_name, contactProfilePic });
                if (response.success) {
                    return super.sendSuccess(res, API_RESPONSE.SUCCESS, response?.data)
                }
            }
            return super.sendError(res, API_RESPONSE.NO_RECORD)
        }
    }
}