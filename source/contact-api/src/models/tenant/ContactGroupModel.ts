import { Connection, Model, Schema } from "mongoose";
import { IContactGroup, IContactGroupSeedContext } from "../request/tenant/IContactGroup";

const CONTACT_GROUP_MODEL_NAME = "contact_group";
const seededContactGroups = new Set<string>();
const ensuredContactGroupIndexes = new Set<string>();
const CONTACT_GROUP_TYPED_UNIQUE_INDEX = "companyId_1_slug_1_type_1";

const buildSlug = (value: string): string =>
    value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");

const defaultContactGroups: Array<
    Pick<
        IContactGroup,
        | "groupName"
        | "slug"
        | "description"
        | "generatedBy"
        | "groupMode"
        | "isDefault"
        | "isActive"
        | "sortOrder"
        | "contactIds"
        | "contactCount"
        | "filterCriteria"
    >
> = [
        {
            groupName: "DEFAULT",
            slug: "default",
            description: "System default.",
            generatedBy: "SYSTEM",
            groupMode: "SMART",
            isDefault: true,
            isActive: true,
            sortOrder: 1,
            contactIds: [],
            contactCount: 0,
            filterCriteria: {},
        },
        {
            groupName: "HUBSPOT",
            slug: "hubspot",
            description: "Contacts synced from HubSpot CRM.",
            generatedBy: "SYSTEM",
            groupMode: "SMART",
            isDefault: false,
            isActive: true,
            sortOrder: 2,
            contactIds: [],
            contactCount: 0,
            filterCriteria: {
                source: "HUBSPOT",
            },
        },
        {
            groupName: "MONDAY",
            slug: "monday",
            description: "Contacts synced from Monday CRM.",
            generatedBy: "SYSTEM",
            groupMode: "SMART",
            isDefault: false,
            isActive: true,
            sortOrder: 2,
            contactIds: [],
            contactCount: 0,
            filterCriteria: {
                source: "MONDAY",
            },
        },
        {
            groupName: "MS_TEAMS",
            slug: "ms_teams",
            description: "Contacts synced from Ms Teams CRM.",
            generatedBy: "SYSTEM",
            groupMode: "SMART",
            isDefault: false,
            isActive: true,
            sortOrder: 2,
            contactIds: [],
            contactCount: 0,
            filterCriteria: {
                source: "MS_TEAMS",
            },
        },
        {
            groupName: "ZOHO",
            slug: "zoho",
            description: "Contacts synced from Zoho CRM.",
            generatedBy: "SYSTEM",
            groupMode: "SMART",
            isDefault: false,
            isActive: true,
            sortOrder: 3,
            contactIds: [],
            contactCount: 0,
            filterCriteria: {
                source: "ZOHO",
            },
        },
        {
            groupName: "PIPEDRIVE",
            slug: "pipedrive",
            description: "Contacts synced from Pipedrive CRM.",
            generatedBy: "SYSTEM",
            groupMode: "SMART",
            isDefault: false,
            isActive: true,
            sortOrder: 4,
            contactIds: [],
            contactCount: 0,
            filterCriteria: {
                source: "PIPEDRIVE",
            },
        },
        {
            groupName: "SALESFORCE",
            slug: "salesforce",
            description: "Contacts synced from Salesforce CRM.",
            generatedBy: "SYSTEM",
            groupMode: "SMART",
            isDefault: false,
            isActive: true,
            sortOrder: 5,
            contactIds: [],
            contactCount: 0,
            filterCriteria: {
                source: "SALESFORCE",
            },
        },
        {
            groupName: "AI",
            slug: "ai",
            description: "Contacts generated or enriched by AI.",
            generatedBy: "SYSTEM",
            groupMode: "SMART",
            isDefault: false,
            isActive: true,
            sortOrder: 6,
            contactIds: [],
            contactCount: 0,
            filterCriteria: {
                source: "AI",
            },
        },
        {
            groupName: "GOOGLE",
            slug: "google",
            description: "Contacts synced from Google.",
            generatedBy: "SYSTEM",
            groupMode: "SMART",
            isDefault: false,
            isActive: true,
            sortOrder: 7,
            contactIds: [],
            contactCount: 0,
            filterCriteria: {
                source: "GOOGLE",
            },
        },
    ];

export const contactGroupSchema: Schema<IContactGroup> = new Schema(
    {
        groupName: {
            type: String,
            required: true,
            trim: true,
        },
        type: {
            type: String,
            enum: ['LEAD', 'CONTACT'],
            default: "CONTACT"
        },
        slug: {
            type: String,
            required: true,
            trim: true,
        },
        description: {
            type: String,
            default: null,
            trim: true,
        },
        companyId: {
            type: String,
            required: true,
        },
        siteId: {
            type: String,
            default: null,
        },
        createdBy: {
            type: String,
            default: null,
        },
        updatedBy: {
            type: [String],
            default: [],
        },
        generatedBy: {
            type: String,
            enum: ["SYSTEM", "COMPANY"],
            default: "COMPANY",
        },
        groupMode: {
            type: String,
            enum: ["STATIC", "SMART"],
            default: "STATIC",
        },
        isDefault: {
            type: Boolean,
            default: false,
        },
        isActive: {
            type: Boolean,
            default: true,
        },
        sortOrder: {
            type: Number,
            default: 0,
        },
        contactIds: {
            type: [Schema.Types.ObjectId],
            default: [],
        },
        leadIds: {
            type: [Schema.Types.ObjectId],
            default: [],
        },
        contactCount: {
            type: Number,
            default: 0,
        },
        client_uuid: {
            type: String,
            default: null,
        },
        filterCriteria: {
            type: Schema.Types.Mixed,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

contactGroupSchema.pre("validate", function (next) {
    if (this.groupName && !this.slug) {
        this.slug = buildSlug(this.groupName);
    }

    if (Array.isArray(this.contactIds)) {
        this.contactCount = this.contactIds.length;
    }

    next();
});

contactGroupSchema.pre("findOneAndUpdate", function (next) {
    const update = (this.getUpdate() || {}) as Record<string, any>;
    const updateSet = (update.$set ||= {});
    const groupName = update.groupName ?? updateSet.groupName;
    const contactIds = update.contactIds ?? updateSet.contactIds;

    if (typeof groupName === "string" && groupName.trim()) {
        updateSet.slug = buildSlug(groupName);
    }

    if (Array.isArray(contactIds)) {
        updateSet.contactCount = contactIds.length;
    }

    this.setUpdate(update);
    next();
});

contactGroupSchema.index(
    { companyId: 1, slug: 1, type: 1 },
    { unique: true, name: CONTACT_GROUP_TYPED_UNIQUE_INDEX }
);
contactGroupSchema.index({ companyId: 1, generatedBy: 1 });
contactGroupSchema.index({ companyId: 1, isDefault: 1 });
contactGroupSchema.index({ companyId: 1, isActive: 1 });

const getContactGroupModel = (conn: Connection): Model<IContactGroup> => {
    if (conn.models[CONTACT_GROUP_MODEL_NAME]) {
        return conn.models[CONTACT_GROUP_MODEL_NAME] as Model<IContactGroup>;
    }

    return conn.model<IContactGroup>(CONTACT_GROUP_MODEL_NAME, contactGroupSchema);
};

export const ensureContactGroupIndexes = (conn: Connection): void => {
    const cacheKey = `${conn.name}:${CONTACT_GROUP_MODEL_NAME}`;

    if (ensuredContactGroupIndexes.has(cacheKey)) {
        return;
    }

    ensuredContactGroupIndexes.add(cacheKey);

    void (async () => {
        try {
            const ContactGroupModel = getContactGroupModel(conn);
            const indexes = await ContactGroupModel.collection.indexes();
            const hasTypedUniqueIndex = indexes.some((index) => index.name === CONTACT_GROUP_TYPED_UNIQUE_INDEX);

            if (!hasTypedUniqueIndex) {
                await ContactGroupModel.collection.createIndex(
                    { companyId: 1, slug: 1, type: 1 },
                    {
                        unique: true,
                        name: CONTACT_GROUP_TYPED_UNIQUE_INDEX,
                    }
                );
            }
        } catch (error) {
            ensuredContactGroupIndexes.delete(cacheKey);
            console.error(`Failed to ensure contact_group indexes for DB ${conn.name}:`, error);
        }
    })();
};

const hasMongoWriteCode = (error: unknown, code: number): boolean => {
    const mongoError = error as { code?: number; writeErrors?: Array<{ code?: number }> };

    if (mongoError?.code === code) {
        return true;
    }

    return Array.isArray(mongoError?.writeErrors) &&
        mongoError.writeErrors.some((writeError) => writeError.code === code);
};

const isDuplicateSeedError = (error: unknown): boolean => hasMongoWriteCode(error, 11000);

const isQueryPlanKilledError = (error: unknown): boolean => hasMongoWriteCode(error, 175);

export const seedDefaultContactGroups = async (
    conn: Connection,
    seedContext: IContactGroupSeedContext
): Promise<void> => {
    if (!seedContext?.companyId) {
        return;
    }

    const cacheKey = `${conn.name}:${seedContext.companyId}`;
    if (seededContactGroups.has(cacheKey)) {
        return;
    }

    const ContactGroupModel = getContactGroupModel(conn);
    const operations = defaultContactGroups.map((group) => ({
        updateOne: {
            filter: {
                companyId: seedContext.companyId,
                slug: group.slug,
                $or: [
                    { type: "CONTACT" },
                    { type: { $exists: false } },
                ],
            },
            update: {
                $setOnInsert: {
                    ...group,
                    type: "CONTACT",
                    companyId: seedContext.companyId,
                    siteId: null,
                    createdBy: null,
                    updatedBy: [],
                },
            },
            upsert: true,
        },
    }));

    try {
        await ContactGroupModel.bulkWrite(operations, { ordered: false });
    } catch (error) {
        if (isQueryPlanKilledError(error)) {
            await ContactGroupModel.bulkWrite(operations, { ordered: false });
        } else if (!isDuplicateSeedError(error)) {
            throw error;
        }
    }

    seededContactGroups.add(cacheKey);
};



