import { Connection, Schema } from "mongoose";
import { IContactGroup, IContactGroupSeedContext } from "../request/tenant/IContactGroup";
export declare const contactGroupSchema: Schema<IContactGroup>;
export declare const ensureContactGroupIndexes: (conn: Connection) => void;
export declare const seedDefaultContactGroups: (conn: Connection, seedContext: IContactGroupSeedContext) => Promise<void>;
