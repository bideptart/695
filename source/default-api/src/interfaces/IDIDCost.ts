import { Optional } from "sequelize";
import { ICountryDetail } from "./IPlan";

export interface IDidCost {
    id?: number;
    uuid: string | null;
    did_country: Array<ICountryDetail> | [];
    packages_type: "LOCAL_DID" | "TOLLFREE_DID" | "ALL_DID" | string;
    cost: string | null;
    status: number;
    created_at?: Date;
    updated_at?: Date;
}

export interface IDidCreationAttributes
    extends Optional<
        IDidCost,
        | "uuid"
        | "created_at"
        | "updated_at"
    > { }


export interface IDidCostList {
    type: string;
    area?: string;
}
