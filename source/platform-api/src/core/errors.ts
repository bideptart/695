export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details ?? null;
  }

  static badRequest(code: string, message: string, details?: unknown): ApiError {
    return new ApiError(400, code, message, details);
  }

  static unauthorised(code: string, message: string): ApiError {
    return new ApiError(401, code, message);
  }

  static forbidden(code: string, message: string): ApiError {
    return new ApiError(403, code, message);
  }

  static notFound(code: string, message: string): ApiError {
    return new ApiError(404, code, message);
  }

  static conflict(code: string, message: string): ApiError {
    return new ApiError(409, code, message);
  }

  static tooMany(code: string, message: string): ApiError {
    return new ApiError(429, code, message);
  }

  static notImplemented(code: string, message: string): ApiError {
    return new ApiError(501, code, message);
  }
}

/** Thrown during route registration; the process must not come up. */
export class RouteRegistrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RouteRegistrationError';
  }
}
