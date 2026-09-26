import { Request } from "express";

export interface IUser {
    companyUuid: string;
    agencyUuid: string;
    userUuid: string;
    siteUuid: string;
    roleId: string;
    extension: string;
    userCallerId: string;
    domain: string;

    userFromName?: string;
    userName: string;
    connectionTenant: string;
}

export interface RequestWithUser extends Request {
    user: IUser;
}

export interface IHook {
    connectionTenant: string;
}