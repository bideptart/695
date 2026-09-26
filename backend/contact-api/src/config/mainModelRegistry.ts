import { Connection } from "mongoose";
import { Campaign } from "@/models/CampaignModel";
import { UserSession } from "@/models/UserSessionModel";

type MainModelRegistryItem = {
  modelName: string;
  register: (conn: Connection) => void;
};

export const mainModelRegistry: MainModelRegistryItem[] = [
  {
    modelName: Campaign.modelName,
    register: (conn) => conn.model(Campaign.modelName, Campaign.schema, Campaign.collection.name),
  },
  {
    modelName: UserSession.modelName,
    register: (conn) => conn.model(UserSession.modelName, UserSession.schema, UserSession.collection.name),
  },
];

export const registerMainModels = (conn: Connection): boolean => {
  let didRegisterAny = false;

  mainModelRegistry.forEach(({ modelName, register }) => {
    if (!conn.models[modelName]) {
      register(conn);
      didRegisterAny = true;
    }
  });

  return didRegisterAny;
};
