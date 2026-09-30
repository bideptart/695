"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const AlertController_1 = __importDefault(require("../controllers/AlertController"));
const SecurityAlertBarrier_1 = __importDefault(require("../middlewares/SecurityAlertBarrier"));
const responseHelper_1 = require("../helpers/responseHelper");
const validator_1 = require("../middlewares/validator");
const AlertValidator_1 = require("../validators/AlertValidator");
const Recording_1 = __importDefault(require("../controllers/Recording"));
const PrivateCallAuth_1 = require("../middlewares/PrivateCallAuth");
const VoicemailProcess_1 = __importDefault(require("../controllers/VoicemailProcess"));
const MissedCallProcess_1 = __importDefault(require("../controllers/MissedCallProcess"));
const internalRoute = express_1.default.Router();
const Main = new AlertController_1.default();
const Recording = new Recording_1.default();
internalRoute.post("/notifications/security-alert", SecurityAlertBarrier_1.default, (0, validator_1.validate)(AlertValidator_1.operatorSecurityAlertNotification), (0, responseHelper_1.catchErrors)(Main.sendOperatorSecurityAlertNotification));
internalRoute.post("/alerts/ingest", SecurityAlertBarrier_1.default, (0, validator_1.validate)(AlertValidator_1.ingestAlertEvent), (0, responseHelper_1.catchErrors)(Main.ingest));
/* Called by the switch after a recording has been uploaded, so the call row
   knows which file is its own. PrivateCallAuth, not customer auth: the switch
   serves every tenant and has no session. */
internalRoute.post("/call-recording", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(Recording.attachRecording));
/* Called by the switch's uploader after a voicemail is stored and linked:
   transcribes it (when the mailbox's Voicemail to text switch says so) and
   emails the mailbox owner. Live on api2 as a dist file since 5 Sep 2026;
   in source since 10 Sep 2026. */
internalRoute.post("/voicemail-process", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(VoicemailProcess_1.default.process));
/* MCM_PERSON_NOTIFY_V1: the CDR ingester on the switch posts each missed call
   to a person here; the person's own Notifications choices decide delivery.
   See controllers/MissedCallProcess. Staged 15 Sep 2026. */
internalRoute.post("/missed-call", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(MissedCallProcess_1.default.process));
exports.default = internalRoute;
