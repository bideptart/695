import { Connection } from "mongoose";
type MainModelRegistryItem = {
    modelName: string;
    register: (conn: Connection) => void;
};
export declare const mainModelRegistry: MainModelRegistryItem[];
export declare const registerMainModels: (conn: Connection) => boolean;
export {};
