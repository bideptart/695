export declare const ApiErrors: {
    readonly ServerError: {
        readonly status: 500;
        readonly message: "Internal Server Error";
    };
    readonly ValidationError: {
        readonly status: 422;
        readonly message: "Validation Error";
    };
    readonly Unauthorized: {
        readonly status: 401;
        readonly message: "Unauthorized";
    };
    readonly Forbidden: {
        readonly status: 403;
        readonly message: "Forbidden";
    };
};
