import { NextFunction, Request, Response } from "express";
import { WorkdayKey } from "@/constants/workdayPermissions";
export interface RequirePermissionOptions {
    target?: (req: Request) => unknown;
    othersKey?: WorkdayKey;
}
export declare const RequirePermission: (key: WorkdayKey | string, options?: RequirePermissionOptions) => (req: Request, res: Response, next: NextFunction) => any;
export default RequirePermission;
