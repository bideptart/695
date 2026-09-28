import { where, WhereAttributeHash } from 'sequelize';
import { Op, Sequelize, WhereOptions } from 'sequelize';

export function buildGlobalSearchFilter(
    search: string,
    fields: string[],
    includeFields: string[] = []
): WhereOptions {
    if (!search) return {};

    const type =
        String(search).toLowerCase() === 'local'
            ? 'L'
            : ['toll free', 'tollfree', 'toll'].includes(String(search).toLowerCase())
                ? 'T'
                : 'N';

    const mainConditions = fields.map(field => {
        if (field === 'did_type') {
            return { [field]: { [Op.like]: `%${type}%` } };
        }
        return { [field]: { [Op.like]: `%${search}%` } };
    });

    const includeConditions = includeFields.map(field => ({
        [`$${field}$`]: { [Op.like]: `%${search}%` }
    }));

    return {
        [Op.or]: [...mainConditions, ...includeConditions],
    };
}



export function globalSearchFilterBilling(search: string, where: WhereAttributeHash<any>): void {
    where[Op.or as any] = [
        Sequelize.where(
            Sequelize.fn(
                'CONCAT',
                Sequelize.col('user.first_name'),
                ' ',
                Sequelize.col('user.last_name')
            ),
            { [Op.like]: `%${search}%` }
        ),
        {
            bill_no: {
                [Op.like]: `%${search}%`
            }
        },
        Sequelize.where(Sequelize.fn('LOWER', Sequelize.col('company_details.name')), {
            [Op.like]: `%${search}%`
        }),
        {
            mode: {
                [Op.like]: `%${search}%`
            }
        },
        {
            total_amount: {
                [Op.like]: `%${search}%`
            }
        },
    ];

}

export function globalSearchFilterDID(search: string, where: WhereAttributeHash<any>): void {
    const normalizedSearch = String(search).toLowerCase().trim().replace(/\s+/g, '%'); // Replace all spaces with % for wildcard matching;

    // Better handling of type keyword variations
    const type = ["local"].includes(normalizedSearch) ? "L" :
        ["toll", "toll free", "tollfree"].includes(normalizedSearch) ? "T" : "N";

    where[Op.or as any] = [
        Sequelize.where(Sequelize.fn('LOWER', Sequelize.col('did_name')), {
            [Op.like]: `%${normalizedSearch}%`
        }),
        Sequelize.where(Sequelize.fn('LOWER', Sequelize.col('did_number')), {
            [Op.like]: `%${normalizedSearch}%`
        }),
        Sequelize.where(Sequelize.fn('LOWER', Sequelize.col('did_type')), {
            [Op.like]: `%${type}%`
        }),

        // 🔍 Search inside the included model 'company_details'
        Sequelize.where(Sequelize.fn('LOWER', Sequelize.col('company_details.name')), {
            [Op.like]: `%${normalizedSearch}%`
        }),


    ];

}

export function globalSearchFilterDIDPackageCost(search: string, where: WhereAttributeHash<any>): void {
    const normalizedSearch = String(search).toLowerCase().trim().replace(/\s+/g, '%'); // Replace all spaces with % for wildcard matching;

    const status_type = ["active"].includes(normalizedSearch) ? 1 : 0;

    where[Op.or as any] = [

        Sequelize.where(Sequelize.fn('LOWER', Sequelize.col('packages_type')), {
            [Op.like]: `%${normalizedSearch}%`
        }),

        Sequelize.where(Sequelize.fn('LOWER', Sequelize.col('status')), {
            [Op.like]: `%${status_type}%`
        }),
    ];

}