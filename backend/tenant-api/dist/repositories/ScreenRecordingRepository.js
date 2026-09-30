"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ScreenRecordingRepository = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const ScreenRecordingModel_1 = require("../models/ScreenRecordingModel");
/**
 * Screen recordings, per tenant. Table created on first use (CREATE TABLE IF
 * NOT EXISTS via sync()), once per tenant per process.
 */
class ScreenRecordingRepository {
    static async model(tenantDbName) {
        const sequelize = (0, database_1.default)(tenantDbName);
        const model = (0, ScreenRecordingModel_1.initScreenRecordingModel)(sequelize);
        if (!ScreenRecordingRepository.ensured.has(tenantDbName)) {
            await model.sync();
            ScreenRecordingRepository.ensured.add(tenantDbName);
        }
        return model;
    }
    static async save(tenantDbName, actorUuid, input) {
        const model = await this.model(tenantDbName);
        const callUuid = String(input.call_uuid || "").trim().slice(0, 80);
        const fileName = String(input.file_name || "").trim().slice(0, 160);
        if (!callUuid)
            throw new Error("call_uuid is required");
        if (!fileName || !/^[A-Za-z0-9._-]+$/.test(fileName))
            throw new Error("file_name is not a stored file name");
        const startedAt = new Date(input.started_at);
        if (Number.isNaN(startedAt.getTime()))
            throw new Error("started_at must be a date");
        const endedAt = input.ended_at ? new Date(input.ended_at) : null;
        const values = {
            call_uuid: callUuid,
            user_uuid: actorUuid || null,
            extension: String(input.extension || "").trim().slice(0, 10),
            file_name: fileName,
            mime: String(input.mime || "video/webm").slice(0, 60),
            size_bytes: Math.max(0, Math.floor(Number(input.size_bytes) || 0)),
            duration_seconds: Math.max(0, Math.floor(Number(input.duration_seconds) || 0)),
            started_at: startedAt,
            ended_at: endedAt && !Number.isNaN(endedAt.getTime()) ? endedAt : null,
            source: String(input.source || "queue").slice(0, 20),
            source_id: input.source_id ? String(input.source_id).slice(0, 40) : null,
        };
        // One row per call per agent: a retry of the upload replaces, never stacks.
        const existing = await model.findOne({ where: { call_uuid: callUuid, user_uuid: actorUuid || null } });
        if (existing) {
            await existing.update(values);
            return existing;
        }
        return model.create(values);
    }
    /** Screen recordings for a page of call rows, keyed by call id. A row's
     *  `sipcall_id` is what the browser stored; an `xml_cdr_uuid` is accepted
     *  as a second key so either id on a row finds it. */
    static async map(tenantDbName, callUuids) {
        var _a;
        const model = await this.model(tenantDbName);
        const ids = Array.from(new Set(callUuids.map((v) => String(v || "").trim()).filter(Boolean))).slice(0, 500);
        if (!ids.length)
            return {};
        const rows = await model.findAll({ where: { call_uuid: { [sequelize_1.Op.in]: ids } }, order: [["started_at", "ASC"]] });
        const out = {};
        for (const row of rows) {
            const plain = row.get({ plain: true });
            (out[_a = plain.call_uuid] || (out[_a] = [])).push(plain);
        }
        return out;
    }
    /** The recordings an extension made in a time window - the fallback when
     *  a call row carries a different id from the one the browser had. */
    static async byExtensionWindow(tenantDbName, extension, from, to) {
        const model = await this.model(tenantDbName);
        return model.findAll({
            where: { extension: String(extension || "").trim(), started_at: { [sequelize_1.Op.between]: [from, to] } },
            order: [["started_at", "ASC"]],
            limit: 50,
        });
    }
}
exports.ScreenRecordingRepository = ScreenRecordingRepository;
ScreenRecordingRepository.ensured = new Set();
//# sourceMappingURL=ScreenRecordingRepository.js.map