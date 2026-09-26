export class ResponseModel<T> {
    success: boolean;
    data?: T;
    error?: any;
    meta?: any;

    constructor({
        success = true,
        data,
        error,
        meta,
    }: {
        success: boolean;
        data?: T;
        error?: any;
        meta?: any;
    }) {
        this.success = success;
        this.data = data;
        this.error = error;
        this.meta = meta;
    }
}
