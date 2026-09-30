export interface ICallScript {
    _id: string;
    company_uuid: string;
    client_uuid?: string;
    siteId: string;
    createdById: string;
    createdByName: string | null;
    updatedById: string | null;
    updatedByName: string | null;
    name: string;
    script: Object;
    dialMethod: 'PREDICTIVE' | 'PROGRESSIVE' | 'PREVIEW' | 'QUEUE' | 'CLIENT';
    isTemplate: boolean;
    description: string;
    createdAt: Date;
    updatedAt: Date;
}
