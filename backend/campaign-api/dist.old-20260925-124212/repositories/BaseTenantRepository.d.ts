import { IUser } from "@/RequestWithUser";
import { Connection } from "mongoose";
export declare abstract class BaseTenantRepository {
    protected static getTenantDBFromUser(user: IUser): Promise<Connection>;
}
