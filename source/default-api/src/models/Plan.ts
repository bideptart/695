import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import { IPlan, PlanCreationAttributes, FeatureFlags, ICountryDetail } from "../interfaces/IPlan";
import { v4 } from "uuid";
import RequestPlan from "./RequestPlan";
import path from "path";
import fs from 'fs';
import RoleFeature from "./RoleFeature";
import { json } from "sequelize";
class Plan extends Model<IPlan, PlanCreationAttributes> implements IPlan {
    public id!: number;
    public uuid!: string;
    public plan_name!: string | null;
    public description!: string | null;
    public is_default!: 0 | 1;
    public is_trial!: 0 | 1 | null;
    public trial_period!: number | null;
    public number_of_agents!: number | null;
    public free_storage!: number;
    public per_gb_price!: number;
    public tollfree_rates!: number | 0;
    public did_count!: number | null;
    public tollfree_did_count!: number;
    public inbound_ratecard_uuid!: string | null;
    public outbound_ratecard_uuid!: string | null;
    public sms_rate_card_uuid!: string | null;
    public mms_rate_card_uuid!: string | null;
    public fax_rate_card_uuid!: string | null;
    public call_countries!: Array<ICountryDetail> | [];
    public sms_countries!: Array<ICountryDetail> | [];
    public did_countries!: Array<ICountryDetail> | [];
    public did_number_type!: Array<"Local" | "Mobile" | "Toll Free">;
    public credits!: number;
    public cost!: string | null;
    public free_calls!: number;
    public free_sms!: number;
    public licenses!: number | null;
    public ai_message_rate!: number;
    public ai_call_rate!: number;
    public ai_message_free_reply!: number | null;
    public ai_call_free_minutes!: number | null;
    public free_outbound_mms!: number
    public fax_countries!: Array<string> | null;
    public free_outbound_fax!: number
    public features!: FeatureFlags;
    public custom_plan!: "Yes" | "No";
    public show_on_pricing!: 0 | 1;
    public sort_order!: number;
    public is_popular!: 0 | 1;
    public trial_requires_card!: "Y" | "N";
    public pricing_bullets!: string[] | null;
    public product_line!: "BUSINESS" | "SUPPORT" | "SELL" | "AI";
    public tier!: string | null;
    public tier_rank!: number;
    public billing_model!: "PER_SEAT" | "POOL" | "QUOTE";
    public pool_size!: number | null;
    public min_seats!: number;
    public status!: 'A' | 'D'; // 'A' = Active, 'D' = Deleted
    public created_at!: Date;
    public updated_at!: Date;
    public deleted_at!: Date | null;
}

Plan.init(
    {
        id: {
            type: DataTypes.INTEGER.UNSIGNED,
            autoIncrement: true,
        },
        uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
            defaultValue: v4,
            primaryKey: true,
        },
        plan_name: {
            type: DataTypes.STRING(50),
            allowNull: true,
        },
        description: {
            type: DataTypes.TEXT,
            allowNull: true,
        },
        is_default: {
            type: DataTypes.TINYINT, // or DataTypes.BOOLEAN (if supported by your DB)
            allowNull: false,
            defaultValue: 0,
        },
        is_trial: {
            type: DataTypes.TINYINT,
            allowNull: true,
            defaultValue: 0,
            comment: "1 - Trial | 0 - Normal Plan",
        },
        trial_period: {
            type: DataTypes.INTEGER,
            allowNull: true,
        },
        number_of_agents: {
            type: DataTypes.INTEGER,
            allowNull: true,
            defaultValue: 0,
        },
        free_storage: {
            type: DataTypes.INTEGER,
            allowNull: true,
            comment: "Free storage in GB",
            defaultValue: 0,
        },
        per_gb_price: {
            type: DataTypes.DECIMAL(10, 2),
            allowNull: true,
            defaultValue: 0,
        },
        tollfree_rates: {
            type: DataTypes.DECIMAL(10, 4),
            allowNull: false,
            defaultValue: 0,
        },
        did_count: {
            type: DataTypes.INTEGER,
            allowNull: true,
            defaultValue: 0
        },
        tollfree_did_count: {
            type: DataTypes.INTEGER.UNSIGNED,
            allowNull: false,
            defaultValue: 0,
        },
        inbound_ratecard_uuid: {
            type: DataTypes.STRING(36),
            // allowNull: false,
            allowNull: true,
        },
        outbound_ratecard_uuid: {
            type: DataTypes.STRING(36),
            allowNull: false,
        },
        sms_rate_card_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
            defaultValue: null,
        },
        mms_rate_card_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
            defaultValue: null,
        },
        fax_rate_card_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
            defaultValue: null,
        },
        call_countries: {
            type: DataTypes.JSON,
            allowNull: false,
            defaultValue: [],
            get() {
                const value = this.getDataValue('call_countries');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            }
        },
        sms_countries: {
            type: DataTypes.JSON,
            allowNull: false,
            defaultValue: [],
            get() {
                const value = this.getDataValue('sms_countries');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            }
        },
        did_countries: {
            type: DataTypes.JSON,
            allowNull: false,
            defaultValue: [],
            get() {
                const value = this.getDataValue('did_countries');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            }
        },
        did_number_type: {
            type: DataTypes.JSON,
            /* The column is nullable and the Basic plan holds NULL; declaring it
               NOT NULL here made that row impossible to save from the admin UI. */
            allowNull: true,
            defaultValue: [],
            get() {
                const value = this.getDataValue('did_number_type');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            }
        },
        credits: {
            type: DataTypes.DECIMAL(10, 4),
            allowNull: false,
            defaultValue: 0.0000,
        },
        cost: {
            type: DataTypes.TEXT,
            allowNull: true,
            get() {
                const value = this.getDataValue('cost');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            },
            set(value: any) {
                this.setDataValue('cost', JSON.stringify(value));
            },
        },
        free_calls: {
            type: DataTypes.INTEGER,
            allowNull: true,
        },
        free_sms: {
            type: DataTypes.INTEGER,
            allowNull: true,
        },
        licenses: {
            type: DataTypes.NUMBER,
            /* Nullable in the database: a plan with no seat ceiling. */
            allowNull: true,
        },
        ai_message_rate: {
            type: DataTypes.DECIMAL(10, 3),
            allowNull: false,
            defaultValue: 0.00,
            comment: "Per message reply rate",
        },
        ai_call_rate: {
            type: DataTypes.DECIMAL(10, 3),
            allowNull: false,
            defaultValue: 0.00,
            comment: "Per minute rate",
        },
        ai_message_free_reply: {
            type: DataTypes.INTEGER,
            allowNull: true,
            defaultValue: 0,
        },
        ai_call_free_minutes: {
            type: DataTypes.INTEGER,
            allowNull: true,
            defaultValue: 0,
        },
        free_outbound_mms: {
            type: DataTypes.INTEGER,
            allowNull: true,
            defaultValue: 0,
        },

        fax_countries: {
            type: DataTypes.JSON,
            allowNull: true,
            defaultValue: [],
        },

        free_outbound_fax: {
            type: DataTypes.INTEGER,
            allowNull: true,
            defaultValue: 0,
        },
        features: {
            type: DataTypes.JSON,
            /* Nullable in the database; the default still applies on create. */
            allowNull: true,
            defaultValue: {},
            get() {
                const value = this.getDataValue('features');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            }
        },
        custom_plan: {
            type: DataTypes.ENUM("Yes", "No"),
            allowNull: true,
        },
        /* Pricing-page controls (migration 20260912060000). */
        show_on_pricing: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
        sort_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        is_popular: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
        trial_requires_card: { type: DataTypes.ENUM("Y", "N"), allowNull: false, defaultValue: "Y" },
        pricing_bullets: { type: DataTypes.JSON, allowNull: true },
        /* Product lines (migration 20260915103000). */
        product_line: { type: DataTypes.ENUM("BUSINESS", "SUPPORT", "SELL", "AI"), allowNull: false, defaultValue: "BUSINESS" },
        tier: { type: DataTypes.STRING(40), allowNull: true },
        tier_rank: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        billing_model: { type: DataTypes.ENUM("PER_SEAT", "POOL", "QUOTE"), allowNull: false, defaultValue: "PER_SEAT" },
        pool_size: { type: DataTypes.INTEGER, allowNull: true },
        min_seats: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
        status: {
            type: DataTypes.ENUM("A", "D"),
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
        created_at: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
        updated_at: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
        deleted_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
        sequelize,
        modelName: "Plan",
        tableName: "plans",
        timestamps: true,
        paranoid: true,
        underscored: true,
    }
);

Plan.hasMany(RoleFeature, {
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


const getFilePath = (): string => {
    const dirPath = path.join(__dirname, '../../documents');
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
    }
    return path.join(dirPath, 'plans.json');
}

// Helper to load current file data
const loadPlansFromFile = (): any[] => {
    const filePath = getFilePath();
    if (!fs.existsSync(filePath)) {
        return [];
    }
    const data = fs.readFileSync(filePath, 'utf-8');
    try {
        return JSON.parse(data) || [];
    } catch {
        return [];
    }
};

// Helper to write updated data to file
const writePlansToFile = (plans: any[]) => {
    const filePath = getFilePath();
    fs.writeFileSync(filePath, JSON.stringify(plans, null, 2), 'utf-8');
};

Plan.afterCreate(async (plan, options) => {
    const plans = loadPlansFromFile();
    plans.push(plan.toJSON());
    writePlansToFile(plans);
});

Plan.afterUpdate(async (plan, options) => {
    const plans = loadPlansFromFile();
    const updatedPlans = plans.map(p => (p.uuid === plan.uuid ? plan.toJSON() : p));
    writePlansToFile(updatedPlans);
});

Plan.afterDestroy(async (plan, options) => {
    const plans = loadPlansFromFile();
    const filtered = plans.filter(p => p.uuid !== plan.uuid);
    writePlansToFile(filtered);
});

//sequelize.sync({ alter: true })

export default Plan;


