import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import { ICountry, ICountryCreationAttributes } from "../interfaces/ICountry";
import { v4 } from "uuid";

class Country extends Model<ICountry, ICountryCreationAttributes> implements ICountry {
    public id!: number;
    public countrycode!: string;
    public alpha2code!: string;
    public countryprefix!: string;
    public currency!: string;
    public countryname!: string;
    
   
}

// Initialize the model
Country.init(
    {
        id: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: true,
            allowNull: false,
        },
        countrycode : {
            type: DataTypes.STRING(10),
            allowNull: false
        },
        alpha2code: {
            type: DataTypes.STRING(10),
            allowNull: false,
        },
        countryprefix: {
            type: DataTypes.STRING(6),
            allowNull: false,
        },
        currency: {
            type: DataTypes.STRING(5),
            allowNull: false,
        },
        countryname: {
            type: DataTypes.STRING(5),
            allowNull: false,
        },
       
       
    },
    {
        sequelize,
        tableName: "countries",
        modelName: "Country",
        timestamps: false,
        underscored: true,
    }
);

export default Country;