export interface IDncNumber {
    _id?: string;
    company_uuid: string;
    companyId: string;
    createdById: string;
    name: string;
    email: string;
    phone: string;
    type: 'SYSTEM' | 'PERSONAL';
    createdAt: Date;
    updatedAt: Date;
}
