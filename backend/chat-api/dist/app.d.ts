import express from "express";
import { Routes } from "./routes/interfaces/IRoutesInterface";
import "@/models";
export declare class App {
    app: express.Express;
    env: string;
    port: string | number;
    constructor();
    init(routes: Routes[]): Promise<void>;
    listen(): void;
    private initNats;
    private connectToDatabase;
    private initMiddlewares;
    private initRoutes;
    private initializeCron;
}
