"use strict";
/* admin-company-ops-104-131: mounted at /api/admin/company-ops behind AdminMiddleware (routers/Admin/index.js). */
Object.defineProperty(exports, "__esModule", { value: true });
const express = require("express");
const { catchErrors } = require("../../helpers/responseHelper");
const { CompanyOpsController } = require("../../controllers/Admin/CompanyOpsController");
const ops = new CompanyOpsController();
const route = express.Router();
route.post("/status", catchErrors((req, res) => ops.status(req, res)));
route.post("/plan", catchErrors((req, res) => ops.plan(req, res)));
route.post("/validity", catchErrors((req, res) => ops.validity(req, res)));
route.post("/funds", catchErrors((req, res) => ops.funds(req, res)));
route.get("/history/:uuid", catchErrors((req, res) => ops.history(req, res)));
exports.default = route;
