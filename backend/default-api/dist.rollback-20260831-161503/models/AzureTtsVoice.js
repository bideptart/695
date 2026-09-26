"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
class AzureTtsVoice extends sequelize_1.Model {
}
AzureTtsVoice.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
    },
    uuid: {
        type: sequelize_1.DataTypes.UUID,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.UUIDV4,
        unique: true,
    },
    name: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: false,
    },
    display_name: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: false,
    },
    local_name: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: false,
    },
    short_name: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: false,
        unique: true,
    },
    gender: {
        type: sequelize_1.DataTypes.STRING(32),
        allowNull: false,
    },
    locale: {
        type: sequelize_1.DataTypes.STRING(32),
        allowNull: false,
    },
    locale_name: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: false,
    },
    sample_rate_hertz: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
    },
    voice_type: {
        type: sequelize_1.DataTypes.STRING(64),
        allowNull: false,
    },
    status: {
        type: sequelize_1.DataTypes.STRING(64),
        allowNull: false,
    },
    voice_tag_model_series: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: false,
        defaultValue: [],
    },
    voice_tag_source: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: false,
        defaultValue: [],
    },
    enabled: {
        type: sequelize_1.DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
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
    tableName: "azure_tts_voices",
    modelName: "AzureTtsVoice",
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
});
exports.default = AzureTtsVoice;
