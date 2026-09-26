import { Request } from "express";
export declare const filterCallHistoryByRole: (query: any, authUser: any, uuid?: boolean, req?: Request) => any;
export declare const filterCallHistory: (filters: any[], type: string) => any;
export declare function filterDate(dateType: string, from: string | undefined, to: string | undefined, dateField: string): any;
