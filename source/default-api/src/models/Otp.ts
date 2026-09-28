import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import { IOtp, IOtpCreationAttributes } from "../interfaces/IOtp";
import { v4 } from "uuid";

class Otp extends Model<IOtp, IOtpCreationAttributes> implements IOtp {
    public id!: number;
    public otp_receiver!: string;
    public device_id!: string;
    public otp!: string;
    public verified!: number;
    public login_attempt!: number;
    public expiry_time!: Date;
    public blocked_until!: Date | null;
    public last_attempt_at!: Date | null;
    
   
}

// Initialize the model
Otp.init(
    {
        id: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: true,
            allowNull: false,
        },
     
        otp_receiver : {
            type: DataTypes.STRING(50),
            allowNull: false
        },
        device_id: {
            type: DataTypes.STRING(191),
            allowNull: false,
            defaultValue: "",
        },
        otp: {
            type: DataTypes.STRING(255),
            allowNull: false,
        },
        verified: {
            type: DataTypes.TINYINT,
            allowNull: false,
            defaultValue: 0,
            validate: {
              isIn: [[0, 1]]
            }
        },
        login_attempt: {
            type: DataTypes.TINYINT,
            allowNull: false,
            defaultValue: 0,
        },
        expiry_time: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: null,
        },
        blocked_until: {
            type: DataTypes.DATE,
            allowNull: true,
            defaultValue: null,
        },
        last_attempt_at: {
            type: DataTypes.DATE,
            allowNull: true,
            defaultValue: null,
        },
       
    },
    {
        sequelize,
        tableName: "otp",
        modelName: "Otp",
        timestamps: false,
        underscored: true,
    }
);

export default Otp;
