import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import { BillingCreationAttributes, IBilling } from "../interfaces/IBilling";
import { v4 } from "uuid";
import Company from "./Company";
import Plan from "./Plan";
import DIDNumber from "./DIDNumber";
import PaymentDispute from "./PaymentDispute";

class Billing extends Model<IBilling, BillingCreationAttributes> implements IBilling {
    public id!: number;
    public uuid!: string | null;
    public bill_no!: string | null;
    public user_uuid!: string | null;
    public company_uuid!: string | null;
    public plan_uuid!: string;
    public did_uuid!: string | null;
    public type!: string | null;
    public mode!: string | null;
    public desc!: string | null;
    public amount!: number;
    public total_license!: number;
    public total_amount!: number;
    public start_date!: Date | null;
    public renewal_date!: Date | null;
    public balance!: number;
    public ip_address!: string;
    public paid_date!: Date | null;
    public promo_applied!: string | null;
    public promo_discount!: number;
    public refund_amount!: number;
    public refund_date!: Date | null;
    public reason!: string | null;
    public last_four_digit!: string | null;
    public brand!: string | null;
    public charge_token!: string | null;
    public payment_method_id!: string | null;
    public response_text!: string | null;
    public card_id!: string | null;
    public status!: string;
    public purchase_detail!: string | object | null;
    public user_agent!: string | null;
    public tax_calculation_id?: string;
    public tax_amount!: number;
    public tax_percentage!: number;
    public tax_detail!: object | null;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

// Initialize the model
Billing.init(
    {
        id: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: false,
            allowNull: false,
        },
        uuid: {
            type: DataTypes.STRING(36),
            allowNull: false,
            primaryKey: true,
            defaultValue: v4,
        },
        bill_no: {
            type: DataTypes.STRING(16),
            allowNull: true,
        },
        user_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        company_uuid: {
            type: new DataTypes.STRING(36),
            allowNull: true,
        },
        plan_uuid: {
            type: DataTypes.STRING(36),
            allowNull: false,
            defaultValue: "0",
        },
        did_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        type: {
            type: DataTypes.ENUM(
                'Account Refill',
                'Monthly Charge',
                'Balance Deduct',
                'Credit Expire',
                'Free Credit',
                'Refund',
                'DID Charges',
                'DID Monthly Charges',
                'TOPUP',
                'Referral Amount',
                'DID Renew',
                'Plan Renew',
                'Trial Plan',
                'License Purchase',
                'Plan Payment',
                'Storage Payment',
                'DID Purchase',
                'Add-on Purchase',
            ),
            allowNull: true,
        },
        mode: {
            type: DataTypes.ENUM(
                "Account Balance",
                "Credit Card",
                "Paypal",
                "Cash",
                "Voucher",
                "Wallet",
                "FreeDID",
                "Gift"
            ),
            allowNull: true,
        },
        desc: {
            type: DataTypes.TEXT,
            allowNull: true,
        },
        amount: {
            type: DataTypes.DECIMAL(15, 2),
            allowNull: false,
            defaultValue: 0.0,
        },
        total_amount: {
            type: DataTypes.DECIMAL(15, 2),
            allowNull: false,
            defaultValue: 0.0,
        },
        total_license: {
            type: DataTypes.NUMBER,
            allowNull: true,
            defaultValue: 1,
        },
        start_date: {
            type: DataTypes.DATEONLY,
            allowNull: true,
        },
        renewal_date: {
            type: DataTypes.DATEONLY,
            allowNull: true,
        },
        balance: {
            type: DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 0,
        },
        ip_address: {
            type: DataTypes.STRING(50),
            allowNull: false,
            defaultValue: "0",
        },
        paid_date: {
            type: DataTypes.DATEONLY,
            allowNull: true,
        },
        promo_applied: {
            type: DataTypes.STRING(15),
            allowNull: true,
        },
        promo_discount: {
            type: DataTypes.DECIMAL(15, 2),
            allowNull: false,
            defaultValue: 0.0,
        },
        refund_amount: {
            type: DataTypes.DECIMAL(15, 2),
            allowNull: false,
            defaultValue: 0.0,
        },
        refund_date: {
            type: DataTypes.DATEONLY,
            allowNull: true,
        },
        reason: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        last_four_digit: {
            type: DataTypes.STRING(5),
            allowNull: true,
        },
        brand: {
            type: DataTypes.STRING(15),
            allowNull: true,
        },
        charge_token: {
            type: DataTypes.STRING(55),
            allowNull: true,
        },
        payment_method_id: {
            type: DataTypes.STRING(55),
            allowNull: true,
        },
        response_text: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        card_id: {
            type: DataTypes.STRING(300),
            allowNull: true,
        },
        status: {
            type: DataTypes.ENUM(
                "Completed",
                "Pending",
                "Processing",
                "Failed",
                "Cancel",
                "Refunded"
            ),
            allowNull: false,
            defaultValue: "Pending",
        },
        purchase_detail: {
            type: DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue('purchase_detail');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            },
        },
        user_agent: {
            type: DataTypes.STRING(200),
            allowNull: true,
        },
        tax_calculation_id: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },

        tax_amount: {
            type: DataTypes.DECIMAL(10, 2),
            allowNull: true,
            defaultValue: 0.00,
            set(value: any) {
                if (value === null || value === undefined) {
                    this.setDataValue('tax_amount', 0.00);
                } else {
                    this.setDataValue(
                        'tax_amount',
                        Number(parseFloat(value).toFixed(2))
                    );
                }
            },
        },

        tax_percentage: {
            type: DataTypes.DECIMAL(5, 2),
            allowNull: true,
            defaultValue: 0.00,
            set(value: any) {
                if (value === null || value === undefined) {
                    this.setDataValue('tax_percentage', 0.00);
                } else {
                    this.setDataValue(
                        'tax_percentage',
                        Number(parseFloat(value).toFixed(2))
                    );
                }
            },
        },

        tax_detail: {
            type: DataTypes.JSON,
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
        tableName: "billings",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at"
    }
);

// Billing.belongsTo(User, {
//     foreignKey: "user_uuid",
//     targetKey: 'uuid',
//     as: "user",
//     constraints: false,
// });

Billing.belongsTo(Company, {
    foreignKey: "company_uuid",
    as: "company_details",
    constraints: false,
});

Billing.belongsTo(DIDNumber, {
    foreignKey: "did_uuid",
    as: "did_detail",
    constraints: false,
});

Billing.belongsTo(Plan, { foreignKey: "plan_uuid", as: "plan" });

Company.hasMany(Billing, {
    foreignKey: "company_uuid",
    sourceKey: "uuid",
    as: "last_billing",
    constraints: false
});

Billing.belongsTo(Company, {
    foreignKey: 'company_uuid',
    targetKey: 'uuid',
    as: 'company',
});

Billing.hasOne(PaymentDispute, {
    foreignKey: "billing_uuid",
    sourceKey: "uuid",
    as: "payment_dispute",
    constraints: false,
});

export default Billing;
