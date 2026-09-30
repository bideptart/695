"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const uuid_1 = require("uuid");
const Company_1 = __importDefault(require("./Company"));
const Plan_1 = __importDefault(require("./Plan"));
const DIDNumber_1 = __importDefault(require("./DIDNumber"));
const PaymentDispute_1 = __importDefault(require("./PaymentDispute"));
class Billing extends sequelize_1.Model {
}
// Initialize the model
Billing.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: false,
        allowNull: false,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
        primaryKey: true,
        defaultValue: uuid_1.v4,
    },
    bill_no: {
        type: sequelize_1.DataTypes.STRING(16),
        allowNull: true,
    },
    user_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    company_uuid: {
        type: new sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    plan_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
        defaultValue: "0",
    },
    did_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    type: {
        type: sequelize_1.DataTypes.ENUM('Account Refill', 'Monthly Charge', 'Balance Deduct', 'Credit Expire', 'Free Credit', 'Refund', 'DID Charges', 'DID Monthly Charges', 'TOPUP', 'Referral Amount', 'DID Renew', 'Plan Renew', 'Trial Plan', 'License Purchase', 'Plan Payment', 'Storage Payment', 'DID Purchase', 'Add-on Purchase'),
        allowNull: true,
    },
    mode: {
        type: sequelize_1.DataTypes.ENUM("Account Balance", "Credit Card", "Paypal", "Cash", "Voucher", "Wallet", "FreeDID", "Gift"),
        allowNull: true,
    },
    desc: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
    },
    amount: {
        type: sequelize_1.DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0.0,
    },
    total_amount: {
        type: sequelize_1.DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0.0,
    },
    total_license: {
        type: sequelize_1.DataTypes.NUMBER,
        allowNull: true,
        defaultValue: 1,
    },
    start_date: {
        type: sequelize_1.DataTypes.DATEONLY,
        allowNull: true,
    },
    renewal_date: {
        type: sequelize_1.DataTypes.DATEONLY,
        allowNull: true,
    },
    balance: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
    },
    ip_address: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: false,
        defaultValue: "0",
    },
    paid_date: {
        type: sequelize_1.DataTypes.DATEONLY,
        allowNull: true,
    },
    promo_applied: {
        type: sequelize_1.DataTypes.STRING(15),
        allowNull: true,
    },
    promo_discount: {
        type: sequelize_1.DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0.0,
    },
    refund_amount: {
        type: sequelize_1.DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0.0,
    },
    refund_date: {
        type: sequelize_1.DataTypes.DATEONLY,
        allowNull: true,
    },
    reason: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    last_four_digit: {
        type: sequelize_1.DataTypes.STRING(5),
        allowNull: true,
    },
    brand: {
        type: sequelize_1.DataTypes.STRING(15),
        allowNull: true,
    },
    charge_token: {
        type: sequelize_1.DataTypes.STRING(55),
        allowNull: true,
    },
    payment_method_id: {
        type: sequelize_1.DataTypes.STRING(55),
        allowNull: true,
    },
    response_text: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    card_id: {
        type: sequelize_1.DataTypes.STRING(300),
        allowNull: true,
    },
    status: {
        type: sequelize_1.DataTypes.ENUM("Completed", "Pending", "Processing", "Failed", "Cancel", "Refunded"),
        allowNull: false,
        defaultValue: "Pending",
    },
    purchase_detail: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
        get() {
            const value = this.getDataValue('purchase_detail');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        },
    },
    user_agent: {
        type: sequelize_1.DataTypes.STRING(200),
        allowNull: true,
    },
    tax_calculation_id: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    tax_amount: {
        type: sequelize_1.DataTypes.DECIMAL(10, 2),
        allowNull: true,
        defaultValue: 0.00,
        set(value) {
            if (value === null || value === undefined) {
                this.setDataValue('tax_amount', 0.00);
            }
            else {
                this.setDataValue('tax_amount', Number(parseFloat(value).toFixed(2)));
            }
        },
    },
    tax_percentage: {
        type: sequelize_1.DataTypes.DECIMAL(5, 2),
        allowNull: true,
        defaultValue: 0.00,
        set(value) {
            if (value === null || value === undefined) {
                this.setDataValue('tax_percentage', 0.00);
            }
            else {
                this.setDataValue('tax_percentage', Number(parseFloat(value).toFixed(2)));
            }
        },
    },
    tax_detail: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
    },
    created_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
    updated_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
}, {
    sequelize: database_1.sequelize,
    tableName: "billings",
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at"
});
// Billing.belongsTo(User, {
//     foreignKey: "user_uuid",
//     targetKey: 'uuid',
//     as: "user",
//     constraints: false,
// });
Billing.belongsTo(Company_1.default, {
    foreignKey: "company_uuid",
    as: "company_details",
    constraints: false,
});
Billing.belongsTo(DIDNumber_1.default, {
    foreignKey: "did_uuid",
    as: "did_detail",
    constraints: false,
});
Billing.belongsTo(Plan_1.default, { foreignKey: "plan_uuid", as: "plan" });
Company_1.default.hasMany(Billing, {
    foreignKey: "company_uuid",
    sourceKey: "uuid",
    as: "last_billing",
    constraints: false
});
Billing.belongsTo(Company_1.default, {
    foreignKey: 'company_uuid',
    targetKey: 'uuid',
    as: 'company',
});
Billing.hasOne(PaymentDispute_1.default, {
    foreignKey: "billing_uuid",
    sourceKey: "uuid",
    as: "payment_dispute",
    constraints: false,
});
exports.default = Billing;
