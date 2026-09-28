import { DataTypes, Model } from "sequelize";
import { sequelize } from "../config/database";
import {
    IPaymentDisputeAttributes,
    PaymentDisputeCreationAttributes,
} from "./request/IPaymentDisputeAttributes";

class PaymentDispute
    extends Model<IPaymentDisputeAttributes, PaymentDisputeCreationAttributes>
    implements IPaymentDisputeAttributes
{
    public id!: number;
    public provider!: string;
    public dispute_id!: string;
    public company_uuid!: string | null;
    public user_uuid!: string | null;
    public billing_uuid!: string | null;
    public payment_intent_id!: string | null;
    public charge_id!: string | null;
    public customer_id!: string | null;
    public event_id!: string;
    public event_type!: string;
    public status!: string;
    public reason!: string | null;
    public case_type!: string | null;
    public amount!: number;
    public currency!: string | null;
    public due_by!: Date | null;
    public closed_at!: Date | null;
    public funds_withdrawn_at!: Date | null;
    public funds_reinstated_at!: Date | null;
    public raw_response!: string | null;
    public created_at!: Date;
    public updated_at!: Date;
}

PaymentDispute.init(
    {
        id: {
            type: DataTypes.INTEGER.UNSIGNED,
            autoIncrement: true,
            primaryKey: true,
        },
        provider: {
            type: DataTypes.STRING(30),
            allowNull: false,
        },
        dispute_id: {
            type: DataTypes.STRING(255),
            allowNull: false,
        },
        company_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        user_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        billing_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        payment_intent_id: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        charge_id: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        customer_id: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        event_id: {
            type: DataTypes.STRING(255),
            allowNull: false,
        },
        event_type: {
            type: DataTypes.STRING(100),
            allowNull: false,
        },
        status: {
            type: DataTypes.STRING(100),
            allowNull: false,
            defaultValue: "unknown",
        },
        reason: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        case_type: {
            type: DataTypes.STRING(50),
            allowNull: true,
        },
        amount: {
            type: DataTypes.DECIMAL(15, 2),
            allowNull: false,
            defaultValue: 0,
        },
        currency: {
            type: DataTypes.STRING(10),
            allowNull: true,
        },
        due_by: {
            type: DataTypes.DATE,
            allowNull: true,
        },
        closed_at: {
            type: DataTypes.DATE,
            allowNull: true,
        },
        funds_withdrawn_at: {
            type: DataTypes.DATE,
            allowNull: true,
        },
        funds_reinstated_at: {
            type: DataTypes.DATE,
            allowNull: true,
        },
        raw_response: {
            type: DataTypes.TEXT("long"),
            allowNull: true,
        },
        created_at: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: DataTypes.NOW,
        },
        updated_at: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: DataTypes.NOW,
        },
    },
    {
        sequelize,
        modelName: "PaymentDispute",
        tableName: "payment_disputes",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
        indexes: [
            {
                unique: true,
                fields: ["provider", "dispute_id"],
                name: "unique_payment_dispute_provider_dispute",
            },
            {
                fields: ["company_uuid"],
                name: "idx_payment_disputes_company_uuid",
            },
            {
                fields: ["payment_intent_id"],
                name: "idx_payment_disputes_payment_intent_id",
            },
            {
                fields: ["charge_id"],
                name: "idx_payment_disputes_charge_id",
            },
        ],
    },
);

export default PaymentDispute;
