export declare class ResponseModel<T> {
    success: boolean;
    data?: T;
    error?: any;
    meta?: any;
    constructor({ success, data, error, meta, }: {
        success: boolean;
        data?: T;
        error?: any;
        meta?: any;
    });
}
