"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ensureOwnerColumns = void 0;
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const uuid_1 = require("uuid");
const inputSecurity_1 = require("../utils/inputSecurity");
const numberOwner_1 = require("../lib/numberOwner");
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
    /* Who the number belongs to, as columns (audit row 1.11). Written by the
       hooks from forward_call_actions / user_uuid on every save. */
    owner_type: {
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
/* The owner columns arrived after the table (14 Sep 2026). Added on first use
   when missing, like sip_devices.supplied_by, so a box that never runs
   migrations still works. */
let ownerColumnsReady = null;
const ensureOwnerColumns = () => {
    if (!ownerColumnsReady) {
        ownerColumnsReady = (() => __awaiter(void 0, void 0, void 0, function* () {
            const [rows] = yield database_1.sequelize.query("SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'did_numbers' AND COLUMN_NAME = 'owner_type'");
            const first = Array.isArray(rows) ? rows[0] : rows;
            if (Number(first && first.n) > 0)
                return;
            yield database_1.sequelize.query("ALTER TABLE `did_numbers` ADD COLUMN `owner_type` VARCHAR(16) NULL, ADD COLUMN `owner_uuid` VARCHAR(36) NULL");
        }))().catch((error) => {
            ownerColumnsReady = null;
            throw error;
        });
    }
    return ownerColumnsReady;
};
exports.ensureOwnerColumns = ensureOwnerColumns;
/* Every write path keeps the columns in step with the routing blob. A bulk
   update sees only the values it carries (see ownerForUpdate); an instance
   save sees the whole row. */
DIDNumber.addHook("beforeBulkUpdate", (options) => __awaiter(void 0, void 0, void 0, function* () {
    const owner = (0, numberOwner_1.ownerForUpdate)(options.attributes || {});
    if (!owner)
        return;
    yield (0, exports.ensureOwnerColumns)();
    options.attributes = Object.assign(Object.assign({}, (options.attributes || {})), owner);
    if (Array.isArray(options.fields)) {
        for (const f of ["owner_type", "owner_uuid"])
            if (!options.fields.includes(f))
                options.fields.push(f);
    }
}));
DIDNumber.addHook("beforeSave", (instance) => __awaiter(void 0, void 0, void 0, function* () {
    yield (0, exports.ensureOwnerColumns)();
    const owner = (0, numberOwner_1.ownerFromRouting)(instance.forward_call_actions, instance.user_uuid);
    instance.owner_type = owner.owner_type;
    instance.owner_uuid = owner.owner_uuid;
}));
DIDNumber.addHook("beforeBulkCreate", (instances) => __awaiter(void 0, void 0, void 0, function* () {
    yield (0, exports.ensureOwnerColumns)();
    for (const instance of instances) {
        const owner = (0, numberOwner_1.ownerFromRouting)(instance.forward_call_actions, instance.user_uuid);
        instance.owner_type = owner.owner_type;
        instance.owner_uuid = owner.owner_uuid;
    }
}));
/*MCM_NUMBERS_ROUND3_V1*/
/* A NUMBER THAT IS ON AN ACCOUNT IS NOT ON SALE. Before a number row is
   written - by any of the purchase paths, one row or several - the number's
   row in the platform's own stock (did_inventory), if it has one, is taken for
   the row's company again, in the same transaction, and read back: a number
   the stock says is sold to ANOTHER company is not written, and the order's
   line fails as "That number has just been taken." A number bought at the
   carrier has no stock row, and this changes nothing for it. */
DIDNumber.addHook("beforeCreate", "stockRowIsTheirs", (instance, options) => require("../helpers/numbersRound3Store").holdStockRow(instance, options));
DIDNumber.addHook("beforeBulkCreate", "stockRowsAreTheirs", (instances, options) => __awaiter(void 0, void 0, void 0, function* () {
    for (const instance of instances) {
        yield require("../helpers/numbersRound3Store").holdStockRow(instance, options);
    }
}));
exports.default = DIDNumber;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
