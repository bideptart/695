import express, { NextFunction, Response } from "express";
export declare const RecordingAccessFilter: (req: express.Request, res: Response, next: NextFunction) => Promise<void>;
export default RecordingAccessFilter;
