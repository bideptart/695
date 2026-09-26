import DatabaseManager from "@/config/DatabaseManager";
import { seedDefaultContactGroups } from "@/models/tenant/ContactGroupModel";
import { IHook, IUser } from "@/RequestWithUser";
import { Connection } from "mongoose";

export abstract class BaseTenantRepository {
    protected static async getTenantDBFromUser(user: IUser | null | undefined): Promise<Connection> {
        if (!user?.connectionTenant) {
            throw new Error("Tenant ID missing in user");
        }

        const tenantDB = await DatabaseManager.getInstance().getTenantDB(user?.connectionTenant);

        await seedDefaultContactGroups(tenantDB, {
            companyId: user.companyUuid,
        });

        return tenantDB;
    }

    protected static async getTenantDBForWebhook(call: IHook | null | undefined): Promise<Connection> {
        if (!call?.connectionTenant) {
            throw new Error("Tenant ID missing in user");
        }

        return DatabaseManager.getInstance().getTenantDB(call?.connectionTenant);
    }

    protected static async getMainDB(): Promise<Connection> {
        const mainDB = await DatabaseManager.getInstance().getMainDB();
        return mainDB;
    }

}

