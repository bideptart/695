export interface IDncNumber {
    _id?: string;
    company_uuid: string;
    companyId: string;
    createdById: string;
    // contactId: Types.ObjectId; //Need to change it to array
    name: string;
    email: string;
    phone: string;
    type: 'SYSTEM' | 'PERSONAL';
    createdAt: Date;
    updatedAt: Date;
}
