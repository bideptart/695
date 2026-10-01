"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
/**
 * One row per wallet movement for a broadcast, and the thing that makes the
 * charge and the refund safe to retry.
 *
 * `reference` is the broadcast's own id, sent by inbox-api. The unique key on
 * (reference, direction) is what stops a timed-out retry taking the money twice
 * or paying it back twice - the helper checks for the row, but the constraint is
 * what holds when two requests arrive at the same moment.
 *
 * `balance_after` is kept so a disputed bill can be read back without replaying
 * every movement on the account.
 */
class BroadcastBillingEvent extends sequelize_1.Model {
}
BroadcastBillingEvent.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
    },
    company_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
    },
    reference: {
        type: sequelize_1.DataTypes.STRING(128),
        allowNull: false,
        comment: "The broadcast's own id, as inbox-api knows it.",
    },
    direction: {
        type: sequelize_1.DataTypes.ENUM("charge", "refund"),
        allowNull: false,
    },
    amount: {
        type: sequelize_1.DataTypes.DECIMAL(10, 4),
        allowNull: false,
        defaultValue: 0.0000,
    },
    balance_after: {
        type: sequelize_1.DataTypes.DECIMAL(12, 4),
        allowNull: false,
        defaultValue: 0.0000,
        comment: "The wallet balance once this movement was applied.",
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
    modelName: "BroadcastBillingEvent",
    tableName: "broadcast_billing_events",
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
    indexes: [
        {
            name: "broadcast_billing_events_reference_direction",
            unique: true,
            fields: ["reference", "direction"],
        },
        {
            fields: ["company_uuid", "created_at"],
        },
    ],
});
exports.default = BroadcastBillingEvent;
