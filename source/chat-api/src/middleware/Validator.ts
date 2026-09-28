import { NextFunction, Request, Response } from 'express';

const Validator = (schema: any, property: string) => {
    return async (req: Request, res: Response, next: NextFunction) => {
        try {
            const value = await schema.validateAsync(req[property], {
                abortEarly: false,
                allowUnknown: false,
                convert: false,
            });

            req[property] = value;
            next();
        } catch (error) {
//             console.log(error, 'error');
            const formattedErrors = error.details.map((detail: any) => {
                if (detail.type === 'object.unknown') {
                    return `Unknown key ${detail.context?.key} is not allowed`;
                }
                return detail.message;
            });
            const errors = error.details ? formattedErrors[0] : error?.message?.replace(/\s?\(.*\)/g, ''); // replace(/\s?\(.*\)/g, '') used for remove parentheses of DB validations word 
            res.status(422).json({ error: { message: errors } });
        }

    };
};

export default Validator;
