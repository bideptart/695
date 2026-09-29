export interface IDncNumber {
    _id?: string;
    company_uuid?: string | null;
    companyId?: string;
    createdById: string;
    name: string;
    email: string;
    phone: string;
    type: 'SYSTEM' | 'PERSONAL';
    /* Optional: the entry lapses on this day (null = permanent). */
    expires_at?: Date | null;
    createdAt: Date;
    updatedAt: Date;
}
