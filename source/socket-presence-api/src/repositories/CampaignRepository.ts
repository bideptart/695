// import { HttpException } from "@/exceptions/HttpException";
// import moment from "moment";
import moment from "moment-timezone";
// import secret from "@/config/secret";
import { UserActivityModel } from "@/models/UserActivityModel";
import { UserSessionModel } from "@/models/UserSessionModel";
import { UserActivityQueueModel } from "@/models/UserActivityQueueModel";
import { NotificationRepository } from "./NotificationRepository";
import { NotificationModel } from "@/models/NotificationModel";
import { UpdateInboundSMSCountNew } from "@/interfaces/SmsInterface";
import { sleep } from "@/utils/commonUtils";
import { NatsController } from "@/controllers/NatsController";
let sessionTask = false;

export class CampaignRepository {
  

  public static campaignAgentActivityAction(doc: any): Promise<any> {
    return new Promise(async (resolve) => {

      // if (doc?.domain && doc?.userId && doc?.status) {
      //   const sessionDocument = await UserSessionModel.findOne({
      //     userId: doc.userId,
      //     domain: doc.domain,
      //   }).exec();

      //   if (sessionDocument) {
      //     // Update the status and timeObj fields
      //     sessionDocument.status = doc.status;
      //     sessionDocument.timeObj = doc.timeObj || {
      //       socket_status: sessionDocument.status,
      //       holiday_start_date: null,
      //       holiday_end_date: null,
      //     };

      //     // Save the updated document
      //     const saveDetail=await sessionDocument.save();
      //     console.error("saveDetail",saveDetail)

          
          

      //     resolve({
      //       status: 200,
      //       data: [],
      //     });
      //   } else {
      //     resolve({
      //       status: 422,
      //       data: [
      //         {
      //           msg: "UserId not found.",
      //         },
      //       ],
      //     });
      //   }
      // } else {
      //   resolve({
      //     status: 422,
      //     data: [
      //       {
      //         msg: "Missing required fields.",
      //       },
      //     ],
      //   });
      // }
    });
  }

  

 }
