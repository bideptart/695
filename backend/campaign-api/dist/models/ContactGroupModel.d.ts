import { Connection, Schema } from "mongoose";
import { IContactGroup, IContactGroupSeedContext } from "./interfaces/IContactGroup";
export declare const contactGroupSchema: Schema<IContactGroup>;
export declare const seedDefaultContactGroups: (conn: Connection, seedContext: IContactGroupSeedContext) => Promise<void>;
