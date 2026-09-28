import Joi from "joi";

export const BrandValidation = Joi.object().options({ abortEarly: false }).keys({
    companyName: Joi.string().empty().required().messages({
        "string.base": "Please enter Legal Company Name",
        "string.empty": "Please enter Legal Company Name",
        "any.required": "Please enter Legal Company Name",
    }),
    displayName: Joi.string().empty().required().messages({
        "string.base": "Please enter Brand Name or DBA",
        "string.empty": "Please enter Brand Name or DBA",
        "any.required": "Please enter Brand Name or DBA",
    }),
    entityType: Joi.string().empty().required().messages({
        "string.base": "Please select Entity Type",
        "string.empty": "Please select Entity Type",
        "any.required": "Please select Entity Type",
    }),
    ein: Joi.string().allow(null, ""),
    // ein: Joi.string().empty().required().messages({
    //     "string.base": "Please enter Tax Number/ID",
    //     "string.empty": "Please enter Tax Number/ID",
    //     "any.required": "Please enter Tax Number/ID",
    // }),

    einIssuingCountry: Joi.string().allow(null, ""),

    // einIssuingCountry: Joi.string().empty().required().messages({
    //     "string.base": "Please select Country",
    //     "string.empty": "Please select Country",
    //     "any.required": "Please select Country",
    // }),
    altBusinessIdType: Joi.string().allow(null, ""),
    altBusinessId: Joi.string().allow(null, ""),
    street: Joi.string().empty().required().messages({
        "string.base": "Please enter Address/Street",
        "string.empty": "Please enter Address/Street",
        "any.required": "Please enter Address/Street",
    }),
    city: Joi.string().empty().required().messages({
        "string.base": "Please enter City",
        "string.empty": "Please enter City",
        "any.required": "Please enter City",
    }),
    state: Joi.string().empty().required().messages({
        "string.base": "Please select State",
        "string.empty": "Please select State",
        "any.required": "Please select State",
    }),
    postalCode: Joi.string().empty().required().messages({
        "string.base": "Please enter ZIP Code",
        "string.empty": "Please enter ZIP Code",
        "any.required": "Please enter ZIP Code",
    }),
    country: Joi.string().allow(null, ""),
    // country: Joi.string().empty().required().messages({
    //     "string.base": "Please select Country",
    //     "string.empty": "Please select Country",
    //     "any.required": "Please select Country",
    // }),
    stockSymbol: Joi.string().allow(null, ""),
    // stockSymbol: Joi.string().empty().required().messages({
    //     "string.base": "Please enter Stock Symbol",
    //     "string.empty": "Please enter Stock Symbol",
    //     "any.required": "Please enter Stock Symbol",
    // }),
    stockExchange: Joi.string().allow(null, ""),
    // stockExchange: Joi.string().empty().required().messages({
    //     "string.base": "Please select Stock Exchange",
    //     "string.empty": "Please select Stock Exchange",
    //     "any.required": "Please select Stock Exchange",
    // }),
    vertical: Joi.string().allow(null, ""),
    // vertical: Joi.string().empty().required().messages({
    //     "string.base": "Please select Vertical Type",
    //     "string.empty": "Please select Vertical Type",
    //     "any.required": "Please select Vertical Type",
    // }),
    website: Joi.string().allow(null, ""),
    referenceId: Joi.string().allow(null, ""),
    firstName: Joi.string().allow(null, ""),
    lastName: Joi.string().allow(null, ""),
    mobilePhone: Joi.string().allow(null, ""),
    brandRelationship: Joi.string().allow(null, ""),
    // brandRelationship: Joi.string().empty().required().messages({
    //     "string.base": "Please select Brand Relationship",
    //     "string.empty": "Please select Brand Relationship",
    //     "any.required": "Please select Brand Relationship",
    // }),
    email: Joi.string().empty().required().messages({
        "string.base": "Please enter Support Email Address",
        "string.empty": "Please enter Support Email Address",
        "any.required": "Please enter Support Email Address",
    }),
    phone: Joi.string().empty().required().messages({
        "string.base": "Please enter Support Phone Number",
        "string.empty": "Please enter Support Phone Number",
        "any.required": "Please enter Support Phone Number",
    }),
    businessContactEmail: Joi.string().allow(null, ""),
    // businessContactEmail: Joi.string().empty().required().messages({
    //     "string.base": "Please enter Business Email Address",
    //     "string.empty": "Please enter Business Email Address",
    //     "any.required": "Please enter Business Email Address",
    // }),


});

export const CreateBrandCampaignValidation = Joi.object().options({ abortEarly: false }).keys({
    brandId: Joi.string().empty().required().messages({
        "string.base": "Please ype Brand Name",
        "string.empty": "Please ype Brand Name",
        "any.required": "Please ype Brand Name",
    }),
    usecase: Joi.string().empty().required().messages({
        "string.base": "Please select usecase",
        "string.empty": "Please select usecase",
        "any.required": "Please select usecase",
    }),
    //subUsecases: Joi.array().allow(null, ""),
    subUsecases: Joi.array().items(Joi.string()).default([]),

    resellerId: Joi.string().empty().required().messages({
        "string.base": "ResellerId is required",
        "string.empty": "ResellerId is required",
        "any.required": "ResellerId is required",
    }),
    description: Joi.string().empty().required().messages({
        "string.base": "Campaign Description is required.",
        "string.empty": "Campaign Description is required.",
        "any.required": "Campaign Description is required.",
    }),
    messageFlow: Joi.string().empty().required().messages({
        "string.base": "Please enter Call-to-Action / Message Flow",
        "string.empty": "Please enter Call-to-Action / Message Flow",
        "any.required": "Please enter Call-to-Action / Message Flow",
    }),
    amount: Joi.number().empty().required().messages({
        "string.base": "Amount is required",
        "string.empty": "Amount is required",
        "any.required": "Amount is required",
    }),
    sample1: Joi.string().allow(null, ""),
    mnoIds: Joi.array().items(Joi.number()).default([]),
    referenceId: Joi.string().allow(null).default(null),
    autoRenewal: Joi.boolean().default(true),
    cnp: Joi.string().allow(null).default(null),
    //     mbeddedLink: Joi.boolean().default(false),
    //   embeddedPhone: Joi.boolean().default(false),
    //   termsAndConditions: Joi.boolean().default(false),
    //   numberPool: Joi.boolean().default(false),
    //   ageGated: Joi.boolean().default(false),
    //   directLending: Joi.boolean().default(false),

    //   subscriberOptin: Joi.boolean().default(false),
    //   subscriberOptout: Joi.boolean().default(false),
    //   subscriberHelp: Joi.boolean().default(false),

    //   sample1: Joi.string().allow(null).default(null),

    //   helpMessage: Joi.string().allow(null).default(null),
    //   tag: Joi.array().items(Joi.string()).default([]),

    //   optinKeywords: Joi.string().allow(null).default(null),
    //   optoutKeywords: Joi.string().allow(null).default(null),
    //   helpKeywords: Joi.string().allow(null).default(null),

    //   optinMessage: Joi.string().allow(null).default(null),
    //   optoutMessage: Joi.string().allow(null).default(null),

    //   privacyPolicyLink: Joi.string().allow(null).default(null),
    //   termsAndConditionsLink: Joi.string().allow(null).default(null),

    //   embeddedLinkSample: Joi.string().allow(null).default(null),


});

export const AddBrandResellerValidation = Joi.object().options({ abortEarly: false }).keys({
    companyName: Joi.string().empty().required().messages({
        "string.base": "Please enter Company Name",
        "string.empty": "Please enter Company Name",
        "any.required": "Please enter Company Name",
    }),

    phone: Joi.string().empty().required().messages({
        "string.base": "Please enter phone",
        "string.empty": "Please enter phone",
        "any.required": "Please enter phone",
    }),


    email: Joi.string().empty().required().messages({
        "string.base": "Please enter email",
        "string.empty": "Please enter email",
        "any.required": "Please enter email",
    }),



});

export const BrandDeleteValidation = Joi.object().options({ abortEarly: false }).keys({
    brandId: Joi.string().empty().required().messages({
        "string.base": "BrandId is required",
        "string.empty": "BrandId is required",
        "any.required": "BrandId is required",
    })
});

export const CampaignBrandDeleteValidation = Joi.object().options({ abortEarly: false }).keys({
    campaignId: Joi.string().empty().required().messages({
        "string.base": "CampaignId is required",
        "string.empty": "CampaignId is required",
        "any.required": "CampaignId is required",
    })
});

export const ResellerBrandDeleteValidation = Joi.object().options({ abortEarly: false }).keys({
    resellerId: Joi.string().empty().required().messages({
        "string.base": "ResellerId is required",
        "string.empty": "ResellerId is required",
        "any.required": "ResellerId is required",
    })
});

export const setIdentifiedStatus = Joi.object().options({ abortEarly: false }).keys({
    cspId: Joi.string().empty().required().messages({
        "string.base": "cspId is required",
        "string.empty": "cspId is required",
        "any.required": "cspId is required",
    }),
    brandName: Joi.string().empty().required().messages({
        "string.base": "brandName is required",
        "string.empty": "brandName is required",
        "any.required": "brandName is required",
    }),
    brandReferenceId: Joi.string().allow(null, ""),
    brandId: Joi.string().empty().required().messages({
        "string.base": "brandId is required",
        "string.empty": "brandId is required",
        "any.required": "brandId is required",
    }),
    description: Joi.string().empty().required().messages({
        "string.base": "description is required",
        "string.empty": "description is required",
        "any.required": "description is required",
    }),
    mock: Joi.boolean(),
    brandIdentityStatus: Joi.string().empty().required().messages({
        "string.base": "brandIdentityStatus is required",
        "string.empty": "brandIdentityStatus is required",
        "any.required": "brandIdentityStatus is required",
    }),
    eventType: Joi.string().empty().required().messages({
        "string.base": "eventType is required",
        "string.empty": "eventType is required",
        "any.required": "eventType is required",
    }),
    cspName: Joi.string().empty().required().messages({
        "string.base": "cspName is required",
        "string.empty": "cspName is required",
        "any.required": "cspName is required",
    })
});

export const MnoCampaignBrandUsecaseValidation = Joi.object().options({ abortEarly: false }).keys({
    brandId: Joi.string().empty().required().messages({
        "string.base": "BrandId is required",
        "string.empty": "BrandId is required",
        "any.required": "BrandId is required",
    }),
    usecase: Joi.string().empty().required().messages({
        "string.base": "Usecase is required",
        "string.empty": "Usecase is required",
        "any.required": "Usecase is required",
    })
});





