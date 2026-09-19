"use strict";
const { sequelize } = require("../config/database");
const { sendSuccess } = require("../helpers/responseHelper");
const { createCentralAuditHistoryService } = require("../services/CentralAuditHistoryService");
const service = createCentralAuditHistoryService(sequelize);
exports.listCentralAuditHistory = async (req, res) => {
    // Never accept company_uuid/tenant_id from query/body, even for administrators.
    const result = await service.list(req.auth && req.auth.company_uuid, {
        limit: req.query.limit, cursor: req.query.cursor,
    });
    res.setHeader("Cache-Control", "private, no-store");
    return sendSuccess(res, "Central transactional history", result);
};
