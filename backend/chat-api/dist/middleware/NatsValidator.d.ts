import Joi from "joi";
export declare const NatsValidator: (schema: Joi.ObjectSchema, payload: any) => Promise<{
    value: any;
    error?: undefined;
} | {
    error: any;
    value?: undefined;
}>;
