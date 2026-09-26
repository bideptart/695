import express from "express";
import { Routes } from "./routes/interfaces/IRoutesInterface";
export declare class App {
    app: express.Express;
    env: string;
    port: string | number;
    constructor(routes: Routes[]);
    listen(): void;
    private connectToDatabase;
    private initializeNats;
    private initMiddlewares;
    private initRoutes;
    initialize(): Promise<void>;
}
