"use strict";
/* MCM_BACK_OFFICE_API_V1 - what the back office asks about a company's plan
 * and about fax lines. docs/BACK-OFFICE-PLANS.md is the specification.
 *
 *   POST /api/admin/company-ops/overview    { company_uuid }
 *        what the company is on, what it holds, what it will be billed next,
 *        a plan change that is waiting, and the last things administrators
 *        did to it. Answered in the envelope of the company-ops routes beside
 *        it: { success, message, data }.
 *   POST /api/admin/fax/lines               { company_uuid?, state?, search?, page?, limit? }
 *        every fax line on the platform, a page at a time. Answered in the
 *        envelope of the back office's other lists:
 *        { success, data: { message, result } }.
 *   POST /api/admin/fax/lines/carrier       { uuid }
 *        what the carrier says about one line, asked when somebody asks.
 *
 * EVERY ONE OF THEM ONLY READS: nothing is written to the database, and the
 * carrier and the SMS service are only asked questions. They are for the
 * provider's administrator: each route carries the administrator's guard
 * itself (routers/Admin/faxLinesRoute.js, companyOverviewRoute.js) and is
 * mounted behind it as well (routers/Admin/index.js). A body is read only
 * after the guard has let the request through.
 *
 * MCM_BACK_OFFICE_API_V2:
 *   - THE ORGANISATION is read from the X-ORG-ID header itself. One that is
 *     there and cannot be read - blank, too long, not a key - is refused
 *     (422): it used to be taken for no organisation at all, and the answer
 *     was then every organisation's.
 *   - WHAT GOES WRONG INSIDE IS SAID IN A SENTENCE OF THIS FILE'S, with the
 *     reason in the log. An error used to travel to the router's wrapper,
 *     which answers an error's own message - and a database's own message
 *     names tables and columns.
 *
 * What each answer says is decided in helpers/backOffice.js; what is read for
 * it, in helpers/backOfficeStore.js.
 *
 * Installed as dist/controllers/Admin/BackOfficeController.js by
 * server/services-104/apply-back-office-api.sh, and brought up to date by
 * apply-back-office-api-2.sh.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.BackOfficeController = void 0;

const backOffice = require("../../helpers/backOffice");
const { sendSuccess, sendError } = require("../../helpers/responseHelper");
/* Loaded when first asked for, so that this file - and the router that names
   it - can be loaded before anything else of the patch has been. */
const store = () => require("../../helpers/backOfficeStore");

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const orgOf = (req) => backOffice.orgAsk(req && req.headers ? req.headers["x-org-id"] : undefined);
/* What was being read, and why it could not be - for the log, never for the answer. */
const notRead = (what, error) => console.error(backOffice.unreadLine(what, error));

class BackOfficeController {
    /* POST /api/admin/company-ops/overview { company_uuid } */
    async overview(req, res) {
        const ask = backOffice.overviewAsk(req.body);
        if (!ask.ok) return fail(res, ask.status, ask.message);
        const org = orgOf(req);
        if (!org.ok) return fail(res, org.status, org.message);
        let answer;
        try {
            answer = await store().companyOverview(ask.companyUuid, org.org);
        }
        catch (error) {
            notRead("company overview", error);
            return fail(res, 500, backOffice.NOT_READ_NOW);
        }
        if (!answer) return fail(res, 404, backOffice.COMPANY_NOT_FOUND);
        return res.status(200).json({ success: true, message: "Overview", data: answer });
    }
    /* POST /api/admin/fax/lines { company_uuid?, state?, search?, page?, limit? } */
    async faxLines(req, res) {
        const ask = backOffice.faxLinesAsk(req.body);
        if (!ask.ok) return sendError(res, ask.message, null, ask.status);
        const org = orgOf(req);
        if (!org.ok) return sendError(res, org.message, null, org.status);
        let answer;
        try {
            answer = await store().faxLines(ask, { adminUuid: req.auth && req.auth.uuid, org: org.org });
        }
        catch (error) {
            notRead("fax lines", error);
            return sendError(res, backOffice.NOT_READ_NOW, null, 500);
        }
        return sendSuccess(res, "Success", answer);
    }
    /* POST /api/admin/fax/lines/carrier { uuid } */
    async faxLineCarrier(req, res) {
        const ask = backOffice.carrierAsk(req.body);
        if (!ask.ok) return sendError(res, ask.message, null, ask.status);
        const org = orgOf(req);
        if (!org.ok) return sendError(res, org.message, null, org.status);
        let looked;
        try {
            looked = await store().faxLineAtCarrier(ask.uuid, org.org);
        }
        catch (error) {
            notRead("fax line at the carrier", error);
            return sendError(res, backOffice.NOT_READ_NOW, null, 500);
        }
        if (!looked.found) return sendError(res, backOffice.LINE_NOT_FOUND, null, 404);
        /* The carrier could not be asked: said in a sentence, with the status
           of a failure upstream - never an answer made up in its place. */
        if (!looked.answer) return sendError(res, backOffice.CARRIER_NOT_ASKED, null, 502);
        return sendSuccess(res, "Success", looked.answer);
    }
}
exports.BackOfficeController = BackOfficeController;
