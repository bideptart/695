import { Optional } from "sequelize";

export interface ICountry {
    id: number;
    countrycode: string | null;
    alpha2code:string | null;
    countryprefix: string | null;
    currency: string | null;
    countryname: string | null;
   
}

// Define the optional attributes for creating records
export interface ICountryCreationAttributes extends Optional<ICountry, "id"  | "countrycode"> { }