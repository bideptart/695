import { Schema } from "mongoose";
import {
    IContactNew,
    IContactNewAddress,
    IContactNewContact,
    IContactNewMeta,
    IContactNewName,
    IContactNewProfile,
    IContactNewSocial,
    IContactNewSystem,
} from "../request/tenant/IContact";

const contactNameSchema = new Schema<IContactNewName>(
    {
        first: {
            type: String,
            default: null,
        },
        middle: {
            type: String,
            default: null,
        },
        last: {
            type: String,
            default: null,
        },
    },
    {
        _id: false,
    }
);

const contactDetailsSchema = new Schema<IContactNewContact>(
    {
        email: {
            type: String,
            default: null,
        },
        phone: {
            type: String,
            default: null,
        },
        /* Extra numbers, like a phone's address book: mobile, work, home.
           `phone` stays the primary one every existing screen reads. */
        phones: {
            type: [
                new Schema(
                    {
                        label: { type: String, default: "other" },
                        number: { type: String, required: true },
                    },
                    { _id: false }
                ),
            ],
            default: () => [],
        },
    },
    {
        _id: false,
    }
);

const contactProfileSchema = new Schema<IContactNewProfile>(
    {
        gender: {
            type: String,
            default: null,
        },
        dob: {
            type: Date,
            default: null,
        },
        title: {
            type: String,
            default: null,
        },
        company: {
            type: String,
            default: null,
        },
        webpage: String,
        contactPic: String
    },
    {
        _id: false,
    }
);

const contactAddressSchema = new Schema<IContactNewAddress>(
    {
        street: {
            type: String,
            default: null,
        },
        city: {
            type: String,
            default: null,
        },
        state: {
            type: String,
            default: null,
        },
        zipcode: {
            type: String,
            default: null,
        },
        country: {
            type: Object,
            default: {},
        },
    },
    {
        _id: false,
    }
);

const contactSocialSchema = new Schema<IContactNewSocial>(
    {
        twitter: {
            type: String,
            default: null,
        },
        facebook: {
            type: String,
            default: null,
        },
        linkedin: {
            type: String,
            default: null,
        },
    },
    {
        _id: false,
    }
);

const contactSystemSchema = new Schema<IContactNewSystem>(
    {
        domain: {
            type: String,
            default: null,
        },
        extension: {
            type: String,
            default: null,
        },
    },
    {
        _id: false,
    }
);

const contactMetaSchema = new Schema<IContactNewMeta>(
    {
        createdBy: {
            type: String,
            default: null,
        },
        updatedBy: {
            type: [String],
            default: [],
        },
        createdByName: {
            type: String,
            default: null
        }
    },
    {
        _id: false,
    }
);

export const contactSchema: Schema<IContactNew> = new Schema(
    {
        companyId: {
            type: String,
        },
        siteId: {
            type: String,
            default: null,
        },
        name: {
            type: contactNameSchema,
            default: () => ({}),
        },
        contact: {
            type: contactDetailsSchema,
            default: () => ({}),
        },
        profile: {
            type: contactProfileSchema,
            default: () => ({}),
        },
        address: {
            type: contactAddressSchema,
            default: () => ({}),
        },
        social: {
            type: contactSocialSchema,
            default: () => ({}),
        },
        system: {
            type: contactSystemSchema,
            default: () => ({}),
        },
        meta: {
            type: contactMetaSchema,
            default: () => ({}),
        },
        groupMeta: {
            type: [Schema.Types.ObjectId],
            default: null
        },
        is_vip: {
            type: Boolean,
            default: false,
        },
        is_blocked: {
            type: Boolean,
            default: false,
        },
        is_dnc: {
            type: Boolean,
            default: false,
        },
        /* Permission to be called: who said yes, when, and where it was
           recorded (web form, signed paper, call recording...). Campaigns
           can be set to dial only contacts with status GIVEN. */
        consent: {
            status: { type: String, enum: ["GIVEN", "REFUSED", "UNKNOWN"], default: "UNKNOWN" },
            date: { type: Date, default: null },
            source: { type: String, default: null },
        },
        is_deleted_on_crm: {
            type: Boolean,
            default: false,
        },
        tag: {
            type: String,
            enum: ["STANDARD", "VIP", "BLOCK", "DNC"],
            default: "STANDARD",
        },
        crm: {
            type: [Schema.Types.Mixed],
            default: [],
        } as any,
        crmMeta: {
            type: Schema.Types.Mixed,
            default: () => ({}),
        } as any,
        mode: {
            type: String
        },
        modeUuid: {
            type: String
        },
        agencyId: {
            type: String
        },
        client_uuid: {
            type: String,
            default: null
        },
        type: {
            type: String,
            enum: ['LEAD', 'CONTACT'],
            default: "CONTACT"
        },

    },
    {
        timestamps: true,
    }
);

contactSchema.index({ companyId: 1 });
contactSchema.index({ companyId: 1, type: 1, createdAt: -1 });
contactSchema.index({ siteId: 1 });
contactSchema.index({ companyId: 1, groupMeta: 1, createdAt: -1 });
contactSchema.index({ "contact.phone": 1 });
contactSchema.index({ "contact.email": 1 });
