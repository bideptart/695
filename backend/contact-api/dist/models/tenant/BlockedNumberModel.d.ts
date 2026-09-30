import { Connection, Schema } from "mongoose";
import { IBlockedNumber } from "../request/tenant/IBlockedNumber";
export declare const BlockedNumberSchema: Schema<IBlockedNumber>;
export declare const ensureBlockedNumberIndexes: (conn: Connection) => void;
