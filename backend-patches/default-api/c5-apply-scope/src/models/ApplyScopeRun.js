"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
/* What an "apply to everyone" run overwrote.                 RE-AUDIT R-6.
 *
 * "Everyone" is the one answer of the three that destroys something: it
 * overwrites a choice a person made deliberately. The audit entry recorded who
 * was changed and nothing about what they had held, because every `from` in it
 * was `null` by construction. After the run there was no way back.
 *
 * ONE ROW PER RUN. `snapshot` is the list of
 * `{ uuid, from, to }` — `from` being exactly what that person held before, and
 * `null` meaning they had never chosen. The undo endpoint restores only those
 * whose CURRENT value is still `to`; anyone who has chosen again since keeps
 * their new choice and is reported instead.
 *
 * WHY THIS AND NOT THE AUDIT LOG. The audit entry carries the same snapshot,
 * but it goes through `redactAuditValue`, whose SECRET_KEY pattern matches
 * `pin` — so a `voicemail_pin` run reads `[hidden]` there and cannot be undone
 * from it. This table is the store; the audit entry is the readable record.
 *
 * ADDITIVE ONLY. A new table. Nothing existing is altered, nothing is
 * backfilled, and the endpoint works without it — `undo` says honestly that it
 * cannot help yet rather than pretending. NOT RUN ANYWHERE.
 */
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const ApplyScopeRun = database_1.sequelize.define("ApplyScopeRun", {
    id: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    /* The browser's own id for the run, which is what `undo` is given. */
    run_id: { type: sequelize_1.DataTypes.STRING(64), allowNull: false, unique: true },
    company_uuid: { type: sequelize_1.DataTypes.STRING(64), allowNull: false },
    actor_uuid: { type: sequelize_1.DataTypes.STRING(64), allowNull: true },
    level: { type: sequelize_1.DataTypes.STRING(16), allowNull: false },
    office_uuid: { type: sequelize_1.DataTypes.STRING(64), allowNull: true },
    feature: { type: sequelize_1.DataTypes.STRING(64), allowNull: false },
    /* Stored beside the feature so an undo still works if the table's path for
       that feature ever moves. */
    settings_path: { type: sequelize_1.DataTypes.STRING(128), allowNull: false },
    scope: { type: sequelize_1.DataTypes.STRING(16), allowNull: false },
    snapshot: { type: sequelize_1.DataTypes.JSON, allowNull: false },
    /* Set when the run has been put back, so a second undo is a no-op rather
       than a second write. */
    undone_at: { type: sequelize_1.DataTypes.DATE, allowNull: true },
}, {
    tableName: "apply_scope_runs",
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
    indexes: [
        { fields: ["company_uuid"] },
        { fields: ["run_id"], unique: true },
    ],
});
exports.default = ApplyScopeRun;
