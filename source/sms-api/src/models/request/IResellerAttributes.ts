export interface IResellerAttributes {
    uuid: string;
    companyUuid?: string;
    siteUuid?: string;
    creatorUuid?: string;
   
    companyName?: string;
    
    phone: string;
    
    email: string;
    resellerId?: string;
    cspId?: string;
    
    createdAt?: Date;
    updatedAt?: Date;
}