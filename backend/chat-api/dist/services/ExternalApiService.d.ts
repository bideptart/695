import { Request } from "express";
export declare class ExternalApiService {
    static externalApiProcess(action: string, req: Request): Promise<any>;
}
