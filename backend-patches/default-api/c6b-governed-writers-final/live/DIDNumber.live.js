"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const uuid_1 = require("uuid");
const inputSecurity_1 = require("../utils/inputSecurity");
class DIDNumber extends sequelize_1.Model {
}
DIDNumber.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        unique: true,
        allowNull: true,
        primaryKey: true,
        defaultValue: uuid_1.v4,
    },
    company_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
    },
    site_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    user_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    did_order_id: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    did_id: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    package_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    identity_id: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    identity_address_id: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    created_by: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
    },
    did_number: {
        type: sequelize_1.DataTypes.STRING(15),
        allowNull: false,
    },
    did_country: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: false,
    },
    did_city: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: true,
    },
    did_state: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: true,
    },
    did_name: {
        type: sequelize_1.DataTypes.STRING(30),
        allowNull: true,
        validate: {
            noHtmlMarkup(value) {
                if ((0, inputSecurity_1.hasHtmlMarkup)(value)) {
                    throw new Error("DID name cannot contain HTML markup.");
                }
            },
        },
    },
    buy_date: {
        type: sequelize_1.DataTypes.DATEONLY,
        allowNull: true,
    },
    renewal_date: {
        type: sequelize_1.DataTypes.DATEONLY,
        allowNull: true,
    },
    monthly_cost: {
        type: sequelize_1.DataTypes.DECIMAL(10, 3),
        allowNull: false,
        defaultValue: 0.0,
    },
    setup_cost: {
        type: sequelize_1.DataTypes.DECIMAL(10, 3),
        allowNull: false,
        defaultValue: 0.0,
    },
    type: {
        type: sequelize_1.DataTypes.ENUM("F", "P", "A"),
        allowNull: false,
        defaultValue: "F",
        comment: "F=>FREE, P=>PAID, A=>ASSIGNED",
    },
    did_type: {
        type: sequelize_1.DataTypes.ENUM("N", "L", "T", "M"),
        allowNull: false,
        defaultValue: "L",
        comment: "N=>NATIONAL, L=>LOCAL, T=>TOLLFREE, M=>MOBILE",
    },
    is_fax_enabled: {
        type: sequelize_1.DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
    },
    forward_call_actions: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
    },
    outgoing_call_recording: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true
    },
    settings: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
    },
    created_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
    features: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
    },
    verification_status: {
        type: sequelize_1.DataTypes.ENUM,
        values: ["awaiting", "pending", "rejected", "approved"],
        defaultValue: "awaiting",
    },
    status: {
        type: sequelize_1.DataTypes.ENUM,
        values: ["A", "D"],
        defaultValue: "A",
    },
    did_status_response: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
    },
    updated_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
    deleted_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: true,
    },
    /*MCM_NUMBER_OWNER_V1*/owner_type: {
        type: sequelize_1.DataTypes.STRING(16),
        allowNull: true,
    },
    owner_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
}, {
    sequelize: database_1.sequelize,
    modelName: "DIDNumber",
    tableName: "did_numbers",
    timestamps: true,
    paranoid: true,
    underscored: true,
});
const __mcmOwnerByRoute = { EXTENSION: "person", DEPARTMENT: "group", QUEUE: "queue", IVR: "menu", AI: "ai", PHONE: "outside", VOICEMAIL: "voicemail" };
const __mcmParse = (raw) => { if (!raw) return null; if (typeof raw === "object") return raw; try { return JSON.parse(String(raw)); } catch (e) { return null; } };
const __mcmOwnerFromRouting = (fca, user_uuid) => {
    const person = String(user_uuid == null ? "" : user_uuid).trim();
    if (person) return { owner_type: "person", owner_uuid: person };
    const parsed = __mcmParse(fca);
    const hours = parsed && parsed.call_handling ? parsed.call_handling.business_hours : null;
    const type = String((hours && hours.type) || "").trim().toUpperCase();
    /*MCM_NUMBERS_LANE_ROOM*/if (type === "EXTENSION" && String((hours && hours.target) || "").trim().toLowerCase() === "room") {
        const device = String((hours && hours.device_uuid) || "").trim();
        return { owner_type: "room", owner_uuid: device || null };
    }
    const owner_type = __mcmOwnerByRoute[type] || "none";
    if (owner_type === "none") return { owner_type, owner_uuid: null };
    const value = String((hours && hours.value) || "").trim();
    return { owner_type, owner_uuid: value || null };
};
const __mcmOwnerForUpdate = (values) => {
    if (!values || typeof values !== "object") return null;
    const hasRouting = Object.prototype.hasOwnProperty.call(values, "forward_call_actions");
    const hasPerson = Object.prototype.hasOwnProperty.call(values, "user_uuid");
    if (!hasRouting && !hasPerson) return null;
    if (hasPerson && String(values.user_uuid == null ? "" : values.user_uuid).trim()) return { owner_type: "person", owner_uuid: String(values.user_uuid).trim() };
    if (hasRouting) return __mcmOwnerFromRouting(values.forward_call_actions, null);
    return { owner_type: "none", owner_uuid: null };
};
let __mcmOwnerColumnsReady = null;
const __mcmEnsureOwnerColumns = () => {
    if (!__mcmOwnerColumnsReady) {
        __mcmOwnerColumnsReady = (async () => {
            const [rows] = await database_1.sequelize.query("SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'did_numbers' AND COLUMN_NAME = 'owner_type'");
            const first = Array.isArray(rows) ? rows[0] : rows;
            if (Number(first && first.n) > 0) return;
            await database_1.sequelize.query("ALTER TABLE `did_numbers` ADD COLUMN `owner_type` VARCHAR(16) NULL, ADD COLUMN `owner_uuid` VARCHAR(36) NULL");
        })().catch((error) => { __mcmOwnerColumnsReady = null; throw error; });
    }
    return __mcmOwnerColumnsReady;
};
DIDNumber.addHook("beforeBulkUpdate", async (options) => {
    const owner = __mcmOwnerForUpdate(options.attributes || {});
    if (!owner) return;
    await __mcmEnsureOwnerColumns();
    options.attributes = Object.assign({}, options.attributes || {}, owner);
    if (Array.isArray(options.fields)) { for (const f of ["owner_type", "owner_uuid"]) if (!options.fields.includes(f)) options.fields.push(f); }
});
DIDNumber.addHook("beforeSave", async (instance) => {
    await __mcmEnsureOwnerColumns();
    const owner = __mcmOwnerFromRouting(instance.forward_call_actions, instance.user_uuid);
    instance.owner_type = owner.owner_type; instance.owner_uuid = owner.owner_uuid;
});
DIDNumber.addHook("beforeBulkCreate", async (instances) => {
    await __mcmEnsureOwnerColumns();
    for (const instance of instances) { const owner = __mcmOwnerFromRouting(instance.forward_call_actions, instance.user_uuid); instance.owner_type = owner.owner_type; instance.owner_uuid = owner.owner_uuid; }
});
exports.__mcmOwnerFromRouting = __mcmOwnerFromRouting;
exports.__mcmOwnerForUpdate = __mcmOwnerForUpdate;
exports.default = DIDNumber;
