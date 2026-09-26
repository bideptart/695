import { WhereOptions, Includeable } from 'sequelize';
type SearchFilter = {
    key: string;
    value: string | string[];
    filter_type?: string;
};
/**  Core translator of the PHP common_filter()  */
export declare function applyCommonFilter(where: WhereOptions, include: Includeable[], filters: SearchFilter[]): void;
export {};
