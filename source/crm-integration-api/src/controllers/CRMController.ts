import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { ApiErrors } from "@/constants/ApiErrors";
import { RequestWithUser } from "@/RequestWithUser";
import { CRMRepository } from "@/repositories/CRMRepository";
import path from "path";
import fs from "fs";
import { ZohoRepository } from "@/repositories/ZohoRepository";
import { PipeDriveRepository } from "@/repositories/PipeDriveRepository";

export class CRMController extends BaseController {
  public serverVersion = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      return response.status(200).send(`App version: ${process.version}`);
    } catch (error: any) {
      if (!super.isNull(error.HttpStatusCode)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.Unexpected, error, response);
      }
    }
  };

  public getToken = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await CRMRepository.getToken(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public callback = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.query;
      const result = await CRMRepository.callback(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public salesforceCallback = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.query;
      const result = await CRMRepository.salesforceCallback(
        requestData,
        req?.user,
      );
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public getMondayToken = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.query;
      const result = await CRMRepository.getMondayToken(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public getPipedriveToken = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: any = request.body;
      const result = await CRMRepository.getPipedriveToken(
        requestData,
        req?.user,
      );
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public settings = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await CRMRepository.settings(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public settingsGet = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.query;
      const result = await CRMRepository.settingsGet(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public settingsGetAll = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.query;
      const result = await CRMRepository.settingsGetAll(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public createCallLog = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = {
        ...(request.query || {}),
        ...(request.body || {}),
      };
      const result = await CRMRepository.createCallLog(requestData, req?.user);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (err: any) {
      if (!super.isNull(err.status)) {
        super.handleError(err, err, response);
      } else {
        super.handleError(ApiErrors.ServerError, err, response);
      }
    }
  };

  // public createContact = async (request: Request, response: Response): Promise<any> => {
  //     try {
  //         const req = request as RequestWithUser;
  //         const requestData = request.body;
  //         const result = await CRMRepository.createContact(
  //             requestData,
  //             req?.user
  //         );
  //         return response.status(200).send(
  //             new ResponseModel({
  //                 success: true,
  //                 data: {
  //                     message: "Success",
  //                     result,
  //                 },
  //             })
  //         );
  //     } catch (error: any) {
  //         if (!super.isNull(error.status)) {
  //             super.handleError(error, error, response);
  //         } else {
  //             super.handleError(ApiErrors.ServerError, error, response);
  //         }
  //     }
  // };
  // public searchContactHubspotMultiple = async (request: Request, response: Response): Promise<any> => {
  //     try {
  //         const req = request as RequestWithUser;
  //         const requestData = request.body;
  //         const result = await CRMRepository.searchContactHubspotMultiple(
  //             requestData,
  //             req?.user
  //         );
  //         return response.status(200).send(
  //             new ResponseModel({
  //                 success: true,
  //                 data: {
  //                     message: "Success",
  //                     result,
  //                 },
  //             })
  //         );
  //     } catch (error: any) {
  //         if (!super.isNull(error.status)) {
  //             super.handleError(error, error, response);
  //         } else {
  //             super.handleError(ApiErrors.ServerError, error, response);
  //         }
  //     }
  // };
  // public searchContactHubspot = async (request: Request, response: Response): Promise<any> => {
  //     try {
  //         const req = request as RequestWithUser;
  //         const requestData = request.body;
  //         const result = await CRMRepository.searchContactHubspot(
  //             requestData,
  //             req?.user
  //         );
  //         return response.status(200).send(
  //             new ResponseModel({
  //                 success: true,
  //                 data: {
  //                     message: "Success",
  //                     result,
  //                 },
  //             })
  //         );
  //     } catch (error: any) {
  //         if (!super.isNull(error.status)) {
  //             super.handleError(error, error, response);
  //         } else {
  //             super.handleError(ApiErrors.ServerError, error, response);
  //         }
  //     }
  // };
  /*     public searchContactByObjectIdHubspot = async (request: Request, response: Response): Promise<any> => {
            try {
                const req = request as RequestWithUser;
                const requestData = request.params;
                const result = await CRMRepository.searchContactByObjectIdHubspot(
                    requestData,
                    req?.user
                );
                return response.status(200).send(
                    new ResponseModel({
                        success: true,
                        data: {
                            message: "Success",
                            result,
                        },
                    })
                );
            } catch (error: any) {
                if (!super.isNull(error.status)) {
                    super.handleError(error, error, response);
                } else {
                    super.handleError(ApiErrors.ServerError, error, response);
                }
            }
        }; */
  public createContactZoho = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await CRMRepository.createContactZoho(
        requestData,
        req?.user,
      );
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public accountDetail = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await CRMRepository.accountDetail(requestData);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public createContactMonday = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await CRMRepository.createContactMonday(
        requestData,
        req?.user,
      );
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public fetchMondayContacts = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await CRMRepository.fetchMondayContacts(
        requestData,
        req?.user,
      );
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public isConnected = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await CRMRepository.isConnected(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  // public webhookHubSpot = async (request: Request, response: Response): Promise<any> => {
  //     try {
  //         const req = request as RequestWithUser;
  //         const requestData = request.body;
  //         const result = await CRMRepository.webhookHubSpot(
  //             requestData,
  //         );
  //         return response.status(200).send(
  //             new ResponseModel({
  //                 success: true,
  //                 data: {
  //                     message: "Success",
  //                     result,
  //                 },
  //             })
  //         );
  //     } catch (error: any) {
  //         if (!super.isNull(error.status)) {
  //             super.handleError(error, error, response);
  //         } else {
  //             super.handleError(ApiErrors.ServerError, error, response);
  //         }
  //     }
  // };
  public findContactByPhone = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await CRMRepository.logCall(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public logCall = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await CRMRepository.logCall(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  // public createMultipleContacts = async (request: Request, response: Response): Promise<any> => {
  //     try {
  //         const req = request as RequestWithUser;
  //         const requestData = request.body;
  //         const result = await CRMRepository.createMultipleContacts(
  //             requestData,
  //             req?.user
  //         );
  //         return response.status(200).send(
  //             new ResponseModel({
  //                 success: true,
  //                 data: {
  //                     message: "Success",
  //                     result,
  //                 },
  //             })
  //         );
  //     } catch (error: any) {
  //         if (!super.isNull(error.status)) {
  //             super.handleError(error, error, response);
  //         } else {
  //             super.handleError(ApiErrors.ServerError, error, response);
  //         }
  //     }
  // };
  public accountDetailHubspot = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const access_token = request.body.access_token;
      const result = await CRMRepository.getTokenInfo(access_token);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  // public dialerConfigurationHubspot = async (request: Request, response: Response): Promise<any> => {
  //     try {
  //         const req = request as RequestWithUser;
  //         const requestData = request.body;
  //         const result = await CRMRepository.dialerConfigurationHubspot(
  //             requestData, req?.user
  //         );
  //         return response.status(200).send(
  //             new ResponseModel({
  //                 success: true,
  //                 data: {
  //                     message: "Success",
  //                     result,
  //                 },
  //             })
  //         );
  //     } catch (error: any) {
  //         if (!super.isNull(error.status)) {
  //             super.handleError(error, error, response);
  //         } else {
  //             super.handleError(ApiErrors.ServerError, error, response);
  //         }
  //     }
  // };
  // public dialerConfigurationHubspotDelete = async (request: Request, response: Response): Promise<any> => {
  //     try {
  //         const req = request as RequestWithUser;
  //         const requestData = request.body;
  //         const result = await CRMRepository.dialerConfigurationHubspotDelete(
  //             requestData, req?.user
  //         );
  //         return response.status(200).send(
  //             new ResponseModel({
  //                 success: true,
  //                 data: {
  //                     message: "Success",
  //                     result,
  //                 },
  //             })
  //         );
  //     } catch (error: any) {
  //         if (!super.isNull(error.status)) {
  //             super.handleError(error, error, response);
  //         } else {
  //             super.handleError(ApiErrors.ServerError, error, response);
  //         }
  //     }
  // };
  // public uploadCallRecord = async (request: Request, response: Response): Promise<any> => {
  //     try {
  //         const req = request as RequestWithUser;
  //         const requestData = request.body;
  //         const result = await CRMRepository.uploadCallRecord(
  //             requestData, req?.user
  //         );
  //         return response.status(200).send(
  //             new ResponseModel({
  //                 success: true,
  //                 data: {
  //                     message: "Success",
  //                     result,
  //                 },
  //             })
  //         );
  //     } catch (error: any) {
  //         if (!super.isNull(error.status)) {
  //             super.handleError(error, error, response);
  //         } else {
  //             super.handleError(ApiErrors.ServerError, error, response);
  //         }
  //     }
  // };
  // public createCallLogHubspot = async (request: Request, response: Response): Promise<any> => {
  //     try {
  //         const req = request as RequestWithUser;
  //         const requestData = request.body;
  //         const result = await CRMRepository.createCallLogHubspot(
  //             requestData, req?.user
  //         );
  //         return response.status(200).send(
  //             new ResponseModel({
  //                 success: true,
  //                 data: {
  //                     message: "Success",
  //                     result,
  //                 },
  //             })
  //         );
  //     } catch (error: any) {
  //         if (!super.isNull(error.status)) {
  //             super.handleError(error, error, response);
  //         } else {
  //             super.handleError(ApiErrors.ServerError, error, response);
  //         }
  //     }
  // };
  public webhookZoho = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await CRMRepository.webhookZoho(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public webhookPipeDrive = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await CRMRepository.webhookPipeDrive(
        requestData,
        req?.user,
      );
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  // public contactInfo = async (request: Request, response: Response): Promise<any> => {
  //     try {
  //         const req = request as RequestWithUser;
  //         const requestData = request.body;

  //         const result = await CRMRepository.contactInfo(
  //             requestData,
  //             req?.user
  //         );
  //         return response.status(200).send(
  //             new ResponseModel({
  //                 success: true,
  //                 data: {
  //                     message: "Success",
  //                     result,
  //                 },
  //             })
  //         );
  //     } catch (error: any) {
  //         if (!super.isNull(error.status)) {
  //             super.handleError(error, error, response);
  //         } else {
  //             super.handleError(ApiErrors.ServerError, error, response);
  //         }
  //     }
  // };

  public disconnect = async (
    request: any,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await CRMRepository.disconnect(requestData, req?.user);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public createContactIntegratedCRM = async (
    request: any,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await CRMRepository.createContactIntegratedCRM(
        requestData,
        req?.user,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public getAllCRMTokens = async (
    request: any,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await CRMRepository.getAllCRMTokens(
        requestData,
        req?.user,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public refreshToken = async (
    request: any,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await CRMRepository.refreshToken(requestData, req?.user);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public viewLogs = async (request: any, response: Response): Promise<any> => {
    try {
      const securityCode = request.query.securityCode;

      // if (!securityCode) {
      //     return response.status(400).send("Kindly provide Security code!!");
      // } else if (securityCode != process.env.LOG_SECURE_CODE) {
      //     return response.status(403).send("You are not authorized to access this resource");
      // }

      const logsDir = path.resolve(__dirname, "../../logs");

      if (!fs.existsSync(logsDir)) {
        return response.status(404).send("No logs directory found");
      }

      const fileName = request.query.file;

      if (fileName) {
        // Serve specific log file
        const logFile = path.join(logsDir, fileName);
        if (fs.existsSync(logFile)) {
          return response.sendFile(logFile);
        } else {
          return response.status(404).send("Log file not found");
        }
      } else {
        // Show list of log files
        const files = fs.readdirSync(logsDir).filter((f) => f.endsWith(".log"));
        if (files.length === 0) {
          return response.status(404).send("No log files available");
        }

        // Create a simple HTML page with clickable links
        const fileLinks = files
          // .map(f => `<li><a href="/crm/logs?securityCode=${securityCode}&file=${f}">${f}</a></li>`)
          .map((f) => `<li><a href="/api/crm/logs?file=${f}">${f}</a></li>`)
          .join("");

        return response.send(`
                <h2>Available Log Files</h2>
                <ul>${fileLinks}</ul>
            `);
      }
    } catch (error: any) {
      console.error("Error serving logs:", error);
      return response.status(500).send("Unexpected error occurred.");
    }
  };

  public deleteLogs = async (
    request: any,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.query;
      const result = await CRMRepository.deleteLogs(requestData, req?.user);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public callLogs = async (request: any, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await CRMRepository.callLogs(requestData, req?.user);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public callLogsAll = async (
    request: any,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await CRMRepository.callLogsAll(requestData, req?.user);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
}
