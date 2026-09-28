import { Order, WhereOptions, IncludeOptions, FindAttributeOptions } from 'sequelize';

export interface IQuery {
    where: WhereOptions; // Filters for the query
    limit?: number; // Maximum number of results (optional)
    offset?: number; // Number of records to skip (optional)
    order?: Order; // Sorting criteria (optional)
    include?: IncludeOptions[]; // Related models to include (optional)
    attributes?: FindAttributeOptions; // Attributes to select or exclude (optional)
}