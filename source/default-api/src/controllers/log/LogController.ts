import { Request, Response } from "express";
import BaseController from "../BaseController";
import fs from "fs";
import path from "path";
import { getString } from "@/utils/request";
const dotenv = require("dotenv");
const logsFolder = path.join(__dirname, '../../../logs');

dotenv.config();

export default class LogController extends BaseController {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor") continue;
            const fn = (this as any)[name];
            if (typeof fn === "function") (this as any)[name] = fn.bind(this);
        }
    }


  public async list(request: Request, response: Response): Promise<any> {
    try {
      const securityCode = request.query.securityCode;
      const expectedSecurityCode = String(process.env.LOG_SECURE_CODE || "").trim();

      if (!securityCode) {
        return response.status(422).send('Kindly provide Security code!!');
      } else if (!expectedSecurityCode || securityCode !== expectedSecurityCode) {
        return response.status(422).send('You are not authorized to access this resource');
      }

      fs.readdir(logsFolder, (err, files) => {
        if (err) {
          return response.status(500).send('Error reading the logs folder');
        }

        const logFiles = files.filter(file => file.endsWith('.log'));
        response.json(logFiles);
      });

    } catch (error: any) {
      return super.sendError(response, error.message || "Card retrieving error");
    }
  }

  public async fileDetail(request: Request, response: Response): Promise<any> {
    try {
      const securityCode = request.query.securityCode;
      const expectedSecurityCode = String(process.env.LOG_SECURE_CODE || "").trim();

      if (!securityCode) {
        return response.status(422).send('Kindly provide Security code!!');
      } else if (!expectedSecurityCode || securityCode !== expectedSecurityCode) {
        return response.status(422).send('You are not authorized to access this resource');
      }

      const filePath = path.join(logsFolder, getString(request.params.filename));

      fs.readFile(filePath, 'utf8', (err, data) => {
        if (err) {
          return response.status(500).send('Error reading the log file');
        }
        response.send(data);
      });

    } catch (error: any) {
      return super.sendError(response, error.message || "Card retrieving error");
    }
  }

  public async view(request: Request, response: Response): Promise<any> {
    try {
      const securityCode = request.query.securityCode;
      const expectedSecurityCode = String(process.env.LOG_SECURE_CODE || "").trim();

      if (!securityCode) {
        return response.status(422).send('Kindly provide Security code!!');
      } else if (!expectedSecurityCode || securityCode !== expectedSecurityCode) {
        return response.status(422).send('You are not authorized to access this resource');
      }
      const tablePath = path.resolve(__dirname, '../../resources/log_index.html');

      response.sendFile(tablePath);

    } catch (error: any) {
      return super.sendError(response, error.message);
    }
  }


}
