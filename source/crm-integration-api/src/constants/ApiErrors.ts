export const ApiErrors = {
    ServerError: {
        success: false,
        status: 500,
        message: `Internal server error`,
    },
    NotFound: {
        success: false,
        status: 404,
        message: `Not found or method not allowed`,
    },
    Unauthorized: {
        success: false,
        status: 401,
        message: `Unauthorized error`,
    },
    Unexpected: {
        success: false,
        status: 422,
        message: `Unexpected error`,
    },
};
