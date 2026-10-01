import { HttpException } from "@/exceptions/HttpException";
import {
    BillingAction, carrierPages, checkMediaUrl, digitsOf, isFinalStatus, publicApiOrigins,
    refundFor, shouldAdvance, statusFromEvent, threadIdFor, toE164,
} from "@/helpers/fax";
import { FaxMessageModel } from "@/models/FaxMessageModel";
import { FaxThreadModel } from "@/models/FaxThreadModel";
import { IUser } from "@/RequestWithUser";
import { FaxCarrierError, FaxCarrierService } from "@/services/FaxCarrierService";
import { FaxNumberLookup, lookupFaxNumber } from "@/services/FaxDirectory";
import { FaxMediaStore } from "@/services/FaxMediaStore";

/* What the portal is given about a fax. The settlement fields and the carrier
   event ids are this service's working state, not the customer's business. */
const PUBLIC_FIELDS =
    "faxId faxMessageId direction from to status failureReason pageCount carrierPageCount fileName " +
    "mediaUrl storedMediaUrl originalMediaUrl previewUrl faxRate faxCost remoteName createdAt updatedAt finishedAt";

const pageOf = (value: unknown, fallback: number, max: number): number => {
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, max) : fallback;
};

export class FaxRepository {
    /* Seams. Production uses the real ones; the integration test swaps in its own. */
    public static lookupNumber: FaxNumberLookup = lookupFaxNumber;
    public static carrier = FaxCarrierService;
    public static mediaStore = FaxMediaStore;

    /**
     * The fax line has to be this company's AND assigned to this person.
     *
     * default-api checks the company before it calls us. The assignment is
     * checked here because the list endpoints take a number or a thread id
     * straight from the request: without it, anybody in the company could read
     * a colleague's faxes by asking for their number.
     */
    private static async assertOwnFaxLine(user: IUser, number: unknown): Promise<void> {
        const digits = digitsOf(number);
        let owner;
        try {
            owner = digits ? await this.lookupNumber(digits) : null;
        } catch (error: any) {
            console.error("FaxRepository ~ fax line lookup failed:", error?.message);
            throw new HttpException(503, "Fax lines could not be checked just now. Please try again.");
        }
        if (!owner || owner.companyUuid !== String(user?.companyUuid ?? "")) {
            throw new HttpException(403, "That fax number is not on this account.");
        }
        if (!owner.userUuid || owner.userUuid !== String(user?.userUuid ?? "")) {
            throw new HttpException(403, "That fax number is not assigned to you.");
        }
    }

    private static async touchThread(
        companyId: string, ourNumber: string, theirNumber: string, userUuid: string | null,
        status: string, direction: string, at: Date,
    ): Promise<void> {
        await FaxThreadModel.updateOne(
            { companyId, faxMessageId: threadIdFor(ourNumber, theirNumber) },
            {
                $set: { "metaData.lastMessage": status, "metaData.direction": direction, "metaData.timestamp": at },
                $setOnInsert: { from: ourNumber, to: theirNumber },
                ...(userUuid ? { $addToSet: { users: userUuid } } : {}),
            },
            { upsert: true },
        );
    }

    public static async sendFax(body: any, user: IUser): Promise<object> {
        const from = toE164(body?.from);
        const to = toE164(body?.to);
        if (!from || !to || from === to) {
            throw new HttpException(422, "Valid, different from and to fax numbers are required.");
        }
        const apiKey = String(body?.telnyx_details?.telnyx_api_key ?? "").trim();
        const connectionId = String(body?.telnyx_details?.telnyx_fax_connection_id ?? "").trim();
        if (!apiKey || !connectionId) {
            throw new HttpException(422, "Fax is not configured for this account.");
        }

        await this.assertOwnFaxLine(user, from);

        const media = checkMediaUrl(body?.mediaUrl, user.companyUuid, publicApiOrigins(process.env));
        /* Written as a comparison: this project does not compile in strict mode,
           and a bare truthiness test does not narrow the union there. */
        if (media.ok === false) {
            throw new HttpException(422, media.reason);
        }

        let sent: { id: string; status?: string };
        try {
            sent = await this.carrier.send({
                apiKey, connectionId, from, to,
                mediaUrl: String(body.mediaUrl).trim(),
                storePreview: Boolean(body?.storePreview),
                previewFormat: body?.previewFormat,
            });
        } catch (error: any) {
            /* Nothing went out. default-api gives the charge back when this throws. */
            const status = error instanceof FaxCarrierError ? error.status : 502;
            throw new HttpException(status, error?.message || "The fax could not be sent.");
        }

        const now = new Date();
        const record = {
            faxMessageId: threadIdFor(from, to),
            companyId: user.companyUuid,
            userUuid: user.userUuid,
            direction: "outbound",
            from, to, localNumber: from, remoteNumber: to,
            pageCount: Number(body?.pageCount) || 0,
            fileName: media.fileName,
            mediaUrl: String(body.mediaUrl).trim(),
            /* Our own copy: the portal uploaded it to our media store. */
            storedMediaUrl: String(body.mediaUrl).trim(),
            faxRate: Number(body?.fax_rate) || 0,
            faxCost: Number(body?.usage_deducted_amount ?? body?.fax_cost) || 0,
            usageChargeDeducted: Boolean(body?.usage_charge_deducted),
            usageCreditsDeducted: Number(body?.usage_credits_deducted) || 0,
            usageWalletDeducted: Number(body?.usage_wallet_deducted) || 0,
            remoteUserUuid: body?.receiver_uuid || null,
            remoteCompanyId: body?.receiver_companyId || null,
            remoteName: body?.receiver_full_name || null,
        };

        /* Upsert, not insert: the carrier's first webhook can beat this write,
           and then the row already exists with a status we must not undo. */
        let saved: any = null;
        for (let attempt = 1; attempt <= 2 && !saved; attempt += 1) {
            try {
                saved = await FaxMessageModel.findOneAndUpdate(
                    { faxId: sent.id },
                    { $set: record, $setOnInsert: { status: "queued" } },
                    { upsert: true, new: true, projection: PUBLIC_FIELDS },
                ).lean();
            } catch (error: any) {
                console.error(`FaxRepository ~ sendFax: fax ${sent.id} is with the carrier but could not be recorded (attempt ${attempt}):`, error?.message);
            }
        }
        try {
            await this.touchThread(user.companyUuid, from, to, user.userUuid, saved?.status || "queued", "outbound", now);
        } catch (error: any) {
            console.error(`FaxRepository ~ sendFax: thread for fax ${sent.id} could not be updated:`, error?.message);
        }

        /* The fax IS on its way, so this succeeds even if our own bookkeeping
           did not: failing here would refund a fax that is being delivered. */
        return saved ?? { faxId: sent.id, ...record, status: "queued" };
    }

    public static async toNumberList(body: any, user: IUser): Promise<object> {
        const ourNumber = toE164(body?.fromVirtualNumber);
        if (!ourNumber) throw new HttpException(422, "A fax number is required.");
        await this.assertOwnFaxLine(user, ourNumber);

        const page = pageOf(body?.page, 1, 100000);
        const limit = pageOf(body?.limit, 25, 100);
        const where = { companyId: user.companyUuid, from: ourNumber };
        const [rows, total] = await Promise.all([
            FaxThreadModel.find(where)
                .sort({ "metaData.timestamp": -1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .select("faxMessageId from to metaData createdAt updatedAt")
                .lean(),
            FaxThreadModel.countDocuments(where),
        ]);
        return { limit, currentPage: page, total, totalPages: Math.ceil(total / limit), rows };
    }

    public static async faxList(body: any, user: IUser): Promise<object> {
        const faxMessageId = String(body?.filters?.faxMessageId ?? "").trim();
        if (!faxMessageId) throw new HttpException(422, "A fax conversation is required.");

        const page = pageOf(body?.page, 1, 100000);
        const limit = pageOf(body?.limit, 25, 100);
        const empty = { limit, currentPage: page, total: 0, totalPages: 0, rows: [] };

        const thread = await FaxThreadModel.findOne({ companyId: user.companyUuid, faxMessageId }).lean();
        /* Another company's thread and a thread that does not exist look the
           same from outside. */
        if (!thread) return empty;
        await this.assertOwnFaxLine(user, thread.from);

        const where = { companyId: user.companyUuid, faxMessageId };
        const [rows, total] = await Promise.all([
            FaxMessageModel.find(where)
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .select(PUBLIC_FIELDS)
                .lean(),
            FaxMessageModel.countDocuments(where),
        ]);
        return { limit, currentPage: page, total, totalPages: Math.ceil(total / limit), rows };
    }

    /**
     * One carrier event about one fax, already authenticated and matched to a
     * number by default-api. Safe to receive twice, late, or out of order.
     */
    public static async handleWebhook(
        body: any, user: IUser,
    ): Promise<{ fax: object | null; billing: BillingAction; duplicate?: boolean; ignored?: string }> {
        const payload = body?.data?.payload ?? {};
        const faxId = String(payload?.fax_id ?? "").trim();
        /* An event we cannot use is acknowledged, not refused: a refusal makes
           the carrier send it again, and it will be no more usable then. */
        const ignore = (why: string) => {
            console.warn(`FaxRepository ~ handleWebhook: ignored (${why})`, { faxId, event: body?.data?.event_type });
            return { fax: null, billing: { action: "none" as const }, ignored: why };
        };
        if (!faxId) return ignore("no fax id");

        const eventId = String(body?.data?.id ?? "").trim();
        const status = statusFromEvent(body?.data?.event_type);
        const direction = String(body?.direction || payload?.direction || "").toLowerCase() === "outbound" ? "outbound" : "inbound";
        /* default-api has already turned "from" and "to" into ours and theirs. */
        const ourNumber = toE164(body?.fromNumber);
        const theirNumber = toE164(body?.toNumber);
        if (!ourNumber) return ignore("no number on this platform");
        const companyId = String(user?.companyUuid ?? "").trim();
        const userUuid = String(body?.sender_user_uuid || user?.userUuid || "").trim() || null;

        const current: any = await FaxMessageModel.findOne({ faxId }).lean();
        if (current && current.companyId !== companyId) {
            /* The number changed hands between events. The fax stays where it started. */
            return ignore("fax belongs to another account");
        }
        if (eventId && current?.eventIds?.includes(eventId)) {
            return { fax: null, billing: { action: "none" }, duplicate: true };
        }

        const now = new Date();
        const advance = status !== null && shouldAdvance(current?.status, status);
        const set: Record<string, any> = { lastEventAt: now };
        if (advance) {
            set.status = status;
            if (isFinalStatus(status)) set.finishedAt = now;
        }
        const pages = carrierPages(payload?.page_count);
        if (pages !== null) set.carrierPageCount = pages;
        if (payload?.failure_reason && (advance || !current?.failureReason)) set.failureReason = String(payload.failure_reason);
        if (payload?.original_media_url) set.originalMediaUrl = String(payload.original_media_url);
        if (payload?.preview_url) set.previewUrl = String(payload.preview_url);

        if (direction === "inbound") {
            if (pages !== null) set.pageCount = pages;
            if (status === "received" && advance && payload?.media_url) {
                /* The carrier's link lasts minutes. Keep our own copy now, and
                   fall back to the link if that fails - a fax that can be read
                   for ten minutes is better than one that cannot be read. */
                set.mediaUrl = String(payload.media_url);
                try {
                    const pdf = await this.carrier.download(String(payload.media_url));
                    const stored = await this.mediaStore.store(companyId, faxId, pdf);
                    set.storedMediaUrl = stored.url;
                    set.fileName = stored.fileName;
                } catch (error: any) {
                    console.error(`FaxRepository ~ handleWebhook: received fax ${faxId} could not be stored:`, error?.message);
                }
            }
        }

        const updated: any = await FaxMessageModel.findOneAndUpdate(
            { faxId },
            {
                $set: set,
                $setOnInsert: {
                    faxMessageId: threadIdFor(ourNumber, theirNumber),
                    companyId, userUuid, direction,
                    from: direction === "outbound" ? ourNumber : theirNumber,
                    to: direction === "outbound" ? theirNumber : ourNumber,
                    localNumber: ourNumber,
                    remoteNumber: theirNumber,
                    /* default-api's "receiver" is the other party, whichever way the fax went. */
                    remoteUserUuid: body?.receiver_user_uuid || null,
                    remoteCompanyId: body?.receiver_company_uuid || null,
                    remoteName: body?.receiver_full_name || null,
                    ...(advance ? {} : { status: status ?? (direction === "inbound" ? "receiving" : "queued") }),
                    ...(direction === "inbound" && !set.fileName ? { fileName: "Received fax.pdf" } : {}),
                },
                ...(eventId ? { $addToSet: { eventIds: eventId } } : {}),
            },
            { upsert: true, new: true },
        ).lean();

        /* Settle the charge. Whoever flips usageWebhookFulfilled from false to
           true owns the settlement; a second or concurrent event finds nothing
           to flip and refunds nothing. */
        let billing: BillingAction = { action: "none" };
        if (advance && isFinalStatus(status) && updated?.direction === "outbound") {
            const claimed: any = await FaxMessageModel.findOneAndUpdate(
                { faxId, usageChargeDeducted: true, usageWebhookFulfilled: { $ne: true } },
                { $set: { usageWebhookFulfilled: true, usageRefunded: status === "failed" } },
                { new: false },
            ).lean();
            if (claimed) billing = refundFor(claimed, status);
        }

        if (theirNumber) {
            try {
                await this.touchThread(companyId, ourNumber, theirNumber, userUuid, updated?.status || status || "queued", direction, now);
            } catch (error: any) {
                console.error(`FaxRepository ~ handleWebhook: thread for fax ${faxId} could not be updated:`, error?.message);
            }
        }

        return {
            fax: updated ? { faxId: updated.faxId, faxMessageId: updated.faxMessageId, status: updated.status, direction: updated.direction } : null,
            billing,
        };
    }
}
