export const ApiErrors = {
  ServerError: {
    status: 500,
    message: "Internal Server Error",
  },
  ValidationError: {
    status: 422,
    message: "Validation Error",
  },
  Unauthorized: {
    status: 401,
    message: "Unauthorized",
  },
  Forbidden: {
    status: 403,
    message: "Forbidden",
  },
} as const;
