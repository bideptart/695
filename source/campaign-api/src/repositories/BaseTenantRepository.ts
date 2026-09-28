import DatabaseManager from "@/config/DatabaseManager";
import { IUser } from "@/RequestWithUser";
import { Connection } from "mongoose";

export abstract class BaseTenantRepository {
    protected static async getTenantDBFromUser(user: IUser): Promise<Connection> {
        if (!user?.connectionTenant) {
            throw new Error("Tenant ID missing in user");
        }

        return DatabaseManager.getInstance().getTenantConnection(user?.connectionTenant);
    }
}