import { IUser } from "@/RequestWithUser";
import mongoose from "mongoose";
import { BlockedKind, BlockedLine, BlockedScope, BlockedTreatment } from "@/models/request/tenant/IBlockedNumber";
import { BaseTenantRepository } from "./BaseTenantRepository";
export interface IBlockedAddRequest {
    numbers?: string[];
    kind?: BlockedKind;
    scope?: BlockedScope;
    treatment?: BlockedTreatment;
    line?: BlockedLine;
    dids?: string[];
    label?: string;
    reason?: string;
    note?: string;
    source?: string;
    country?: string;
}
export interface IBlockedListRequest {
    search?: string;
    line?: BlockedLine | "all";
    page?: number;
    limit?: number;
}
export interface IBlockedUpdateRequest {
    id: string;
    scope?: BlockedScope;
    treatment?: BlockedTreatment;
    label?: string;
    reason?: string;
    note?: string;
}
export declare class BlockedNumberRepository extends BaseTenantRepository {
    /**
     * E.164 for a typed number, or null when it is not a real number. A number
     * without a country code is read in `country` (the company's own country,
     * sent by the screen), so "415 555 1212" from a US company is +14155551212.
     */
    static toE164(raw: unknown, country?: string): string | null;
    private static canBlockForCompany;
    private static model;
    static list(requestData: IBlockedListRequest, user: IUser | null | undefined): Promise<{
        rows: (mongoose.FlattenMaps<{
            _id?: string;
            companyId: string;
            number: string;
            digits: string;
            tail: string;
            kind: BlockedKind;
            scope: BlockedScope;
            treatment: BlockedTreatment;
            line: BlockedLine;
            user_uuid: string;
            dids: string[];
            did_digits: string[];
            line_key: string;
            label: string;
            reason: string;
            note: string;
            source: string;
            created_by: {
                uuid: string;
                name: string;
            };
            hits: number;
            last_hit_at: Date | null;
            createdAt?: Date;
            updatedAt?: Date;
        }> & Required<{
            _id: string;
        }> & {
            __v: number;
        })[];
        total: number;
        page: number;
        limit: number;
    }>;
    static add(requestData: IBlockedAddRequest, user: IUser | null | undefined): Promise<{
        added: any[];
        already: string[];
        rejected: {
            number: string;
            reason: string;
        }[];
    }>;
    static update(requestData: IBlockedUpdateRequest, user: IUser | null | undefined): Promise<mongoose.FlattenMaps<{
        _id?: string;
        companyId: string;
        number: string;
        digits: string;
        tail: string;
        kind: BlockedKind;
        scope: BlockedScope;
        treatment: BlockedTreatment;
        line: BlockedLine;
        user_uuid: string;
        dids: string[];
        did_digits: string[];
        line_key: string;
        label: string;
        reason: string;
        note: string;
        source: string;
        created_by: {
            uuid: string;
            name: string;
        };
        hits: number;
        last_hit_at: Date | null;
        createdAt?: Date;
        updatedAt?: Date;
    }> & Required<{
        _id: string;
    }> & {
        __v: number;
    }>;
    static remove(ids: string[], user: IUser | null | undefined): Promise<{
        removed: number;
    }>;
    private static mayEdit;
    private static assertMayEdit;
}
