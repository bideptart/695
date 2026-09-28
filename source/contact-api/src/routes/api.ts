import { ApiErrors } from "@/constants/ApiErrors";
import { ContactController } from "@/controllers/ContactController";
import { ContactAuth } from "@/middleware/ContactAuth";
import Validator from "@/middleware/Validator";
import { blockedAddValidation, blockedListValidation, blockedRemoveValidation, blockedUpdateValidation } from "@/schemas/Contact";
import { addAiContact, bulkCreateContactValidation, contactActivityList, contactActivityNoteSave, contactGroupAddValidation, contactGroupContactLeadListValidation, contactGroupDeleteValidation, contactGroupExportValidation, contactInfoValidation, contactPhoneAddValidation, contactPhoneRemoveValidation, contactSearchValidation, contactSourceUpdate, ContactSyncSchema, contactTagUpdateValidation, contactUuIdValidation, createContactValidation, paginationSchema } from "@/schemas/Contact";
import { Router } from "express";
import multer from "multer";
import { Routes } from "./interfaces/IRoutesInterface";

export class ApiRoute implements Routes {
    public path = "/api/v1";
    public router = Router();
    public contact = new ContactController();
    private contactUpload = multer({
        storage: multer.memoryStorage(),
        limits: { fileSize: 10 * 1024 * 1024 },
    });
    constructor() {
        this.initializeRoutes();
    }

    private initializeRoutes() {
        this.router.get(`/`, this.contact.serverVersion);
        this.router.post(`${this.path}/contact/list`, Validator(paginationSchema, 'body'), ContactAuth, this.contact.list);
        this.router.post(`${this.path}/contact/bulk/upsert`, Validator(bulkCreateContactValidation, 'body'), ContactAuth, this.contact.bulkUpsert);
        this.router.post(`${this.path}/contact/upsert`, Validator(createContactValidation, 'body'), ContactAuth, this.contact.upsert);
        this.router.post(`${this.path}/contact/phone/add`, Validator(contactPhoneAddValidation, 'body'), ContactAuth, this.contact.addPhone);
        this.router.post(`${this.path}/contact/phone/remove`, Validator(contactPhoneRemoveValidation, 'body'), ContactAuth, this.contact.removePhone);
        this.router.delete(`${this.path}/contact/delete`, Validator(contactUuIdValidation, 'body'), ContactAuth, this.contact.delete);
        this.router.post(`${this.path}/contact/search`, Validator(contactSearchValidation, "body"), this.contact.contactSearch);
        this.router.post(`${this.path}/contact/info`, Validator(contactInfoValidation, 'body'), ContactAuth, this.contact.contactInfo);

        this.router.delete(`${this.path}/contact/source/update`, Validator(contactSourceUpdate, 'body'), ContactAuth, this.contact.sourceUpdate);
        this.router.post(`${this.path}/contact/tag`, Validator(contactTagUpdateValidation, 'body'), ContactAuth, this.contact.updateTag);
        /* The block list (Directory > Blocked). */
        this.router.post(`${this.path}/contact/blocked/list`, Validator(blockedListValidation, 'body'), ContactAuth, this.contact.blockedList);
        this.router.post(`${this.path}/contact/blocked/add`, Validator(blockedAddValidation, 'body'), ContactAuth, this.contact.blockedAdd);
        this.router.post(`${this.path}/contact/blocked/update`, Validator(blockedUpdateValidation, 'body'), ContactAuth, this.contact.blockedUpdate);
        this.router.post(`${this.path}/contact/blocked/remove`, Validator(blockedRemoveValidation, 'body'), ContactAuth, this.contact.blockedRemove);
        this.router.post(`${this.path}/contact/sync`, Validator(ContactSyncSchema, 'body'), ContactAuth, this.contact.sync);
        // this.router.post(`${this.path}/contact/upload`, this.contactUpload.single("file"), ContactAuth, this.contact.addContactCsvXlsx);
        this.router.post(`${this.path}/contact/upload`, this.contactUpload.single("file"), ContactAuth, this.contact.addContactCsvXlsxOptimized);
        this.router.get(`${this.path}/contact/export`, Validator(contactGroupExportValidation, 'query'), ContactAuth, this.contact.exportContactGroup);

        // CONTACT GROUP API'S HERE
        this.router.post(`${this.path}/contact/group/add`, Validator(contactGroupAddValidation, 'body'), ContactAuth, this.contact.upsertContactGroup);
        this.router.post(`${this.path}/contact/group/list`, ContactAuth, this.contact.groupList);
        this.router.post(`${this.path}/contact/group/contact-lead/list`, Validator(contactGroupContactLeadListValidation, 'body'), ContactAuth, this.contact.groupContactLeadList);
        this.router.post(`${this.path}/contact/group/delete`, Validator(contactGroupDeleteValidation, 'body'), ContactAuth, this.contact.deleteContactGroup);

        this.router.post(`${this.path}/contact/activity-note/save`, Validator(contactActivityNoteSave, 'body'), ContactAuth, this.contact.contactActivityNoteSave);
        this.router.post(`${this.path}/contact/call-notes`, ContactAuth, this.contact.getCallNotes);
        this.router.post(`${this.path}/contact/activity/list`, Validator(contactActivityList, 'body'), ContactAuth, this.contact.contactActivityList);
        this.router.post(`${this.path}/contact/add/ai`, Validator(addAiContact, 'body'), this.contact.addAiContact);
        this.router.post(`${this.path}/contact/activity-call/save`, this.contact.contactActivityCallSave);

        /* Integration webhooks */
        this.router.post(`${this.path}/hubspot/contact/webhook`, ContactAuth, this.contact.hubspotWebhook);
        this.router.post(`${this.path}/zoho/contact/webhook`, ContactAuth, this.contact.zohoWebhook);
        this.router.post(`${this.path}/pipedrive/contact/webhook`, ContactAuth, this.contact.pipedriveWebhook);
        this.router.post(`${this.path}/ms_teams/contact/webhook`, ContactAuth, this.contact.msTeamsWebhook);
        this.router.post(`${this.path}/salesforce/contact/webhook`, ContactAuth, this.contact.salesforceWebhook);
        this.router.post(`${this.path}/monday/contact/webhook`, ContactAuth, this.contact.mondayWebhook);
        this.router.post(`${this.path}/zenddesk/contact/webhook`, ContactAuth, this.contact.zenddeskWebhook);
        /* Integration webhooks */

        this.router.use(`/*`, (req, res) => {
            res.status(ApiErrors.NotFound.status).send(ApiErrors.NotFound);
        });
    }
}
