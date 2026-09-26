"use strict";
/* user_invites: one row per invite link sent to a new person.
 *
 * Only the sha256 of the token is stored (token_hash); the token itself lives
 * in the e-mail and nowhere else. A person can have several rows (each
 * "Resend" adds one); the newest un-accepted row is the live one.
 *
 * Main database, next to `users`. The table is created on first use by
 * UserInviteService.ensureTable (CREATE TABLE IF NOT EXISTS) and by the
 * migration 20260903150000-create-user-invites-table.js; the two definitions
 * must stay identical.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
class UserInvite extends sequelize_1.Model {
}
UserInvite.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    user_uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: false },
    company_uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: false },
    token_hash: { type: sequelize_1.DataTypes.CHAR(64), allowNull: false, unique: true },
    expires_at: { type: sequelize_1.DataTypes.DATE, allowNull: false },
    accepted_at: { type: sequelize_1.DataTypes.DATE, allowNull: true, defaultValue: null },
    created_by: { type: sequelize_1.DataTypes.STRING(36), allowNull: true },
    created_at: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
}, {
    sequelize: database_1.sequelize,
    modelName: "UserInvite",
    tableName: "user_invites",
    timestamps: false,
    indexes: [
        { fields: ["user_uuid", "created_at"] },
        { fields: ["company_uuid", "accepted_at"] },
    ],
});
exports.default = UserInvite;
