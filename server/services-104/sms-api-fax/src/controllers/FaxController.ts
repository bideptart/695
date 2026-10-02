import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { ApiErrors } from "@/constants/ApiErrors";
import { FaxRepository } from "@/repositories/FaxRepository";
import { RequestWithUser } from "@/RequestWithUser";
import { Request, Response } from "express";

/**
 * The fax half of what default-api's FaxController forwards here:
 *
 *   POST /api/v1/fax/send              hand a fax to the carrier and record it
 *   POST /api/v1/fax/to-number-list    the conversations on one fax line
 *   POST /api/v1/fax/list              the faxes in one conversation
 *   POST /api/v1/fax/webhook/inbound   one carrier event, already authenticated
 *
 * and three calls default-api makes on its own account (docs/FAX-LICENCE-MODEL.md):
 *
 *   POST /api/v1/fax/allowance/claim    take pages from a line's monthly allowance
 *   POST /api/v1/fax/allowance/release  give back a claim whose fax did not go
 *   POST /api/v1/fax/usage              what each line used in a month
 *
 * default-api owns the money (it charges before `send`, and gives back or takes
 * more when the webhook answers `billing.action = "refund"` or `"charge"`) and
 * knows how many pages a line includes; this service owns the carrier call, the
 * history, the count of included pages used, and the decision that money or
 * pages are owed back or still owed.
 */
export class FaxController extends BaseController {
    private run = (work: (body: any, user: RequestWithUser["user"]) => Promise<any>, message: string) =>
        async (request: Request, response: Response): Promise<any> => {
            try {
                const result = await work(request.body, (request as RequestWithUser).user);
                return response.status(200).send(new ResponseModel({ success: true, data: { message, result } }));
            } catch (error: any) {
                if (!super.isNull(error?.status)) {
                    return super.handleError(error, error, response);
                }
                return super.handleError(ApiErrors.ServerError, error, response);
            }
        };

    public sendFax = this.run((body, user) => FaxRepository.sendFax(body, user), "Fax queued");
    public toNumberList = this.run((body, user) => FaxRepository.toNumberList(body, user), "Success");
    public faxList = this.run((body, user) => FaxRepository.faxList(body, user), "Success");
    public webhook = this.run((body, user) => FaxRepository.handleWebhook(body, user), "Success");
    public allowanceClaim = this.run((body, user) => FaxRepository.claimAllowance(body, user), "Success");
    public allowanceRelease = this.run((body, user) => FaxRepository.releaseAllowance(body, user), "Success");
    public usage = this.run((body, user) => FaxRepository.usage(body, user), "Success");
}
