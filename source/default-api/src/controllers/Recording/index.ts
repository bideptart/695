import { Response } from "express";
import * as net from "net";
import { sequelize } from "@/config/database";
import BaseController from "../BaseController";
import Company from "@/models/Company";
import { IRequest } from "@/interfaces/IRequest";

/* Nudge any open browser session for this tenant to refetch its call list the
 * moment a recording (or voicemail message, which is stored the same way)
 * lands on a row. Deliberately NOT NatsController.publishEvent: that class's
 * init() is never called in this service (see the commented-out call in
 * app.ts), and turning it on would also subscribe this process to "main.>"
 * platform-wide - far more than a fire-and-forget notification needs. This
 * mirrors the same minimal, dependency-free PUB that cdr-ingest.py already
 * uses on the switch for the same event, proven live there. A failure here
 * must never affect the response: the row is already durably written by the
 * time this runs. */
const NATS_HOST = "127.0.0.1";
const NATS_PORT = 4222;

function natsPublish(subject: string, payload: unknown): void {
    try {
        const data = Buffer.from(JSON.stringify(payload), "utf-8");
        const sock = net.createConnection({ host: NATS_HOST, port: NATS_PORT }, () => {
            sock.write('CONNECT {"verbose":false,"pedantic":false}\r\n');
            sock.write(`PUB ${subject} ${data.length}\r\n`);
            sock.write(data);
            sock.write("\r\n");
            sock.end();
        });
        sock.setTimeout(1500, () => sock.destroy());
        sock.on("error", () => {
            /* fire-and-forget - a missed live-UI nudge is not a reason to fail the request */
        });
    } catch {
        // never throw from here
    }
}

function pushCallHistoryUpdate(dbName: string): void {
    const tenant = dbName.startsWith("mcm_") ? dbName.slice(4) : dbName;
    natsPublish("socket.emitRoom", {
        socketId: `${tenant}.mycountrymobile.com`,
        emitter: "call-history-updated",
        payload: { reason: "recording-attached" },
    });
}

/* Link a finished recording to the call it belongs to.
 *
 * The switch records a call to disk, uploads the file to object storage, and
 * then calls this so the row in call_history knows which file is its own.
 * Without it a recording exists in the bucket and nothing in the product can
 * find it - a file nobody can reach is the same as no file.
 *
 * WHY THIS ENDPOINT EXISTS AT ALL
 *
 * The switch already has Lua that would write this back, aimed at an endpoint
 * called fs_put_call_logs. That name is not defined anywhere, so the code is
 * dead. Call history is in fact written by call-manager-api, a compiled binary
 * with no source, which cannot be extended. This is the smallest thing that
 * closes the gap using code we can actually read.
 *
 * TRUST
 *
 * Behind PrivateCallAuth - the same shared secret the switch already uses for
 * its other internal calls. It is not reachable by a signed-in customer,
 * because it writes to any company's call history by design: the switch serves
 * every tenant and has no session.
 */
/* sendError's third argument is DATA, not the status code - the status is the
   fourth. Getting that wrong put the number 404 in the response body while the
   status stayed 422, which reads as a validation failure to anything retrying. */
class RecordingController extends BaseController {
    public async attachRecording(req: IRequest, res: Response): Promise<object> {
        const body: any = req.body || {};

        const callUuid = String(body.call_uuid ?? body.uuid ?? "").trim();
        const companyUuid = String(body.company_uuid ?? "").trim();
        const fileName = String(body.file_name ?? "").trim();
        const durationRaw = body.duration;

        if (!callUuid || !companyUuid || !fileName) {
            return super.sendError(
                res,
                "call_uuid, company_uuid and file_name are all required.",
                null,
                422,
            );
        }

        /* A file name only. Anything with a path separator in it would be
           trying to point the row somewhere other than this company's own
           prefix, and the column is only ever joined onto that prefix when the
           file is served. */
        if (/[\\/]/.test(fileName) || fileName.includes("..")) {
            return super.sendError(res, "file_name must be a file name, not a path.", null, 422);
        }

        const company: any = await Company.findOne({
            where: { uuid: companyUuid },
            attributes: ["uuid", "db_name"],
        });

        if (!company || !company.db_name) {
            return super.sendError(res, "Company not found.", null, 404);
        }

        /* The database name is interpolated because MySQL cannot parameterise
           an identifier. It comes from our own companies row rather than the
           request, so it is already trusted - this check is the second lock on
           the same door, and cheap. Every existing db_name matches it. */
        const dbName = String(company.db_name);
        if (!/^[A-Za-z0-9_]+$/.test(dbName)) {
            return super.sendError(res, "That company's database name is not usable.", null, 422);
        }

        /* Duration is optional. A recording with no duration is still a
           recording, and refusing the whole write because a number was missing
           would lose the file for the sake of a nicety. */
        const duration = Number(durationRaw);
        const setDuration = Number.isFinite(duration) && duration >= 0;
        /* A voicemail is a recording the caller left for a mailbox. The
           Voicemails tab filters on is_voicemail, so the uploader says so
           when it links one; an ordinary call recording leaves it alone. */
        const isVoicemail =
            body.is_voicemail === true ||
            body.is_voicemail === 1 ||
            String(body.is_voicemail || "").toLowerCase() === "true";

        const [, affected] = await sequelize.query(
            `UPDATE ${dbName}.call_history
                SET recording_file = :fileName
                    ${setDuration ? ", recording_duration = :duration" : ""}
                    ${isVoicemail ? ", is_voicemail = 1" : ""}
              WHERE xml_cdr_uuid = :callUuid OR b_leg_uuid = :callUuid`,
            {
                replacements: setDuration
                    ? { fileName, callUuid, duration: Math.round(duration) }
                    : { fileName, callUuid },
            },
        );

        /* Nothing matched. This is normal rather than exceptional: the CDR for
           a call is written by a separate service and may not have landed yet
           when the recording finishes uploading. Reported honestly so the
           caller can retry rather than assume it worked - a silent success here
           would mean recordings quietly going missing. */
        const rows = Number((affected as any)?.affectedRows ?? affected ?? 0);
        if (!rows) {
            return super.sendError(
                res,
                "No call with that id was found yet. The call record may not have been written; try again shortly.",
                null,
                404,
            );
        }

        pushCallHistoryUpdate(dbName);

        return super.sendSuccess(res, "Recording attached to the call.", {
            call_uuid: callUuid,
            file_name: fileName,
        });
    }
}

export default RecordingController;
