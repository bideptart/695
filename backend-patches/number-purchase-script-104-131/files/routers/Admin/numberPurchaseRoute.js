"use strict";
/* number-purchase-script-104-131: mounted at /api/admin/number-purchase behind AdminMiddleware
   (routers/Admin/index.js); every route here is super-admin only. */
Object.defineProperty(exports, "__esModule", { value: true });
const express = require("express");
const { catchErrors } = require("../../helpers/responseHelper");
const { NumberPurchaseController } = require("../../controllers/Admin/NumberPurchaseController");
const { RateLimit } = require("../../middlewares/RateLimit");
const route = express.Router();
const Main = new NumberPurchaseController();
route.use(NumberPurchaseController.superAdminOnly);
route.get("/options", catchErrors(Main.options.bind(Main)));
route.get("/list", catchErrors(Main.list.bind(Main)));
route.get("/status/:uuid", catchErrors(Main.status.bind(Main)));
route.get("/record/:uuid", catchErrors(Main.record.bind(Main)));
route.post("/request", RateLimit, catchErrors(Main.request.bind(Main)));
route.post("/send-code", RateLimit, catchErrors(Main.sendCode.bind(Main)));
route.post("/resend", RateLimit, catchErrors(Main.resend.bind(Main)));
route.post("/verify", RateLimit, catchErrors(Main.verify.bind(Main)));
route.post("/cancel", catchErrors(Main.cancel.bind(Main)));
exports.default = route;
