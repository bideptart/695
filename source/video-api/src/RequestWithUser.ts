import { Request } from "express";

export interface IUser {
  companyUuid: string;
  userUuid: string;
  //roleId: string;
  role: string;
  userName: string;
  userEmail: string;
  extension: string;
  userCallerId: string;
  siteUuid: string;
}

export interface RequestWithUser extends Request {
  user: IUser;
}
