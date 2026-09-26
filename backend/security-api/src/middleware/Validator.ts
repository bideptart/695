import { NextFunction, Request, Response } from "express";

const Validator = (schema: any, property: string) => {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      await schema.validateAsync(req[property as keyof Request], {
        abortEarly: false,
      });
      next();
    } catch (error: any) {
      const message = error?.details?.[0]?.message || error?.message;
      res.status(422).json({
        success: false,
        data: {
          message,
        },
      });
    }
  };
};

export default Validator;
