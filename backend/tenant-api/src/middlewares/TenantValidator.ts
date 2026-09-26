import { NextFunction, Request, Response } from 'express';

interface IMyObj {
    query: string;
    params: string;
    body: string;
}

const Validator = (schema: any, property: string) => {
    return async (req: Request, res: Response, next: NextFunction) => {
        try {
            await schema.validateAsync(req[property as keyof IMyObj], { abortEarly: false });
            next();
        } catch (error) {
            const errors = error.details ? error.details[0].message : error?.message?.replace(/\s?\(.*\)/g, ''); // replace(/\s?\(.*\)/g, '') used for remove parentheses of DB validations word 
            res.status(422).json({ error: { message: errors } });
        }

    };
};

export default Validator;
