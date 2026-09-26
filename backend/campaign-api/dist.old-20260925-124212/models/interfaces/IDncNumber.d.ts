export interface IDncNumber {
    _id?: string;
    company_uuid?: string | null;
    companyId?: string;
    createdById: string;
    name: string;
    email: string;
    phone: string;
    type: 'SYSTEM' | 'PERSONAL';
    createdAt: Date;
    updatedAt: Date;
}
