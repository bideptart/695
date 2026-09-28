import { Request } from "express";

export interface IUser {
    companyUuid: string;
    userUuid: string;
    roleId: string;
    extension: string;
    userCallerId: string;
}

export interface RequestWithUser extends Request {
    user: IUser;
}
