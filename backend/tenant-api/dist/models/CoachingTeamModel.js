"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.initCoachingTeamModel = exports.CoachingTeam = void 0;
const sequelize_1 = require("sequelize");
class CoachingTeam extends sequelize_1.Model {
}
exports.CoachingTeam = CoachingTeam;
const initCoachingTeamModel = (sequelizeInstance) => {
    CoachingTeam.init({
        id: { type: sequelize_1.DataTypes.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true },
        uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: false, unique: true },
        name: { type: sequelize_1.DataTypes.STRING(100), allowNull: false },
        description: { type: sequelize_1.DataTypes.STRING(500), allowNull: true },
        coaches: { type: sequelize_1.DataTypes.JSON, allowNull: false },
        trainees: { type: sequelize_1.DataTypes.JSON, allowNull: false },
        record_calls: {
            type: sequelize_1.DataTypes.ENUM("off", "all", "inbound", "outbound"),
            allowNull: false,
            defaultValue: "off",
        },
        // "Also record the trainees' screens": the browser captures the
        // trainee's screen on every call it records the audio of.
        record_screen: { type: sequelize_1.DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        created_by: { type: sequelize_1.DataTypes.STRING(36), allowNull: true },
        updated_by: { type: sequelize_1.DataTypes.STRING(36), allowNull: true },
    }, {
        sequelize: sequelizeInstance,
        tableName: "coaching_teams",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
        indexes: [{ fields: ["name"] }],
    });
    return CoachingTeam;
};
exports.initCoachingTeamModel = initCoachingTeamModel;
//# sourceMappingURL=CoachingTeamModel.js.map