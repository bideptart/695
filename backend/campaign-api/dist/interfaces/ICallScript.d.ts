export interface EditorBlock {
    type: string;
    data: Record<string, any>;
}
export interface ICallScriptRequest {
    name: string;
    script: EditorBlock[];
    dialMethod: string;
    uuid?: string;
    client_uuid?: string;
    isTemplate?: boolean;
    description?: string;
}
export interface ICallScriptList {
    _id?: string;
    name: string;
    client_uuid?: string;
    script: Record<string, any> | null;
    dialMethod?: 'PREDICTIVE' | 'PROGRESSIVE' | 'PREVIEW' | 'QUEUE' | 'CLIENT' | null;
    isTemplate?: boolean;
    description?: string;
    createdAt?: Date;
    updatedAt?: Date;
    createdById?: string | null;
    createdByName?: string | null;
    updatedById?: string | null;
    updatedByName?: string | null;
}
export interface ICallScriptUuId {
    uuid: string;
}
export interface IPaginationQuery {
    page?: number;
    limit?: number;
    search?: string;
    sort?: {
        key: string;
        desc: boolean;
    };
    filters?: Array<{
        key: string;
        value: any;
    }>;
}
export interface IPaginatedList {
    total: number;
    limit: number;
    page: number;
    rows: ICallScriptList[];
    totalPages: number;
}
export interface ICallScriptById {
    scriptId: string;
}
