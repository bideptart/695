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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const uuid_1 = require("uuid");
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const RoleFeature_1 = __importDefault(require("./RoleFeature"));
class Plan extends sequelize_1.Model {
}
Plan.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
        defaultValue: uuid_1.v4,
        primaryKey: true,
    },
    plan_name: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: true,
    },
    description: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
    },
    is_default: {
        type: sequelize_1.DataTypes.TINYINT, // or DataTypes.BOOLEAN (if supported by your DB)
        allowNull: false,
        defaultValue: 0,
    },
    is_trial: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: true,
        defaultValue: 0,
        comment: "1 - Trial | 0 - Normal Plan",
    },
    trial_period: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true,
    },
    number_of_agents: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true,
        defaultValue: 0,
    },
    free_storage: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true,
        comment: "Free storage in GB",
        defaultValue: 0,
    },
    per_gb_price: {
        type: sequelize_1.DataTypes.DECIMAL(10, 2),
        allowNull: true,
        defaultValue: 0,
    },
    tollfree_rates: {
        type: sequelize_1.DataTypes.DECIMAL(10, 4),
        allowNull: false,
        defaultValue: 0,
    },
    did_count: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true,
        defaultValue: 0
    },
    tollfree_did_count: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 0,
    },
    inbound_ratecard_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        // allowNull: false,
        allowNull: true,
    },
    outbound_ratecard_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
    },
    sms_rate_card_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
        defaultValue: null,
    },
    mms_rate_card_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
        defaultValue: null,
    },
    fax_rate_card_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
        defaultValue: null,
    },
    call_countries: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: false,
        defaultValue: [],
        get() {
            const value = this.getDataValue('call_countries');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        }
    },
    sms_countries: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: false,
        defaultValue: [],
        get() {
            const value = this.getDataValue('sms_countries');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        }
    },
    did_countries: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: false,
        defaultValue: [],
        get() {
            const value = this.getDataValue('did_countries');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        }
    },
    did_number_type: {
        type: sequelize_1.DataTypes.JSON,
        /* The column is nullable and the Basic plan holds NULL; declaring it
           NOT NULL here made that row impossible to save from the admin UI. */
        allowNull: true,
        defaultValue: [],
        get() {
            const value = this.getDataValue('did_number_type');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        }
    },
    credits: {
        type: sequelize_1.DataTypes.DECIMAL(10, 4),
        allowNull: false,
        defaultValue: 0.0000,
    },
    cost: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
        get() {
            const value = this.getDataValue('cost');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        },
        set(value) {
            this.setDataValue('cost', JSON.stringify(value));
        },
    },
    free_calls: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true,
    },
    free_sms: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true,
    },
    licenses: {
        type: sequelize_1.DataTypes.NUMBER,
        /* Nullable in the database: a plan with no seat ceiling. */
        allowNull: true,
    },
    ai_message_rate: {
        type: sequelize_1.DataTypes.DECIMAL(10, 3),
        allowNull: false,
        defaultValue: 0.00,
        comment: "Per message reply rate",
    },
    ai_call_rate: {
        type: sequelize_1.DataTypes.DECIMAL(10, 3),
        allowNull: false,
        defaultValue: 0.00,
        comment: "Per minute rate",
    },
    ai_message_free_reply: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true,
        defaultValue: 0,
    },
    ai_call_free_minutes: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true,
        defaultValue: 0,
    },
    free_outbound_mms: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true,
        defaultValue: 0,
    },
    fax_countries: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
        defaultValue: [],
    },
    free_outbound_fax: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true,
        defaultValue: 0,
    },
    features: {
        type: sequelize_1.DataTypes.JSON,
        /* Nullable in the database; the default still applies on create. */
        allowNull: true,
        defaultValue: {},
        get() {
            const value = this.getDataValue('features');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        }
    },
    custom_plan: {
        type: sequelize_1.DataTypes.ENUM("Yes", "No"),
        allowNull: true,
    },
    /* Pricing-page controls (migration 20260912060000). */
    show_on_pricing: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    sort_order: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    is_popular: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    trial_requires_card: { type: sequelize_1.DataTypes.ENUM("Y", "N"), allowNull: false, defaultValue: "Y" },
    pricing_bullets: { type: sequelize_1.DataTypes.JSON, allowNull: true },
    /* Product lines (migration 20260915103000). */
    // support-line-sales-led: CX is the Support ladder, sold beside Contact centre (SUPPORT)
    product_line: { type: sequelize_1.DataTypes.ENUM("BUSINESS", "SUPPORT", "SELL", "AI", "CX"), allowNull: false, defaultValue: "BUSINESS" },
    tier: { type: sequelize_1.DataTypes.STRING(40), allowNull: true },
    tier_rank: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    billing_model: { type: sequelize_1.DataTypes.ENUM("PER_SEAT", "POOL", "QUOTE"), allowNull: false, defaultValue: "PER_SEAT" },
    // support-line-sales-led: price shown, but sold through sales (Talk to sales, not Buy now)
    sales_led: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    pool_size: { type: sequelize_1.DataTypes.INTEGER, allowNull: true },
    min_seats: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    status: {
        type: sequelize_1.DataTypes.ENUM("A", "D"),
        allowNull: false,
        /* Every plan the admin UI creates now sends status explicitly
           (plan-status-active-default), but this default is the backstop
           for any other caller that does not: a plan is sellable the
           moment it exists, the way Stripe's Products and Chargebee's
           Plans both default to active and ask for an explicit action to
           archive one - never the reverse. A silent "D" default here is
           how a plan with "Show on the pricing page" checked still never
           appeared on it. */
        defaultValue: "A",
    },
    created_at: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updated_at: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    deleted_at: { type: sequelize_1.DataTypes.DATE, allowNull: true },
}, {
    sequelize: database_1.sequelize,
    modelName: "Plan",
    tableName: "plans",
    timestamps: true,
    paranoid: true,
    underscored: true,
});
Plan.hasMany(RoleFeature_1.default, {
    foreignKey: "plan_uuid",
    sourceKey: "uuid",
    as: "role_features",
});
// Plan.belongsTo(Company, { foreignKey: "plan_uuid" });
// Company.hasOne(Plan, {
//   foreignKey: "uuid",
//   sourceKey: "plan_uuid",
//   as: "plan",
// });
// Plan.belongsTo(RequestPlan, {
//   foreignKey: "uuid",
//   targetKey: "plan_uuid",
//   as: "plan_requests",
// });
//Plan.hasMany(Company, { foreignKey: 'plan_uuid', sourceKey: 'uuid', as: 'companies' });
const getFilePath = () => {
    const dirPath = path_1.default.join(__dirname, '../../documents');
    if (!fs_1.default.existsSync(dirPath)) {
        fs_1.default.mkdirSync(dirPath, { recursive: true });
    }
    return path_1.default.join(dirPath, 'plans.json');
};
// Helper to load current file data
const loadPlansFromFile = () => {
    const filePath = getFilePath();
    if (!fs_1.default.existsSync(filePath)) {
        return [];
    }
    const data = fs_1.default.readFileSync(filePath, 'utf-8');
    try {
        return JSON.parse(data) || [];
    }
    catch (_a) {
        return [];
    }
};
// Helper to write updated data to file
const writePlansToFile = (plans) => {
    const filePath = getFilePath();
    fs_1.default.writeFileSync(filePath, JSON.stringify(plans, null, 2), 'utf-8');
};
Plan.afterCreate((plan, options) => __awaiter(void 0, void 0, void 0, function* () {
    const plans = loadPlansFromFile();
    plans.push(plan.toJSON());
    writePlansToFile(plans);
}));
Plan.afterUpdate((plan, options) => __awaiter(void 0, void 0, void 0, function* () {
    const plans = loadPlansFromFile();
    const updatedPlans = plans.map(p => (p.uuid === plan.uuid ? plan.toJSON() : p));
    writePlansToFile(updatedPlans);
}));
Plan.afterDestroy((plan, options) => __awaiter(void 0, void 0, void 0, function* () {
    const plans = loadPlansFromFile();
    const filtered = plans.filter(p => p.uuid !== plan.uuid);
    writePlansToFile(filtered);
}));
//sequelize.sync({ alter: true })
exports.default = Plan;
