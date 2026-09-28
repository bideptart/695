import { Request } from 'express';

// Extending the Request interface to include `auth`
declare global {
    namespace Express {
        interface Request {
            auth?: { uuid: string }; // Define the type of the `auth` property here
        }
    }
}