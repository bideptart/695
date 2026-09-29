import { IDncNumber } from "@/models/interfaces/IDncNumber";
import { Types } from "mongoose";

// Base list request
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
  filter_date?: {
    from?: string;
    to?: string;
  };
}

export interface IAddNumberToDNCRequest {
  name: string;
  email: string;
  phone: string;
  source: "ALL" | "SMS" | "CALL" | "CAMPAIGN";
  /* Optional: the entry lapses on this day (null/omitted = permanent). */
  expires_at?: string | null;
}

export interface IVerifyDncRequest {
  phone: string;
}

export interface IFtcDncSyncRequest {
  createdDateFrom: string;
  createdDateTo: string;
}

export interface IDncListRequest extends IPaginationQuery {
}

export interface IRemoveDncRequest {
  dncId: string;
}

export interface IPaginatedList {
  total: number;
  limit: number;
  page: number;
  rows: IDncNumber[];
  totalPages: number;
}
