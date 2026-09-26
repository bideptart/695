import { IHook, IUser } from "@/RequestWithUser";
import { Connection } from "mongoose";
export declare abstract class BaseTenantRepository {
    protected static getTenantDBFromUser(user: IUser | null | undefined): Promise<Connection>;
    protected static getTenantDBForWebhook(call: IHook | null | undefined): Promise<Connection>;
    protected static getMainDB(): Promise<Connection>;
}
