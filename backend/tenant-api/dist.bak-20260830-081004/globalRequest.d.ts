import express from "express";
export interface User {
    companyUuid: string;
    userUuid: string;
    roles: string;
    extension: string;
    userCallerId: string;
}
export interface GlobalRequest extends express.Request {
    tenantDbName: string;
    user: User;
}
