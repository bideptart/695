import { Request } from "express";
export interface IUser {
    companyUuid: string;
    userUuid: string;
    role?: string;
    roleId?: string;
    extension: string;
    userCallerId: string;
    siteUuid: string;
    googleAccessToken: string;
    outlookAccessToken: string;
}
export interface RequestWithUser extends Request {
    user: IUser;
}
