import { Router } from "express";
export interface Routes {
    path?: string;
    router: Router;
}
export type ListResponse = {
    limit: number;
    currentPage: number;
    totalItems: number;
    totalPages: number;
    rows: Array<object>;
};
export type Sort = {
    key: string;
    desc: boolean;
};
