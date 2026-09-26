"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildGlobalSearchFilter = buildGlobalSearchFilter;
exports.globalSearchFilterBilling = globalSearchFilterBilling;
exports.globalSearchFilterDID = globalSearchFilterDID;
exports.globalSearchFilterDIDPackageCost = globalSearchFilterDIDPackageCost;
const sequelize_1 = require("sequelize");
function buildGlobalSearchFilter(search, fields, includeFields = []) {
    if (!search)
        return {};
    const type = String(search).toLowerCase() === 'local'
        ? 'L'
        : ['toll free', 'tollfree', 'toll'].includes(String(search).toLowerCase())
            ? 'T'
            : 'N';
    const mainConditions = fields.map(field => {
        if (field === 'did_type') {
            return { [field]: { [sequelize_1.Op.like]: `%${type}%` } };
        }
        return { [field]: { [sequelize_1.Op.like]: `%${search}%` } };
    });
    const includeConditions = includeFields.map(field => ({
        [`$${field}$`]: { [sequelize_1.Op.like]: `%${search}%` }
    }));
    return {
        [sequelize_1.Op.or]: [...mainConditions, ...includeConditions],
    };
}
function globalSearchFilterBilling(search, where) {
    where[sequelize_1.Op.or] = [
        sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn('CONCAT', sequelize_1.Sequelize.col('user.first_name'), ' ', sequelize_1.Sequelize.col('user.last_name')), { [sequelize_1.Op.like]: `%${search}%` }),
        {
            bill_no: {
                [sequelize_1.Op.like]: `%${search}%`
            }
        },
        sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn('LOWER', sequelize_1.Sequelize.col('company_details.name')), {
            [sequelize_1.Op.like]: `%${search}%`
        }),
        {
            mode: {
                [sequelize_1.Op.like]: `%${search}%`
            }
        },
        {
            total_amount: {
                [sequelize_1.Op.like]: `%${search}%`
            }
        },
    ];
}
function globalSearchFilterDID(search, where) {
    const normalizedSearch = String(search).toLowerCase().trim().replace(/\s+/g, '%'); // Replace all spaces with % for wildcard matching;
    // Better handling of type keyword variations
    const type = ["local"].includes(normalizedSearch) ? "L" :
        ["toll", "toll free", "tollfree"].includes(normalizedSearch) ? "T" : "N";
    where[sequelize_1.Op.or] = [
        sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn('LOWER', sequelize_1.Sequelize.col('did_name')), {
            [sequelize_1.Op.like]: `%${normalizedSearch}%`
        }),
        sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn('LOWER', sequelize_1.Sequelize.col('did_number')), {
            [sequelize_1.Op.like]: `%${normalizedSearch}%`
        }),
        sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn('LOWER', sequelize_1.Sequelize.col('did_type')), {
            [sequelize_1.Op.like]: `%${type}%`
        }),
        // 🔍 Search inside the included model 'company_details'
        sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn('LOWER', sequelize_1.Sequelize.col('company_details.name')), {
            [sequelize_1.Op.like]: `%${normalizedSearch}%`
        }),
    ];
}
function globalSearchFilterDIDPackageCost(search, where) {
    const normalizedSearch = String(search).toLowerCase().trim().replace(/\s+/g, '%'); // Replace all spaces with % for wildcard matching;
    const status_type = ["active"].includes(normalizedSearch) ? 1 : 0;
    where[sequelize_1.Op.or] = [
        sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn('LOWER', sequelize_1.Sequelize.col('packages_type')), {
            [sequelize_1.Op.like]: `%${normalizedSearch}%`
        }),
        sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn('LOWER', sequelize_1.Sequelize.col('status')), {
            [sequelize_1.Op.like]: `%${status_type}%`
        }),
    ];
}
