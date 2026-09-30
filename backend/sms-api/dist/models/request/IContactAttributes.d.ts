export interface IContactAttributes {
    uuid: string;
    firstName: string;
    lastName?: string;
    dob?: Date;
    phone: string;
    email?: string;
    gender: string;
    companyUuid?: string;
    siteUuid?: string;
    creatorUuid?: string;
    domain?: string;
    profile?: string;
    contactPic: string;
    mode?: "ivr" | "extension" | "department";
    modeUuid?: string;
    createdAt?: Date;
    updatedAt?: Date;
}
