import express from "express";
import { Routes } from "./interfaces/RoutesInterface";
export declare class App {
    app: express.Express;
    env: string;
    port: string | number;
    constructor(routes: Routes[]);
    listen(): void;
    private initMiddlewares;
    private initRoutes;
}
