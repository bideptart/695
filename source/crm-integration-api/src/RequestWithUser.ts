import { Request } from "express";

export interface IUser {
  companyUuid: string;
  userUuid: string;
  //roleId: string;
  extension: string;
  userCallerId: string;
  siteUuid: string;
  domain: string;
}

export interface RequestWithUser extends Request {
  user: IUser;
}
