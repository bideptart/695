import { Document, Types } from "mongoose";

export enum ChatRequestEnum {
    Pending = 'PENDING',
    Accepted = 'ACCEPTED',
    Rejected = 'REJECTED'
}

export interface UserListOfInvite {
    uuid: string,
    email: string,
    name: string,
    extension: string
}

export interface IChatRequestAttributes {
    _id: Types.ObjectId | string;
    from: string;
    to: string;
    fromUUID: string;
    toUUID: string;
    companyId: string;
    status: string;
    invitedAgencyId: string;
    invitedByAgencyId: string;
    users: Array<UserListOfInvite>;
    createdAt: Date;
    updatedAt: Date;
}