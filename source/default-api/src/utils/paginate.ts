import { Request } from 'express';  // Assuming you're using Express

interface PaginationResult<T> {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    rows: T[];
}

interface IItems { limit: number, page: number }

/**
 * Common paginate function
 * @param req - The Express Request object
 * @param data - The data object containing `count` and `rows` from Sequelize
 * @returns Paginated response with metadata
 */
export const paginate = async <T>(req: Request, data: { count: number, rows: T[] }, items: IItems): Promise<PaginationResult<T>> => {


    const { limit, page } = items;
    const { count: total, rows } = data;
    const totalPages = Math.ceil(total / limit);
    return { page, limit, total, totalPages, rows: rows, };
};
