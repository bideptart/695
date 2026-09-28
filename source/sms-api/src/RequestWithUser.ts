import { Request } from "express";

export interface IUser {
    companyUuid: string;
    userUuid: string;
    role: string;
    extension: string;
    userCallerId: string;
    userFromName?: string;
}

export interface RequestWithUser extends Request {
    user: IUser;
}
