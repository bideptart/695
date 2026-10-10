import { randomUUID } from "crypto";
import { HttpException } from "@/exceptions/HttpException";
import {
    allowanceKey, allowanceSplit, asksForPreview, BillingAction, carrierPages, checkAllowanceRequest, checkLedgerRequest,
    checkMediaUrl, checkUsageRequest, claimVerdict, cleanFailureDetail, cleanFileName, clearsUnread, digitsOf, FAX_NOT_CONFIGURED,
    faxPages, historyFilter, isAllowancePeriod, isFinalStatus, isIdempotencyKey, keepsPreview, ledgerAnswer, ledgerPipeline,
    periodOf, publicApiOrigins, refundedInFull, sendAllowance, settlementFor, shouldAdvance, statusFromEvent, threadIdFor,
    toE164, unreadOf, usageAnswer, usagePipeline,
} from "@/helpers/fax";
import { FaxAllowanceModel } from "@/models/FaxAllowanceModel";
import { FaxMessageModel } from "@/models/FaxMessageModel";
import { FaxSendClaimModel, sendClaimId } from "@/models/FaxSendClaimModel";
import { FaxThreadModel } from "@/models/FaxThreadModel";
import { IUser } from "@/RequestWithUser";
import { FaxCarrierError, FaxCarrierService } from "@/services/FaxCarrierService";
import { FaxNumberLookup, lookupFaxNumber } from "@/services/FaxDirectory";
import { FaxMediaStore } from "@/services/FaxMediaStore";

/* What the portal is given about a fax. How the charge was taken and settled,
   and the carrier event ids, are this service's working state, not the
   customer's business - what they ended up paying for is. */
const PUBLIC_FIELDS =
    "faxId faxMessageId direction from to status failureReason failureDetail pageCount carrierPageCount settledPages settledCost " +
    "fileName mediaUrl storedMediaUrl originalMediaUrl previewUrl faxRate faxCost remoteName createdAt updatedAt finishedAt";

/* A request's hold on an idempotency key, or the fax the key already sent. */
type SendClaimOutcome =
    | { owned: true; id: string; token: string }
    | { owned: false; fax: object };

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
        status: string, direction: string, at: Date, addUnread = false,
    ): Promise<void> {
        await FaxThreadModel.updateOne(
            { companyId, faxMessageId: threadIdFor(ourNumber, theirNumber) },
            {
                $set: { "metaData.lastMessage": status, "metaData.direction": direction, "metaData.timestamp": at },
                $setOnInsert: { from: ourNumber, to: theirNumber },
                ...(userUuid ? { $addToSet: { users: userUuid } } : {}),
                ...(addUnread ? { $inc: { "metaData.unread": 1 } } : {}),
            },
            { upsert: true },
        );
    }

    /**
     * Takes the idempotency key for this request, or says what became of the
     * request that has it.
     *
     * Creating the claim is the whole of the protection: its `_id` is the
     * (company, key) pair, MongoDB lets one insert of an `_id` succeed, and
     * only the request whose insert succeeded goes on to the carrier. Two
     * requests arriving together cannot both get through.
     */
    private static async claimSend(user: IUser, key: string, from: string, to: string): Promise<SendClaimOutcome> {
        const companyId = String(user.companyUuid);
        const id = sendClaimId(companyId, key);
        const token = randomUUID();
        const mine = { userUuid: user.userUuid ?? null, from, to, token, faxId: null as string | null };
        try {
            /* More than one round only when the claim changes hands under us -
               removed after a refusal, or taken over by somebody else. */
            for (let round = 1; round <= 3; round += 1) {
                const now = new Date();
                try {
                    await FaxSendClaimModel.create({ _id: id, companyId, key, ...mine, claimedAt: now });
                    return { owned: true, id, token };
                } catch (error: any) {
                    if (error?.code !== 11000) throw error;
                }
                const held: any = await FaxSendClaimModel.findById(id).lean();
                if (!held) continue;

                const verdict = claimVerdict(held, { from, to }, now);
                if (verdict === "different_fax") {
                    throw new HttpException(422, "That idempotency key was already used for a different fax.");
                }
                if (verdict === "in_flight") {
                    throw new HttpException(409, "This fax is already being sent.");
                }
                if (verdict === "duplicate") {
                    const fax: any = await FaxMessageModel.findOne({ faxId: held.faxId, companyId }).select(PUBLIC_FIELDS).lean();
                    /* The fax went even if our record of it was never written. */
                    const known = fax ?? { faxId: held.faxId, faxMessageId: threadIdFor(from, to), direction: "outbound", from, to };
                    return { owned: false, fax: { ...known, duplicate: true } };
                }
                /* Abandoned or expired. Take it only if it is still the claim we
                   just judged: its owner may have finished, or another request
                   may have taken it, since we looked. */
                const taken = await FaxSendClaimModel.findOneAndUpdate(
                    { _id: id, token: held.token, faxId: held.faxId ?? null },
                    { $set: { ...mine, claimedAt: now } },
                ).lean();
                if (taken) return { owned: true, id, token };
            }
        } catch (error: any) {
            if (error instanceof HttpException) throw error;
            /* Without the claim we cannot tell a first send from a second, so
               nothing is sent. default-api gives the charge back. */
            console.error("FaxRepository ~ sendFax: the idempotency key could not be claimed:", error?.message);
            throw new HttpException(503, "The fax could not be sent just now. Please try again.");
        }
        throw new HttpException(409, "This fax is already being sent.");
    }

    /** The fax is with the carrier: from now on the key answers with it. */
    private static async completeClaim(claim: { id: string; token: string }, faxId: string): Promise<void> {
        for (let attempt = 1; attempt <= 2; attempt += 1) {
            try {
                const done = await FaxSendClaimModel.updateOne({ _id: claim.id, token: claim.token }, { $set: { faxId } });
                if (done.matchedCount === 0) {
                    console.error(`FaxRepository ~ sendFax: fax ${faxId} took so long to hand over that its idempotency key was taken over; the key may have sent twice.`);
                }
                return;
            } catch (error: any) {
                console.error(`FaxRepository ~ sendFax: fax ${faxId} is with the carrier but its idempotency key could not be completed (attempt ${attempt}):`, error?.message);
            }
        }
    }

    /** Nothing went out: let the same key try again straight away. */
    private static async releaseClaim(claim: { id: string; token: string }): Promise<void> {
        try {
            await FaxSendClaimModel.deleteOne({ _id: claim.id, token: claim.token });
        } catch (error: any) {
            /* It will read as "being sent" for two minutes, then as abandoned. */
            console.error("FaxRepository ~ sendFax: an idempotency key could not be released after the carrier refused:", error?.message);
        }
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
            throw new HttpException(422, FAX_NOT_CONFIGURED);
        }
        const key = body?.idempotency_key;
        if (key !== undefined && !isIdempotencyKey(key)) {
            throw new HttpException(422, "The idempotency key must be 16 to 64 letters, digits, hyphens or underscores");
        }
        const allowance = sendAllowance(body, new Date());
        if (allowance.ok === false) {
            throw new HttpException(422, allowance.reason);
        }

        await this.assertOwnFaxLine(user, from);

        const media = checkMediaUrl(body?.mediaUrl, user.companyUuid, publicApiOrigins(process.env));
        /* Written as a comparison: this project does not compile in strict mode,
           and a bare truthiness test does not narrow the union there. */
        if (media.ok === false) {
            throw new HttpException(422, media.reason);
        }

        /* Claimed last, with every reason to refuse already behind us, and
           straight before the carrier call it guards. No key, no claim: the
           send goes exactly as it did before keys existed. */
        let claim: { id: string; token: string } | null = null;
        if (key !== undefined) {
            const outcome = await this.claimSend(user, key, from, to);
            if (outcome.owned === false) {
                /* Already sent. default-api sees `duplicate` and gives back the
                   charge it took for this second request. */
                return outcome.fax;
            }
            claim = { id: outcome.id, token: outcome.token };
        }

        const previewAsked = asksForPreview(body?.storePreview);
        let sent: { id: string; status?: string };
        try {
            sent = await this.carrier.send({
                apiKey, connectionId, from, to,
                mediaUrl: String(body.mediaUrl).trim(),
                storePreview: previewAsked,
                previewFormat: body?.previewFormat,
            });
        } catch (error: any) {
            /* Nothing went out. default-api gives the charge back when this throws. */
            if (claim) await this.releaseClaim(claim);
            const status = error instanceof FaxCarrierError ? error.status : 502;
            throw new HttpException(status, error?.message || "The fax could not be sent.");
        }
        /* Before any other bookkeeping: this is what stops a second send. */
        if (claim) await this.completeClaim(claim, sent.id);

        const now = new Date();
        const record = {
            faxMessageId: threadIdFor(from, to),
            companyId: user.companyUuid,
            userUuid: user.userUuid,
            direction: "outbound",
            from, to, localNumber: from, remoteNumber: to,
            pageCount: Number(body?.pageCount) || 0,
            /* What the person called the document, made safe to show. It is a
               label and nothing else: the document is where mediaUrl says, and
               nothing is ever found, fetched or stored by this name. Without
               one, the name in the address - the media store's own - as before. */
            fileName: cleanFileName(body?.fileName) ?? media.fileName,
            mediaUrl: String(body.mediaUrl).trim(),
            /* Our own copy: the portal uploaded it to our media store. */
            storedMediaUrl: String(body.mediaUrl).trim(),
            /* Whether a preview link the carrier sends later is ours to keep. */
            previewRequested: previewAsked,
            faxRate: Number(body?.fax_rate) || 0,
            faxCost: Number(body?.usage_deducted_amount ?? body?.fax_cost) || 0,
            /* False for a fax wholly inside the line's allowance: no money was
               taken. It is recorded like any other, and settled like any
               other - that is when its allowance pages can be given back. */
            usageChargeDeducted: Boolean(body?.usage_charge_deducted),
            usageCreditsDeducted: Number(body?.usage_credits_deducted) || 0,
            usageWalletDeducted: Number(body?.usage_wallet_deducted) || 0,
            /* default-api claimed these before it called us, and gives the
               claim back itself if this call fails. From here on they are the
               fax's, and the settlement's to give back. */
            allowancePages: allowance.pages,
            allowancePeriod: allowance.period,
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
        const [rows, total, unread] = await Promise.all([
            FaxThreadModel.find(where)
                .sort({ "metaData.timestamp": -1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .select("faxMessageId from to metaData createdAt updatedAt")
                .lean(),
            FaxThreadModel.countDocuments(where),
            /* Over the whole line, not this page of it: the Fax tab's badge. */
            FaxThreadModel.aggregate([
                { $match: where },
                { $group: { _id: null, unread: { $sum: "$metaData.unread" } } },
            ]),
        ]);
        return {
            limit, currentPage: page, total, totalPages: Math.ceil(total / limit),
            unreadTotal: unreadOf(unread[0]?.unread),
            /* A thread from before the count existed has no `unread`; say 0. */
            rows: rows.map((row: any) => ({ ...row, metaData: { ...row.metaData, unread: unreadOf(row.metaData?.unread) } })),
        };
    }

    public static async faxList(body: any, user: IUser): Promise<object> {
        const faxMessageId = String(body?.filters?.faxMessageId ?? "").trim();
        if (!faxMessageId) throw new HttpException(422, "A fax conversation is required.");
        const filter = historyFilter(body?.filters);
        if (filter.ok === false) throw new HttpException(422, filter.reason);

        const page = pageOf(body?.page, 1, 100000);
        const limit = pageOf(body?.limit, 25, 100);
        const empty = { limit, currentPage: page, total: 0, totalPages: 0, rows: [] };

        const thread = await FaxThreadModel.findOne({ companyId: user.companyUuid, faxMessageId }).lean();
        /* Another company's thread and a thread that does not exist look the
           same from outside. */
        if (!thread) return empty;
        await this.assertOwnFaxLine(user, thread.from);

        /* Opening a conversation is reading it. Cleared BEFORE the faxes are
           fetched: one that arrives in between is then shown and still counted,
           which is the better mistake than counted as read and never shown. */
        if (clearsUnread(page, body?.peek)) {
            try {
                await FaxThreadModel.updateOne(
                    { _id: thread._id, "metaData.unread": { $gt: 0 } },
                    { $set: { "metaData.unread": 0 } },
                );
            } catch (error: any) {
                console.error(`FaxRepository ~ faxList: the unread count of ${faxMessageId} could not be cleared:`, error?.message);
            }
        }

        /* Totals and pages are of what the filter lets through. */
        const where = { companyId: user.companyUuid, faxMessageId, ...filter.where };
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
     *
     * `first_received` in the answer is true for one event in a fax's life:
     * the one that counted a received fax as unread. default-api tells the
     * line's owner about a new fax when it sees it, so it must be said once
     * and never again - a replay, a second "received", an event that came
     * together with the one that won, a fax we sent and an event that is not
     * the end of anything all answer false.
     */
    public static async handleWebhook(
        body: any, user: IUser,
    ): Promise<{ fax: object | null; billing: BillingAction; first_received: boolean; duplicate?: boolean; ignored?: string }> {
        const payload = body?.data?.payload ?? {};
        const faxId = String(payload?.fax_id ?? "").trim();
        /* An event we cannot use is acknowledged, not refused: a refusal makes
           the carrier send it again, and it will be no more usable then. */
        const ignore = (why: string) => {
            console.warn(`FaxRepository ~ handleWebhook: ignored (${why})`, { faxId, event: body?.data?.event_type });
            return { fax: null, billing: { action: "none" as const }, ignored: why, first_received: false };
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
            return { fax: null, billing: { action: "none" }, duplicate: true, first_received: false };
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
        /* The carrier's own account of it, kept on the same terms as the
           reason: the one that came with the event that ended the fax, and
           never wiped by a later event that says nothing. */
        const detail = cleanFailureDetail(payload?.internal_failure_reason);
        if (detail !== null && (advance || !current?.failureDetail)) set.failureDetail = detail;
        if (payload?.original_media_url) set.originalMediaUrl = String(payload.original_media_url);
        /* A preview of a fax we sent is kept only if the send asked for one. */
        if (payload?.preview_url && keepsPreview(direction, current)) set.previewUrl = String(payload.preview_url);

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

        /* Settle the fax: its charge, and the pages it took from the line's
           allowance. Whoever flips usageWebhookFulfilled from false to true
           owns the settlement - all of it; a second or concurrent event finds
           nothing to flip and neither refunds, charges nor gives a page back.
           What the settlement is worth is then worked out from the record as
           it was BEFORE the flip, which refuses a record that was already
           settled - the same rule a second time, on purpose: either one alone
           stops money or pages moving twice.

           A fax is there to be settled if money was taken for it or pages
           were: one wholly inside the allowance was never charged, and still
           has pages to give back if it fails. */
        let billing: BillingAction = { action: "none" };
        if (advance && isFinalStatus(status) && updated?.direction === "outbound") {
            const claimed: any = await FaxMessageModel.findOneAndUpdate(
                {
                    faxId, usageWebhookFulfilled: { $ne: true },
                    $or: [{ usageChargeDeducted: true }, { allowancePages: { $gt: 0 } }],
                },
                /* One update, with the rule for "the whole charge went back"
                   inside it, applied to the record it finds: see
                   refundedInFull. */
                [{ $set: { usageWebhookFulfilled: true, usageRefunded: refundedInFull(status) } }],
                { new: false },
            ).lean();
            if (claimed) {
                const settlement = settlementFor(claimed, status);
                billing = settlement.billing;
                /* The pages go back here, not through default-api: this service
                   keeps the count, and the settlement that decides how many is
                   already ours alone. */
                const returned = settlement.allowanceReturn > 0
                    ? await this.returnAllowance(claimed, settlement.allowanceReturn)
                    : 0;
                if (settlement.settledPages !== null) {
                    /* For the customer to read. The settlement is already ours,
                       so failing to note it down must not lose the answer:
                       default-api acts on `billing`, and nobody asks twice. */
                    try {
                        await FaxMessageModel.updateOne(
                            { faxId },
                            {
                                $set: {
                                    settledPages: settlement.settledPages, settledCost: settlement.settledCost,
                                    settledChargedPages: settlement.settledChargedPages, allowanceReturned: returned,
                                },
                            },
                        );
                    } catch (error: any) {
                        console.error(`FaxRepository ~ handleWebhook: what fax ${faxId} settled at could not be recorded:`, error?.message);
                    }
                }
            }
        }

        let firstReceived = false;
        if (theirNumber) {
            try {
                /* A fax that has just been received is unread. The same flip as
                   the settlement: replayed or simultaneous "received" events
                   find it already counted. */
                let addUnread = false;
                if (advance && status === "received" && updated?.direction === "inbound") {
                    const uncounted = await FaxMessageModel.findOneAndUpdate(
                        { faxId, unreadCounted: { $ne: true } },
                        { $set: { unreadCounted: true } },
                        { new: false },
                    ).lean();
                    addUnread = Boolean(uncounted);
                    /* Noted before the thread is touched: the flip is what
                       cannot happen twice, so it is what says "new" - even if
                       the thread then cannot be written and the count on it
                       is one short. Nobody is told again later. */
                    firstReceived = addUnread;
                }
                await this.touchThread(companyId, ourNumber, theirNumber, userUuid, updated?.status || status || "queued", direction, now, addUnread);
            } catch (error: any) {
                console.error(`FaxRepository ~ handleWebhook: thread for fax ${faxId} could not be updated:`, error?.message);
            }
        }

        return {
            fax: updated
                ? {
                    faxId: updated.faxId, faxMessageId: updated.faxMessageId, status: updated.status, direction: updated.direction,
                    /* For the notice default-api sends about a new fax. */
                    pages: faxPages(updated),
                }
                : null,
            billing,
            first_received: firstReceived,
        };
    }

    /* --- the page allowance ------------------------------------------------ */

    /* These three calls are scoped to the caller's company and to nothing
       narrower, and do not look the line up in the numbers table at all.

       Not "assigned to this person", as the list calls check: default-api has
       checked that before it claims (and `fax/send`, which follows every
       claim, checks it again), a give-back must work for a line that has been
       given to somebody else since - or when there is no person, only an
       event - and the usage of every line is what an administrator asks for.

       Not even "this company's line": the company's id is the front of every
       count's `_id`, so a caller cannot reach another company's pages whatever
       number it names; naming a number that is not its own makes a count
       nothing will ever read. And a give-back that waited on the numbers
       table would be lost whenever that table could not be read. */

    /**
     * Takes pages from a line's allowance for the month, as many as there are.
     *
     * One update, on one document, with the rule inside it: the new count is
     * the old count plus the pages asked for, but not past `included`. MongoDB
     * applies an update to a document all at once, so claims arriving together
     * are applied one after another to the count each of them finds - they can
     * never hand out more than `included` between them. We are given the
     * document as it was before, and work out from that what this claim got.
     */
    public static async claimAllowance(body: any, user: IUser): Promise<object> {
        const asked = checkAllowanceRequest(body, "claim", new Date());
        if (asked.ok === false) throw new HttpException(422, asked.reason);
        const companyId = String(user?.companyUuid ?? "");
        const { line, pages, included, period } = asked;
        const id = allowanceKey(companyId, line, period);

        if (included === 0) {
            /* No allowance: every page is charged, and nothing is counted. */
            const standing: any = await FaxAllowanceModel.findById(id).lean();
            return { ...allowanceSplit(pages, 0, Number(standing?.used) || 0), period };
        }

        const used = { $max: [{ $ifNull: ["$used", 0] }, 0] };
        /* A second round only when two first claims of a month both try to
           create the document: one of them is told it already exists. */
        for (let round = 1; round <= 3; round += 1) {
            try {
                const before: any = await FaxAllowanceModel.collection.findOneAndUpdate(
                    { _id: id as any },
                    [{
                        $set: {
                            /* $literal: in an update like this one a string
                               that began with "$" would be read as the name
                               of a field, and the company's id is whatever
                               the caller's header said. */
                            companyId: { $literal: companyId }, line: { $literal: line }, period: { $literal: period },
                            /* $max: a line already past `included` - the
                               allowance was lowered this month - keeps its
                               count; a claim never lowers one. */
                            used: { $max: [used, { $min: [included, { $add: [used, pages] }] }] },
                            updatedAt: "$$NOW",
                        },
                    }],
                    { upsert: true, returnDocument: "before" },
                );
                return { ...allowanceSplit(pages, included, Number(before?.used) || 0), period };
            } catch (error: any) {
                if (error?.code !== 11000 || round === 3) {
                    /* Without the count nothing is known to be free. default-api
                       refuses the send; nothing has been charged yet. */
                    console.error(`FaxRepository ~ claimAllowance: ${id} could not be claimed from:`, error?.message);
                    throw new HttpException(503, "The fax allowance could not be checked just now. Please try again.");
                }
            }
        }
        throw new HttpException(503, "The fax allowance could not be checked just now. Please try again.");
    }

    /** Gives pages back to a line's count for a month. Never below 0, and never creates a count. */
    private static async giveBack(companyId: string, line: string, period: string, pages: number): Promise<number> {
        const after: any = await FaxAllowanceModel.collection.findOneAndUpdate(
            { _id: allowanceKey(companyId, line, period) as any },
            [{ $set: { used: { $max: [{ $subtract: [{ $ifNull: ["$used", 0] }, pages] }, 0] }, updatedAt: "$$NOW" } }],
            { returnDocument: "after" },
        );
        return Number(after?.used) || 0;
    }

    /**
     * default-api gives back a claim whose fax did not go: the charge failed,
     * or `fax/send` did. (A fax that went and then failed is given back by the
     * settlement, not through here.)
     */
    public static async releaseAllowance(body: any, user: IUser): Promise<object> {
        const asked = checkAllowanceRequest(body, "release", new Date());
        if (asked.ok === false) throw new HttpException(422, asked.reason);
        try {
            const used = await this.giveBack(String(user?.companyUuid ?? ""), asked.line, asked.period, asked.pages);
            return { used, period: asked.period };
        } catch (error: any) {
            /* Said plainly, so that default-api can tell "try again" from a
               request that was wrong. Trying again is its decision: this may
               have been applied. */
            console.error(`FaxRepository ~ releaseAllowance: ${asked.pages} page(s) could not be given back to ${asked.line} for ${asked.period}:`, error?.message);
            throw new HttpException(503, "The fax allowance could not be changed just now. Please try again.");
        }
    }

    /**
     * The settlement's give-back, for a fax that has just been settled by this
     * request and no other. Answers how many pages went back.
     *
     * It does not throw: the settlement is already claimed and its money answer
     * is still to be delivered. And it is tried once: an update that failed on
     * the way back may have been applied, and trying again could then give the
     * pages back twice. Pages lost that way are written to the log, by name,
     * for somebody to put right - the customer is short of free pages, never
     * given ones that were used.
     */
    private static async returnAllowance(fax: any, pages: number): Promise<number> {
        const line = digitsOf(fax?.localNumber || fax?.from);
        let period = String(fax?.allowancePeriod ?? "");
        try {
            /* A send always stores the month with the pages. If a record has
               lost it, the month the fax was sent in is the one it was claimed
               in, short of a send on the stroke of midnight. */
            if (!isAllowancePeriod(period)) period = periodOf(fax?.createdAt ?? new Date());
            await this.giveBack(String(fax?.companyId ?? ""), line, period, pages);
            return pages;
        } catch (error: any) {
            console.error(
                `FAX_ALLOWANCE_NOT_RETURNED company=${fax?.companyId} line=${line} period=${period} pages=${pages} fax=${fax?.faxId}:`,
                error?.message,
            );
            return 0;
        }
    }

    /**
     * What each of these lines used in a month - for the caller's company
     * only. Which lines a person may ask about is default-api's to decide:
     * somebody who looks after the account asks about all of them.
     */
    public static async usage(body: any, user: IUser): Promise<object> {
        const asked = checkUsageRequest(body, new Date());
        if (asked.ok === false) throw new HttpException(422, asked.reason);
        const companyId = String(user?.companyUuid ?? "");
        const lines = [...new Set(asked.lines.map((line) => line.digits))];
        if (lines.length === 0) return { period: asked.period, lines: [] };

        const rows = await FaxMessageModel.aggregate(
            usagePipeline(companyId, lines, asked.period, FaxAllowanceModel.collection.name) as any[],
        );
        return { period: asked.period, lines: usageAnswer(companyId, asked.period, asked.lines, rows) };
    }

    /* --- a company's fax history -------------------------------------------- */

    /**
     * The company's faxes in a range of days, newest first, a page at a time:
     * one row each, of when, which line, who with, how it ended and what it
     * cost. Nothing of the document itself - a row is made from a list of
     * named fields (ledgerPipeline, ledgerRow), and the document's name and
     * addresses are not on it.
     *
     * Scoped as `usage` is, and for the same reasons: to the caller's company
     * and nothing narrower, with no look at the numbers table. Which lines a
     * person may ask about is default-api's to decide - somebody who looks
     * after the account asks about all of them by naming none. The company
     * comes from the request's headers, which only default-api can set; a
     * company named in the body is not read.
     */
    public static async ledger(body: any, user: IUser): Promise<object> {
        const asked = checkLedgerRequest(body, new Date());
        if (asked.ok === false) throw new HttpException(422, asked.reason);
        /* A list with nothing in it is somebody with no fax line. Their
           history is empty, and the database need not be asked to say so. */
        if (asked.lines !== null && asked.lines.length === 0) return ledgerAnswer(asked, null);

        const companyId = String(user?.companyUuid ?? "");
        const found = await FaxMessageModel.aggregate(ledgerPipeline(companyId, asked) as any[]).allowDiskUse(true);
        return ledgerAnswer(asked, found[0]);
    }
}
