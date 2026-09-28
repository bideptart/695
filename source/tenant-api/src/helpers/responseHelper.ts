import { Request, Response, NextFunction } from "express";

interface RequestCallHistory {
  uuid: string;
  limit?: number;
  page?: number;
  search?: string | null;
  type?: string | null;
  order_by?: string;
  order_dir?: "ASC" | "DESC";
}

interface IPaginate<T> {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  rows: T[];
}


export const catchErrors = (fn: Function) => {
  return function (req: Request, res: Response, next: NextFunction) {
    Promise.resolve(fn(req, res, next)).catch((err) => {
      // Log the error for debugging purposes
      console.error("Caught error:", err);

      // Extract file name and line number from the stack trace
      const stackLines = err.stack ? err.stack.split("\n") : [];
      const errorDetails =
        stackLines.length > 1
          ? stackLines[1].trim()
          : "No stack trace available";

      // Handle different types of errors
      if (err instanceof Error) {
        sendError(res, `Error: ${err.message}. Details: ${errorDetails}`);
      } else if (typeof err === "string") {
        sendError(res, err);
      } else {
        sendError(res, "An unexpected error occurred.");
      }
    });
  };
};

// Helper function to send errors in the response
export const sendError = (
  res: Response,
  message: string,
  data: Object | Array<Object> | null = null,
  statusCode: number = 400
) => {
  let _response: {
    success: boolean;
    message: string;
    data?: Object | Array<Object> | null;
  } = { success: false, message };

  if (data) {
    _response["data"] = data;
  }

  return res.status(statusCode).json(_response);
};

export const sendSuccess = (
  res: Response,
  message: string,
  data: Object | Array<Object> | null = null,
  statusCode: number = 200
) => {
  let _response: {
    success: boolean;
    message: string;
    data?: Object | Array<Object> | null;
  } = { success: false, message };
  if (data) {
    _response["data"] = data;
  }

  return res.status(statusCode).json(_response);
};

export function methodNotAllowedHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  res.status(405).json({ message: "Method Not Allowed" });
}

export function routeNotFoundHandler(req: Request, res: Response) {
  res.status(404).json({ message: "Route Not Found" });
}

export function errorHandler(
  err: Error,
  req: Request,
  res: Response,
  next: NextFunction
) {
  console.error("Internal Server Error:", err.message);
  res.status(500).json({ message: "Internal Server Error" });
}

/*
  Development Error Handler
*/
export const developmentErrors = (
  err: any,
  req: Request,
  res: Response,
  next: NextFunction
) => {
  err.stack = err.stack || "";
  const errorDetails = {
    message: err.message,
    status: err.status || 500,
    stack: err.stack,
  };

  res.status(err.status || 500).json(errorDetails);
};

/*
  Production Error Handler
*/
export const productionErrors = (
  err: any,
  req: Request,
  res: Response,
  next: NextFunction
) => {
  res.status(err.status || 500).json({
    error: "Internal Server Error",
  });
};

/*
  404 Not Found Handler
*/
export const notFound = (req: Request, res: Response, next: NextFunction) => {
  res.status(404).json({
    message: "Route not found",
  });
};


export const paginate = async <T>(req: Request, data: { count: number, rows: T[] }): Promise<IPaginate<T>> => {
  const { limit = 100, page = 1 } = req.body as RequestCallHistory;
  const { count: total, rows } = data;
  const totalPages = Math.ceil(total / limit || 100);

  return {
    page,
    pageSize: limit,
    total,
    totalPages,
    rows: rows,
  };
};
