export interface IPaginate<T> {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    rows: T[];
}
