import { Response } from "express";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import { TenantApiService, TenantApiError } from "@/services/TenantApiService";

/* Gateway pass-through for coaching teams and agent screen recordings (10 Sep 2026).
   tenant-api owns the coaching_teams and screen_recordings tables; TenantApiService
   adds the tenant headers from the signed-in session, so a browser can never name
   another company's database. Same shape as voicemailActionUpsert in TenantController. */
const forward = (path: string | ((req: IRequest) => string), method: "GET" | "POST" | "DELETE") =>
    async (req: IRequest, res: Response) => {
        const auth = req.auth as IAuth;
        const target = typeof path === "function" ? path(req) : path;
        try {
            const out = await TenantApiService.callTenantApi(auth.db_name, target, method, method === "GET" || method === "DELETE" ? undefined : req.body, auth);
            return res.status(200).json(out.data);
        } catch (error: any) {
            if (error instanceof TenantApiError) {
                return res.status(error.statusCode).json({ message: error.message, service: error?.service });
            }
            return res.status(500).json({ message: "Something went wrong" });
        }
    };

const seg = (v: unknown) => encodeURIComponent(String(v || ""));

export default class TenantCoachingController {
    public coachingList = forward("coaching-team/list", "POST");
    public coachingMine = forward("coaching-team/mine", "GET");
    public coachingGet = forward((req) => `coaching-team/${seg(req.params?.uuid)}`, "GET");
    public coachingSave = forward("coaching-team/save", "POST");
    public coachingDelete = forward((req) => `coaching-team/${seg(req.params?.uuid)}`, "DELETE");
    public screenSave = forward("screen-recording/save", "POST");
    public screenList = forward("screen-recording/list", "POST");
}
