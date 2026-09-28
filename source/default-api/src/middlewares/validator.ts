import { Request, Response, NextFunction } from 'express';
import Joi from 'joi';

export const validate =
    (schema: Joi.ObjectSchema) =>
        (req: Request, res: Response, next: NextFunction): void => {
            const { error, value } = schema.validate(req.body, { abortEarly: false });

            if (error) {
                res.status(422).json({
                    status: false,
                    message: error.details[0].message,
                    errors: error.details[0].message,
                });
                return;
            }

            req.body = value;
            next();
        };

export const validateQuery =
    (schema: Joi.ObjectSchema) =>
        (req: Request, res: Response, next: NextFunction): void => {
            const { error, value } = schema.validate(req.query, { abortEarly: false });

            if (error) {
                res.status(422).json({
                    status: false,
                    message: error.details[0].message,
                    errors: error.details[0].message,
                });
                return;
            }

            (req.query as any) = value;
            next();
        };
