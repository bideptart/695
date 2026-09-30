import express from "express";
import { IUserDataInterface } from "./interfaces/IUserDataInterface";
export interface RequestWithUser extends express.Request {
    user: IUserDataInterface;
}
