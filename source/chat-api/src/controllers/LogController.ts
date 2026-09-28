import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
import { ApiErrors } from "@/constants/ApiErrors";
import * as path from 'path';
import * as fs from 'fs';
import config from "@/config/secret";

export class LogController extends BaseController {

    private readonly logsFolder: string;

    constructor() {
        super();
        const currentDir = process.cwd();
        this.logsFolder = path.join(currentDir, 'logs');
//         console.log(currentDir, "dir");
    }

    public getLogs = async (request: Request, response: Response): Promise<any> => {
        try {
            const { securityCode } = request.query
            if (!securityCode) {
                return response.status(400).send('Kindly provide Security code!!');
            } else if (securityCode != config.LOG_SECURE_CODE) {
                return response.status(400).send('You are not authorized to access this resource');
            }
            const tablePath = path.join(process.cwd(), 'dist', 'resources', 'index.html');

            response.sendFile(tablePath);
        } catch (error: any) {
            if (!super.isNull(error.HttpStatusCode)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.Unexpected, error, response);
            }
        }
    };

    public getLogFiles = async (request: Request, response: Response): Promise<any> => {
        try {
            fs.readdir(this.logsFolder, (err, files) => {
                if (err) {
                    return response.status(500).send('Error reading the logs folder');
                }
                const logFiles = files.filter(file => file.endsWith('.log'));
                return response.status(200).json(logFiles);
            });
        } catch (error: any) {
            if (!super.isNull(error.HttpStatusCode)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.Unexpected, error, response);
            }
        }
    };

    public getLogOfFile = async (request: Request, response: Response): Promise<any> => {
        try {
            const { filename } = request.params;
            const filePath = path.join(this.logsFolder, filename);
            fs.readFile(filePath, 'utf8', (err, data) => {
                if (err) {
                    return response.status(500).send('Error reading the log file');
                }
                return response.status(200).send(data);
            });

        } catch (error: any) {
            if (!super.isNull(error.HttpStatusCode)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.Unexpected, error, response);
            }
        }
    };
}

